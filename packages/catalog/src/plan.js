// End-to-end deployment planning for one launch: release orbit, modeled vehicle, and per-object
// display alignment (in sync -> phase shift; otherwise modeled raising, then handover).
import { ascentModel, alignToVehicle, ASCENT } from './launches.js';
import { researchFor, releaseOrbit, orbitOf, inSync, raiseSchedule } from './deployment.js';
import { ephemeris } from './index.js';

// group: [{ object, type: 'PAY'|'R/B'|... }]; propagate(object, t): raw SGP4 state.
// events: launchEvents(launch). Returns { model, vehicle, release, research, plans: Map(id -> plan) } and
// sets object.display / object.launch for every aligned object.
export function planLaunch({ launch, group, propagate, events, coastSeconds }) {
  const research = researchFor(launch);
  const stages = group.filter(g => g.type === 'R/B'), payloads = group.filter(g => g.type !== 'R/B');
  const atEpoch = g => ({ id: g.object.id, state: propagate(g.object, g.object.epoch) });
  const release = releaseOrbit({ stages: stages.map(atEpoch).filter(s => s.state), payloads: payloads.map(atEpoch).filter(s => s.state), research });
  const sampleAt = launch.net + (events.insertion ?? ASCENT.seconds) * 1000, stateAt = g => propagate(g.object, sampleAt);
  const stageForOrbit = release && (release.kind === 'transfer-stage' || release.kind === 'apogee-deploy') ? stages.filter(g => g.object.id === release.stageId) : [];
  const model = ascentModel({ lat: launch.pad.lat, lon: launch.pad.lon, net: launch.net, groupStates: payloads.map(stateAt), insertionStates: stageForOrbit.map(stateAt),
    orbitOverride: release?.kind === 'circular' ? { perigeeKm: release.perigeeKm, apogeeKm: release.apogeeKm } : null,
    seconds: events.insertion ?? undefined, coastSeconds });
  const vehicle = ephemeris(model), releaseOrbitInfo = { perigeeKm: model.perigeeKm, apogeeKm: model.apogeeKm };
  // Inclination of the release orbit: from the model's insertion state.
  const ins = model.samples.find(r => r[0] >= model.insertionTime) ?? model.samples.at(-1), releaseInclination = orbitOf(ins.slice(1)).inclination;
  const aIns = (model.perigeeKm + model.apogeeKm) / 2 + 6378.137, plans = new Map();
  const realDeploy = events.deployStart !== null ? launch.net + events.deployStart * 1000 : null;
  const deployEnd = events.deployEnd !== null ? launch.net + events.deployEnd * 1000 : null;
  // Apogee of the vehicle's coast (for releases at apogee).
  let apogeeTime = null;
  if (release?.kind === 'apogee-deploy') { let best = -1; for (const r of model.samples) if (r[0] >= model.insertionTime) { const rad = Math.hypot(r[1], r[2], r[3]); if (rad > best) { best = rad; apogeeTime = r[0]; } } }
  const insertionOrbit = { perigeeKm: model.perigeeKm, apogeeKm: model.apogeeKm };
  const align = (o, deployAt, plan) => alignToVehicle(o, vehicle, deployAt, { insertionSemiMajorAxisKm: aIns, insertionTime: model.insertionTime, propagate, plan }) ?? undefined;
  for (const g of group) {
    const o = g.object, isStage = g.type === 'R/B', tracked = propagate(o, o.epoch);
    let plan = { sync: true }, note = null;
    if (isStage) {
      // A stage is the vehicle: it follows the modeled path; if its tracked orbit differs (disposal
      // burn), it moves there in a modeled 1-hour burn after the last deployment.
      const deployAt = model.insertionTime;
      if (tracked && !inSync(orbitOf(tracked), insertionOrbit, releaseInclination) && release?.kind !== 'transfer-stage') {
        const startBurn = Math.min(vehicle.end, Math.max(deployEnd ?? 0, realDeploy ?? 0, model.circularisationTime ?? 0, model.insertionTime) + 600e3);
        plan = { sync: false, follow: true, raise: { start: startBurn, end: startBurn + 3600e3, profile: 'smooth', performer: 'stage', note: 'Stage disposal burn (modeled, 1 h) into its tracked orbit.' } };
      }
      o.display = align(o, deployAt, plan) ?? align(o, deployAt, { sync: true });
      // A stage whose shape matches but orientation does not (residual > 30 km) also follows the vehicle.
      if (o.display?.mode === 'phase' && o.display.residualKm > 30) {
        const startBurn = Math.min(vehicle.end, Math.max(deployEnd ?? 0, realDeploy ?? 0, apogeeTime ?? 0, model.circularisationTime ?? 0, model.insertionTime) + 600e3);
        plan = { sync: false, follow: true, raise: { start: startBurn, end: startBurn + 3600e3, profile: 'smooth', performer: 'stage', note: 'Stage disposal burn (modeled, 1 h) into its tracked orbit.' } };
        o.display = align(o, deployAt, plan) ?? o.display;
      }
    } else {
      // Payloads appear at the real deployment time, else where the vehicle reaches their release orbit
      // (apogee for kick-stage releases, circularisation for high orbits), else insertion.
      const deployAt = realDeploy ?? (model.highCircular ? model.circularisationTime : apogeeTime ?? model.insertionTime);
      const target = release?.kind === 'apogee-deploy' ? release.payloadOrbit ?? { perigeeKm: release.releaseAltitudeKm, apogeeKm: release.releaseAltitudeKm } : insertionOrbit;
      if (tracked && release && !inSync(orbitOf(tracked), target, releaseInclination)) {
        const performer = release.kind === 'transfer-stage' ? 'satellite' : research?.raise?.performer ?? null;
        if (performer) plan = { sync: false };
        else note = 'Delivered to its own orbit by the upper stage before separation (no published raising).';
      }
      o.display = align(o, deployAt, plan);
      if (o.display && !plan.sync) {
        const raise = raiseSchedule({ launch, release, research, deployTime: o.display.deployTime, epoch: o.epoch });
        plan = { sync: false, raise };
        o.display = align(o, o.display.deployTime, plan) ?? align(o, deployAt, { sync: true });
        if (o.display?.mode === 'phase') plan = { sync: true };
      }
    }
    if (o.display) o.launch = o.display.deployTime;
    plans.set(o.id, { ...plan, note, deployTime: o.display?.deployTime ?? null, mode: o.display?.mode ?? null, residualKm: o.display?.residualKm ?? null,
      raiseStart: o.display?.raiseStart, raiseEnd: o.display?.raiseEnd, followUntil: o.display?.followUntil ?? null });
  }
  return { model, vehicle, release, research, plans };
}

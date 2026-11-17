import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MakeTime, RotateVector, Rotation_EQJ_EQD, SiderealTime, Vector } from 'astronomy-engine';
import { parseLaunchList, mergeLaunches, launchTimes, supplementalForLaunches, designatorPrefix, padPosition,
  compileCatalog, catalogFrame, satelliteState } from '../src/index.js';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/launches-sample.json', import.meta.url)));

test('Launch Library 2 records normalize to compact launches and malformed records are rejected', () => {
  const broken = { ...fixture.launchLibrary.results[0], id: 'broken', pad: { latitude: 'x', longitude: 0 } };
  const { launches, rejected } = parseLaunchList({ results: [...fixture.launchLibrary.results, broken] });
  assert.equal(launches.length, 4); assert.deepEqual(rejected, [{ id: 'broken', reason: 'Invalid pad coordinates' }]);
  const starship = launches.find(l => l.name.startsWith('Starship'));
  assert.equal(starship.designator, '2026-256'); assert.equal(starship.net, Date.parse('2026-11-13T22:47:36Z'));
  assert.equal(starship.flown, true); assert.equal(starship.netPrecision, 'Second');
  assert.ok(Math.abs(starship.pad.lat - 25.99677) < 1e-9 && starship.pad.lon < -97);
  const failure = launches.find(l => l.status === 'Failure');
  assert.equal(failure.flown, true); assert.equal(failure.designator, null);
  const tbd = launches.find(l => l.netPrecision === 'Month');
  assert.equal(tbd.flown, false); assert.equal(launchTimes(launches).size, 2);
  assert.throws(() => parseLaunchList({ detail: 'Request was throttled.' }), /Launch Library/);
});

test('merging keeps newer schedule data by id and chronological order', () => {
  const { launches } = parseLaunchList(fixture.launchLibrary);
  const moved = { ...launches[0], net: Math.max(...launches.map(l => l.net)) + 1, status: 'Hold' };
  const merged = mergeLaunches(launches, [moved]);
  assert.equal(merged.length, launches.length); assert.equal(merged.at(-1).status, 'Hold');
  assert.ok(merged.every((l, i) => !i || merged[i - 1].net <= l.net));
});

test('supplemental records fill only launches with no official elements and propagate with 9-digit IDs', () => {
  const chosen = supplementalForLaunches(['2026-256', '2026-244'], fixture.official.records, fixture.supplemental.records);
  assert.deepEqual([...new Set(chosen.map(r => designatorPrefix(r.OBJECT_ID)))], ['2026-256']);
  const net = Date.parse('2026-11-13T22:47:36Z');
  const { objects, rejected } = compileCatalog(chosen, { launchTimes: new Map([['2026-256', net]]) });
  assert.equal(rejected.length, 0); assert.ok(objects.every(o => o.id.length === 9 && o.launch === net));
  assert.equal(satelliteState(objects[0], net - 1000), null);
  assert.equal(satelliteState(objects[0], Date.parse(objects[0].record.EPOCH + 'Z')).length, 6);
  const before = catalogFrame(objects, net - 1000), after = catalogFrame(objects, net + 86_400_000);
  assert.equal(before.prelaunch, objects.length); assert.equal(before.failures, 0); assert.ok(!before.valid.some(Boolean));
  assert.equal(after.prelaunch, 0); assert.ok(after.valid.every(Boolean));
  assert.equal(designatorPrefix('UNKNOWN'), null);
});

test('pad positions rotate with Earth: J2000 vector recovers geodetic longitude from sidereal time', () => {
  for (const [lat, lon, iso] of [[25.99677, -97.15799, '2026-11-13T22:47:36Z'], [-39.262833, 177.864469, '2026-11-14T05:30:00Z'], [62.9273, 40.45, '2027-03-01T00:00:00Z']]) {
    const time = Date.parse(iso), p = padPosition(lat, lon, time), radius = Math.hypot(...p);
    assert.ok(radius > 6356 && radius < 6379, `radius ${radius}`);
    const t = MakeTime(new Date(time)), d = RotateVector(Rotation_EQJ_EQD(t), new Vector(...p.map(x => x / 149597870.7), t));
    const longitude = ((Math.atan2(d.y, d.x) * 180 / Math.PI - SiderealTime(t) * 15 + 540) % 360) - 180;
    assert.ok(Math.abs(longitude - lon) < 1e-6, `longitude ${longitude}`);
    // Geodetic latitude exceeds geocentric latitude away from the equator.
    const geocentric = Math.asin(d.z / Math.hypot(d.x, d.y, d.z)) * 180 / Math.PI;
    assert.ok(Math.abs(geocentric) <= Math.abs(lat) && Math.abs(lat) - Math.abs(geocentric) < .2);
  }
});

test('modeled ascent leaves the pad vertically, inserts into the group plane and coasts continuously', async () => {
  const { ascentModel, ephemeris } = await import('../src/index.js');
  const net = Date.parse('2026-11-13T22:47:36Z'), lat = 25.99677, lon = -97.15799;
  const chosen = supplementalForLaunches(['2026-256'], [], fixture.supplemental.records);
  const { objects } = compileCatalog(chosen);
  const groupStates = objects.map(o => satelliteState(o, net + 540000));
  const model = ascentModel({ lat, lon, net, groupStates, seconds: 489 }), series = ephemeris(model);
  const start = series.stateAt(net), pad = padPosition(lat, lon, net);
  assert.ok(Math.hypot(...start.slice(0, 3).map((x, i) => x - pad[i])) < 1);
  assert.ok(model.altitudeKm > 150 && model.altitudeKm < 400 && Math.abs(model.crossPlaneKm) < 300);
  // Compare with the pad at the same instant: in inertial axes the pad itself moves with Earth's rotation.
  const early = series.stateAt(net + 30000), padNow = padPosition(lat, lon, net + 30000), r0 = Math.hypot(...padNow), climb = Math.hypot(...early.slice(0, 3)) - r0;
  const ground = Math.acos(early.slice(0, 3).reduce((s, x, i) => s + x * padNow[i], 0) / Math.hypot(...early.slice(0, 3)) / r0) * 6378;
  assert.ok(climb > ground, `climb ${climb} vs downrange ${ground}`);
  const speed = t => Math.hypot(...series.stateAt(t).slice(3));
  // The telemetry-derived downrange rate is surface-relative, so a small speed step at insertion remains.
  const before = speed(model.insertionTime - 5000), after = speed(model.insertionTime + 5000);
  assert.ok(Math.abs(before - after) / after < .2, `speed ${before} -> ${after}`);
  assert.ok(Math.abs(model.assumptions.downrangeKm - 2.85 * 489) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...series.stateAt(model.insertionTime + 600000).slice(0, 3)) - 6378.137 - model.altitudeKm) < 1e-6);
});

test('LL2 timelines parse to post-liftoff events and drive insertion and deployment times', async () => {
  const { durationSeconds, launchEvents, normalizeLaunch } = await import('../src/index.js');
  assert.equal(durationSeconds('PT8M9S'), 489); assert.equal(durationSeconds('P0D'), 0); assert.equal(durationSeconds('-PT50M'), -3000);
  assert.equal(durationSeconds('PT22H32M34S'), 81154); assert.equal(durationSeconds('P1DT2H'), 93600); assert.equal(durationSeconds('PT'), null); assert.equal(durationSeconds('soon'), null);
  const record = { ...fixture.launchLibrary.results.find(r => r.id === fixture.detailedTimeline.id), timeline: fixture.detailedTimeline.timeline };
  const launch = normalizeLaunch(record);
  assert.ok(launch.timeline.every((e, i) => e.t >= 0 && (!i || launch.timeline[i - 1].t <= e.t)));
  assert.deepEqual(launchEvents(launch), { insertion: 489, deployStart: 2101, deployEnd: 4660 });
  const normal = normalizeLaunch(fixture.launchLibrary.results.find(r => r.id === record.id));
  assert.equal(normal.timeline, null); assert.deepEqual(launchEvents(normal), { insertion: null, deployStart: null, deployEnd: null });
  const merged = mergeLaunches([launch], [{ ...normal, status: 'Hold' }]);
  assert.equal(merged[0].status, 'Hold'); assert.equal(merged[0].timeline.length, launch.timeline.length);
});

test('climb profile matches median Falcon webcast telemetry (27 ascents) within 0.06', async () => {
  const { ascentProfile } = await import('../src/index.js');
  // [s, median altitude fraction, median downrange fraction] from shahar603/Telemetry-Data analysed.json files.
  for (const [s, altitude, downrange] of [[.05,.006,0],[.2,.150,.010],[.35,.518,.085],[.5,.816,.212],[.65,.959,.374],[.8,1.008,.589],[.95,1.005,.878]]) {
    const p = ascentProfile(s);
    assert.ok(Math.abs(p.altitude - altitude) < .06, `altitude at ${s}: ${p.altitude} vs ${altitude}`);
    assert.ok(Math.abs(p.downrange - downrange) < .06, `downrange at ${s}: ${p.downrange} vs ${downrange}`);
  }
});

test('GTO launch: the rocket body defines the insertion ellipse; ascent climbs to its perigee and coasts to apogee', async () => {
  const { ascentModel, ephemeris } = await import('../src/index.js');
  const { launch: { net, lat, lon }, records, types } = fixture.gslv;
  const { objects } = compileCatalog(records), at = t => o => satelliteState(o, t);
  const stages = objects.filter(o => types[o.record.OBJECT_ID] === 'R/B'), payloads = objects.filter(o => types[o.record.OBJECT_ID] === 'PAY');
  const t0 = net + 1000e3;
  const model = ascentModel({ lat, lon, net, groupStates: payloads.map(at(t0)), insertionStates: stages.map(at(t0)) });
  assert.equal(model.orbitSource, 'rocket body'); assert.equal(model.insertionAtPerigee, true); assert.equal(model.transferAssumed, false);
  assert.ok(Math.abs(model.perigeeKm - 150) < 30 && Math.abs(model.apogeeKm - 37866) < 300, `${model.perigeeKm} x ${model.apogeeKm}`);
  assert.ok(Math.abs(model.crossPlaneKm) < 300);
  const series = ephemeris(model), r = t => Math.hypot(...series.stateAt(t).slice(0, 3)) - 6378.137;
  assert.ok(Math.abs(r(model.insertionTime) - model.perigeeKm) < 1);
  assert.ok(Math.abs(r(series.end) - model.apogeeKm) / model.apogeeKm < .01, `coast ends at ${r(series.end)} km`);
  // Without the rocket body, the raised payload alone triggers an assumed transfer orbit, not a 36,000 km climb in minutes.
  const fallback = ascentModel({ lat, lon, net, groupStates: payloads.map(at(t0)) });
  assert.equal(fallback.transferAssumed, true); assert.ok(Math.abs(fallback.perigeeKm - 200) < 1e-6 && fallback.apogeeKm > 35000);
});

test('deployment alignment: satellites start at the vehicle, keep their orbit, and match raw SGP4 from the element epoch', async () => {
  const { ascentModel, ephemeris, alignToVehicle, rawSatelliteState } = await import('../src/index.js');
  const net = Date.parse('2026-11-13T22:47:36Z'), deploy = net + 2101e3;
  const { objects } = compileCatalog(supplementalForLaunches(['2026-256'], [], fixture.supplemental.records));
  const model = ascentModel({ lat: 25.99677, lon: -97.15799, net, groupStates: objects.map(o => rawSatelliteState(o, net + 489e3)), seconds: 489, coastSeconds: 4771 });
  const vehicle = ephemeris(model), a = model.altitudeKm + 6378.137, dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  for (const o of objects) {
    const rawGap = dist(rawSatelliteState(o, deploy), vehicle.stateAt(deploy));
    o.display = alignToVehicle(o, vehicle, deploy, { insertionSemiMajorAxisKm: a, insertionTime: model.insertionTime, propagate: rawSatelliteState });
    assert.equal(o.display.mode, 'phase');
    const gap = dist(satelliteState(o, deploy), vehicle.stateAt(deploy));
    assert.ok(gap < 30 && gap < rawGap / 50, `aligned ${gap} km vs raw ${rawGap} km`);
    const later = o.epoch + 60000;
    assert.ok(dist(satelliteState(o, later), rawSatelliteState(o, later)) < 1e-9);
    // Only the phase changes: the radius stays on the object's own orbit.
    const mid = (deploy + o.epoch) / 2, rAligned = Math.hypot(...satelliteState(o, mid).slice(0, 3));
    assert.ok(Math.abs(rAligned - a) < 40);
  }
  // GTO: the raised payload separates at the vehicle, is modeled raising its orbit to the tracked
  // one, then hands over to phase-aligned SGP4 - continuous, never hidden.
  const { launch: g, records, types } = fixture.gslv, gso = compileCatalog(records).objects;
  const t0 = g.net + 535e3, stage = gso.find(o => types[o.record.OBJECT_ID] === 'R/B'), sat = gso.find(o => types[o.record.OBJECT_ID] === 'PAY');
  const gm = ascentModel({ lat: g.lat, lon: g.lon, net: g.net, groupStates: [rawSatelliteState(sat, t0)], insertionStates: [rawSatelliteState(stage, t0)] }), gv = ephemeris(gm);
  const opts = { insertionSemiMajorAxisKm: (gm.perigeeKm + gm.apogeeKm) / 2 + 6378.137, insertionTime: gm.insertionTime, propagate: rawSatelliteState };
  sat.display = alignToVehicle(sat, gv, null, opts); stage.display = alignToVehicle(stage, gv, gm.insertionTime, opts);
  const d = sat.display;
  assert.equal(d.mode, 'raised'); assert.equal(d.deployTime, gm.insertionTime); assert.equal(stage.display.mode, 'phase');
  assert.ok(dist(satelliteState(sat, d.deployTime), gv.stateAt(d.deployTime)) < 1);
  assert.ok(dist(satelliteState(stage, gm.insertionTime + 3600e3), gv.stateAt(gm.insertionTime + 3600e3)) < 50);
  assert.ok(d.raiseStart > d.deployTime && d.raiseEnd > d.raiseStart && d.residualKm < 50, `handover ${d.residualKm} km`);
  const sma = st => 1 / (2 / Math.hypot(...st.slice(0, 3)) - Math.hypot(...st.slice(3)) ** 2 / 398600.4418);
  assert.ok(sma(satelliteState(sat, d.raiseStart)) < 30000 && Math.abs(sma(satelliteState(sat, d.raiseEnd)) - 42164) < 300);
  let previous = null, fastest = 0;
  for (let t = d.deployTime; t <= sat.epoch + 86400e3; t += 60e3) {
    const st = satelliteState(sat, t); assert.ok(st, `no state at ${new Date(t).toISOString()}`);
    if (previous) fastest = Math.max(fastest, dist(st, previous) / 60); previous = st;
  }
  assert.ok(fastest < 11, `apparent speed ${fastest} km/s`);
  assert.ok(dist(satelliteState(sat, sat.epoch), rawSatelliteState(sat, sat.epoch)) < 1e-9);
});

test('deployment planner: every launch type deploys at the right time, stays continuous and hands over to its tracked orbit', async () => {
  const { planLaunch, launchEvents, rawSatelliteState } = await import('../src/index.js');
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), results = {};
  for (const { launch, records, types } of fixture.plans) {
    const { objects } = compileCatalog(records), events = launchEvents(launch);
    const plan = planLaunch({ launch, group: objects.map(o => ({ object: o, type: types[o.record.OBJECT_ID] === 'R/B' ? 'R/B' : 'PAY' })), propagate: rawSatelliteState, events,
      coastSeconds: events.deployEnd !== null ? Math.max(600, events.deployEnd + 600 - (events.insertion ?? 535)) : undefined });
    results[launch.designator] = { plan, objects, types };
    for (const o of objects) {
      const p = plan.plans.get(o.id); if (!p.deployTime) continue;
      let previous = null, fastest = 0;
      for (let t = p.deployTime; t <= o.epoch + 86400e3; t += 120e3) {
        const st = satelliteState(o, t); assert.ok(st, `${launch.designator} ${o.name}: no state at ${new Date(t).toISOString()}`);
        if (previous) fastest = Math.max(fastest, dist(st, previous) / 120); previous = st;
      }
      assert.ok(fastest < 11.5, `${o.name}: apparent speed ${fastest} km/s`);
      assert.ok(dist(satelliteState(o, o.epoch), rawSatelliteState(o, o.epoch)) < 1e-6, `${o.name} differs from its tracked orbit at epoch`);
      if (!p.note && p.deployTime <= plan.vehicle.end) assert.ok(dist(satelliteState(o, p.deployTime), plan.vehicle.stateAt(p.deployTime)) < 60, `${o.name} far from the vehicle at deployment`);
    }
  }
  const byType = (des, type) => results[des].objects.filter(o => (results[des].types[o.record.OBJECT_ID] === 'R/B') === (type === 'R/B')).map(o => results[des].plan.plans.get(o.id));
  // GLONASS via Fregat: parking orbit, transfer coast, circularisation ~3 h after launch, then deployment.
  const glonass = results['2026-252'], gl = glonass.plan;
  assert.equal(gl.model.highCircular, true); assert.ok(byType('2026-252', 'PAY').every(p => p.mode === 'phase' && Math.abs(p.deployTime - gl.model.circularisationTime) < 1));
  assert.ok((gl.model.circularisationTime - fixture.plans[0].launch.net) / 3600e3 > 2 && (gl.model.circularisationTime - fixture.plans[0].launch.net) / 3600e3 < 4);
  assert.ok(byType('2026-252', 'R/B').every(p => p.mode === 'stage'));
  // Soyuz/Fregat SSO rideshare: the payload in the second orbit is taken there by the stage within hours.
  const soyuz = byType('2026-257', 'PAY');
  assert.ok(soyuz.filter(p => p.mode === 'raised').length >= 1 && soyuz.filter(p => p.mode === 'raised').every(p => p.raise.performer === 'stage' && p.raiseEnd - p.deployTime < 4 * 3600e3));
  // Electron: payload separates at the second stage's apogee (~50 min), stages follow then dispose.
  const electron = byType('2026-258', 'PAY')[0], net258 = fixture.plans[2].launch.net;
  assert.ok((electron.deployTime - net258) / 60e3 > 40 && (electron.deployTime - net258) / 60e3 < 60, `Electron deploy at T+${(electron.deployTime - net258) / 60e3} min`);
  // Falcon 9 Starlink: released ~280 km (research), satellites raise themselves starting 2 days later.
  const starlink = byType('2026-246', 'PAY').filter(p => p.mode === 'raised');
  assert.ok(starlink.length >= 3 && starlink.every(p => p.raise.performer === 'satellite' && Math.abs(p.raiseStart - p.deployTime - 2 * 86400e3) < 1));
  assert.equal(results['2026-246'].plan.research.id, 'falcon9-starlink');
  // Qianfan: released at the stage apsis below the payloads; payloads that are higher raise themselves.
  assert.equal(results['2026-248'].plan.research.id, 'qianfan');
  assert.ok(byType('2026-248', 'PAY').some(p => p.mode === 'raised' && p.raise.performer === 'satellite'));
});

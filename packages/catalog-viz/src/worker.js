import { getEarthMoonPreset, EARTH_MOON_SYSTEM } from '@cislunar/scenarios/earth-moon';
import { cyclerGuess, correctCycler } from '@cislunar/catalog';
import { compileCatalog, catalogFrame, satelliteState, rawSatelliteState, ephemeris, numericalOrbit, pathWindow, ascentModel, alignToVehicle, planLaunch, ASCENT } from '@cislunar/catalog';

let objects = [], byId, moon, sun;
self.onmessage = async ({ data }) => {
  const started = performance.now();
  try {
    if (data.type === 'init') {
      const compiled = compileCatalog(data.records, { launchTimes: new Map(data.launchTimes ?? []) }); objects = compiled.objects;
      byId = new Map(objects.map(o => [o.id, o]));
      moon = ephemeris(data.ephemerides.bodies.moon); sun = ephemeris(data.ephemerides.bodies.sun);
      self.postMessage({ type: 'ready', rejected: compiled.rejected, objects: objects.map(({ id, name, group, epoch, period, designator, launch }) => ({ id, name, group, epoch, period, designator, launch })) });
    } else if (data.type === 'batch') {
      const a = catalogFrame(objects, data.time), b = catalogFrame(objects, data.time + data.span);
      self.postMessage({ type: 'batch', request: data.request, a, b, ms: performance.now() - started }, [a.states.buffer, a.valid.buffer, b.states.buffer, b.valid.buffer]);
    } else if (data.type === 'paths') {
      const paths = data.ids.map(id => {
        const object = byId.get(id), samples = [];
        if (!object) throw new Error('Unknown satellite');
        const window = pathWindow({ time:data.time, horizon:data.horizon, period:object.period,
          eccentricity:Number(object.record.ECCENTRICITY), start:moon.start, end:moon.end });
        // Keep failed propagations as gaps; never connect across a decay/failure.
        for (let i = 0; i <= window.count; i++) {
          const time = window.start + i * (window.end-window.start) / Math.max(1,window.count);
          samples.push([time, satelliteState(object, time)]);
        }
        return { id, samples, limited:window.limited, refreshAfter:Math.max(1000,(window.end-window.start)*.1) };
      });
      self.postMessage({ type: 'paths', request: data.request, time: data.time, horizon: data.horizon, paths });
    } else if (data.type === 'ascent') {
      // Full deployment plan: release orbit, modeled vehicle, per-object alignment / raising / handover.
      const { designator, stageIds = [], launch, events, coastSeconds } = data, stages = new Set(stageIds);
      const group = objects.filter(o => o.designator === designator).map(object => ({ object, type: stages.has(object.id) ? 'R/B' : 'PAY' }));
      const plan = planLaunch({ launch, group, propagate: rawSatelliteState, events, coastSeconds });
      const deployments = Object.fromEntries([...plan.plans].map(([id, p]) => [id, { time: p.deployTime, mode: p.mode, residualKm: p.residualKm ?? 0, raiseStart: p.raiseStart, raiseEnd: p.raiseEnd,
        followUntil: p.followUntil, performer: p.raise?.performer ?? null, profile: p.raise?.profile ?? null, note: p.note }]));
      const research = plan.research ? { id: plan.research.id, note: plan.research.note, sources: plan.research.sources } : null;
      self.postMessage({ type: 'ascent', request: data.request, designator, model: plan.model, deployments, release: plan.release, research });
    } else if (data.type === 'cycler') {
      // Correct an Orbit Lab cycler into the dated Earth-Moon-Sun model (multiple shooting).
      const preset = getEarthMoonPreset(data.presetId);
      const guess = cyclerGuess({ seed: preset.state, mu: EARTH_MOON_SYSTEM.mu, moon, t0: data.t0, durationSeconds: data.durationSeconds });
      let last = 0;
      const result = correctCycler({ guess, moon, sun, onIteration: it => { const now = performance.now(); if (now - last > 150) { last = now; self.postMessage({ type: 'cycler-progress', ...it }); } } });
      self.postMessage({ type: 'cycler', presetId: data.presetId, samples: result.samples, reference: guess.reference, burns: result.burns, totalDeltaVms: result.totalDeltaVms,
        ballistic: result.ballistic, strategy: result.strategy, attempts: result.continuation, stats: result.stats, ms: performance.now() - started });
    } else if (data.type === 'custom') {
      const orbit = numericalOrbit({ ...data.settings, moon, sun });
      self.postMessage({ type: 'custom', orbit, ms: performance.now() - started });
    }
  } catch (error) { self.postMessage({ type: 'error', request: data.request, operation: data.type, message: error.message }); }
};

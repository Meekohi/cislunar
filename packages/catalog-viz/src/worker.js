import { compileCatalog, catalogFrame, satelliteState, rawSatelliteState, ephemeris, numericalOrbit, pathWindow, ascentModel, alignToVehicle, ASCENT } from '@cislunar/catalog';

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
      const { designator, net, lat, lon, seconds, coastSeconds = ASCENT.coastSeconds, stageIds = [], deployTime = null } = data;
      // Plane/orbit sampled near insertion (the model refines the insertion time itself).
      const sampleAt = net + (seconds ?? ASCENT.seconds) * 1000, group = objects.filter(o => o.designator === designator);
      const stateAt = o => rawSatelliteState(o, sampleAt), stages = new Set(stageIds);
      const model = ascentModel({ lat, lon, net, groupStates: group.filter(o => !stages.has(o.id)).map(stateAt), insertionStates: group.filter(o => stages.has(o.id)).map(stateAt), seconds, coastSeconds });
      // Align each object to the modeled vehicle at its deployment (stages: insertion; payloads: the
      // real deployment time, else where the vehicle reaches their orbit) and show it from then on.
      const vehicle = ephemeris(model), aIns = (model.perigeeKm + model.apogeeKm) / 2 + 6378.137, deployments = {};
      for (const o of group) {
        o.display = alignToVehicle(o, vehicle, stages.has(o.id) ? model.insertionTime : deployTime, { insertionSemiMajorAxisKm: aIns, insertionTime: model.insertionTime, propagate: rawSatelliteState }) ?? undefined;
        if (o.display) { o.launch = o.display.deployTime; deployments[o.id] = { time: o.display.deployTime, mode: o.display.mode, residualKm: o.display.residualKm ?? 0, raiseStart: o.display.raiseStart, raiseEnd: o.display.raiseEnd }; }
      }
      self.postMessage({ type: 'ascent', request: data.request, designator, model, deployments });
    } else if (data.type === 'custom') {
      const orbit = numericalOrbit({ ...data.settings, moon, sun });
      self.postMessage({ type: 'custom', orbit, ms: performance.now() - started });
    }
  } catch (error) { self.postMessage({ type: 'error', request: data.request, operation: data.type, message: error.message }); }
};

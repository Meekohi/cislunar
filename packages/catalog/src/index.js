import { json2satrec, sgp4 } from 'satellite.js';
import { MakeTime, e_tilt, Rotation_EQD_EQJ } from 'astronomy-engine';
import { createPointMassModel, GM, propagate } from '@cislunar/dynamics';
export { unwrapSSC, parseSSCLocations, positionEphemeris, coveredState, pathWindow } from './missions.js';
export { planLaunch } from './plan.js';
export { synodicFrame, cr3bpToEphemeris, ephemerisToCr3bp, synodicClock, datedModel, circularMoon, blendedMoon, cyclerGuess, targetSegments, correctCycler } from './cycler.js';
export { DEPLOYMENT_RESEARCH, GTO_RAISE, researchFor, orbitOf, releaseOrbit, inSync, raiseSchedule } from './deployment.js';
export { designatorPrefix, normalizeLaunch, parseLaunchList, mergeLaunches, launchTimes, supplementalForLaunches, padPosition, ascentModel, ascentProfile, ASCENT, durationSeconds, launchEvents, alignToVehicle, alignedState, orbitRaisingModel } from './launches.js';
import { designatorPrefix, alignedState } from './launches.js';

export const DAY = 86_400_000;
export const EARTH_RADIUS = 6378.1363;
export const DISPLAY_SCALE = 384400;
export function epochMs(epoch) {
  if (typeof epoch !== 'string') throw new TypeError('Epoch must be a UTC string');
  const time = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(epoch) ? epoch : `${epoch}Z`);
  if (!Number.isFinite(time)) throw new RangeError('Invalid epoch');
  // GP epochs have microseconds; Date.parse truncates to milliseconds. Preserve
  // the remainder for SGP4's elapsed time (a millisecond is metres in LEO).
  const fraction = epoch.match(/\.(\d+)/)?.[1] ?? '';
  return time + (fraction.length > 3 ? Number(`0.${fraction.slice(3)}`) : 0);
}
export function classify(record) {
  const period = 1440 / Number(record.MEAN_MOTION);
  const a = Math.cbrt(398600.8 * (period * 60 / (2 * Math.PI)) ** 2);
  const e = Number(record.ECCENTRICITY);
  if (a * (1 + e) - EARTH_RADIUS < 2000) return 'LEO';
  if (Math.abs(period - 1436.068) < 90 && e < .1) return 'GEO';
  if (a * (1 - e) - EARTH_RADIUS >= 2000 && a * (1 + e) < 42164) return 'MEO';
  return 'HEO';
}
// launchTimes: optional Map of designator prefix -> UTC ms. Objects from those
// launches return no state before liftoff instead of back-propagated elements.
export function compileCatalog(records, { launchTimes = new Map() } = {}) {
  const objects = [], rejected = [], seen = new Set();
  for (const record of records) {
    try {
      const id = String(record.NORAD_CAT_ID);
      if (!/^\d+$/.test(id) || seen.has(id)) throw new Error('Invalid or duplicate ID');
      for (const field of ['MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT']) {
        if (record[field] === null || record[field] === undefined || !Number.isFinite(Number(record[field]))) throw new Error(`Invalid ${field}`);
      }
      if (!(Number(record.MEAN_MOTION) > 0) || Number(record.ECCENTRICITY) < 0 || Number(record.ECCENTRICITY) >= 1) throw new Error('Invalid orbit');
      for (const [key, expected] of Object.entries({ CENTER_NAME: 'EARTH', REF_FRAME: 'TEME', TIME_SYSTEM: 'UTC', MEAN_ELEMENT_THEORY: 'SGP4' })) {
        if (record[key] && record[key] !== expected) throw new Error(`Unsupported ${key}`);
      }
      const epoch = epochMs(record.EPOCH), satrec = json2satrec(record);
      if (satrec.error) throw new Error(`SGP4 initialization error ${satrec.error}`);
      const designator = designatorPrefix(record.OBJECT_ID), launch = launchTimes.get(designator) ?? null;
      objects.push({ id, name: record.OBJECT_NAME || id, group: classify(record), epoch, period: DAY / Number(record.MEAN_MOTION), designator, launch, satrec, record });
      seen.add(id);
    } catch (error) { rejected.push({ id: record?.NORAD_CAT_ID, reason: error.message }); }
  }
  return { objects, rejected };
}

// TEME -> true equator/equinox of date -> J2000 equatorial axes.
// Equation of equinoxes from the same precession/nutation model as the rotation.
// This is a visualization-grade J2000/ICRF alignment, not an EOP-aware GCRS transform.
export function temeMatrix(time) {
  const t = MakeTime(new Date(time)), r = Rotation_EQD_EQJ(t).rot;
  const angle = e_tilt(t).ee * 15 * Math.PI / (180 * 3600), c = Math.cos(angle), s = Math.sin(angle);
  return [r[0][0]*c+r[1][0]*s, -r[0][0]*s+r[1][0]*c, r[2][0],
    r[0][1]*c+r[1][1]*s, -r[0][1]*s+r[1][1]*c, r[2][1],
    r[0][2]*c+r[1][2]*s, -r[0][2]*s+r[1][2]*c, r[2][2]];
}
export function multiply(m, v) {
  return [m[0]*v[0]+m[1]*v[1]+m[2]*v[2], m[3]*v[0]+m[4]*v[1]+m[5]*v[2], m[6]*v[0]+m[7]*v[1]+m[8]*v[2]];
}
export function frameAt(time) {
  const matrix = temeMatrix(time), before = temeMatrix(time - 1000), after = temeMatrix(time + 1000);
  return { matrix, rate: matrix.map((_, i) => (after[i] - before[i]) / 2) };
}
export function satelliteState(object, time, frame = frameAt(time)) {
  if (object.launch !== null && object.launch !== undefined && time < object.launch) return null;
  // Launch-group objects aligned to a modeled vehicle (see alignToVehicle).
  if (object.display) return alignedState(object.display, object, time, (o, t) => rawSatelliteState(o, t, t === time ? frame : frameAt(t)));
  return rawSatelliteState(object, time, frame);
}
// SGP4 state without launch hiding or display alignment.
export function rawSatelliteState(object, time, frame = frameAt(time)) {
  const result = sgp4(object.satrec, (time - object.epoch) / 60000);
  if (!result?.position || !result?.velocity || object.satrec.error) return null;
  const p = [result.position.x, result.position.y, result.position.z];
  const v = [result.velocity.x, result.velocity.y, result.velocity.z];
  const position = multiply(frame.matrix, p), velocity = multiply(frame.matrix, v), rate = multiply(frame.rate, p);
  const state = [...position, ...velocity.map((x, i) => x + rate[i])];
  return state.every(Number.isFinite) ? state : null;
}
export function catalogFrame(objects, time) {
  const states = new Float64Array(objects.length * 6), valid = new Uint8Array(objects.length), frame = frameAt(time);
  let failures = 0, stale = 0, prelaunch = 0;
  for (let i = 0; i < objects.length; i++) {
    if (objects[i].launch !== null && objects[i].launch !== undefined && time < objects[i].launch) { prelaunch++; continue; }
    const state = satelliteState(objects[i], time, frame);
    if (state) { states.set(state, i * 6); valid[i] = 1; } else failures++;
    if (Math.abs(time - objects[i].epoch) > 7 * DAY) stale++;
  }
  return { time, states, valid, failures, stale, prelaunch };
}

// Cubic Hermite, positions in km, velocities in km/s, elapsed/duration in seconds.
export function hermite(a, b, elapsed, duration, offset = 0, out = new Float64Array(6)) {
  const u = elapsed / duration, u2 = u*u, u3 = u2*u;
  for (let k = 0; k < 3; k++) {
    out[k] = (2*u3-3*u2+1)*a[offset+k] + (u3-2*u2+u)*duration*a[offset+k+3] + (-2*u3+3*u2)*b[offset+k] + (u3-u2)*duration*b[offset+k+3];
    out[k+3] = (6*u2-6*u)/duration*a[offset+k] + (3*u2-4*u+1)*a[offset+k+3] + (-6*u2+6*u)/duration*b[offset+k] + (3*u2-2*u)*b[offset+k+3];
  }
  return out;
}
export function ephemeris(series) {
  const rows = series.samples;
  if (!Array.isArray(rows) || rows.length < 2 || rows.some((r, i) => r.length !== 7 || !r.every(Number.isFinite) || (i && r[0] <= rows[i-1][0]))) throw new Error('Invalid ephemeris samples');
  const start = rows[0][0], end = rows.at(-1)[0];
  return { start, end, source: series, stateAt(time) {
    if (!Number.isFinite(time) || time < start || time > end) throw new RangeError('Outside ephemeris coverage');
    let low = 0, high = rows.length - 1;
    while (high - low > 1) { const mid = (low+high) >> 1; if (rows[mid][0] <= time) low = mid; else high = mid; }
    return hermite(rows[low], rows[high], (time-rows[low][0])/1000, (rows[high][0]-rows[low][0])/1000, 1);
  } };
}
export function moonBasis(state) {
  const normalize = v => { const length = Math.hypot(...v); return v.map(x => x/length); };
  const x = normalize(Array.from(state.slice(0,3)));
  const z = normalize([state[1]*state[5]-state[2]*state[4], state[2]*state[3]-state[0]*state[5], state[0]*state[4]-state[1]*state[3]]);
  const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
  return [...x, ...y, ...z];
}
export function numericalOrbit({ epoch, altitudeKm, inclinationDeg, durationSeconds, moon, sun }) {
  if (!(altitudeKm >= 150 && altitudeKm <= 100000) || !(inclinationDeg >= 0 && inclinationDeg <= 180) || !(durationSeconds > 0 && durationSeconds <= 86400)) throw new RangeError('Invalid test-spacecraft settings');
  const model = createPointMassModel({ id: 'dated-earth-moon-sun', frame: 'Earth-centered J2000-like / ICRF alignment', timeScale: 'elapsed seconds from UTC epoch', originBodyId: 'earth', bodies: [
    { id: 'earth', gm: GM.earth, radiusKm: EARTH_RADIUS, stateAt: () => [0,0,0,0,0,0] },
    { id: 'moon', gm: GM.moon, radiusKm: 1737.4, stateAt: t => moon.stateAt(epoch + t*1000) },
    { id: 'sun', gm: GM.sun, radiusKm: 695700, stateAt: t => sun.stateAt(epoch + t*1000) },
  ] });
  const radius = EARTH_RADIUS + altitudeKm, v = Math.sqrt(GM.earth / radius), inclination = inclinationDeg * Math.PI / 180;
  const initialState = [radius,0,0,0,v*Math.cos(inclination),v*Math.sin(inclination)];
  const result = propagate(model, { initialState, t1: durationSeconds, rtol: 1e-10, atol: 1e-9, maxStep: 60 });
  const samples = [];
  for (let t = 0; t < result.finalTime; t += 20) samples.push([epoch + t*1000, ...result.stateAt(t)]);
  samples.push([epoch + result.finalTime*1000, ...result.finalState]);
  return { samples, initialState, epoch, altitudeKm, inclinationDeg, status: result.status, stats: result.stats };
}

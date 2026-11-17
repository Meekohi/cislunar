import { MakeTime, Observer, ObserverVector } from 'astronomy-engine';

const AU_KM = 149597870.7;
const STATUS_FLOWN = new Set(['Success', 'Failure', 'Partial Failure', 'In Flight']);

// "2026-256A" -> "2026-256". Returns null for missing or non-COSPAR identifiers.
export function designatorPrefix(objectId) {
  return typeof objectId === 'string' ? objectId.match(/^(\d{4}-\d{3})/)?.[1] ?? null : null;
}

// Launch Library 2 (2.3.0, normal or detailed mode) record -> compact, validated launch.
export function normalizeLaunch(record) {
  const net = Date.parse(record?.net);
  if (!record?.id || !Number.isFinite(net)) throw new Error('Missing launch id or NET');
  const lat = Number(record.pad?.latitude), lon = Number(record.pad?.longitude);
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Error('Invalid pad coordinates');
  const designator = record.launch_designator ?? null;
  if (designator !== null && !/^\d{4}-\d{3}$/.test(designator)) throw new Error('Invalid launch designator');
  const time = value => (Number.isFinite(Date.parse(value)) ? Date.parse(value) : null);
  const status = record.status?.abbrev ?? 'Unknown';
  return {
    id: record.id,
    name: record.name ?? record.id,
    net,
    netPrecision: record.net_precision?.name ?? null,
    windowStart: time(record.window_start),
    windowEnd: time(record.window_end),
    status,
    statusName: record.status?.name ?? status,
    flown: STATUS_FLOWN.has(status),
    failReason: record.failreason || null,
    designator,
    provider: record.launch_service_provider?.name ?? null,
    rocket: record.rocket?.configuration?.full_name ?? record.rocket?.configuration?.name ?? null,
    mission: record.mission ? { name: record.mission.name ?? null, type: record.mission.type ?? null, orbit: record.mission.orbit?.abbrev ?? null } : null,
    pad: { name: record.pad?.name ?? null, location: record.pad?.location?.name ?? null, lat, lon },
    lastUpdated: record.last_updated ?? null,
  };
}

// A paginated LL2 response body -> { launches, rejected }. Throws if it is not an LL2 list.
export function parseLaunchList(response) {
  if (!response || !Array.isArray(response.results)) throw new Error('Not a Launch Library 2 list response');
  const launches = [], rejected = [];
  for (const record of response.results) {
    try { launches.push(normalizeLaunch(record)); } catch (error) { rejected.push({ id: record?.id, reason: error.message }); }
  }
  return { launches, rejected };
}

// Replace launches by id (newer data wins) and keep chronological order.
export function mergeLaunches(existing, updates) {
  const byId = new Map(existing.map(launch => [launch.id, launch]));
  for (const launch of updates) byId.set(launch.id, launch);
  return [...byId.values()].sort((a, b) => a.net - b.net);
}

// Designator prefix -> launch time, for flown launches with an assigned designator.
export function launchTimes(launches) {
  const times = new Map();
  for (const launch of launches) if (launch.flown && launch.designator) times.set(launch.designator, launch.net);
  return times;
}

// Choose supplemental (operator-supplied) records only for launches that have no
// official GP records yet, so one physical object is never represented twice.
export function supplementalForLaunches(prefixes, officialRecords, supplementalRecords) {
  const official = new Set(officialRecords.map(r => designatorPrefix(r.OBJECT_ID)));
  const wanted = new Set([...prefixes].filter(prefix => !official.has(prefix)));
  return supplementalRecords.filter(r => wanted.has(designatorPrefix(r.OBJECT_ID)));
}

// Geodetic pad (WGS-84, sea level) -> Earth-centered J2000 (EQJ) position in km.
// Astronomy Engine applies Earth rotation, precession and nutation; no polar motion.
export function padPosition(lat, lon, time) {
  const v = ObserverVector(MakeTime(new Date(time)), new Observer(lat, lon, 0), false);
  return [v.x * AU_KM, v.y * AU_KM, v.z * AU_KM];
}

// Modeled ascent: an illustration, not a reconstruction. The orbital plane and
// insertion radius come from the launch group's elements (back-propagated to
// insertion); the timing, downrange distance and altitude profile are assumed.
// Returns Hermite rows [utcMs,x,y,z,vx,vy,vz] (km, km/s, J2000 axes).
export const ASCENT = { seconds: 540, downrangeKm: 2000, coastSeconds: 2700, stepSeconds: 10 };
export function ascentModel({ lat, lon, net, groupStates, ...options }) {
  const { seconds, downrangeKm, coastSeconds, stepSeconds } = { ...ASCENT, ...options };
  const states = groupStates.filter(Boolean);
  if (!states.length) throw new Error('No group states to define an orbital plane');
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = a => { const m = Math.hypot(...a); return a.map(x => x / m); };
  const tIns = net + seconds * 1000;
  const h = unit(states.reduce((sum, s) => sum.map((x, i) => x + unit(cross(s, s.slice(3)))[i]), [0, 0, 0]));
  const radius = states.reduce((sum, s) => sum + Math.hypot(s[0], s[1], s[2]), 0) / states.length;
  const padAtInsertion = padPosition(lat, lon, tIns), crossPlaneKm = dot(padAtInsertion, h);
  const u = unit(padAtInsertion.map((x, i) => x - crossPlaneKm * h[i])), w = cross(h, u), theta = downrangeKm / 6378.137;
  const insertion = u.map((x, i) => Math.cos(theta) * x + Math.sin(theta) * w[i]), along = cross(h, insertion);
  const slerp = (a, b, f) => {
    const omega = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
    if (omega < 1e-9) return a;
    return a.map((x, i) => (Math.sin((1 - f) * omega) * x + Math.sin(f * omega) * b[i]) / Math.sin(omega));
  };
  const position = time => {
    const dt = (time - net) / 1000;
    if (dt <= seconds) {
      // Vertical departure, horizontal arrival: altitude ~ 1-(1-s)^2, downrange ~ s^2.
      const s = Math.max(0, dt / seconds), pad = padPosition(lat, lon, time), r0 = Math.hypot(...pad);
      const r = r0 + (radius - r0) * (1 - (1 - s) ** 2);
      return slerp(unit(pad), insertion, s * s).map(x => x * r);
    }
    const angle = Math.sqrt(398600.4418 / radius ** 3) * (dt - seconds);
    return insertion.map((x, i) => radius * (Math.cos(angle) * x + Math.sin(angle) * along[i]));
  };
  const samples = [], end = net + (seconds + coastSeconds) * 1000;
  for (let time = net; time <= end; time += stepSeconds * 1000) {
    const a = position(time - 500), b = position(time + 500);
    samples.push([time, ...position(time), ...b.map((x, i) => (x - a[i]) / 1)]);
  }
  return { samples, insertionTime: tIns, altitudeKm: radius - 6378.137, crossPlaneKm, assumptions: { seconds, downrangeKm, coastSeconds } };
}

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

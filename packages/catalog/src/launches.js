import { MakeTime, Observer, ObserverVector } from 'astronomy-engine';

const AU_KM = 149597870.7;
const STATUS_FLOWN = new Set(['Success', 'Failure', 'Partial Failure', 'In Flight']);

// "2026-256A" -> "2026-256". Returns null for missing or non-COSPAR identifiers.
export function designatorPrefix(objectId) {
  return typeof objectId === 'string' ? objectId.match(/^(\d{4}-\d{3})/)?.[1] ?? null : null;
}

// ISO 8601 duration as used by LL2 timelines ("PT8M9S", "P0D", "-PT50M", "P1DT2H") -> seconds.
export function durationSeconds(text) {
  const m = typeof text === 'string' && text.match(/^(-)?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!m || text.endsWith('T')) return null;
  const value = (+(m[2] ?? 0)) * 86400 + (+(m[3] ?? 0)) * 3600 + (+(m[4] ?? 0)) * 60 + (+(m[5] ?? 0));
  return m[1] ? -value : value;
}

// Launch Library 2 (2.3.0, normal or detailed mode) record -> compact, validated launch.
// timeline is null unless the record carries one (detailed mode): post-liftoff events only.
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
    timeline: Array.isArray(record.timeline) ? record.timeline
      .map(e => ({ t: durationSeconds(e?.relative_time), event: e?.type?.abbrev ?? null }))
      .filter(e => e.event && e.t !== null && e.t >= 0).sort((a, b) => a.t - b.t) : null,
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
  // A normal-mode update carries no timeline; keep the one from a detailed refresh.
  for (const launch of updates) byId.set(launch.id, launch.timeline === null && byId.get(launch.id)?.timeline ? { ...launch, timeline: byId.get(launch.id).timeline } : launch);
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

// Real event times from an LL2 timeline (seconds after liftoff), or nulls.
const INSERTION_EVENTS = ['SECO-1', 'SECO'];
const DEPLOY_EVENTS = ['Starlink Deployment', 'Payload Deployment Sequence Start', 'Payload Deployment', 'Payload Separation', 'Spacecraft Separation', 'Dragon Separation'];
export function launchEvents(launch) {
  const find = names => launch?.timeline?.find(e => names.includes(e.event))?.t ?? null;
  const insertion = find(INSERTION_EVENTS), deployStart = find(DEPLOY_EVENTS);
  return { insertion, deployStart, deployEnd: find(['Payload Deployment Sequence End']) ?? deployStart };
}

// Modeled ascent: an illustration, not a reconstruction. The orbital plane and
// insertion radius come from the launch group's elements (back-propagated to
// insertion). The climb shape is calibrated to 27 Falcon 9/Heavy ascents
// (2016-2019 webcast telemetry, github.com/shahar603/Telemetry-Data): with
// s = t / t_insertion, altitude fraction = smoothstep(s / 0.70) (rms 0.023),
// downrange fraction = s^2.31 (rms 0.009), downrange at insertion = 2.85 km per
// second of ascent (median; range 1.86-3.16). Insertion time defaults to the
// telemetry median (535 s) unless a real SECO time is supplied.
// Returns Hermite rows [utcMs,x,y,z,vx,vy,vz] (km, km/s, J2000 axes).
export const ASCENT = { seconds: 535, downrangeKmPerSecond: 2.85, altitudeKnee: .70, downrangeExponent: 2.31, coastSeconds: 2700, stepSeconds: 10,
  calibration: '27 Falcon 9/Heavy webcast-telemetry ascents, 2016-2019 (shahar603/Telemetry-Data)' };
// Normalized climb profile at s = t / t_insertion: fractions of insertion altitude and downrange.
export function ascentProfile(s, { altitudeKnee = ASCENT.altitudeKnee, downrangeExponent = ASCENT.downrangeExponent } = {}) {
  const c = Math.min(1, Math.max(0, s)), x = Math.min(1, c / altitudeKnee);
  return { altitude: x * x * (3 - 2 * x), downrange: c ** downrangeExponent };
}
export function ascentModel({ lat, lon, net, groupStates, ...options }) {
  const { seconds, downrangeKmPerSecond, altitudeKnee, downrangeExponent, coastSeconds, stepSeconds } = { ...ASCENT, ...options };
  const downrangeKm = downrangeKmPerSecond * seconds;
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
      const s = Math.max(0, dt / seconds), pad = padPosition(lat, lon, time), r0 = Math.hypot(...pad);
      const profile = ascentProfile(s, { altitudeKnee, downrangeExponent }), r = r0 + (radius - r0) * profile.altitude;
      return slerp(unit(pad), insertion, profile.downrange).map(v => v * r);
    }
    const angle = Math.sqrt(398600.4418 / radius ** 3) * (dt - seconds);
    return insertion.map((x, i) => radius * (Math.cos(angle) * x + Math.sin(angle) * along[i]));
  };
  const samples = [], end = net + (seconds + coastSeconds) * 1000;
  for (let time = net; time <= end; time += stepSeconds * 1000) {
    const a = position(time - 500), b = position(time + 500);
    samples.push([time, ...position(time), ...b.map((x, i) => (x - a[i]) / 1)]);
  }
  return { samples, insertionTime: tIns, altitudeKm: radius - 6378.137, crossPlaneKm, assumptions: { seconds, downrangeKm, coastSeconds, calibration: ASCENT.calibration } };
}

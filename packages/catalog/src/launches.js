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
// insertionStates: optional states of the launch's rocket bodies (R/B) at insertion. An
// upper stage stays in the orbit it was injected into, so when present its elements give the
// real insertion orbit (plane, perigee, apogee, perigee direction), e.g. a GTO.
// orbitOverride: { perigeeKm, apogeeKm } release orbit chosen by releaseOrbit() (plane still from the
// states). A high circular target (> 2,000 km) is reached via a 200 km parking orbit, a transfer
// coast and a circularisation burn at apogee (e.g. Fregat to GLONASS altitude).
export function ascentModel({ lat, lon, net, groupStates, insertionStates = [], orbitOverride = null, ...options }) {
  const defined = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const { downrangeKmPerSecond, altitudeKnee, downrangeExponent, coastSeconds, stepSeconds } = { ...ASCENT, ...defined };
  const mu = 398600.4418, R = 6378.137;
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = a => { const m = Math.hypot(...a); return a.map(x => x / m); };
  const payloads = groupStates.filter(Boolean), sma = st => 1 / (2 / Math.hypot(st[0], st[1], st[2]) - dot(st.slice(3), st.slice(3)) / mu);
  let stages = insertionStates.filter(Boolean);
  // Several stages (e.g. Electron second stage + kick stage): the insertion orbit is the one with
  // the lowest perigee, i.e. the stage that reached orbit; later stages raised or lowered theirs.
  if (stages.length > 1) {
    const perigee = st => { const hv = cross(st, st.slice(3)), a = sma(st), e = Math.sqrt(Math.max(0, 1 - dot(hv, hv) / (mu * a))); return a * (1 - e); };
    stages = [stages.reduce((best, st) => perigee(st) < perigee(best) ? st : best)];
  }
  const states = stages.length ? stages : payloads;
  if (!states.length) throw new Error('No group states to define an orbital plane');
  const source = stages.length ? 'rocket body' : 'payloads';
  // Mean orbit of the chosen states: plane, semi-major axis, eccentricity vector.
  const mean = k => states.reduce((sum, s) => sum + k(s), 0) / states.length;
  let h = unit(states.reduce((sum, s) => sum.map((x, i) => x + unit(cross(s, s.slice(3)))[i]), [0, 0, 0]));
  const a = mean(s => 1 / (2 / Math.hypot(s[0], s[1], s[2]) - dot(s.slice(3), s.slice(3)) / mu));
  const evec = [0, 1, 2].map(i => mean(s => { const r = Math.hypot(s[0], s[1], s[2]), v = s.slice(3), hv = cross(s, v); return cross(v, hv)[i] / mu - s[i] / r; }));
  let e = Math.hypot(...evec), rp = a * (1 - e), ra = a * (1 + e), transferAssumed = false;
  const padNow = padPosition(lat, lon, net);
  if (!stages.length && rp - R > 2000) {
    // Payloads already raised themselves (e.g. now in GEO) and no stage is catalogued: assume a
    // transfer orbit from a 200 km perigee to their current radius, launched due east if the pad
    // is far from their present plane.
    transferAssumed = true; rp = R + 200; ra = a * (1 + e); e = (ra - rp) / (ra + rp);
    if (Math.abs(dot(padNow, h)) > 1000) h = unit(cross(unit(padNow), unit(cross([0, 0, 1], padNow))));
  }
  if (orbitOverride) {
    rp = R + orbitOverride.perigeeKm; ra = R + Math.max(orbitOverride.perigeeKm, orbitOverride.apogeeKm); e = (ra - rp) / (ra + rp); transferAssumed = false;
    for (let i = 0; i < 3; i++) evec[i] = 0;
  }
  const highCircular = !!orbitOverride && e < .01 && rp - R > 2000, targetRadius = (rp + ra) / 2, parking = R + 200;
  const elliptical = !highCircular && e > .01;
  // Insertion point: the real perigee direction when it lies 5-90 deg downrange of the pad,
  // otherwise the telemetry downrange rate times the insertion time.
  const pu = unit(padNow.map((x, i) => x - dot(padNow, h) * h[i])), pw = cross(h, pu);
  const perigeeAngle = elliptical && !transferAssumed ? Math.atan2(dot(evec, pw), dot(evec, pu)) : NaN;
  const usePerigee = perigeeAngle > 5 * Math.PI / 180 && perigeeAngle < Math.PI / 2;
  const seconds = options.seconds ?? (usePerigee ? perigeeAngle * R / downrangeKmPerSecond : ASCENT.seconds);
  const tIns = net + seconds * 1000, padAtInsertion = padPosition(lat, lon, tIns), crossPlaneKm = dot(padAtInsertion, h);
  const u = unit(padAtInsertion.map((x, i) => x - crossPlaneKm * h[i])), w = cross(h, u);
  const theta = usePerigee ? perigeeAngle : downrangeKmPerSecond * seconds / R;
  // With a real perigee, insert exactly at its direction (in the plane), so the modeled ellipse
  // has the same orientation as the rocket body's; otherwise measure downrange from the pad.
  const insertionDir = usePerigee ? unit(evec.map((x, i) => x - dot(evec, h) * h[i])) : u.map((x, i) => Math.cos(theta) * x + Math.sin(theta) * w[i]);
  const insertionRadius = highCircular ? parking : elliptical ? rp : orbitOverride ? targetRadius : a;
  const speed = highCircular ? Math.sqrt(mu * (2 / parking - 2 / (parking + targetRadius))) : Math.sqrt(mu * (2 / insertionRadius - 1 / (elliptical ? (rp + ra) / 2 : orbitOverride ? targetRadius : a)));
  const insertionState = [...insertionDir.map(x => x * insertionRadius), ...cross(h, insertionDir).map(x => x * speed)];
  const slerp = (p, q, f) => {
    const omega = Math.acos(Math.min(1, Math.max(-1, dot(p, q))));
    if (omega < 1e-9) return p;
    return p.map((x, i) => (Math.sin((1 - f) * omega) * x + Math.sin(f * omega) * q[i]) / Math.sin(omega));
  };
  const ascentPosition = time => {
    const s = Math.max(0, (time - net) / 1000 / seconds), pad = padPosition(lat, lon, time), r0 = Math.hypot(...pad);
    const profile = ascentProfile(s, { altitudeKnee, downrangeExponent }), r = r0 + (insertionRadius - r0) * profile.altitude;
    return slerp(unit(pad), insertionDir, profile.downrange).map(v => v * r);
  };
  // Coast: two-body RK4 from the insertion state; elliptical orbits are shown at least to apogee.
  const period = 2 * Math.PI * Math.sqrt(((elliptical ? (rp + ra) / 2 : orbitOverride ? targetRadius : a)) ** 3 / mu);
  const transferHalf = highCircular ? Math.PI * Math.sqrt(((parking + targetRadius) / 2) ** 3 / mu) : 0;
  const coast = Math.min(12 * 3600, Math.max(coastSeconds, elliptical ? period / 2 : 0, highCircular ? transferHalf + 3600 : 0));
  const accel = r => { const k = -mu / Math.hypot(r[0], r[1], r[2]) ** 3; return r.map(x => x * k); };
  const deriv = y => [...y.slice(3), ...accel(y)];
  const step = (y, dt) => {
    const add = (p, q, f) => p.map((x, i) => x + q[i] * f);
    const k1 = deriv(y), k2 = deriv(add(y, k1, dt / 2)), k3 = deriv(add(y, k2, dt / 2)), k4 = deriv(add(y, k3, dt));
    return y.map((x, i) => x + dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  };
  const samples = [];
  for (let time = net; time < tIns; time += stepSeconds * 1000) {
    const p0 = ascentPosition(time - 500), p1 = ascentPosition(time + 500);
    samples.push([time, ...ascentPosition(time), ...p1.map((x, i) => x - p0[i])]);
  }
  let y = insertionState, circularised = !highCircular;
  for (let elapsed = 0; elapsed <= coast; elapsed += stepSeconds) {
    if (!circularised && elapsed >= transferHalf) {
      // Circularisation burn at transfer apogee: keep direction, set circular speed.
      const r = Math.hypot(y[0], y[1], y[2]), v = Math.hypot(y[3], y[4], y[5]), k = Math.sqrt(mu / r) / v;
      y = [y[0], y[1], y[2], y[3] * k, y[4] * k, y[5] * k]; circularised = true;
    }
    samples.push([tIns + elapsed * 1000, ...y]);
    for (let k = 0; k < 4; k++) y = step(y, stepSeconds / 4);
  }
  return { samples, insertionTime: tIns, altitudeKm: (highCircular ? targetRadius : insertionRadius) - R, perigeeKm: rp - R, apogeeKm: ra - R, eccentricity: e, crossPlaneKm,
    highCircular, circularisationTime: highCircular ? tIns + transferHalf * 1000 : null,
    orbitSource: source, transferAssumed, insertionAtPerigee: usePerigee,
    assumptions: { seconds, downrangeKm: theta * R, coastSeconds: coast, calibration: ASCENT.calibration } };
}

// Modeled orbit raising (illustrative): a payload that later raised its own orbit (e.g. GTO -> GEO)
// coasts on its separation orbit until its first apogee, then its orbit is morphed smoothly into
// its tracked final orbit by raiseEnd. Angular momentum and eccentricity vectors are interpolated
// (smoothstep in time); the position angle is integrated with theta' = h / r^2, so motion stays
// continuous and Keplerian-looking. Real manoeuvre times are not public; raiseEnd is assumed.
// raiseStart: UTC ms or 'first-apogee'; raiseEnd: UTC ms (else raiseDays after start, capped by latestEnd);
// profile: 'smooth' (smoothstep, apogee-burn campaigns) or 'linear' (steady electric thrust).
export function orbitRaisingModel({ deployTime, deployState, finalState, raiseDays = 5, latestEnd = Infinity, raiseStart: startOption = 'first-apogee', raiseEnd: endOption, profile = 'smooth', stepSeconds = 30, sampleSeconds = 120 }) {
  const mu = 398600.4418, dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = a => { const m = Math.hypot(...a); return a.map(x => x / m); };
  const elements = st => { const r = st.slice(0, 3), v = st.slice(3), h = cross(r, v), rn = Math.hypot(...r); return { h, e: cross(v, h).map((x, i) => x / mu - r[i] / rn) }; };
  const e0 = elements(deployState), e1 = elements(finalState);
  const refSeed = Math.hypot(...e0.e) > 1e-3 ? unit(e0.e) : unit(deployState.slice(0, 3));
  const frame = w => {
    const h = e0.h.map((x, i) => (1 - w) * x + w * e1.h[i]), hn = Math.hypot(...h), hu = h.map(x => x / hn);
    const ev = e0.e.map((x, i) => (1 - w) * x + w * e1.e[i]), e = ev.map((x, i) => x - dot(ev, hu) * hu[i]);
    const ref = unit(refSeed.map((x, i) => x - dot(refSeed, hu) * hu[i])), side = cross(hu, ref);
    return { hn, hu, ref, side, ecc: Math.hypot(...e), omega: Math.atan2(dot(e, side), dot(e, ref)), p: hn * hn / mu };
  };
  // Time of the first apogee after separation (raising starts there).
  const f0 = frame(0), r0 = deployState.slice(0, 3), theta0 = Math.atan2(dot(r0, f0.side), dot(r0, f0.ref));
  const a0 = f0.p / (1 - f0.ecc ** 2), n0 = Math.sqrt(mu / a0 ** 3), nu0 = theta0 - f0.omega;
  const E0 = 2 * Math.atan2(Math.sqrt(1 - f0.ecc) * Math.sin(nu0 / 2), Math.sqrt(1 + f0.ecc) * Math.cos(nu0 / 2));
  const M0 = ((E0 - f0.ecc * Math.sin(E0)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const raiseStart = startOption === 'first-apogee' ? deployTime + ((M0 < Math.PI ? Math.PI : 3 * Math.PI) - M0) / n0 * 1000 : startOption;
  const raiseEnd = endOption !== undefined ? Math.max(raiseStart + 3600e3, endOption) : Math.max(raiseStart + 6 * 3600e3, Math.min(raiseStart + raiseDays * 86400e3, latestEnd));
  const weight = t => { const x = Math.min(1, Math.max(0, (t - raiseStart) / (raiseEnd - raiseStart))); return profile === 'linear' ? x : x * x * (3 - 2 * x); };
  const stateAt = (t, theta) => {
    const f = frame(weight(t)), nu = theta - f.omega, r = f.p / (1 + f.ecc * Math.cos(nu)), rate = f.hn / (r * r);
    const radial = f.ref.map((x, i) => Math.cos(theta) * x + Math.sin(theta) * f.side[i]), along = cross(f.hu, radial);
    const rdot = mu / f.hn * f.ecc * Math.sin(nu);
    return { rate, state: [...radial.map(x => x * r), ...radial.map((x, i) => x * rdot + along[i] * r * rate)] };
  };
  // Long campaigns (weeks of electric thrust) use coarser sampling to stay within a few thousand rows.
  sampleSeconds = Math.max(sampleSeconds, Math.ceil((raiseEnd - deployTime) / 1000 / 6000 / 60) * 60);
  if (raiseEnd - deployTime > 2 * 86400e3) stepSeconds = Math.max(stepSeconds, 120);
  const samples = []; let theta = theta0;
  for (let t = deployTime, next = deployTime; t <= raiseEnd + stepSeconds * 1000; t += stepSeconds * 1000) {
    if (t >= next) { samples.push([t, ...stateAt(t, theta).state]); next += sampleSeconds * 1000; }
    const dt = stepSeconds, k1 = stateAt(t, theta).rate, k2 = stateAt(t + dt * 500, theta + k1 * dt / 2).rate;
    const k3 = stateAt(t + dt * 500, theta + k2 * dt / 2).rate, k4 = stateAt(t + dt * 1000, theta + k3 * dt).rate;
    theta += dt / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
  }
  return { samples, raiseStart, raiseEnd };
}

// Display alignment for objects of the selected launch. Back-propagating elements from days
// later loses the along-track phase near launch (thousands of km), so at deployment the
// objects would appear far from the modeled vehicle. Two cases:
//  - 'phase': the object's orbit matches the insertion orbit. Find the time shift tau0 that
//    puts it nearest the vehicle at deployment, and use SGP4 at t + tau(t), with tau decaying
//    linearly to zero at the element epoch. Only the phase is changed, never the orbit.
//  - 'raised': the object's orbit differs (it raised itself, e.g. GTO -> GEO). It separates from
//    the vehicle (+0.5 m/s), follows orbitRaisingModel to its tracked orbit, then hands over to
//    phase-aligned SGP4 (shift decaying to zero at the element epoch).
// deployTime: a real deployment time, or null to deploy where the vehicle first reaches the
// object's orbital radius after insertionTime (e.g. Electron's kick-stage circularisation at apogee).
// plan (from the deployment planner): { sync: true }, { sync: false, raise: { start, end, profile } }, or for
// a stage { sync: false, follow: true, raise }: it follows the vehicle path until raise.start, then a
// modeled disposal burn morphs it into its tracked orbit.
// Without a plan, objects whose semi-major axis differs by > 20% from the insertion orbit are raised.
export function alignToVehicle(object, vehicle, deployTime, { insertionSemiMajorAxisKm, insertionTime, propagate, plan = null }) {
  const mu = 398600.4418, period = object.period, epoch = object.epoch;
  const a = Math.cbrt(mu * (period / 1000 / (2 * Math.PI)) ** 2);
  const raised = plan ? !plan.sync : Math.abs(a - insertionSemiMajorAxisKm) / insertionSemiMajorAxisKm > .2;
  if (deployTime === null && raised) deployTime = insertionTime;
  if (deployTime === null) {
    // First time the vehicle's radius is within 5 km of its closest match to the object's orbit
    // (on a circular insertion orbit that is insertion itself).
    const gap = [];
    for (let t = insertionTime; t <= vehicle.end; t += 10000) { const v = vehicle.stateAt(t); gap.push([t, Math.abs(Math.hypot(v[0], v[1], v[2]) - a)]); }
    const best = Math.min(...gap.map(g => g[1]));
    deployTime = gap.find(g => g[1] <= best + 5)?.[0] ?? insertionTime;
  }
  const target = vehicle.stateAt(Math.min(Math.max(deployTime, vehicle.start), vehicle.end));
  const distance = s => Math.hypot(s[0] - target[0], s[1] - target[1], s[2] - target[2]);
  if (!(epoch > deployTime)) return null;
  // Time shift along the object's own orbit that brings it closest to `point` at time t.
  const phaseTo = (t, point) => {
    const gap = s => Math.hypot(s[0] - point[0], s[1] - point[1], s[2] - point[2]);
    let best = { tau: 0, km: Infinity };
    for (let k = -180; k <= 180; k++) { const tau = k / 360 * period, s = propagate(object, t + tau); if (s && gap(s) < best.km) best = { tau, km: gap(s) }; }
    for (let step = period / 720; step > 50; step /= 2) for (const tau of [best.tau - step, best.tau + step]) {
      const s = propagate(object, t + tau); if (s && gap(s) < best.km) best = { tau, km: gap(s) };
    }
    return best;
  };
  if (raised) {
    const follow = !!plan?.follow, from = follow ? Math.min(Math.max(plan.raise.start, deployTime), vehicle.end) : deployTime;
    const v = follow ? vehicle.stateAt(from) : target, speed = Math.hypot(v[3], v[4], v[5]), push = follow ? 0 : .0005;
    const deployState = [v[0], v[1], v[2], ...[3, 4, 5].map(i => v[i] * (1 + push / speed))];
    const sampleEnd = plan?.raise && plan.raise.end !== undefined ? Math.min(plan.raise.end, epoch - 12 * 3600e3) : Math.min(epoch - 12 * 3600e3, deployTime + 8 * 86400e3);
    const finalState = propagate(object, Math.max(sampleEnd, deployTime + 3600e3));
    if (!finalState) return null;
    const raise = plan?.raise, latest = epoch - 12 * 3600e3;
    const raising = orbitRaisingModel({ deployTime: from, deployState, finalState, latestEnd: latest,
      ...(raise ? { raiseStart: raise.start === 'first-apogee' ? 'first-apogee' : Math.max(from, raise.start), raiseEnd: Math.min(raise.end, latest), profile: raise.profile } : {}) });
    const series = { samples: raising.samples, end: raising.samples.at(-1)[0] };
    const lookup = t => { // cubic Hermite between samples (positions and velocities)
      const rows = series.samples; let lo = 0, hi = rows.length - 1;
      t = Math.min(Math.max(t, rows[0][0]), rows[hi][0]);
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= t) lo = mid; else hi = mid; }
      const A = rows[lo], B = rows[hi], d = (B[0] - A[0]) / 1000, u = d ? (t - A[0]) / 1000 / d : 0, u2 = u * u, u3 = u2 * u, out = [];
      for (let k = 1; k <= 3; k++) {
        out[k - 1] = (2*u3-3*u2+1)*A[k] + (u3-2*u2+u)*d*A[k+3] + (-2*u3+3*u2)*B[k] + (u3-u2)*d*B[k+3];
        out[k + 2] = d ? (6*u2-6*u)/d*A[k] + (3*u2-4*u+1)*A[k+3] + (-6*u2+6*u)/d*B[k] + (3*u2-2*u)*B[k+3] : A[k+3];
      }
      return out;
    };
    const handover = phaseTo(raising.raiseEnd, lookup(raising.raiseEnd));
    return { mode: follow ? 'stage' : 'raised', deployTime, epoch, followUntil: follow ? from : null, vehicle: follow ? vehicle : null,
      raiseStart: raising.raiseStart, raiseEnd: raising.raiseEnd, lookup, tau0: handover.tau, residualKm: handover.km };
  }
  const best = phaseTo(deployTime, target);
  return { mode: 'phase', deployTime, epoch, tau0: best.tau, residualKm: best.km };
}
// State of an aligned object at time, using propagate(object, t) for raw SGP4 states.
export function alignedState(display, object, time, propagate) {
  const from = display.mode === 'raised' || display.mode === 'stage' ? display.raiseEnd : display.deployTime;
  if (display.mode === 'stage' && time <= display.followUntil) return display.vehicle.stateAt(Math.max(time, display.vehicle.start));
  if ((display.mode === 'raised' || display.mode === 'stage') && time <= display.raiseEnd) return display.lookup(Math.max(time, display.deployTime));
  if (time >= display.epoch) return propagate(object, time);
  const f = Math.max(0, Math.min(1, (time - from) / (display.epoch - from)));
  return propagate(object, time + display.tau0 * (1 - f));
}

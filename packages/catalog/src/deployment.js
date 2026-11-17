// Per-launch deployment planning: where payloads leave the rocket, whether each payload is
// already in sync with its tracked orbit, and, if not, who adjusted it and on what schedule.
// Schedules come from public reporting (see DEPLOYMENT_RESEARCH sources); where nothing specific
// is published the defaults are stated as assumptions.

const R = 6378.137, mu = 398600.4418, DAY = 86400000;

// Researched release orbits and adjustment schedules. `match` receives the normalized LL2 launch.
export const DEPLOYMENT_RESEARCH = [
  {
    id: 'starship-starlink-v3',
    match: l => /Starship/i.test(l.rocket ?? l.name) && /Starlink/i.test(l.name),
    release: { perigeeKm: 262, apogeeKm: 275 },
    raise: { performer: 'satellite', startDays: .5, profile: 'linear' },
    note: 'Starship V3 releases Starlink V3 at about 262 × 275 km; checkout runs alongside early Hall-thruster raising toward ~350 km.',
    sources: ['https://www.basenor.com/blogs/news/starships-first-starlink-payload-begins-orbital-climb', 'https://www.ispreview.co.uk/index.php/2026/09/spacex-successfully-puts-26-operational-starlink-v3-broadband-satellites-into-orbit.html'],
  },
  {
    id: 'falcon9-starlink',
    match: l => /Falcon 9/i.test(l.rocket ?? l.name) && /Starlink/i.test(l.name),
    release: { perigeeKm: 280, apogeeKm: 280 },
    raise: { performer: 'satellite', startDays: 2, profile: 'linear' },
    note: 'Falcon 9 releases Group 15 Starlinks at ~266–295 km (70°); satellites begin raising with Hall thrusters a couple of days after checkout.',
    sources: ['https://spaceflightnow.com/2026/10/27/west-coast-falcon-9-rocket-to-launch-27-starlink-satellites/?mr=falcon-9', 'https://tech-insider.org/spacex-falcon-9-launches-27-starlink-satellites-2026/', 'https://aviationweek.com/defense/spacex-starlink-satellites-head-operational-orbits'],
  },
  {
    id: 'qianfan',
    match: l => /SpaceSail|Qianfan|G60/i.test(`${l.name} ${l.mission?.name ?? ''}`),
    raise: { performer: 'satellite', startDays: 14, profile: 'linear' },
    note: 'Qianfan satellites are released near 800 km and raise toward ~1,070 km starting a few weeks later.',
    sources: ['https://arxiv.org/pdf/2505.07194', 'https://www.space.com/china-first-launch-internet-satellite-megaconstellation'],
  },
  {
    id: 'guowang',
    match: l => /SatNet|Guowang/i.test(`${l.name} ${l.mission?.name ?? ''}`),
    raise: { performer: 'satellite', startDays: 2, profile: 'linear' },
    note: 'Guowang batches settle near 1,100 km at 50°; the start of their raising is not published (2-day checkout assumed).',
    sources: ['https://satnews.com/2026/01/14/china-opens-2026-launch-manifest-with-retrograde-yaogan-and-guowang-deployments/'],
  },
  {
    id: 'fregat',
    match: l => /Fregat/i.test(l.rocket ?? l.name),
    raise: { performer: 'stage', startMinutes: 40, endHours: 3, profile: 'smooth' },
    note: 'Fregat restarts several times on multi-orbit flights (missions of 5–8 h), delivering payloads to different orbits; later orbits are reached by the stage within ~3 h (timing assumed).',
    sources: ['https://spaceflightnow.com/2019/07/05/soyuz-rocket-and-fregat-upper-stage-deliver-33-satellites-to-three-different-orbits/', 'https://spaceflightnow.com/2017/07/14/soyuz-rideshare-launch/'],
  },
];
// GTO payloads raise themselves with apogee burns; NVS-01 (GSLV, 2023) finished within ~7 days.
export const GTO_RAISE = {
  performer: 'satellite', profile: 'smooth', endDays: 7,
  note: 'GTO payloads raise themselves with apogee-motor burns; NVS-01 (GSLV, 2023) went from a 251 km-perigee GTO to near-GEO within about 7 days.',
  sources: ['https://tribuneindia.com/news/nvs-01-placed-into-orbit-512442', 'https://lr.us.psf.lt/r/ISRO/comments/13sbg0z/gslvf12_nvs01_aka_irnss1j_mission_updates_and'],
};
const DEFAULT_RAISE = { performer: 'satellite', startDays: 2, profile: 'linear', note: 'No published schedule: a 2-day checkout, then a steady raise, is assumed.', sources: [] };

export function researchFor(launch) { return DEPLOYMENT_RESEARCH.find(r => r.match(launch)) ?? null; }

// Osculating perigee/apogee altitude (km), inclination (deg) and semi-major axis from a state.
export function orbitOf(state) {
  const [x, y, z, vx, vy, vz] = state, r = Math.hypot(x, y, z), v2 = vx * vx + vy * vy + vz * vz, a = 1 / (2 / r - v2 / mu);
  const h = [y * vz - z * vy, z * vx - x * vz, x * vy - y * vx], hn = Math.hypot(...h), e = Math.sqrt(Math.max(0, 1 - hn * hn / (mu * a)));
  return { a, e, perigeeKm: a * (1 - e) - R, apogeeKm: a * (1 + e) - R, inclination: Math.acos(h[2] / hn) * 180 / Math.PI };
}

// Choose the release orbit. stages/payloads: [{ id, state }] with states at their element epochs.
// Returns { kind, perigeeKm, apogeeKm, stageId?, source }.
//  - 'transfer-stage': a stage left on a transfer orbit (perigee < 300 km, apogee > 20,000 km), e.g. GTO.
//  - 'apogee-deploy':  an elliptical stage orbit whose apogee matches the payloads (Electron-style kick
//                       stage circularisation at apogee).
//  - 'circular':       release altitude from a stage apsis nearest the payloads (disposal burns move the
//                       other apsis), from research, or from the payloads themselves.
export function releaseOrbit({ stages, payloads, research }) {
  const pay = payloads.map(p => orbitOf(p.state)), payAlt = pay.length ? median(pay.map(o => (o.perigeeKm + o.apogeeKm) / 2)) : null;
  const st = stages.map(s => ({ ...s, orbit: orbitOf(s.state) }));
  const transfer = st.filter(s => s.orbit.perigeeKm < 300 && s.orbit.apogeeKm > 20000).sort((a, b) => a.orbit.perigeeKm - b.orbit.perigeeKm)[0];
  if (transfer) return { kind: 'transfer-stage', perigeeKm: transfer.orbit.perigeeKm, apogeeKm: transfer.orbit.apogeeKm, stageId: transfer.id, source: 'rocket body (transfer orbit)' };
  if (research?.release) return { kind: 'circular', ...research.release, source: `research: ${research.id}` };
  if (payAlt === null) return null;
  // An elliptical stage orbit whose apogee reaches the payloads: the stage coasted up and the payloads
  // separated at apogee (kick-stage / second-burn circularisation).
  const apogeeStage = st.filter(s => s.orbit.perigeeKm < payAlt - 150 && Math.abs(s.orbit.apogeeKm - payAlt) < Math.max(30, .01 * (R + payAlt))).sort((a, b) => a.orbit.perigeeKm - b.orbit.perigeeKm)[0];
  const raisers = research?.raise?.performer === 'satellite';
  if (raisers && st.length) {
    // Constellations that raise themselves: release at the stage apsis nearest (below) the payloads.
    const apses = st.flatMap(s => [s.orbit.perigeeKm, s.orbit.apogeeKm]).filter(x => x <= payAlt + syncTolerance(payAlt));
    if (apses.length) {
      const alt = Math.max(...apses);
      return { kind: apogeeStage ? 'apogee-deploy' : 'circular', perigeeKm: apogeeStage ? apogeeStage.orbit.perigeeKm : alt, apogeeKm: alt, releaseAltitudeKm: alt, stageId: apogeeStage?.id, source: 'rocket-body apsis below the payloads (they raise themselves)' };
    }
  }
  // Otherwise the payloads were delivered to their own orbit: the main payload cluster is the release orbit.
  const main = pay.filter(o => Math.abs((o.perigeeKm + o.apogeeKm) / 2 - payAlt) < syncTolerance(payAlt) * 2);
  const perigeeKm = median(main.map(o => o.perigeeKm)), apogeeKm = median(main.map(o => o.apogeeKm));
  if (apogeeStage) return { kind: 'apogee-deploy', perigeeKm: apogeeStage.orbit.perigeeKm, apogeeKm: apogeeStage.orbit.apogeeKm, releaseAltitudeKm: payAlt, payloadOrbit: { perigeeKm, apogeeKm }, stageId: apogeeStage.id, source: 'payload orbit; stage coasted to apogee' };
  return { kind: 'circular', perigeeKm, apogeeKm, source: 'payload orbit (delivered by the upper stage)' };
}

// Matching tolerance for perigee/apogee: 8 km or 0.15% of the orbital radius (10 km in LEO, ~65 km at GEO).
export const syncTolerance = altitudeKm => Math.max(8, .0015 * (R + altitudeKm));
// Is a payload already in its release orbit (only phase to fix)? Perigee and apogee within
// syncTolerance and inclination within 0.3 deg.
export function inSync(payloadOrbit, release, releaseInclination) {
  const tol = syncTolerance((release.perigeeKm + release.apogeeKm) / 2);
  return Math.abs(payloadOrbit.perigeeKm - release.perigeeKm) < tol && Math.abs(payloadOrbit.apogeeKm - release.apogeeKm) < tol &&
    (releaseInclination === null || Math.abs(payloadOrbit.inclination - releaseInclination) < .3);
}

// Raising schedule for a payload that is not in sync. Returns { performer, profile, start, end, note, sources }
// (start 'first-apogee' for GTO apogee burns). end never passes the payload's element epoch - 12 h.
export function raiseSchedule({ launch, release, research, deployTime, epoch }) {
  const latest = epoch - 12 * 3600e3;
  const base = release.kind === 'transfer-stage' ? GTO_RAISE : research?.raise ? { ...research.raise, note: research.note, sources: research.sources } : DEFAULT_RAISE;
  let start, end;
  if (release.kind === 'transfer-stage') { start = 'first-apogee'; end = Math.min(launch.net + base.endDays * DAY, latest); }
  else if (base.performer === 'stage') { start = deployTime + base.startMinutes * 60e3; end = Math.min(deployTime + base.endHours * 3600e3, latest); }
  else { start = Math.min(deployTime + base.startDays * DAY, latest - 2 * DAY); start = Math.max(start, deployTime + 3600e3); end = latest; }
  if (start !== 'first-apogee' && end < start + 3600e3) end = start + 3600e3;
  return { performer: base.performer, profile: base.profile, start, end, note: base.note, sources: base.sources ?? [] };
}

function median(values) { const s = [...values].sort((a, b) => a - b); return s[s.length >> 1]; }

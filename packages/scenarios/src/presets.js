import { EARTH_MOON, createSystem, createCR3BP, lagrangePoints, readJplOrbit } from '@cislunar/dynamics';
import earthMoon from '../data/earth-moon-halo.json' with { type: 'json' };
import sunEarth from '../data/sun-earth-halo.json' with { type: 'json' };
import impact from '../data/lunar-impact.json' with { type: 'json' };
import cycler from '../data/earth-moon-cycler-33.json' with { type: 'json' };
import { BODY_ORBIT_PRESETS } from './body-orbits.js';
import { EXPANDED_ORBIT_PRESETS } from './expanded-orbits.js';

const cyclerSystem = createSystem({ id: 'ross-earth-moon-2026', mu: cycler.published.mu,
  lengthKm: cycler.normalization.lengthKm,
  timeSeconds: cycler.normalization.primaryPeriodDays * 86400 / (2 * Math.PI),
  primaryRadiusKm: cycler.normalization.primaryRadiusKm, secondaryRadiusKm: cycler.normalization.secondaryRadiusKm });
const cyclerState = [cycler.published.x0, 0, 0, 0, 0, 0];
// The table supplies C rather than vy. The negative root is the prograde Earth-side crossing.
cyclerState[4] = -Math.sqrt(createCR3BP(cyclerSystem).jacobi(cyclerState) - cycler.published.jacobi);

function catalogPreset(id, title, subtitle, catalog, radiusKm, bodies, note) {
  const orbit = readJplOrbit(catalog, 0, { primaryRadiusKm: radiusKm });
  return { id, title, subtitle, system: orbit.system, state: Array.from(orbit.state),
    duration: orbit.period, bodies, note, provenance: { ...catalog.provenance, ...orbit.provenance } };
}

export const PRESETS = Object.freeze([
  catalogPreset('earth-moon-halo', 'Earth–Moon · L1 halo', 'Northern halo orbit', earthMoon, 6378.1363, ['Earth', 'Moon'],
    'A published JPL periodic seed. One period should return close to its initial state.'),
  catalogPreset('sun-earth-halo', 'Sun–Earth · L1 halo', 'Northern halo orbit', sunEarth, 695700, ['Sun', 'Earth'],
    'Uses the JPL catalog normalization. The frame is idealized, not an epoch-specific ICRF orientation.'),
  { id: 'earth-moon-cycler-33', title: 'Earth–Moon · (3,3) cycler', subtitle: 'Ballistic prograde cycler',
    system: cyclerSystem, state: cyclerState, duration: cycler.published.periodTU, rtol: cycler.defaultRtol,
    bodies: ['Earth', 'Moon'],
    note: 'Three prograde circuits around each body per 84.81-day cycle. Planar CR3BP; solar gravity omitted. Try XY view.',
    provenance: { ...cycler.source, published: cycler.published, normalization: cycler.normalization,
      construction: cycler.construction, limitations: cycler.limitations } },
  { id: 'earth-moon-l4', title: 'Earth–Moon · near L4', subtitle: 'Perturbed triangular equilibrium', system: EARTH_MOON,
    state: [...lagrangePoints(EARTH_MOON).L4, 0.008, 0, 0.004], duration: 2 * Math.PI,
    bodies: ['Earth', 'Moon'], note: 'A small velocity perturbation near L4. This initial condition is not a corrected periodic orbit.',
    provenance: { source: 'Constructed L4 velocity perturbation', url: 'https://ntrs.nasa.gov/citations/20220014814' } },
  catalogPreset('lunar-impact', 'Earth–Moon · impact case', 'Surface event regression', impact, 6378.1363, ['Earth', 'Moon'],
    'This catalog seed intersects the Moon. Propagation must terminate at the physical lunar surface.'),
  ...BODY_ORBIT_PRESETS,
  ...EXPANDED_ORBIT_PRESETS,
]);

export function getPreset(id) {
  const preset = PRESETS.find(p => p.id === id);
  if (!preset) throw new RangeError('Unknown trajectory preset');
  return preset;
}

export function defaultConfig(id = PRESETS[0].id) {
  const p = getPreset(id);
  return { presetId: p.id, initialState: [...p.state], duration: p.duration, rtol: p.rtol ?? 1e-11, sampleCount: 1601 };
}

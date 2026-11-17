import { createSystem, createCR3BP, readJplOrbit } from '@cislunar/dynamics';
import catalogs from '../data/earth-moon-expanded.json' with { type: 'json' };
import cycler33 from '../data/earth-moon-cycler-33.json' with { type: 'json' };

// One representative per distinct geometry; mirror images and nearby family
// members are deliberately omitted. The live catalog corrects these source seeds.
const descriptions = [
  ['nrho', 'L2 southern NRHO', 'Near-rectilinear halo', '#ef9bff',
    'A tall, narrow three-dimensional lunar loop with a close polar passage and a distant southern arc. An idealized NRHO family member, not a Gateway flight ephemeris.'],
  ['dro', 'Distant retrograde', 'Lunar distant retrograde orbit', '#72dbff',
    'A broad, planar loop around the Moon, traveling retrograde in the rotating frame. Compare its wide footprint with the low lunar satellites.'],
  ['butterfly', 'Lunar butterfly', 'Northern butterfly orbit', '#ff94b8',
    'A folded three-dimensional lunar trajectory with multiple lobes. Rotate the camera to reveal the butterfly shape.'],
  ['lyapunov', 'L1 planar Lyapunov', 'Planar libration orbit', '#a9ee80',
    'A flat loop around the Earth–Moon L1 neck. Compare with the L1 halo to see the difference between planar and out-of-plane motion.'],
  ['vertical', 'L2 vertical', 'Vertical libration orbit', '#7bafff',
    'A large excursion above and below the orbital plane near the Moon’s far-side L2 region. Best seen with an oblique camera.'],
  ['resonant', '2:1 resonant', 'Planar Earth–Moon resonance', '#e4b9ff',
    'An eccentric Earth-centered resonant path whose rotating-frame lobes repeat in roughly one lunar revolution. Use Inertial view to compare the motion.'],
];

const jplPresets = descriptions.map(([key, title, subtitle, color, note]) => {
  const catalog = catalogs[key], orbit = readJplOrbit(catalog, 0, { primaryRadiusKm: 6378.1363 });
  return { id: `earth-moon-${key}`, title: `Earth–Moon · ${title}`, subtitle, color, note,
    system: orbit.system, state: Array.from(orbit.state), duration: orbit.period,
    bodies: ['Earth', 'Moon'], rtol: 1e-12, periodic: true,
    provenance: { ...catalog.provenance, ...orbit.provenance } };
});

const published = { mu: 0.012150584270572, k1: 1, k2: 1, x0: -0.768217354461248,
  jacobi: 3.151175879917331, periodTU: 10.291893641936499,
  planarStabilityIndex: 0.8210, verticalStabilityIndex: 0.6358 };
const system = createSystem({ id: 'ross-earth-moon-2026', mu: published.mu,
  lengthKm: cycler33.normalization.lengthKm,
  timeSeconds: cycler33.normalization.primaryPeriodDays * 86400 / (2 * Math.PI),
  primaryRadiusKm: cycler33.normalization.primaryRadiusKm, secondaryRadiusKm: cycler33.normalization.secondaryRadiusKm });
const state = [published.x0, 0, 0, 0, 0, 0];
state[4] = -Math.sqrt(createCR3BP(system).jacobi(state) - published.jacobi);

export const EXPANDED_ORBIT_PRESETS = [
  { id: 'earth-moon-cycler-11', title: 'Earth–Moon · (1,1) cycler', subtitle: 'Single-loop ballistic cycler',
    color: '#ff8a65', system, state, duration: published.periodTU, bodies: ['Earth', 'Moon'], rtol: 1e-12, periodic: true,
    note: 'One prograde circuit around Earth and one around the Moon per cycle. A simpler, shorter transport pattern than the (3,3) cycler; full flown history remains visible.',
    provenance: { ...cycler33.source, table: 'Table I, Earth-Moon (1,1) row', published,
      normalization: cycler33.normalization, construction: cycler33.construction, limitations: cycler33.limitations } },
  ...jplPresets,
];

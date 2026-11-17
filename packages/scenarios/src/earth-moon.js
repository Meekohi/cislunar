import { lagrangePoints } from '@cislunar/dynamics';
import { PRESETS } from './presets.js';
import { SATELLITE_SYSTEM } from './body-orbits.js';
import adapted from '../data/earth-moon-common-seeds.json' with { type: 'json' };

export const EARTH_MOON_SYSTEM = SATELLITE_SYSTEM;
if (JSON.stringify(adapted.system) !== JSON.stringify(EARTH_MOON_SYSTEM)) {
  throw new Error('Shared system changed; regenerate earth-moon-common-seeds.json');
}

/** Live comparison catalog. Original source presets remain available separately. */
export const EARTH_MOON_PRESETS = Object.freeze(PRESETS.filter(p => p.bodies[0] === 'Earth' && p.bodies[1] === 'Moon').map(original => {
  const preset = structuredClone(original), corrected = adapted.seeds.find(s => s.id === original.id);
  preset.system = EARTH_MOON_SYSTEM;
  let method = 'Retain dimensionless initial state in the common Earth-Moon system';
  if (corrected) {
    if (JSON.stringify(corrected.original) !== JSON.stringify({ system: original.system, state: original.state, duration: original.duration })) {
      throw new Error(`${original.id}: source changed; regenerate shared seeds`);
    }
    preset.state = [...corrected.state]; preset.duration = corrected.duration;
    preset.rtol = 1e-12;
    method = corrected.correction.method;
    const description = original.id === 'earth-moon-halo'
      ? 'JPL-derived L1 halo. No stationkeeping.'
      : original.id === 'earth-moon-cycler-33'
        ? 'Published (3,3) cycler. Three prograde circuits around each body per cycle. Try XY view.'
        : original.note;
    preset.note = `${description} Corrected for the shared Earth–Moon model; period ≈ ${(preset.duration * EARTH_MOON_SYSTEM.timeSeconds / 86400).toFixed(3)} days.`;
  } else if (original.id === 'earth-moon-l4') {
    preset.state = [...lagrangePoints(EARTH_MOON_SYSTEM).L4, ...original.state.slice(3)];
    method = 'Recompute L4 in the shared system; retain the dimensionless velocity perturbation';
  } else if (original.system === EARTH_MOON_SYSTEM) {
    method = 'Already constructed in the shared system; unchanged';
  } else if (original.id === 'lunar-impact') {
    preset.note = 'JPL-derived impact example adapted to the shared Earth–Moon model. Stops at the common lunar surface.';
  }
  preset.provenance.adaptation = { method,
    original: { system: structuredClone(original.system), state: [...original.state], duration: original.duration },
    ...(corrected ? { correction: structuredClone(corrected.correction) } : {}),
    interpretation: 'Canonical geometry is adapted, not the original dimensional trajectory. Dynamics and output units use the shared system.' };
  return Object.freeze(preset);
}));
export function getEarthMoonPreset(id) {
  const preset = EARTH_MOON_PRESETS.find(p => p.id === id);
  if (!preset) throw new RangeError('Unknown Earth-Moon trajectory preset');
  return preset;
}

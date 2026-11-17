import { rotatingToInertial } from '@cislunar/dynamics';
import { EARTH_MOON_SYSTEM } from '@cislunar/scenarios/earth-moon';
export const REFERENCE = EARTH_MOON_SYSTEM;

// All streams use the same barycentric rotating coordinates and TU. The display
// is Earth-centered; transform each historical sample at its own epoch.
export function position(state, time, frame = 'rotating') {
  if (!['rotating', 'inertial'].includes(frame)) throw new RangeError('Unknown frame');
  const local = [state[0] + REFERENCE.mu, state[1], state[2], 0, 0, 0];
  return Array.from(rotatingToInertial(local, { angle: frame === 'rotating' ? 0 : time, angularRate: 1 }).slice(0, 3));
}
export function bodyPosition(index, time, frame) {
  return position([index - REFERENCE.mu, 0, 0], time, frame);
}

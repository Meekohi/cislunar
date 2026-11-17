import { finite, vector } from './validation.js';

/** Uniform rotation around +z. State is dimensional; angle in rad, angularRate in rad/s.
 * Origin state uses inertial axes. This is NOT an epoch-to-ICRF ephemeris transform.
 */
export function rotatingToInertial(state, { angle, angularRate, origin = [0, 0, 0, 0, 0, 0] }) {
  vector(state, 6); vector(origin, 6, 'origin');
  finite(angle, 'angle'); finite(angularRate, 'angularRate');
  const c = Math.cos(angle), s = Math.sin(angle);
  const [x, y, z, vx, vy, vz] = state;
  const ux = vx - angularRate * y, uy = vy + angularRate * x;
  return new Float64Array([origin[0] + c * x - s * y, origin[1] + s * x + c * y, origin[2] + z,
    origin[3] + c * ux - s * uy, origin[4] + s * ux + c * uy, origin[5] + vz]);
}

export function inertialToRotating(state, { angle, angularRate, origin = [0, 0, 0, 0, 0, 0] }) {
  vector(state, 6); vector(origin, 6, 'origin');
  finite(angle, 'angle'); finite(angularRate, 'angularRate');
  const c = Math.cos(angle), s = Math.sin(angle);
  const dx = state[0] - origin[0], dy = state[1] - origin[1];
  const ux = state[3] - origin[3], uy = state[4] - origin[4];
  const x = c * dx + s * dy, y = -s * dx + c * dy;
  return new Float64Array([x, y, state[2] - origin[2],
    c * ux + s * uy + angularRate * y, -s * ux + c * uy - angularRate * x, state[5] - origin[5]]);
}

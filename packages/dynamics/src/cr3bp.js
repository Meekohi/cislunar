import { createSystem } from './systems.js';
import { vector } from './validation.js';

function geometry(mu, state) {
  const a = state[0] + mu, b = a - 1;
  const r1 = Math.hypot(a, state[1], state[2]), r2 = Math.hypot(b, state[1], state[2]);
  if (r1 === 0 || r2 === 0) throw new RangeError('State is at a primary singularity');
  return [a, b, r1, r2];
}

function bisect(fn, a, b) {
  let fa = fn(a);
  if (fa * fn(b) >= 0) throw new RangeError('Equilibrium root is not bracketed');
  for (let i = 0; i < 120; i++) {
    const m = a + (b - a) / 2;
    if (m === a || m === b) break;
    const fm = fn(m);
    if (fm === 0) return m;
    if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
  }
  return Math.abs(fn(a)) < Math.abs(fn(b)) ? a : b;
}

export function lagrangePoints(system) {
  const { mu } = createSystem(system);
  const f = x => x - (1 - mu) * (x + mu) / Math.abs(x + mu) ** 3
    - mu * (x - 1 + mu) / Math.abs(x - 1 + mu) ** 3;
  const eps = 8 * Number.EPSILON;
  return Object.freeze({
    L1: Object.freeze([bisect(f, -mu + eps, 1 - mu - eps), 0, 0]),
    L2: Object.freeze([bisect(f, 1 - mu + eps, 2), 0, 0]),
    L3: Object.freeze([bisect(f, -2, -mu - eps), 0, 0]),
    L4: Object.freeze([0.5 - mu, Math.sqrt(3) / 2, 0]),
    L5: Object.freeze([0.5 - mu, -Math.sqrt(3) / 2, 0]),
  });
}

/** Spatial circular restricted three-body model in canonical synodic coordinates. */
export function createCR3BP(system) {
  const profile = createSystem(system), { mu, lengthKm } = profile;
  const radii = [profile.primaryRadiusKm / lengthKm, profile.secondaryRadiusKm / lengthKm];
  const events = radii.flatMap((radius, i) => radius > 0 ? [Object.freeze({
    name: `impact:${i === 0 ? 'primary' : 'secondary'}`, terminal: true, direction: 0,
    evaluate: (_t, s) => Math.hypot(s[0] + mu - i, s[1], s[2]) - radius,
  })] : []);
  return Object.freeze({
    id: `cr3bp:${profile.id}`, profile, frame: 'barycentric-synodic',
    units: 'canonical', timeScale: 'canonical', events: Object.freeze(events),
    derivative(_t, state, out = new Float64Array(6)) {
      vector(state, 6);
      const [a, b, r1, r2] = geometry(mu, state);
      const [x, y, z, vx, vy, vz] = state;
      const q1 = (1 - mu) / r1 ** 3, q2 = mu / r2 ** 3;
      out[0] = vx; out[1] = vy; out[2] = vz;
      out[3] = 2 * vy + x - q1 * a - q2 * b;
      out[4] = -2 * vx + y - (q1 + q2) * y;
      out[5] = -(q1 + q2) * z;
      return out;
    },
    jacobi(state) {
      vector(state, 6);
      const [, , r1, r2] = geometry(mu, state);
      return state[0] ** 2 + state[1] ** 2 + 2 * ((1 - mu) / r1 + mu / r2)
        - state[3] ** 2 - state[4] ** 2 - state[5] ** 2;
    },
    validateState(t, state) {
      vector(state, 6); geometry(mu, state);
      for (const event of events) if (event.evaluate(t, state) < 0) throw new RangeError(`Initial state inside ${event.name}`);
    },
    stepLimit(_t, state) {
      const [, , r1, r2] = geometry(mu, state);
      const speed = Math.hypot(...state.slice(3));
      // Limit both travel distance and local gravitational timescale at encounters.
      return 0.2 * Math.min(r1 / Math.max(speed, Math.sqrt((1 - mu) / r1)),
        r2 / Math.max(speed, Math.sqrt(mu / r2)));
    },
  });
}

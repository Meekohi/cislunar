import { callable, label, nonnegative, positive, vector } from './validation.js';

/** Prescribed massive-body states; spacecraft does not back-react on them.
 * Body stateAt(t): [x,y,z,vx,vy,vz] in km and km/s in the declared frame.
 * With originBodyId, ALL states are relative to that body in nonrotating axes;
 * the central body's state must be zero and third-body indirect terms are included.
 */
export function createPointMassModel({ id, bodies, frame, timeScale, originBodyId = null }) {
  label(id, 'id'); label(frame, 'frame'); label(timeScale, 'timeScale');
  if (!Array.isArray(bodies) || bodies.length === 0) throw new TypeError('bodies must be nonempty');
  const names = new Set();
  const sources = bodies.map(body => {
    label(body.id, 'body.id'); positive(body.gm, 'body.gm');
    const radiusKm = body.radiusKm ?? 0;
    nonnegative(radiusKm, 'body.radiusKm'); callable(body.stateAt, 'body.stateAt');
    if (names.has(body.id)) throw new RangeError('Body IDs must be unique');
    names.add(body.id);
    return Object.freeze({ id: body.id, gm: body.gm, radiusKm, stateAt: body.stateAt });
  });
  if (originBodyId !== null && !names.has(originBodyId)) throw new RangeError('originBodyId must name a body');
  function bodyState(body, t) {
    const state = vector(body.stateAt(t), 6, `${body.id} ephemeris`);
    if (body.id === originBodyId && state.some(x => x !== 0)) throw new RangeError('Origin body ephemeris must be zero');
    return state;
  }
  const events = sources.filter(b => b.radiusKm > 0).map(body => Object.freeze({
    name: `impact:${body.id}`, direction: 0, terminal: true,
    evaluate(t, s) {
      const b = bodyState(body, t);
      return Math.hypot(s[0] - b[0], s[1] - b[1], s[2] - b[2]) - body.radiusKm;
    },
  }));
  return Object.freeze({ id, frame, timeScale, originBodyId, units: 'km-s', bodies: Object.freeze(sources), events: Object.freeze(events),
    derivative(t, state, out = new Float64Array(6)) {
      vector(state, 6);
      const [x, y, z, vx, vy, vz] = state;
      out[0] = vx; out[1] = vy; out[2] = vz;
      out[3] = 0; out[4] = 0; out[5] = 0;
      for (const body of sources) {
        const b = bodyState(body, t);
        const dx = b[0] - x, dy = b[1] - y, dz = b[2] - z;
        const distance = Math.hypot(dx, dy, dz);
        if (distance === 0) throw new RangeError(`State is at ${body.id} singularity`);
        const q = body.gm / distance ** 3;
        out[3] += q * dx; out[4] += q * dy; out[5] += q * dz;
        if (originBodyId !== null && body.id !== originBodyId) {
          const r = Math.hypot(b[0], b[1], b[2]);
          if (r === 0) throw new RangeError('Third body coincides with origin');
          const indirect = body.gm / r ** 3;
          out[3] -= indirect * b[0]; out[4] -= indirect * b[1]; out[5] -= indirect * b[2];
        }
      }
      return out;
    },
    // d(derivative)/d(state): gravity gradient of every body; indirect terms do not depend on the state.
    jacobian(t, state) {
      vector(state, 6);
      const G = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (const body of sources) {
        const b = bodyState(body, t), d = [state[0] - b[0], state[1] - b[1], state[2] - b[2]], r = Math.hypot(...d);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) G[i][j] += body.gm * (3 * d[i] * d[j] / r ** 5 - (i === j ? 1 / r ** 3 : 0));
      }
      return [[0, 0, 0, 1, 0, 0], [0, 0, 0, 0, 1, 0], [0, 0, 0, 0, 0, 1], [...G[0], 0, 0, 0], [...G[1], 0, 0, 0], [...G[2], 0, 0, 0]];
    },
    validateState(t, state) {
      vector(state, 6);
      for (const body of sources) {
        const b = bodyState(body, t);
        const d = Math.hypot(state[0] - b[0], state[1] - b[1], state[2] - b[2]);
        if (d === 0 || d < body.radiusKm) throw new RangeError(`Initial state inside ${body.id} or at its singularity`);
      }
    },
    stepLimit(t, state) {
      let limit = Infinity;
      for (const body of sources) {
        const b = bodyState(body, t);
        const d = Math.hypot(state[0] - b[0], state[1] - b[1], state[2] - b[2]);
        const speed = Math.hypot(state[3] - b[3], state[4] - b[4], state[5] - b[5]);
        limit = Math.min(limit, 0.2 * d / Math.max(speed, Math.sqrt(body.gm / d)));
      }
      return limit;
    },
  });
}

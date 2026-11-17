import { integrate } from './integrator.js';
import { callable, finite, vector } from './validation.js';

/** Propagate a six-state model together with its 6x6 state transition matrix (STM).
 * Uses model.jacobian(t, state) when available, otherwise central finite differences of
 * model.derivative. Returns { status, finalTime, finalState, stm } with stm as nested rows.
 * Model impact events and step limits apply to the trajectory part of the state. */
export function propagateSTM(model, { initialState, t0 = 0, t1, rtol = 1e-11, atol = 1e-12, ...options }) {
  callable(model?.derivative, 'model.derivative');
  vector(initialState, 6); finite(t0, 't0'); finite(t1, 't1');
  const jacobian = model.jacobian ? (t, s) => model.jacobian(t, s) : numericJacobian(model);
  const state6 = new Float64Array(6), d6 = new Float64Array(6);
  const derivative = (t, y, out) => {
    for (let i = 0; i < 6; i++) state6[i] = y[i];
    model.derivative(t, state6, d6);
    for (let i = 0; i < 6; i++) out[i] = d6[i];
    const A = jacobian(t, state6);
    // dPhi/dt = A Phi, Phi stored row-major in y[6..41].
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      let sum = 0; for (let k = 0; k < 6; k++) sum += A[i][k] * y[6 + k * 6 + j];
      out[6 + i * 6 + j] = sum;
    }
    return out;
  };
  const y0 = new Float64Array(42); y0.set(initialState);
  for (let i = 0; i < 6; i++) y0[6 + i * 7] = 1;
  const result = integrate({ ...options, derivative, initialState: y0, t0, t1, rtol, atol,
    stepLimit: model.stepLimit ? (t, y) => model.stepLimit(t, y.slice(0, 6)) : undefined,
    events: (model.events ?? []).map(e => ({ ...e, evaluate: (t, y) => e.evaluate(t, y.slice(0, 6)) })) });
  const y = result.finalState;
  return Object.freeze({ status: result.status, finalTime: result.finalTime, finalState: Array.from(y.slice(0, 6)),
    stm: Array.from({ length: 6 }, (_, i) => Array.from(y.slice(6 + i * 6, 12 + i * 6))) });
}

function numericJacobian(model) {
  const plus = new Float64Array(6), minus = new Float64Array(6), dp = new Float64Array(6), dm = new Float64Array(6);
  return (t, s) => {
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0));
    for (let j = 0; j < 6; j++) {
      const h = 1e-7 * Math.max(1, Math.abs(s[j]));
      plus.set(s); minus.set(s); plus[j] += h; minus[j] -= h;
      model.derivative(t, plus, dp); model.derivative(t, minus, dm);
      for (let i = 0; i < 6; i++) A[i][j] = (dp[i] - dm[i]) / (2 * h);
    }
    return A;
  };
}

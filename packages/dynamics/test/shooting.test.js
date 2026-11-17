import test from 'node:test';
import assert from 'node:assert/strict';
import { createCR3BP, createSystem, createPointMassModel, propagate, propagateSTM, multipleShooting, blockTridiagonalSolve, GM } from '../src/index.js';

// Published Earth-Moon (3,3) cycler (Ross & Roberts-Tsoukkas 2026, Table I); see docs/08-cycler-preset.md.
const system = createSystem({ id: 'ross-2026', mu: 0.012150584270572, lengthKm: 384400, timeSeconds: 27.321661 * 86400 / (2 * Math.PI) });
const model = createCR3BP(system), x0 = -0.322477620583087, C = 3.183379082910527, T = 19.503763587070285;
const seed = [x0, 0, 0, 0, -Math.sqrt(model.jacobi([x0, 0, 0, 0, 0, 0]) - C), 0];
const numeric = (m, t, s) => Array.from({ length: 6 }, (_, j) => {
  const h = 1e-6 * Math.max(1, Math.abs(s[j])), p = [...s], q = [...s]; p[j] += h; q[j] -= h;
  const a = m.derivative(t, p), b = m.derivative(t, q); return Array.from(a, (v, i) => (v - b[i]) / (2 * h));
}).reduce((A, col, j) => { col.forEach((v, i) => A[i][j] = v); return A; }, Array.from({ length: 6 }, () => new Array(6)));

test('analytic Jacobians match finite differences (CR3BP and dated point masses)', () => {
  const s = [0.8, 0.1, 0.05, 0.02, 0.3, -0.01];
  const A = model.jacobian(0, s), N = numeric(model, 0, s);
  A.forEach((row, i) => row.forEach((v, j) => assert.ok(Math.abs(v - N[i][j]) < 1e-6 * Math.max(1, Math.abs(v)), `cr3bp ${i},${j}`)));
  const pm = createPointMassModel({ id: 'test', frame: 'test', timeScale: 'test', originBodyId: 'earth', bodies: [
    { id: 'earth', gm: GM.earth, stateAt: () => [0, 0, 0, 0, 0, 0] },
    { id: 'moon', gm: GM.moon, stateAt: t => [384400 * Math.cos(t * 2.66e-6), 384400 * Math.sin(t * 2.66e-6), 0, 0, 1.02, 0] }] });
  const ps = [300000, 50000, 2000, -0.5, 0.8, 0.01], PA = pm.jacobian(1000, ps), PN = numeric(pm, 1000, ps);
  PA.forEach((row, i) => row.forEach((v, j) => assert.ok(Math.abs(v - PN[i][j]) < 1e-6 * Math.abs(v) + 1e-15, `point-mass ${i},${j}: ${v} vs ${PN[i][j]}`)));
});

test('STM agrees with finite differences of full propagations along the cycler', () => {
  const t1 = 1.5, r = propagateSTM(model, { initialState: seed, t1, rtol: 1e-12, atol: 1e-14 });
  for (let j = 0; j < 6; j++) {
    const h = 1e-6, p = [...seed], q = [...seed]; p[j] += h; q[j] -= h;
    const a = propagate(model, { initialState: p, t1, rtol: 1e-12, atol: 1e-14 }).finalState, b = propagate(model, { initialState: q, t1, rtol: 1e-12, atol: 1e-14 }).finalState;
    for (let i = 0; i < 6; i++) { const fd = (a[i] - b[i]) / (2 * h); assert.ok(Math.abs(fd - r.stm[i][j]) < 1e-5 * Math.max(1, Math.abs(fd)), `stm ${i},${j}: ${r.stm[i][j]} vs ${fd}`); }
  }
});

test('block tridiagonal solve matches a dense solve', () => {
  let seedValue = 7; const rand = () => (seedValue = (seedValue * 16807) % 2147483647) / 2147483647 - .5;
  const n = 5, P = Array.from({ length: n + 1 }, () => Array.from({ length: 6 }, () => Array.from({ length: 6 }, rand)));
  const T6 = A => A[0].map((_, j) => A.map(r => r[j])), mm = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
  const D = P.slice(0, n).map(p => mm(p, T6(p)).map((r, i) => r.map((v, j) => v + (i === j))));
  const U = P.slice(1, n).map(p => T6(p).map(r => r.map(v => -v))), b = Array.from({ length: n }, () => Array.from({ length: 6 }, rand));
  const x = blockTridiagonalSolve(D, U, b);
  for (let i = 0; i < n; i++) for (let a = 0; a < 6; a++) {
    let s = D[i][a].reduce((t, v, k) => t + v * x[i][k], 0);
    if (i < n - 1) s += U[i][a].reduce((t, v, k) => t + v * x[i + 1][k], 0);
    if (i > 0) s += U[i - 1].reduce((t, row, k) => t + row[a] * x[i - 1][k], 0);
    assert.ok(Math.abs(s - b[i][a]) < 1e-10);
  }
});

test('multiple shooting recovers a continuous cycler from perturbed patch points', () => {
  const N = 40, times = Array.from({ length: N }, (_, i) => i * T / (N - 1)), truth = propagate(model, { initialState: seed, t1: T, rtol: 1e-12, atol: 1e-14 });
  let v = 11; const rand = () => ((v = (v * 48271) % 2147483647) / 2147483647 - .5);
  const guess = times.map(t => Array.from(truth.stateAt(t), (x, k) => x + (k < 3 ? 2e-4 : 2e-4) * rand()));
  const result = multipleShooting({ times, states: guess, scale: [1, 1], positionTolerance: 1e-10, velocityTolerance: 1e-10,
    segment: (_i, s, a, b) => propagateSTM(model, { initialState: s, t0: a, t1: b, rtol: 1e-12, atol: 1e-14 }) });
  assert.equal(result.converged, true); assert.ok(result.iterations <= 8, `${result.iterations} iterations`);
  assert.ok(result.history[0].maxPosition > 1e-4 && result.history.at(-1).maxPosition < 1e-10);
  // The minimum-norm solution stays near the published orbit (perturbations were ~1e-4 DU).
  const drift = Math.max(...result.states.map((s, i) => Math.hypot(...s.slice(0, 3).map((x, k) => x - truth.stateAt(times[i])[k]))));
  assert.ok(drift < 2e-3, `drift ${drift} DU`);
});

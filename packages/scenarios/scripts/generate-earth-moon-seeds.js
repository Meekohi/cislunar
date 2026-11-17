// Offline adaptation of published dimensionless seeds to the shared mass ratio.
// This is local half-period symmetry shooting, not a general orbit-design solver.
import { writeFileSync } from 'node:fs';
import { createCR3BP, propagate } from '@cislunar/dynamics';
import { getPreset, PRESETS } from '../src/presets.js';
import { SATELLITE_SYSTEM } from '../src/body-orbits.js';
const model = createCR3BP(SATELLITE_SYSTEM);
const solver = { rtol: 2e-13, atol: 2e-15 };
function linearSolve(matrix, rhs) {
  const a = matrix.map((row, i) => [...row, rhs[i]]), n = rhs.length;
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i][k]) > Math.abs(a[pivot][k])) pivot = i;
    [a[k], a[pivot]] = [a[pivot], a[k]];
    if (Math.abs(a[k][k]) < 1e-14) throw new Error('Singular shooting Jacobian');
    const divisor = a[k][k];
    for (let j = k; j <= n; j++) a[k][j] /= divisor;
    for (let i = 0; i < n; i++) if (i !== k) {
      const factor = a[i][k];
      for (let j = k; j <= n; j++) a[i][j] -= factor * a[k][j];
    }
  }
  return a.map(row => row[n]);
}
function correct(id) {
  const original = getPreset(id), spatial = Math.abs(original.state[2]) > 1e-8, vertical = Math.abs(original.state[5]) > 1e-8;
  const seed = [...original.state]; seed[1] = seed[3] = 0;
  if (vertical) seed[2] = 0; else seed[5] = 0;
  if (!spatial && !vertical) seed[2] = 0;
  const axes = spatial || vertical ? [0, 4] : [4], constraints = spatial ? [1, 3, 5] : vertical ? [1, 2, 3] : [1, 3];
  let parameters = [...axes.map(i => seed[i]), original.duration / 2];
  function evaluate(p) {
    const state = [...seed]; axes.forEach((axis, i) => { state[axis] = p[i]; });
    const result = propagate(model, { ...solver, initialState: state, t1: p.at(-1) });
    if (result.status !== 'finished') throw new Error(`${id}: shooting arc hit a body`);
    return { state, residual: constraints.map(i => result.finalState[i]) };
  }
  let iterations = 0;
  for (; iterations < 10; iterations++) {
    const { residual } = evaluate(parameters);
    if (Math.max(...residual.map(Math.abs)) < 2e-10) break;
    const columns = parameters.map((v, j) => {
      const h = 1e-7 * Math.max(1, Math.abs(v)), plus = [...parameters], minus = [...parameters];
      plus[j] += h; minus[j] -= h;
      const a = evaluate(plus).residual, b = evaluate(minus).residual;
      return a.map((x, i) => (x - b[i]) / (2 * h));
    });
    const jacobian = residual.map((_, i) => columns.map(col => col[i]));
    const delta = linearSolve(jacobian, residual.map(x => -x));
    parameters = parameters.map((x, i) => x + delta[i]);
  }
  if (iterations === 10) throw new Error(`${id}: correction did not converge`);
  const { state, residual } = evaluate(parameters), duration = 2 * parameters.at(-1);
  const full = propagate(model, { ...solver, initialState: state, t1: duration });
  const positionClosureKm = Math.hypot(...full.finalState.slice(0, 3).map((v, i) => v - state[i])) * SATELLITE_SYSTEM.lengthKm;
  const velocityClosureKmS = Math.hypot(...full.finalState.slice(3).map((v, i) => v - state[i + 3])) * SATELLITE_SYSTEM.velocityKmS;
  if (full.status !== 'finished' || positionClosureKm > .01 || velocityClosureKmS > 1e-7) throw new Error(`${id}: full-period closure failed`);
  console.log(id, { iterations, durationDays: duration * SATELLITE_SYSTEM.timeSeconds / 86400, positionClosureKm, velocityClosureKmS });
  return { id, state, duration, original: { system: original.system, state: original.state, duration: original.duration },
    correction: { method: 'Newton shooting with central finite differences; enforce symmetry at half period', constraints,
      residualTolerance: 2e-10, heldFixed: spatial ? 'z0' : vertical ? 'vz0' : 'x0', iterations, solver, halfPeriodResidual: residual, positionClosureKm, velocityClosureKmS } };
}
const result = { schemaVersion: 1, system: SATELLITE_SYSTEM,
  description: 'Published dimensionless geometry adapted to shared Earth-Moon CR3BP; dimensional source trajectories are not preserved.',
  seeds: ['earth-moon-halo', 'earth-moon-cycler-33', ...PRESETS.filter(p => p.periodic).map(p => p.id)].map(correct) };
writeFileSync(new URL('../data/earth-moon-common-seeds.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');

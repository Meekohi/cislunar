/** Multiple shooting with minimum-norm Newton updates.
 *
 * Unknowns: patch states X_0..X_{N-1} at fixed times t_0..t_{N-1}. Constraints: continuity
 * F_i = phi(X_i; t_i -> t_{i+1}) - X_{i+1} = 0 for i = 0..N-2. The system is underdetermined
 * (6N unknowns, 6(N-1) equations); each step takes the minimum-norm correction in scaled
 * variables, dz = -J^T (J J^T)^-1 F. J J^T is block tridiagonal (6x6 blocks), solved by block
 * elimination in O(N). A backtracking line search halves steps that increase the defect.
 *
 * segment(i, state, t0, t1) -> { finalState, stm } (stm: 6x6 nested rows).
 * scale: [position, velocity] scales for the minimum-norm metric (e.g. km and km/s).
 * freeVelocityNodes: optional node indices (1..N-2) where only position continuity is required; the
 *   remaining velocity jump there is an impulsive burn (returned in `burns`).
 * weights: optional per-patch multipliers of scale (< 1 makes that patch costlier to move,
 *   e.g. to keep the free ends of a trajectory from absorbing most of the correction).
 * Returns { states, converged, iterations, history: [{ maxPosition, maxVelocity }], defects }.
 */
export function multipleShooting({ times, states, segment, scale = [1, 1], weights = null, freeVelocityNodes = [], positionTolerance = 1e-3, velocityTolerance = 1e-6,
  maxIterations = 25, onIteration = () => {} }) {
  const N = states.length;
  if (N < 2 || times.length !== N) throw new RangeError('Need at least two patch points with matching times');
  let X = states.map(s => Array.from(s));
  const base = [scale[0], scale[0], scale[0], scale[1], scale[1], scale[1]];
  const Sp = Array.from({ length: N }, (_, i) => base.map(x => x * (weights ? weights[i] : 1)));
  const evaluate = Xs => {
    const segs = [];
    for (let i = 0; i < N - 1; i++) {
      const r = segment(i, Xs[i], times[i], times[i + 1]);
      if (!r || !r.finalState.every(Number.isFinite)) return null;
      segs.push({ ...r, defect: r.finalState.map((x, k) => x - Xs[i + 1][k]) });
    }
    return segs;
  };
  const measure = segs => ({ maxPosition: Math.max(...segs.map(s => Math.hypot(s.defect[0], s.defect[1], s.defect[2]))),
    maxVelocity: Math.max(0, ...segs.filter((_, i) => !free.has(i + 1)).map(s => Math.hypot(s.defect[3], s.defect[4], s.defect[5]))) });
  // Constrained components of segment i's defect (all 6, or position only at a free-velocity node).
  const free = new Set(freeVelocityNodes), rows = Array.from({ length: N - 1 }, (_, i) => free.has(i + 1) ? [0, 1, 2] : [0, 1, 2, 3, 4, 5]);
  const norm = segs => Math.sqrt(segs.reduce((sum, s, i) => sum + rows[i].reduce((t, k) => t + (s.defect[k] / Sp[i + 1][k]) ** 2, 0), 0));
  let segs = evaluate(X);
  if (!segs) throw new Error('Initial guess could not be propagated');
  const history = [measure(segs)];
  onIteration({ iteration: 0, ...history[0] });
  let iteration = 0;
  while (!(history.at(-1).maxPosition < positionTolerance && history.at(-1).maxVelocity < velocityTolerance) && iteration < maxIterations) {
    iteration++;
    // Scaled blocks: P_i = E_i S_{i+1}^-1 Phi_i S_i (E_i selects the constrained rows), scaled defect
    // f_i = E_i S_{i+1}^-1 F_i; the node-(i+1) block of row group i is -E_i.
    const P = segs.map((s, i) => rows[i].map(a => s.stm[a].map((v, b) => v * Sp[i][b] / Sp[i + 1][a])));
    const f = segs.map((s, i) => rows[i].map(k => s.defect[k] / Sp[i + 1][k]));
    // (J J^T): diagonal D_i = P_i P_i^T + I, off-diagonal (i, i+1) = -E_i P_{i+1}^T.
    const D = P.map(p => add(mulT(p, p), identityN(p.length)));
    const U = P.slice(1).map((p, i) => rows[i].map(a => p.map(r => -r[a])));
    const y = blockTridiagonalSolve(D, U, f.map(v => v.map(x => -x)));
    // dz = J^T y: dz_i = P_i^T y_i - E_{i-1}^T y_{i-1}.
    const dz = Array.from({ length: N }, (_, i) => {
      const v = new Array(6).fill(0);
      if (i < N - 1) for (let a = 0; a < 6; a++) for (let b = 0; b < P[i].length; b++) v[a] += P[i][b][a] * y[i][b];
      if (i > 0) rows[i - 1].forEach((k, b) => { v[k] -= y[i - 1][b]; });
      return v;
    });
    const before = norm(segs);
    let lambda = 1, accepted = null;
    for (let tries = 0; tries < 8; tries++, lambda /= 2) {
      const trial = X.map((x, i) => x.map((v, k) => v + lambda * dz[i][k] * Sp[i][k]));
      const trialSegs = evaluate(trial);
      if (trialSegs && norm(trialSegs) < before) { accepted = { X: trial, segs: trialSegs }; break; }
    }
    if (!accepted) break;
    X = accepted.X; segs = accepted.segs;
    history.push(measure(segs));
    onIteration({ iteration, step: lambda, ...history.at(-1) });
  }
  const last = history.at(-1);
  const burns = [...free].sort((a, b) => a - b).map(node => ({ node, time: times[node], dv: segs[node - 1].defect.slice(3).map(x => -x) }));
  return { states: X, converged: last.maxPosition < positionTolerance && last.maxVelocity < velocityTolerance, iterations: iteration, history, defects: segs.map(s => s.defect), burns };
}

// Block tridiagonal symmetric solve: D (diagonal blocks), U (super-diagonal blocks, sub = U^T), b (vectors).
export function blockTridiagonalSolve(D, U, b) {
  const n = D.length, Dp = [], bp = [];
  Dp[0] = D[0].map(r => [...r]); bp[0] = [...b[0]];
  for (let i = 1; i < n; i++) {
    const L = matmul(transpose(U[i - 1]), inverse(Dp[i - 1]));
    Dp[i] = sub(D[i], matmul(L, U[i - 1]));
    bp[i] = b[i].map((v, a) => v - L[a].reduce((s, l, k) => s + l * bp[i - 1][k], 0));
  }
  const x = new Array(n);
  x[n - 1] = solve(Dp[n - 1], bp[n - 1]);
  for (let i = n - 2; i >= 0; i--) {
    const rhs = bp[i].map((v, a) => v - U[i][a].reduce((s, u, k) => s + u * x[i + 1][k], 0));
    x[i] = solve(Dp[i], rhs);
  }
  return x;
}
const identityN = n => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));
const transpose = A => A[0].map((_, j) => A.map(r => r[j]));
const matmul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const mulT = (A, B) => A.map(r => B.map(q => r.reduce((s, v, k) => s + v * q[k], 0)));
const add = (A, B) => A.map((r, i) => r.map((v, j) => v + B[i][j]));
const sub = (A, B) => A.map((r, i) => r.map((v, j) => v - B[i][j]));
const scaleM = (A, k) => A.map(r => r.map(v => v * k));
function solve(A, b) { // Gaussian elimination with partial pivoting
  const n = A.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (M[c][c] === 0) throw new Error('Singular block in shooting solve');
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}
function inverse(A) { const n = A.length; return transpose(Array.from({ length: n }, (_, j) => solve(A, Array.from({ length: n }, (_, i) => +(i === j))))); }

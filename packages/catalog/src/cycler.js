// Idealized (CR3BP) trajectories in the dated Earth-Moon-Sun model.
//
// The CR3BP's rotating frame is identified with the *actual* Moon at each instant ("pulsating"
// synodic frame): +x toward the Moon, +z along its orbital angular momentum, length unit = the
// instantaneous Earth-Moon distance L(t), and canonical time advancing at the instantaneous angular
// rate n(t) = |r x v| / r^2. Positions are Earth-centered in the catalog's J2000-like axes.
import { createCR3BP, createSystem, createPointMassModel, propagate, propagateSTM, multipleShooting, GM } from '@cislunar/dynamics';

const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = a => { const m = Math.hypot(...a); return a.map(x => x / m); };

// Rotating-frame geometry at time t: Q (rows = rotating axes in inertial coordinates), its time
// derivative (central difference), L, dL/dt and n.
export function synodicFrame(moon, t, h = 60000) {
  const basis = s => { const r = s.slice(0, 3), x = unit(r), z = unit(cross(r, s.slice(3, 6))); return [x, cross(z, x), z]; };
  const s = moon.stateAt(t), r = s.slice(0, 3), v = s.slice(3, 6), L = Math.hypot(...r);
  const tA = Math.max(moon.start, t - h), tB = Math.min(moon.end, t + h);
  const QA = basis(moon.stateAt(tA)), QB = basis(moon.stateAt(tB)), dt = (tB - tA) / 1000;
  return { Q: basis(s), Qdot: QA.map((row, i) => row.map((x, j) => (QB[i][j] - x) / dt)), L, Ldot: (r[0]*v[0] + r[1]*v[1] + r[2]*v[2]) / L,
    n: Math.hypot(...cross(r, v)) / (L * L) };
}
const QT = (Q, v) => [0, 1, 2].map(j => Q[0][j]*v[0] + Q[1][j]*v[1] + Q[2][j]*v[2]); // Q^T v
const Qv = (Q, v) => Q.map(row => row[0]*v[0] + row[1]*v[1] + row[2]*v[2]);

// CR3BP barycentric canonical state -> Earth-centered J2000-like km, km/s at UTC ms t.
export function cr3bpToEphemeris(q, t, { mu, moon, frame = synodicFrame(moon, t) }) {
  const { Q, Qdot, L, Ldot, n } = frame, rho = [q[0] + mu, q[1], q[2]], drho = q.slice(3, 6);
  const R = QT(Q, rho).map(x => x * L), a = QT(Q, rho), b = QT(Qdot, rho), c = QT(Q, drho);
  return [...R, ...a.map((x, i) => Ldot * x + L * b[i] + L * n * c[i])];
}
// Inverse of cr3bpToEphemeris.
export function ephemerisToCr3bp(X, t, { mu, moon, frame = synodicFrame(moon, t) }) {
  const { Q, Qdot, L, Ldot, n } = frame, rho = Qv(Q, X.slice(0, 3)).map(x => x / L);
  const QQd = Qv(Q, QT(Qdot, rho)), w = Qv(Q, X.slice(3, 6));
  return [rho[0] - mu, rho[1], rho[2], ...w.map((x, i) => (x - Ldot * rho[i] - L * QQd[i]) / (L * n))];
}

// Canonical synodic time tau(t) = integral of n(t') dt' from t0 (trapezoid on a 10-minute grid;
// n varies smoothly, so the error is far below the corrector's tolerances).
export function synodicClock(moon, t0, t1, stepMs = 600000) {
  const steps = Math.max(1, Math.ceil((t1 - t0) / stepMs)), h = (t1 - t0) / steps, times = [t0], taus = [0];
  let previous = synodicFrame(moon, t0).n;
  for (let i = 1; i <= steps; i++) {
    const t = t0 + i * h, n = synodicFrame(moon, t).n;
    times.push(t); taus.push(taus.at(-1) + h / 1000 * (previous + n) / 2); previous = n;
  }
  return { tauAt(t) { let lo = 0, hi = times.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
    const f = (t - times[lo]) / (times[hi] - times[lo] || 1); return taus[lo] + f * (taus[hi] - taus[lo]); }, end: taus.at(-1) };
}

// The catalog's dated Earth-centered model (Earth, Moon, Sun point masses with indirect terms).
// sunScale multiplies the Sun's GM (continuation from 0 to 1).
export function datedModel(moon, sun, sunScale = 1) {
  return createPointMassModel({ id: 'dated-earth-moon-sun', frame: 'Earth-centered J2000-like / ICRF alignment', timeScale: 'UTC seconds since epoch', originBodyId: 'earth', bodies: [
    { id: 'earth', gm: GM.earth, radiusKm: 6378.1363, stateAt: () => [0, 0, 0, 0, 0, 0] },
    { id: 'moon', gm: GM.moon, radiusKm: 1737.4, stateAt: t => moon.stateAt(t * 1000) },
    ...(sun && sunScale > 0 ? [{ id: 'sun', gm: GM.sun * sunScale, radiusKm: 695700, stateAt: t => sun.stateAt(t * 1000) }] : []),
  ] });
}

// A circular Moon consistent with the CR3BP (radius 384,400 km, rate sqrt(G(Me+Mm)/L^3)), in the real
// Moon's orbital plane and phase at t0. With it and no Sun, a mapped CR3BP solution is exact.
export function circularMoon(moon, t0) {
  const L = 384400, n = Math.sqrt((GM.earth + GM.moon) / L ** 3), { Q } = synodicFrame(moon, t0);
  return { start: moon.start, end: moon.end, stateAt(t) {
    const a = n * (t - t0) / 1000, c = Math.cos(a), s = Math.sin(a);
    return [...[0, 1, 2].map(j => L * (c * Q[0][j] + s * Q[1][j])), ...[0, 1, 2].map(j => L * n * (-s * Q[0][j] + c * Q[1][j]))];
  } };
}
// Moon blended between the circular model (eps = 0) and the real ephemeris (eps = 1).
export function blendedMoon(moon, circular, eps) {
  return { start: moon.start, end: moon.end, stateAt: t => { const a = circular.stateAt(t), b = moon.stateAt(t); return a.map((x, i) => x + eps * (b[i] - x)); } };
}

// First guess: the CR3BP trajectory from `seed`, mapped into the dated frame at patch points every
// patchSeconds from t0 for durationSeconds. `states` use the circular Moon (exact at continuation
// eps = 0); `reference` is the idealized pattern drawn in the real Moon's frame, for display.
// Patch times adapt to the local dynamical timescale (distance / relative speed to the Moon and to
// Earth along the idealized path), clamped to [minPatchSeconds, patchSeconds], so close flybys get
// short segments whose linearisation Newton can follow.
export function cyclerGuess({ seed, mu, moon, t0, durationSeconds, patchSeconds = 43200, minPatchSeconds = 1800, timescaleFactor = 2, sampleSeconds = 1800 }) {
  const t1 = t0 + durationSeconds * 1000;
  if (t0 < moon.start || t1 > moon.end) throw new RangeError('Cycler window outside ephemeris coverage');
  const n0 = Math.sqrt((GM.earth + GM.moon) / 384400 ** 3);
  const realClock = synodicClock(moon, t0, t1), canonicalEnd = Math.max(realClock.end, durationSeconds * n0);
  const model = createCR3BP(createSystem({ id: 'cycler-guess', mu, lengthKm: 384400, timeSeconds: 1 }));
  const ideal = propagate(model, { initialState: seed, t1: canonicalEnd, rtol: 1e-12, atol: 1e-14 });
  const idealAt = tau => Array.from(ideal.stateAt(Math.min(Math.max(tau, 0), ideal.finalTime)));
  const mapped = t => cr3bpToEphemeris(idealAt(realClock.tauAt(t)), t, { mu, moon });
  const times = [t0];
  while (times.at(-1) < t1) {
    const t = times.at(-1), s = mapped(t), m = moon.stateAt(t);
    const local = Math.min(Math.hypot(s[0] - m[0], s[1] - m[1], s[2] - m[2]) / Math.max(.05, Math.hypot(s[3] - m[3], s[4] - m[4], s[5] - m[5])),
      Math.hypot(s[0], s[1], s[2]) / Math.max(.05, Math.hypot(s[3], s[4], s[5])));
    const step = Math.min(patchSeconds, Math.max(minPatchSeconds, timescaleFactor * local)) * 1000;
    times.push(t1 - t < 1.5 * step ? t1 : t + step);
  }
  const reference = [];
  for (let t = t0; t <= t1; t += sampleSeconds * 1000) reference.push([t, ...mapped(t)]);
  // states: the idealized pattern in the real Moon's frame (the comparison reference and first guess).
  return { times, states: times.map(mapped), reference, canonicalDuration: realClock.end, idealStatus: ideal.status, moonAt: t => moon.stateAt(t) };
}

// Level 1 (position continuity): keep patch positions, and for each segment solve for the departure
// velocity reaching the next patch position (Newton on the STM's position-from-velocity block).
// Returns { states (departure states), burns: [{ time, dv: [3] km/s }] at interior patches } or null.
export function targetSegments({ model, times, positions, velocities, tolerance = 1e-3, maxIterations = 15 }) {
  const states = [], arrivals = [];
  for (let i = 0; i < times.length - 1; i++) {
    let v = [...velocities[i]], ok = false, arrival = null;
    for (let k = 0; k < maxIterations; k++) {
      const r = propagateSTM(model, { initialState: [...positions[i], ...v], t0: times[i], t1: times[i + 1], rtol: 1e-11, atol: 1e-9 });
      if (r.status !== 'finished') return null;
      const miss = [0, 1, 2].map(a => r.finalState[a] - positions[i + 1][a]);
      arrival = r.finalState;
      if (Math.hypot(...miss) < tolerance) { ok = true; break; }
      const B = [0, 1, 2].map(a => [3, 4, 5].map(b => r.stm[a][b])), dv = solve3(B, miss.map(x => -x));
      if (!dv.every(Number.isFinite)) return null;
      v = v.map((x, a) => x + dv[a]);
    }
    if (!ok) return null;
    states.push([...positions[i], ...v]); arrivals.push(arrival);
  }
  states.push([...positions.at(-1), ...arrivals.at(-1).slice(3)]);
  const burns = [];
  for (let i = 1; i < times.length - 1; i++) burns.push({ time: times[i], dv: [0, 1, 2].map(a => states[i][3 + a] - arrivals[i - 1][3 + a]) });
  return { states, burns };
}
function distanceTo(guess, center, i) {
  const s = guess.states[i]; if (center === 'earth') return Math.hypot(s[0], s[1], s[2]);
  const m = guess.moonAt(guess.times[i]); return Math.hypot(s[0] - m[0], s[1] - m[1], s[2] - m[2]);
}
function solve3(A, b) {
  const det = M => M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1]) - M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0]) + M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0]);
  const D = det(A); return [0, 1, 2].map(c => det(A.map((row, i) => row.map((x, j) => j === c ? b[i] : x))) / D);
}

// Correct the idealized pattern in the dated Earth-Moon-Sun model with a two-level corrector:
//  1) position continuity with burns at the patch points (always solvable segment by segment);
//  2) from there, full position+velocity continuity by multiple shooting (minimum-norm Newton) to
//     remove the burns. If (2) converges the trajectory is ballistic; otherwise the level-1
//     trajectory and its total delta-v are returned.
export function correctCycler({ guess, moon, sun, positionTolerance = 1e-3, velocityTolerance = 1e-6, sampleSeconds = 600, onIteration = () => {}, maxIterations = 25 }) {
  const times = guess.times.map(t => t / 1000), full = datedModel(moon, sun); // model time: UTC seconds
  onIteration({ stage: 'targeting', iteration: 0 });
  const level1 = targetSegments({ model: full, times, positions: guess.states.map(s => s.slice(0, 3)), velocities: guess.states.map(s => s.slice(3)) });
  const segment = (_i, st, a, b) => { const r = propagateSTM(full, { initialState: st, t0: a, t1: b, rtol: 1e-11, atol: 1e-9 }); return r.status === 'finished' ? r : null; };
  let shooting = null;
  try { shooting = multipleShooting({ times, states: level1 ? level1.states : guess.states, segment, scale: [384400, 1.0245], positionTolerance, velocityTolerance, maxIterations,
    onIteration: it => onIteration({ stage: 'ballistic', ...it }) }); } catch { shooting = null; }
  const ballistic = !!shooting?.converged, attempts = [{ strategy: 'ballistic', iterations: shooting?.iterations ?? 0, converged: ballistic }];
  // 3) Few burns: velocity jumps allowed only at the idealized pattern's Earth perigees, then also at its
  //    perilunes; continuity everywhere else.
  let fewBurns = null;
  if (!ballistic) {
    const minima = center => guess.states.map((st, i) => i).filter(i => i > 0 && i < times.length - 1 && distanceTo(guess, center, i) < distanceTo(guess, center, i - 1) && distanceTo(guess, center, i) <= distanceTo(guess, center, i + 1));
    const earthNodes = minima('earth'), moonNodes = minima('moon');
    for (const [label, nodes] of [['burns at Earth perigees', earthNodes], ['burns at perigees and perilunes', [...new Set([...earthNodes, ...moonNodes])].sort((a, b) => a - b)]]) {
      if (!nodes.length) continue;
      let r = null;
      try { r = multipleShooting({ times, states: level1 ? level1.states : guess.states, segment, scale: [384400, 1.0245], freeVelocityNodes: nodes, positionTolerance, velocityTolerance, maxIterations,
        onIteration: it => onIteration({ stage: label, ...it }) }); } catch { r = null; }
      attempts.push({ strategy: label, nodes: nodes.length, iterations: r?.iterations ?? 0, converged: !!r?.converged });
      if (r?.converged) { fewBurns = r; break; }
    }
  }
  if (!ballistic && !fewBurns && !level1) throw new Error('Neither ballistic correction nor burn targeting succeeded for this window');
  const result = ballistic ? shooting : fewBurns ?? { states: level1.states, history: [{ maxPosition: 0, maxVelocity: 0 }] };
  const burns = ballistic ? [] : fewBurns ? fewBurns.burns.map(b => ({ time: b.time * 1000, dvMs: Math.hypot(...b.dv) * 1000 })) :
    level1.burns.map(b => ({ time: b.time * 1000, dvMs: Math.hypot(...b.dv) * 1000 })).filter(b => b.dvMs > 1e-3);
  if (!ballistic && !fewBurns) attempts.push({ strategy: 'burns at every patch point', converged: true });
  const continuation = attempts, eps = 1;
  const model = full;
  const samples = [];
  for (let i = 0; i < times.length - 1; i++) {
    const p = propagate(model, { initialState: result.states[i], t0: times[i], t1: times[i + 1], rtol: 1e-11, atol: 1e-9 });
    for (let t = times[i]; t < Math.min(times[i + 1], p.finalTime); t += sampleSeconds) samples.push([t * 1000, ...p.stateAt(t)]);
  }
  samples.push([times.at(-1) * 1000, ...result.states.at(-1)]);
  // Deviation from the idealized pattern and closest lunar approach (real vs idealized).
  const refAt = t => { const r = guess.reference, i = Math.min(r.length - 1, Math.max(0, Math.round((t - r[0][0]) / (r[1][0] - r[0][0])))); return r[i]; };
  let maxDeviation = 0, sumDeviation = 0, closest = Infinity, closestIdeal = Infinity;
  for (const s of samples) {
    const ref = refAt(s[0]); const d = Math.hypot(s[1] - ref[1], s[2] - ref[2], s[3] - ref[3]); maxDeviation = Math.max(maxDeviation, d); sumDeviation += d;
    const m = moon.stateAt(s[0]); closest = Math.min(closest, Math.hypot(s[1] - m[0], s[2] - m[1], s[3] - m[2]) - 1737.4);
  }
  for (const r of guess.reference) { const m = moon.stateAt(r[0]); closestIdeal = Math.min(closestIdeal, Math.hypot(r[1] - m[0], r[2] - m[1], r[3] - m[2]) - 1737.4); }
  return { converged: true, ballistic, strategy: attempts.findLast(a => a.converged)?.strategy, burns, totalDeltaVms: burns.reduce((s, b) => s + b.dvMs, 0), eps, continuation, iterations: shooting?.iterations ?? 0, history: result.history, samples, patch: { times: guess.times, states: result.states },
    stats: { maxDeviationKm: maxDeviation, meanDeviationKm: sumDeviation / samples.length, closestLunarAltitudeKm: closest, closestLunarAltitudeIdealKm: closestIdeal,
      maxPositionDefectKm: result.history.at(-1).maxPosition, maxVelocityDefectKmS: result.history.at(-1).maxVelocity, segments: times.length - 1 } };
}

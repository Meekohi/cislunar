import { callable, finite, label, nonnegative, positive, vector } from './validation.js';

// Dormand–Prince 5(4) tableau; Shampine quartic continuous extension.
// Mathematical coefficients and references are recorded in NOTICE.md.
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const A = [[], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]];
const E = [-71 / 57600, 0, 71 / 16695, -71 / 1920, 17253 / 339200, -22 / 525, 1 / 40];
const P = [
  [1, -8048581381 / 2820520608, 8663915743 / 2820520608, -12715105075 / 11282082432],
  [0, 0, 0, 0],
  [0, 131558114200 / 32700410799, -68118460800 / 10900136933, 87487479700 / 32700410799],
  [0, -1754552775 / 470086768, 14199869525 / 1410260304, -10690763975 / 1880347072],
  [0, 127303824393 / 49829197408, -318862633887 / 49829197408, 701980252875 / 199316789632],
  [0, -282668133 / 205662961, 2019193451 / 616988883, -1453857185 / 822651844],
  [0, 40617522 / 29380423, -110615467 / 29380423, 69997945 / 29380423],
];

export class IntegrationError extends Error {
  constructor(message, time, state, stats) {
    super(message);
    this.name = 'IntegrationError';
    this.time = time;
    this.state = Float64Array.from(state);
    this.stats = Object.freeze({ ...stats });
  }
}

function interpolate(segment, time) {
  if (time === segment.start) return segment.y0.slice();
  if (time === segment.end) return segment.y1.slice();
  const theta = (time - segment.start) / segment.h;
  return Float64Array.from(segment.y0, (v, i) => {
    const j = 4 * i, q = segment.q;
    return v + theta * (q[j] + theta * (q[j + 1] + theta * (q[j + 2] + theta * q[j + 3])));
  });
}

function eventValue(event, t, y) {
  return finite(event.evaluate(t, y), `event ${event.name}`);
}

function locate(event, segment, leftValue, rightValue, tolerance) {
  if (rightValue === 0) return segment.end;
  let a = segment.start, b = segment.end, fa = leftValue;
  for (let i = 0; i < 100; i++) {
    const m = a + (b - a) / 2;
    if (m === a || m === b || Math.abs(b - a) <= tolerance) break;
    const fm = eventValue(event, m, interpolate(segment, m));
    if (fm === 0) return m;
    if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
  }
  return a + (b - a) / 2;
}

/** Integrate y'=f(t,y) with independent adaptive steps and retained dense output.
 * derivative(t, state, out) MUST fill out and must not mutate state.
 * Event direction is with respect to increasing physical time, including backward solves.
 */
function* integrationSteps({ derivative, initialState, t0 = 0, t1, rtol = 1e-10, atol = 1e-12,
  initialStep, maxStep = Infinity, minStep = 0, maxSteps = 100000,
  events = [], eventTimeTolerance = 1e-11, stepLimit, signal } = {}, continuous = false) {
  callable(derivative, 'derivative');
  if (!initialState?.length) throw new TypeError('initialState must be nonempty');
  const n = initialState.length;
  vector(initialState, n); finite(t0, 't0'); if (!continuous) finite(t1, 't1');
  positive(rtol, 'rtol');
  if (rtol < 16 * Number.EPSILON) throw new RangeError('rtol is below supported floating-point precision');
  const absTol = typeof atol === 'number' ? new Float64Array(n).fill(atol) : Float64Array.from(vector(atol, n, 'atol'));
  for (const v of absTol) positive(v, 'atol');
  if (maxStep !== Infinity) positive(maxStep, 'maxStep');
  nonnegative(minStep, 'minStep');
  if (minStep > maxStep) throw new RangeError('minStep exceeds maxStep');
  if (!(continuous && maxSteps === Infinity) && (!Number.isSafeInteger(maxSteps) || maxSteps <= 0)) throw new RangeError('maxSteps must be a positive integer');
  if (initialStep !== undefined) positive(initialStep, 'initialStep');
  positive(eventTimeTolerance, 'eventTimeTolerance');
  if (stepLimit !== undefined) callable(stepLimit, 'stepLimit');
  if (!Array.isArray(events)) throw new TypeError('events must be an array');
  const names = new Set();
  const specs = events.map(e => {
    label(e.name, 'event.name'); callable(e.evaluate, 'event.evaluate');
    if (names.has(e.name)) throw new RangeError(`Duplicate event name: ${e.name}`);
    names.add(e.name);
    const direction = e.direction ?? 0;
    if (![-1, 0, 1].includes(direction)) throw new RangeError('event.direction must be -1, 0 or 1');
    if (e.terminal !== undefined && typeof e.terminal !== 'boolean') throw new TypeError('event.terminal must be boolean');
    return { ...e, direction, terminal: e.terminal ?? false };
  });

  const originState = Float64Array.from(initialState), segments = [], hits = [];
  const stats = { acceptedSteps: 0, rejectedSteps: 0, evaluations: 0 };
  const direction = Math.sign(t1 - t0) || 1;
  const span = Math.abs(t1 - t0);
  if (!continuous) finite(span, 'integration span');
  let t = t0, y = originState.slice(), status = 'finished';
  let hAbs = Math.min(initialStep ?? Math.max(continuous ? 0.001 : span / 100, 8 * Number.EPSILON * Math.abs(t0)), maxStep, span);
  const k = Array.from({ length: 7 }, () => new Float64Array(n));
  const work = new Float64Array(n);
  const fail = message => { throw new IntegrationError(message, t, y, stats); };
  const evaluate = (time, state, out) => {
    if (signal?.aborted) fail('Integration aborted');
    out.fill(NaN);
    derivative(time, state, out);
    stats.evaluations++;
    if (!out.every(Number.isFinite)) fail('Derivative produced non-finite or incomplete output');
  };
  if (signal?.aborted) fail('Integration aborted');
  let values = specs.map(e => eventValue(e, t, y));
  for (let i = 0; i < specs.length; i++) {
    if (values[i] === 0) {
      hits.push({ name: specs[i].name, time: t, state: y.slice(), terminal: specs[i].terminal });
      if (specs[i].terminal) status = 'event';
    }
  }
  if (span > 0 && status !== 'event') evaluate(t, y, k[0]);

  while (direction * (t1 - t) > 0 && status !== 'event') {
    if (stats.acceptedSteps + stats.rejectedSteps >= maxSteps) fail('Maximum step attempts exceeded');
    const remaining = Math.abs(t1 - t);
    const bound = stepLimit ? stepLimit(t, y) : Infinity;
    if (typeof bound !== 'number' || !(bound > 0)) fail('stepLimit must return a positive number');
    hAbs = Math.min(hAbs, maxStep, bound, remaining);
    if (hAbs < minStep && hAbs < remaining) fail('Required step is below minStep');
    const nextT = hAbs === remaining ? t1 : t + direction * hAbs;
    const h = nextT - t;
    // A final one-ULP remainder is valid; only reject a step that cannot advance time.
    if (h === 0) fail('Step underflow');
    for (let stage = 1; stage <= 6; stage++) {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = 0; j < stage; j++) sum += A[stage][j] * k[j][i];
        work[i] = y[i] + h * sum;
      }
      evaluate(stage >= 5 ? nextT : t + C[stage] * h, work, k[stage]);
    }
    // The seventh stage state is the fifth-order solution.
    const nextY = work.slice();
    let error = 0;
    for (let i = 0; i < n; i++) {
      let estimate = 0;
      for (let j = 0; j < 7; j++) estimate += E[j] * k[j][i];
      const scale = absTol[i] + rtol * Math.max(Math.abs(y[i]), Math.abs(nextY[i]));
      error = Math.max(error, Math.abs(h * estimate) / scale);
    }
    if (!Number.isFinite(error) || !nextY.every(Number.isFinite)) fail('Non-finite integration step');
    const factor = error === 0 ? 5 : Math.min(5, Math.max(0.1, 0.9 * error ** -0.2));
    if (error > 1) {
      stats.rejectedSteps++;
      hAbs *= Math.min(0.9, factor);
      continue;
    }
    stats.acceptedSteps++;
    const q = new Float64Array(n * 4);
    for (let i = 0; i < n; i++) for (let power = 0; power < 4; power++) {
      let sum = 0;
      for (let j = 0; j < 7; j++) sum += k[j][i] * P[j][power];
      q[4 * i + power] = h * sum;
    }
    const segment = { start: t, end: nextT, h, y0: y, y1: nextY, q, validEnd: nextT };
    const nextValues = specs.map(e => eventValue(e, nextT, nextY));
    const crossings = [];
    for (let i = 0; i < specs.length; i++) {
      const e = specs[i], before = values[i], after = nextValues[i];
      // A zero at the start was already recorded; do not count it twice.
      if (before !== 0 && (after === 0 || Math.sign(before) !== Math.sign(after))
        && (e.direction === 0 || Math.sign(after - before) * direction === e.direction)) {
        const time = locate(e, segment, before, after, eventTimeTolerance);
        crossings.push({ name: e.name, time, state: interpolate(segment, time), terminal: e.terminal });
      }
    }
    crossings.sort((a, b) => direction * (a.time - b.time));
    const terminal = crossings.find(e => e.terminal);
    for (const hit of crossings) {
      if (terminal && direction * (hit.time - terminal.time) > 0) break;
      hits.push(hit);
    }
    if (!continuous) segments.push(segment);
    if (terminal) {
      t = terminal.time; y = terminal.state.slice(); segment.validEnd = t; status = 'event';
    } else {
      t = nextT; y = nextY; values = nextValues;
      k[0].set(k[6]); // First-same-as-last derivative reuse.
      hAbs *= factor;
    }
    if (continuous) {
      // Copies protect the paused integrator's internal state from its consumer.
      yield { status, time: t, state: y.slice(), stats: { ...stats }, events: hits.splice(0),
        dense: { ...segment, y0: segment.y0.slice(), y1: segment.y1.slice(), q: segment.q.slice() } };
    }
  }

  const finalTime = t, finalState = y.slice();
  if (continuous) return { status, finalTime, finalState, stats: { ...stats }, events: hits };
  const stateAt = time => {
    finite(time, 'sample time');
    if (direction * (time - t0) < 0 || direction * (time - finalTime) > 0) throw new RangeError('Sample time outside trajectory');
    if (time === t0) return originState.slice();
    if (time === finalTime) return finalState.slice();
    let lo = 0, hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (direction * (time - segments[mid].validEnd) > 0) lo = mid + 1; else hi = mid;
    }
    return interpolate(segments[lo], time);
  };
  return Object.freeze({ status, initialTime: t0, finalTime, dimension: n,
    initialState: originState.slice(), finalState: finalState.slice(),
    stats: Object.freeze({ ...stats }), events: Object.freeze(hits.map(Object.freeze)),
    stepTimes: Float64Array.from([t0, ...segments.map(s => s.validEnd)]), stateAt,
    sample(times) {
      const ts = Float64Array.from(times), states = new Float64Array(ts.length * n);
      for (let i = 0; i < ts.length; i++) states.set(stateAt(ts[i]), i * n);
      return { times: ts, states, dimension: n };
    },
  });
}

/** Finite solve, retaining dense output across the requested interval. */
export function integrate(options) {
  return integrationSteps(options).next().value;
}

/** Persistent adaptive solver. Each next() yields one accepted step; its RK step
 * size and FSAL derivative survive calls. No growing trajectory history is retained.
 * Input validation runs on the first next(). Terminal events end the iterator.
 */
export function createIntegrator(options) {
  return integrationSteps({ maxSteps: Infinity, ...options, t1: Infinity }, true);
}

/** Evaluate a serialized accepted step's core quartic dense output. */
export function sampleDenseStep(step, time) {
  finite(time, 'sample time');
  if (!step || time < step.start || time > step.validEnd) throw new RangeError('Sample time outside accepted step');
  return interpolate(step, time);
}

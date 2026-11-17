import test from 'node:test';
import assert from 'node:assert/strict';
import { integrate, IntegrationError } from '../src/index.js';
import { close, closeVector } from './helpers.js';

const exponential = (_t, y, out) => { out[0] = y[0]; };
const linear = (_t, _y, out) => { out[0] = 1; };
const oscillator = (_t, y, out) => { out[0] = y[1]; out[1] = -y[0]; };

test('adaptive integration rejects oversized steps and matches exp(t), including dense output', () => {
  const result = integrate({ derivative: exponential, initialState: [1], t1: 2, initialStep: 2 });
  assert.equal(result.status, 'finished');
  assert.ok(result.stats.rejectedSteps > 0);
  close(result.finalState[0], Math.exp(2), 4e-10);
  for (const t of [0, 0.037, 0.493, 1.27, 1.95, 2]) close(result.stateAt(t)[0], Math.exp(t), 1e-9);
  close(result.stepTimes.at(-1), 2, 0);
});

test('tighter tolerance improves analytic trajectory accuracy', () => {
  const run = rtol => integrate({ derivative: exponential, initialState: [1], t1: 3, rtol, atol: rtol / 100 });
  const loose = run(1e-5), tight = run(1e-11);
  assert.ok(Math.abs(tight.finalState[0] - Math.exp(3)) < Math.abs(loose.finalState[0] - Math.exp(3)) / 100);
  assert.ok(tight.stats.acceptedSteps > loose.stats.acceptedSteps);
});

test('harmonic oscillator, component tolerances, endpoint and dense output', () => {
  const r = integrate({ derivative: oscillator, initialState: [1, 0], t1: 2 * Math.PI, atol: [1e-12, 1e-13] });
  closeVector(r.finalState, [1, 0], 2e-10);
  for (const t of [0.2, 1.4, 4.7]) closeVector(r.stateAt(t), [Math.cos(t), -Math.sin(t)], 2e-10);
});

test('non-autonomous derivative and backward interpolation use correct physical times', () => {
  const derivative = (t, _y, out) => { out[0] = Math.cos(t); };
  const r = integrate({ derivative, initialState: [Math.sin(3)], t0: 3, t1: -1 });
  for (const t of [3, 2.713, 0, -0.37, -1]) close(r.stateAt(t)[0], Math.sin(t), 2e-10);
  assert.ok(r.stepTimes.every((t, i, ts) => i === 0 || t < ts[i - 1]));
});

test('sampling is independent of accepted steps and does not expose internal buffers', () => {
  const initial = new Float64Array([1]);
  const r = integrate({ derivative: exponential, initialState: initial, t1: 1 });
  const before = r.stats.evaluations;
  const samples = r.sample([1, 0.3, 0]);
  closeVector(samples.states, [Math.E, Math.exp(0.3), 1], 1e-9);
  assert.equal(r.stats.evaluations, before);
  initial[0] = 55; r.initialState[0] = 66; r.finalState[0] = 77;
  r.stateAt(0.5)[0] = 88; r.stepTimes[0] = -99;
  close(r.stateAt(0)[0], 1, 0); close(r.stateAt(1)[0], Math.E, 1e-9);
  assert.throws(() => r.stateAt(-0.1), /outside/);
  assert.throws(() => r.sample([0, 1.1]), /outside/);
});

test('zero-duration solve returns a copy without evaluating the derivative', () => {
  const r = integrate({ derivative: () => { throw Error('must not run'); }, initialState: [7], t0: 2, t1: 2 });
  assert.equal(r.stats.evaluations, 0);
  closeVector(r.stateAt(2), [7], 0);
  assert.throws(() => r.stateAt(3), /outside/);
});

test('a short arc at a large epoch chooses a representable initial step', () => {
  const t0 = 1e9, t1 = t0 + 1e-5;
  const r = integrate({ derivative: linear, initialState: [0], t0, t1 });
  assert.equal(r.finalTime, t1);
  close(r.finalState[0], t1 - t0, 1e-18);
});

test('dense-output event localization, direction filters, and terminal ordering', () => {
  const r = integrate({ derivative: linear, initialState: [0], t1: 2, initialStep: 2, events: [
    { name: 'late', evaluate: (_t, y) => y[0] - 1.5 },
    { name: 'stop', evaluate: (_t, y) => y[0] - 0.7, terminal: true },
    { name: 'first', evaluate: (_t, y) => y[0] - 0.2, direction: 1 },
    { name: 'wrong-way', evaluate: (_t, y) => y[0] - 0.4, direction: -1 },
  ] });
  assert.equal(r.status, 'event');
  assert.deepEqual(r.events.map(e => e.name), ['first', 'stop']);
  close(r.finalTime, 0.7, 1e-10); close(r.finalState[0], 0.7, 1e-10);
  close(r.stateAt(0.5)[0], 0.5, 1e-12);
  assert.throws(() => r.stateAt(0.8), /outside/);
});

test('backward event direction refers to increasing time and earliest terminal wins', () => {
  const r = integrate({ derivative: linear, initialState: [2], t0: 2, t1: 0, initialStep: 2, events: [
    { name: 'later-in-integration', evaluate: (_t, y) => y[0] - 0.3, terminal: true },
    { name: 'increasing', evaluate: (_t, y) => y[0] - 1.3, direction: 1, terminal: true },
    { name: 'decreasing', evaluate: (_t, y) => y[0] - 1.5, direction: -1 },
  ] });
  assert.equal(r.events[0].name, 'increasing'); close(r.finalTime, 1.3, 1e-10);
});

test('section roots at initial time are recorded once; later recrossings remain visible', () => {
  const event = { name: 'x=0', evaluate: (_t, y) => y[0] };
  const r = integrate({ derivative: oscillator, initialState: [0, 1], t1: 7, maxStep: 0.2, events: [event] });
  assert.equal(r.events.length, 3);
  for (let i = 0; i < 3; i++) close(r.events[i].time, i * Math.PI, 2e-10);
  const stopped = integrate({ derivative: oscillator, initialState: [0, 1], t1: 1, events: [{ ...event, terminal: true }] });
  assert.equal(stopped.status, 'event'); assert.equal(stopped.finalTime, 0); assert.equal(stopped.stats.evaluations, 0);
});

test('step limits bound integration steps without prescribing output cadence', () => {
  const r = integrate({ derivative: linear, initialState: [0], t1: 1, initialStep: 1,
    maxStep: 0.2, stepLimit: () => 0.1 });
  for (let i = 1; i < r.stepTimes.length; i++) assert.ok(r.stepTimes[i] - r.stepTimes[i - 1] <= 0.1 + 1e-15);
  close(r.stateAt(0.12345)[0], 0.12345, 1e-14);
});

test('invalid options and incomplete/nonfinite derivatives fail explicitly', () => {
  const base = { derivative: linear, initialState: [0], t1: 1 };
  for (const options of [{ rtol: 0 }, { rtol: 1e-18 }, { atol: 0 }, { atol: [1, 2] },
    { maxStep: -1 }, { minStep: -1 }, { maxStep: 1, minStep: 2 }, { maxSteps: 0 },
    { initialStep: 0 }, { t1: Infinity }, { initialState: [NaN] }, { eventTimeTolerance: 0 },
    { events: [{ name: 'e', evaluate: () => 0, direction: 2 }] },
    { events: [{ name: 'e', evaluate: () => 0 }, { name: 'e', evaluate: () => 1 }] },
  ]) assert.throws(() => integrate({ ...base, ...options }));
  assert.throws(() => integrate({ ...base, derivative: () => {} }), IntegrationError);
  assert.throws(() => integrate({ ...base, derivative: (_t, _y, out) => { out[0] = Infinity; } }), IntegrationError);
  assert.throws(() => integrate({ ...base, events: [{ name: 'bad', evaluate: () => NaN }] }), /finite/);
  assert.throws(() => integrate({ ...base, stepLimit: () => 0 }), /stepLimit/);
  assert.throws(() => integrate({ ...base, stepLimit: () => '1' }), /stepLimit/);
});

test('budget exhaustion, minimum step, underflow and cancellation are actionable errors', () => {
  const base = { derivative: exponential, initialState: [1], t1: 1 };
  assert.throws(() => integrate({ ...base, maxSteps: 1, maxStep: 0.01 }), error => {
    assert.ok(error instanceof IntegrationError);
    assert.ok(error.time > 0 && error.time < 1); assert.equal(error.state.length, 1); return true;
  });
  assert.throws(() => integrate({ ...base, initialStep: 1, minStep: 0.9 }), /minStep/);
  assert.throws(() => integrate({ ...base, t0: 1e16, t1: 1e16 + 100, maxStep: 0.001 }), /underflow/);
  const controller = new AbortController(); controller.abort();
  assert.throws(() => integrate({ ...base, signal: controller.signal }), /aborted/);
});

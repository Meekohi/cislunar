import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntegrator, sampleDenseStep, createPropagation, createCR3BP, EARTH_MOON } from '../src/index.js';
const derivative = (_t, y, out) => { out[0] = y[1]; out[1] = -y[0]; };
test('persistent adaptive steps retain dense accuracy, FSAL state, and caller ownership', () => {
  const solver = createIntegrator({ derivative, initialState: [1, 0], initialStep: .01, maxStep: .05 });
  let previous = 0, count = 0;
  for (const result of solver) {
    assert.equal(result.dense.start, previous);
    const mid = (previous + result.time) / 2;
    const value = sampleDenseStep(structuredClone(result.dense), mid);
    assert.ok(Math.abs(value[0] - Math.cos(mid)) < 1e-8);
    assert.ok(Math.abs(value[1] + Math.sin(mid)) < 1e-8);
    previous = result.time; count++;
    assert.equal(result.stats.evaluations, 1 + 6 * (result.stats.acceptedSteps + result.stats.rejectedSteps));
    result.state.fill(99); result.dense.y1.fill(99); result.dense.q.fill(99);
    if (previous > 8) break;
  }
  assert.ok(count > 160);
});
test('persistent solver stops at localized terminal event and limits dense samples', () => {
  const solver = createIntegrator({ derivative, initialState: [1, 0],
    events: [{ name: 'zero', evaluate: (_t, y) => y[0], terminal: true }] });
  let last;
  for (const step of solver) last = step;
  assert.equal(last.status, 'event');
  assert.ok(Math.abs(last.time - Math.PI / 2) < 1e-9);
  assert.equal(last.events[0].name, 'zero');
  assert.throws(() => sampleDenseStep(last.dense, last.time + .01), /outside/);
});
test('continuous model propagation preserves validation and cancellation', () => {
  const model = createCR3BP(EARTH_MOON);
  assert.throws(() => createPropagation(model, { initialState: [-EARTH_MOON.mu, 0, 0, 0, 0, 0] }), /singularity/);
  const signal = { aborted: false };
  const iterator = createIntegrator({ derivative, initialState: [1, 0], signal });
  iterator.next(); signal.aborted = true;
  assert.throws(() => iterator.next(), /cancel|abort/i);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EARTH_MOON_PRESETS as PRESETS, getEarthMoonPreset as getPreset } from '@cislunar/scenarios/earth-moon';
import { getPreset as getOriginalPreset } from '@cislunar/scenarios';
import { createCR3BP, propagate, sampleDenseStep, lagrangePoints, planeCrossing } from '@cislunar/dynamics';
import { orbitStream, OrbitBuffer, advanceClock } from '../src/stream.js';
import { REFERENCE, position, bodyPosition } from '../src/coordinates.js';
function fill(id, horizon) {
  const preset = getPreset(id), solver = orbitStream(id), buffer = new OrbitBuffer(preset);
  let count = 0;
  while (buffer.available < horizon && !buffer.terminal) {
    const step = solver.next().value;
    buffer.append({ ...step, steps: [step.dense], terminal: step.status === 'event', maxJacobiError: 0 });
    assert.ok(++count < 100000, 'reasonable adaptive work budget');
  }
  return { buffer, solver };
}
test('all catalog streams fill a shared physical horizon or stop at surface, matching finite propagation', () => {
  for (const preset of PRESETS) {
    const { buffer } = fill(preset.id, 1);
    const finite = propagate(createCR3BP(preset.system), { initialState: preset.state,
      t1: 1, rtol: preset.rtol ?? 1e-11, atol: (preset.rtol ?? 1e-11) / 100 });
    const time = Math.min(.75, finite.finalTime);
    const actual = buffer.stateAt(time), expected = finite.stateAt(time);
    assert.ok(Math.hypot(...actual.map((v, i) => v - expected[i])) < 2e-6, preset.id);
    assert.ok(buffer.available >= 1 || buffer.terminal);
  }
});
test('sliding horizon requests do not restart the integrator or discard playback history early', () => {
  const { buffer, solver } = fill('earth-leo', .02);
  const before = buffer.available;
  for (let t = .001; t < .02; t += .001) buffer.stateAt(t);
  while (buffer.available < .03) {
    const step = solver.next().value;
    buffer.append({ ...step, steps: [step.dense], terminal: false, maxJacobiError: 0 });
  }
  assert.ok(buffer.available > before);
  assert.ok(buffer.stateAt(.029).every(Number.isFinite));
  assert.throws(() => buffer.stateAt(buffer.available + .1), /extrapolate/);
});
test('shared clock waits for late orbits, never rewinds, and ignores terminal/error buffers', () => {
  assert.equal(advanceClock(1, .1, [{ available: 1.05 }, { available: .5 }]), 1);
  assert.equal(advanceClock(1, .1, [{ available: 1.05 }, { available: .5, terminal: true }]), 1.05);
  assert.equal(advanceClock(1, .1, [{ available: .5, error: 'failed' }]), 1.1);
});
test('every preset shares one force model, unit scale, Moon, and Lagrange geometry through 120 days', () => {
  assert.equal(PRESETS.length, 19);
  assert.throws(() => getPreset('sun-earth-halo'), /Unknown/);
  for (const preset of PRESETS) {
    assert.strictEqual(preset.system, REFERENCE);
    assert.deepEqual(preset.bodies, ['Earth', 'Moon']);
    assert.deepEqual(preset.provenance.adaptation.original.system, getOriginalPreset(preset.id).system);
    assert.deepEqual(preset.provenance.adaptation.original.state, getOriginalPreset(preset.id).state);
  }
  for (const days of [0, 60, 120]) for (const frame of ['rotating', 'inertial']) {
    const t = days * 86400 / REFERENCE.timeSeconds;
    assert.deepEqual(bodyPosition(0, t, frame), [0, 0, 0]);
    const moon = bodyPosition(1, t, frame);
    const expected = frame === 'rotating' ? [1, 0, 0] : [Math.cos(t), Math.sin(t), 0];
    assert.ok(Math.hypot(...moon.map((v, i) => v - expected[i])) < 1e-14);
    assert.ok(Math.abs(Math.hypot(...moon) * REFERENCE.lengthKm - 384400) < 1e-8);
  }
  const earth = getPreset('earth-leo');
  assert.ok(Math.abs(Math.hypot(...position(earth.state, 0)) * REFERENCE.lengthKm - 6778.1363) < 1e-7);
  assert.deepEqual(getPreset('earth-moon-l4').state.slice(0, 3), lagrangePoints(REFERENCE).L4);
});
test('all adapted periodic families close under the live persistent solver without seed resets', () => {
  for (const { id } of PRESETS.filter(p => p.provenance.adaptation.correction)) {
    const p = getPreset(id), model = createCR3BP(p.system), stream = orbitStream(id);
    let step;
    do { step = stream.next().value; assert.notEqual(step.status, 'event'); } while (step.time < p.duration);
    const state = sampleDenseStep(step.dense, p.duration);
    const positionError = Math.hypot(...state.slice(0, 3).map((v, i) => v - p.state[i])) * REFERENCE.lengthKm;
    const velocityError = Math.hypot(...state.slice(3).map((v, i) => v - p.state[i + 3])) * REFERENCE.velocityKmS;
    assert.ok(positionError < .02, `${id}: ${positionError} km`);
    assert.ok(velocityError < 2e-7, `${id}: ${velocityError} km/s`);
    assert.ok(Math.abs(model.jacobi(state) - model.jacobi(p.state)) < 1e-8);
    assert.ok(p.provenance.adaptation.correction);
  }
});
test('adapted cyclers retain their distinct circuit counts and impact case terminates at the shared Moon', () => {
  for (const [id, circuits] of [['earth-moon-cycler-11', 1], ['earth-moon-cycler-33', 3]]) {
    const p = getPreset(id);
    const result = propagate(createCR3BP(REFERENCE), { initialState: p.state, t1: p.duration, rtol: p.rtol, atol: p.rtol / 100,
      events: [planeCrossing({ name: 'axis' })] });
    const crossings = result.events.filter(e => e.name === 'axis' && e.time < p.duration - 1e-5);
    assert.equal(crossings.filter(e => e.state[0] < -REFERENCE.mu && e.state[4] < 0).length, circuits, id);
    assert.equal(crossings.filter(e => e.state[0] > 1 - REFERENCE.mu && e.state[4] > 0).length, circuits, id);
    assert.equal(result.status, 'finished');
  }
  const { buffer } = fill('lunar-impact', 2);
  assert.ok(buffer.terminal);
  assert.equal(buffer.events[0].name, 'impact:secondary');
  const s = buffer.endpoint;
  const altitude = Math.hypot(s[0] - 1 + REFERENCE.mu, s[1], s[2]) * REFERENCE.lengthKm - REFERENCE.secondaryRadiusKm;
  assert.ok(Math.abs(altitude) < .001);
});

test('curated families retain their distinguishing spatial and lunar-approach geometry', () => {
  const geometry = {};
  for (const p of PRESETS.filter(p => p.periodic)) {
    const result = propagate(createCR3BP(REFERENCE), { initialState: p.state, t1: p.duration, rtol: p.rtol, atol: p.rtol / 100 });
    assert.equal(result.status, 'finished', p.id);
    const shape = { height: 0, closestMoon: Infinity, farthestMoon: 0, lunarWinding: 0 };
    let previous;
    for (let i = 0; i <= 2000; i++) {
      const [x, y, z] = result.stateAt(i / 2000 * p.duration);
      const moonX = x - 1 + REFERENCE.mu, distance = Math.hypot(moonX, y, z) * REFERENCE.lengthKm;
      shape.height = Math.max(shape.height, Math.abs(z) * REFERENCE.lengthKm);
      shape.closestMoon = Math.min(shape.closestMoon, distance - REFERENCE.secondaryRadiusKm);
      shape.farthestMoon = Math.max(shape.farthestMoon, distance - REFERENCE.secondaryRadiusKm);
      const angle = Math.atan2(y, moonX);
      if (previous !== undefined) shape.lunarWinding += Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous));
      previous = angle;
    }
    geometry[p.id.replace('earth-moon-', '')] = shape;
  }
  assert.ok(geometry.nrho.height > 60000);
  assert.ok(geometry.nrho.closestMoon > 0 && geometry.nrho.closestMoon < 2000);
  assert.ok(geometry.nrho.farthestMoon > 60000);
  assert.ok(geometry.dro.closestMoon > 60000);
  assert.ok(Math.abs(geometry.dro.lunarWinding + 2 * Math.PI) < 1e-6, 'DRO makes one retrograde lunar loop');
  for (const id of ['dro', 'lyapunov', 'resonant', 'cycler-11']) assert.equal(geometry[id].height, 0, id);
  assert.ok(geometry.butterfly.height > 50000);
  assert.ok(geometry.vertical.height > 130000);
  assert.ok(geometry.resonant.closestMoon > 250000);
});

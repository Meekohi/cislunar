import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rotatingToInertial } from '@cislunar/dynamics';
import { defaultConfig, PRESETS } from '../src/presets.js';
import { runScenario, displayedState, exportRun, continuationOf, appendSegment, sampleIndexAt } from '../src/simulation.js';

test('catalog presets preserve units, close their full periods, and avoid impacts', () => {
  for (const id of ['earth-moon-halo', 'sun-earth-halo']) {
    const config = defaultConfig(id), r = runScenario(config);
    assert.equal(r.status, 'finished');
    assert.equal(r.finalTime, config.duration);
    assert.equal(r.events.length, 0);
    assert.ok(r.endpointOffsetKm < 0.01);
    assert.ok(r.maxJacobiError < 1e-10);
    assert.equal(r.times.length, 1601);
    assert.ok(r.preset.system.lengthKm > 300000);
    assert.match(r.preset.provenance.url, /^https:/);
    assert.notEqual(r.config.initialState, config.initialState);
  }
});

test('continued segments agree with one uninterrupted solve and preserve absolute frame time', () => {
  const config = { ...defaultConfig('earth-moon-l4'), duration: 0.5, sampleCount: 101 };
  const a = runScenario(config), b = runScenario(config, continuationOf(a));
  const joined = appendSegment(a, b);
  const whole = runScenario({ ...config, duration: 1, sampleCount: 201 });
  assert.equal(b.initialTime, 0.5); assert.equal(b.finalTime, 1);
  assert.equal(b.jacobiErrors[0], a.jacobiErrors.at(-1));
  assert.deepEqual(b.config.initialState, config.initialState);
  for (let i = 0; i < joined.states.length; i++) {
    assert.ok(Math.abs(joined.states[i] - whole.states[i]) < 1e-9);
    assert.ok(Math.abs(joined.inertialStates[i] - whole.inertialStates[i]) < 1e-9);
  }
  assert.equal(joined.times.length, 201);
  assert.equal(joined.segmentCount, 2);
  assert.equal(joined.stats.acceptedSteps, a.stats.acceptedSteps + b.stats.acceptedSteps);
  assert.deepEqual(Array.from(b.inertialStates.slice(0, 6)), Array.from(a.inertialStates.slice(-6)));
});

test('continuation preserves all history from zero without resetting state or Jacobi baseline', () => {
  const config = { ...defaultConfig('earth-moon-l4'), duration: 0.1, sampleCount: 21 };
  let r = runScenario(config), maxDrift = r.maxJacobiError, accepted = r.stats.acceptedSteps;
  for (let i = 0; i < 15; i++) {
    const next = runScenario(config, continuationOf(r));
    maxDrift = Math.max(maxDrift, next.maxJacobiError); accepted += next.stats.acceptedSteps;
    r = appendSegment(r, next);
    assert.equal(r.times.length, (i + 2) * 20 + 1);
    assert.deepEqual(Array.from(r.states.slice(0, 6)), config.initialState);
    assert.ok(r.stepTimes[0] >= r.initialTime);
    assert.ok(r.times.every((t, j) => !j || t > r.times[j - 1]));
  }
  assert.equal(r.segmentCount, 16);
  assert.equal(r.initialTime, 0);
  assert.ok(Math.abs(r.finalTime - 1.6) < 1e-14);
  assert.equal(r.maxJacobiError, maxDrift); assert.equal(r.stats.acceptedSteps, accepted);
  assert.deepEqual(r.config.initialState, config.initialState);
  const output = exportRun(r, 'inertial');
  assert.equal(output.history.truncated, false);
  assert.equal(output.history.startTime, output.samples[0][0]);
  assert.equal(output.history.endTime, output.samples.at(-1)[0]);
});

test('a later-segment impact retains absolute event time and prevents continuation', () => {
  const config = { ...defaultConfig('lunar-impact'), duration: 1, sampleCount: 201 };
  const a = runScenario(config), b = runScenario(config, continuationOf(a));
  const r = appendSegment(a, b);
  const reference = runScenario(defaultConfig('lunar-impact'));
  assert.equal(a.status, 'finished'); assert.equal(b.status, 'event');
  assert.ok(Math.abs(r.finalTime - reference.finalTime) < 1e-8);
  assert.equal(r.events[0].time, r.times.at(-1));
  assert.ok(r.events[0].time > 1);
  assert.throws(() => continuationOf(r), /terminal event/);
  assert.throws(() => appendSegment(r, b), /exact endpoint/);
});

test('history rejects discontinuities and lookup handles nonuniform event sampling', () => {
  const a = runScenario({ ...defaultConfig(), duration: 0.1, sampleCount: 11 });
  const b = runScenario(a.config, continuationOf(a));
  assert.throws(() => appendSegment(a, a), /exact endpoint/);
  assert.throws(() => appendSegment(a, { ...b, config: { ...b.config, rtol: 1e-8 } }), /exact endpoint/);
  const times = Float64Array.of(1, 1.2, 1.4, 1.41, 1.42);
  for (const [t, index] of [[0, 0], [1, 0], [1.3, 1], [1.41, 3], [1.42, 4], [2, 4]]) {
    assert.equal(sampleIndexAt(times, t), index);
  }
});

test('impact samples end exactly at the event and never propagate through the Moon', () => {
  const r = runScenario(defaultConfig('lunar-impact'));
  assert.equal(r.status, 'event');
  assert.equal(r.events[0].name, 'impact:secondary');
  assert.ok(r.finalTime < r.config.duration);
  assert.equal(r.times.at(-1), r.events[0].time);
  const { mu, lengthKm, secondaryRadiusKm } = r.preset.system;
  const altitudes = Array.from(r.times, (_, i) => {
    const [x, y, z] = displayedState(r, i, 'rotating');
    return Math.hypot(x - 1 + mu, y, z) * lengthKm - secondaryRadiusKm;
  });
  assert.ok(Math.abs(altitudes.at(-1)) < 1e-5);
  assert.ok(Math.min(...altitudes) > -1e-5);
});

test('inertial telemetry and exports use core position AND velocity transforms', () => {
  const r = runScenario({ ...defaultConfig(), sampleCount: 51 });
  const i = 37;
  const expected = rotatingToInertial(displayedState(r, i, 'rotating'), { angle: r.times[i], angularRate: 1 });
  assert.deepEqual(displayedState(r, i, 'inertial'), expected);
  const output = JSON.parse(JSON.stringify(exportRun(r, 'inertial')));
  assert.equal(output.frame, 'idealized-barycentric-inertial-aligned-at-t0');
  assert.equal(output.eventStateFrame, 'barycentric-synodic');
  assert.deepEqual(output.samples[i], [r.times[i], ...expected]);
  assert.deepEqual(output.units, { time: 'TU', position: 'DU', velocity: 'DU/TU' });
  assert.deepEqual(output.source, r.preset.provenance);
  assert.equal(output.diagnostics.maxSampledJacobiError, Math.max(...r.jacobiErrors.map(Math.abs)));
  const state = displayedState(r, 0, 'rotating'); state[0] = 999;
  assert.notEqual(r.states[0], 999);
});

test('all presets run, and custom initial conditions and duration reach the core', () => {
  for (const p of PRESETS) assert.ok(runScenario({ ...defaultConfig(p.id), sampleCount: 11 }).stats.acceptedSteps > 0);
  const config = defaultConfig(); config.initialState[3] = 0.001; config.duration = 0.2;
  const r = runScenario(config);
  assert.deepEqual(Array.from(r.states.slice(0, 6)), config.initialState);
  assert.equal(r.finalTime, 0.2);
  assert.notEqual(r.states.at(-6), config.initialState[0]);
});

test('invalid adapter input and display/export frame names fail explicitly', () => {
  for (const change of [{ presetId: 'bad' }, { initialState: [1, 2] }, { initialState: [NaN, 0, 0, 0, 0, 0] },
    { initialState: [1e200, 0, 0, 0, 0, 0] }, { duration: 0 }, { duration: 51 }, { rtol: 0 }, { sampleCount: 1 }, { sampleCount: 2.5 }]) {
    assert.throws(() => runScenario({ ...defaultConfig(), ...change }));
  }
  const r = runScenario({ ...defaultConfig(), sampleCount: 2 });
  assert.throws(() => displayedState(r, -1, 'rotating'));
  assert.throws(() => displayedState(r, 2, 'rotating'));
  assert.throws(() => displayedState(r, 0, 'ICRF'));
  assert.throws(() => exportRun(r, 'ICRF'));
});

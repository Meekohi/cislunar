import test from 'node:test';
import assert from 'node:assert/strict';
import { createCR3BP, createSystem, EARTH_MOON, SUN_EARTH, lagrangePoints, propagate,
  planeCrossing, readJplOrbit } from '../src/index.js';
import { close, closeVector, distance, readJson, moonCatalog, sunCatalog, safeCatalog } from './helpers.js';

test('all L1–L5 match JPL and have vanishing rotating acceleration in both systems', () => {
  for (const [system, catalog] of [[EARTH_MOON, moonCatalog], [SUN_EARTH, sunCatalog]]) {
    const model = createCR3BP(system), points = lagrangePoints(system);
    for (const [name, xyz] of Object.entries(points)) {
      closeVector(xyz, catalog.system[name].map(Number), 2e-12);
      closeVector(model.derivative(0, [...xyz, 0, 0, 0]), [0, 0, 0, 0, 0, 0], 1e-12);
    }
    assert.ok(points.L3[0] < -system.mu && points.L1[0] < 1 - system.mu && points.L2[0] > 1 - system.mu);
    assert.ok(Object.isFrozen(points.L4));
  }
});

test('equal-mass case and L4 stationarity provide independent symmetry checks', () => {
  const system = createSystem({ id: 'equal', mu: 0.5, lengthKm: 1, timeSeconds: 1 });
  const points = lagrangePoints(system);
  close(points.L1[0], 0, 1e-15); close(points.L2[0], -points.L3[0], 1e-15);
  const model = createCR3BP(EARTH_MOON), initial = [...lagrangePoints(EARTH_MOON).L4, 0, 0, 0];
  const r = propagate(model, { initialState: initial, t1: 10, maxStep: 0.1 });
  closeVector(r.finalState, initial, 2e-12);
});

test('all archived catalog initial states reproduce their published Jacobi constants', () => {
  for (const catalog of [moonCatalog, sunCatalog, safeCatalog]) for (let i = 0; i < catalog.data.length; i++) {
    const orbit = readJplOrbit(catalog, i);
    close(createCR3BP(orbit.system).jacobi(orbit.state), orbit.jacobi, 1e-13);
  }
});

test('published noncolliding Earth–Moon and Sun–Earth halo states close after one period', () => {
  for (const catalog of [safeCatalog, sunCatalog]) {
    const orbit = readJplOrbit(catalog), model = createCR3BP(orbit.system);
    const r = propagate(model, { initialState: orbit.state, t1: orbit.period, rtol: 1e-12, atol: 1e-14 });
    assert.equal(r.status, 'finished');
    assert.ok(distance(r.finalState, orbit.state) < 2e-9);
    let maxDrift = 0;
    for (let i = 0; i <= 100; i++) maxDrift = Math.max(maxDrift,
      Math.abs(model.jacobi(r.stateAt(orbit.period * i / 100)) - orbit.jacobi));
    assert.ok(maxDrift < 3e-11, `Jacobi drift ${maxDrift}`);
  }
});

test('CR3BP trajectories match independently generated SciPy DOP853 reference states', () => {
  const references = readJson('./fixtures/dop853-reference.json');
  for (const ref of references.cases) {
    const orbit = readJplOrbit(ref.name === 'earth-moon' ? safeCatalog : sunCatalog);
    close(orbit.system.mu, ref.mu, 0);
    const r = propagate(createCR3BP(orbit.system), { initialState: ref.initialState,
      t1: ref.times.at(-1), rtol: 1e-12, atol: 1e-14 });
    for (let i = 0; i < ref.times.length; i++) closeVector(r.stateAt(ref.times[i]), ref.states[i], 2e-10);
  }
});

test('CR3BP forward/backward recovery and tolerance convergence', () => {
  const orbit = readJplOrbit(safeCatalog), model = createCR3BP(orbit.system);
  const options = { rtol: 1e-12, atol: 1e-14 };
  const forward = propagate(model, { ...options, initialState: orbit.state, t1: 1 });
  const backward = propagate(model, { ...options, initialState: forward.finalState, t0: 1, t1: 0 });
  closeVector(backward.finalState, orbit.state, 3e-12);
  const loose = propagate(model, { initialState: orbit.state, t1: orbit.period, rtol: 1e-6, atol: 1e-8 });
  const tight = propagate(model, { ...options, initialState: orbit.state, t1: orbit.period });
  assert.ok(distance(tight.finalState, orbit.state) < distance(loose.finalState, orbit.state) / 100);
});

test('published but physically inadmissible halo stops at lunar surface instead of passing through', () => {
  const orbit = readJplOrbit(moonCatalog), model = createCR3BP(orbit.system);
  const r = propagate(model, { initialState: orbit.state, t1: orbit.period, rtol: 1e-12, atol: 1e-14 });
  assert.equal(r.status, 'event'); assert.equal(r.events.at(-1).name, 'impact:secondary');
  assert.ok(r.finalTime < orbit.period);
  const state = r.finalState;
  close(Math.hypot(state[0] - 1 + orbit.system.mu, state[1], state[2]),
    orbit.system.secondaryRadiusKm / orbit.system.lengthKm, 3e-11);
  assert.throws(() => r.stateAt(orbit.period), /outside/);
});

test('section crossing is localized and metadata remains attached to the trajectory', () => {
  const orbit = readJplOrbit(safeCatalog), model = createCR3BP(orbit.system);
  const r = propagate(model, { initialState: orbit.state, t1: 2,
    events: [planeCrossing({ direction: -1, terminal: true })] });
  assert.equal(r.status, 'event'); assert.equal(r.events.at(-1).name, 'section');
  close(r.finalTime, orbit.period / 2, 2e-8); close(r.finalState[1], 0, 1e-11);
  assert.equal(r.model.frame, 'barycentric-synodic'); assert.equal(r.model.profile.mu, orbit.system.mu);
});

test('primary singularities, inside-body starts, and force-model overrides are rejected', () => {
  const model = createCR3BP(EARTH_MOON);
  assert.throws(() => model.derivative(0, [-EARTH_MOON.mu, 0, 0, 0, 0, 0]), /singularity/);
  assert.throws(() => propagate(model, { initialState: [-EARTH_MOON.mu + 1e-5, 0, 0, 0, 0, 0], t1: 1 }), /inside/);
  assert.throws(() => propagate(model, { initialState: [0.8, 0, 0, 0, 0.1, 0], t1: 1, derivative: () => {} }), /integrate/);
  assert.throws(() => planeCrossing({ axis: 3 }), /axis/);
});

test('explicit derivative output can alias the input without corrupting the acceleration', () => {
  const model = createCR3BP(EARTH_MOON), state = new Float64Array([0.8, 0.02, 0.03, 0.04, 0.05, 0.06]);
  const expected = model.derivative(0, state);
  closeVector(model.derivative(0, state, state), expected, 0);
});

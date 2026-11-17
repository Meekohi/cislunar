import test from 'node:test';
import assert from 'node:assert/strict';
import { GM, createPointMassModel, createCR3BP, propagate, readJplOrbit,
  dimensionalizeState, normalizeState, rotatingToInertial, inertialToRotating } from '../src/index.js';
import { close, closeVector, safeCatalog } from './helpers.js';

const zero = () => [0, 0, 0, 0, 0, 0];
const earthModel = radiusKm => createPointMassModel({ id: 'earth-only', frame: 'earth-centered-nonrotating', timeScale: 'seconds-from-scenario-epoch',
  bodies: [{ id: 'earth', gm: GM.earth, radiusKm, stateAt: zero }] });

test('two-body circular orbit matches analytic positions and velocities between steps', () => {
  const radius = 7000, speed = Math.sqrt(GM.earth / radius), n = speed / radius;
  const period = 2 * Math.PI / n;
  const r = propagate(earthModel(6378), { initialState: [radius, 0, 0, 0, speed, 0], t1: period,
    rtol: 1e-12, atol: [1e-8, 1e-8, 1e-8, 1e-11, 1e-11, 1e-11] });
  assert.equal(r.status, 'finished');
  for (const fraction of [0.013, 0.2, 0.5, 0.89, 1]) {
    const angle = fraction * 2 * Math.PI, s = r.stateAt(fraction * period);
    closeVector(s.slice(0, 3), [radius * Math.cos(angle), radius * Math.sin(angle), 0], 5e-7);
    closeVector(s.slice(3), [-speed * Math.sin(angle), speed * Math.cos(angle), 0], 5e-10);
  }
});

test('eccentric two-body orbit preserves energy and angular momentum', () => {
  const rp = 7000, a = 15000, v = Math.sqrt(GM.earth * (2 / rp - 1 / a));
  const period = 2 * Math.PI * Math.sqrt(a ** 3 / GM.earth);
  const r = propagate(earthModel(6378), { initialState: [rp, 0, 0, 0, v, 0], t1: period, rtol: 1e-12, atol: 1e-12 });
  for (let i = 0; i <= 50; i++) {
    const s = r.stateAt(period * i / 50);
    const energy = (s[3] ** 2 + s[4] ** 2 + s[5] ** 2) / 2 - GM.earth / Math.hypot(...s.slice(0, 3));
    close(energy, -GM.earth / (2 * a), 2e-9);
    close(s[0] * s[4] - s[1] * s[3], rp * v, 2e-6);
  }
});

test('Earth-centered Sun/Earth/Moon acceleration includes the indirect third-body terms', () => {
  const moon = [384400, 1000, -200, 0, 1, 0], sun = [149597870, -4000, 2000, 0, 30, 0];
  const bodies = [{ id: 'earth', gm: GM.earth, stateAt: zero },
    { id: 'moon', gm: GM.moon, stateAt: () => moon }, { id: 'sun', gm: GM.sun, stateAt: () => sun }];
  const options = { id: 'sun-earth-moon', bodies, frame: 'earth-centered-nonrotating', timeScale: 'TDB-seconds-from-J2000' };
  const relative = createPointMassModel({ ...options, originBodyId: 'earth' });
  const inertialAtInstant = createPointMassModel(options);
  const state = [7000, 3000, -2000, 0, 0, 0];
  const inertialAcceleration = inertialAtInstant.derivative(0, state);
  const earthAcceleration = [0, 0, 0];
  for (const [gm, b] of [[GM.moon, moon], [GM.sun, sun]]) {
    const norm = Math.hypot(...b.slice(0, 3));
    for (let j = 0; j < 3; j++) earthAcceleration[j] += gm * b[j] / norm ** 3;
  }
  const actual = relative.derivative(0, state);
  for (let j = 0; j < 3; j++) close(actual[j + 3], inertialAcceleration[j + 3] - earthAcceleration[j], 2e-18);
  assert.ok(Math.abs(actual[3] - inertialAcceleration[3]) > 1e-6);
});

test('inertial point-mass propagation agrees with independently transformed rotating CR3BP', () => {
  const orbit = readJplOrbit(safeCatalog), { system } = orbit;
  const L = system.lengthKm, T = system.timeSeconds, totalGM = L ** 3 / T ** 2;
  const stateAt = fraction => time => {
    const theta = time / T, r = fraction * L;
    return [r * Math.cos(theta), r * Math.sin(theta), 0, -r / T * Math.sin(theta), r / T * Math.cos(theta), 0];
  };
  const inertial = createPointMassModel({ id: 'circular-primaries', frame: 'barycentric-orbit-plane', timeScale: 'seconds-from-scenario-epoch',
    bodies: [{ id: 'earth', gm: (1 - system.mu) * totalGM, stateAt: stateAt(-system.mu) },
      { id: 'moon', gm: system.mu * totalGM, stateAt: stateAt(1 - system.mu) }] });
  const initial = rotatingToInertial(dimensionalizeState(orbit.state, system), { angle: 0, angularRate: 1 / T });
  const r = propagate(inertial, { initialState: initial, t1: 1.2 * T, rtol: 1e-12,
    atol: [1e-8, 1e-8, 1e-8, 1e-13, 1e-13, 1e-13] });
  const synodic = propagate(createCR3BP(system), { initialState: orbit.state, t1: 1.2, rtol: 1e-12, atol: 1e-14 });
  for (const t of [0.2, 0.7, 1.2]) {
    const rotated = inertialToRotating(r.stateAt(t * T), { angle: t, angularRate: 1 / T });
    closeVector(normalizeState(rotated, system), synodic.stateAt(t), 2e-10);
  }
});

test('radial free fall stops at finite body surface at analytic impact time', () => {
  const r0 = 10000, surface = 6378;
  const analytic = Math.sqrt(r0 ** 3 / (2 * GM.earth)) *
    (Math.acos(Math.sqrt(surface / r0)) + Math.sqrt(surface / r0 * (1 - surface / r0)));
  const r = propagate(earthModel(surface), { initialState: [r0, 0, 0, 0, 0, 0], t1: analytic + 1000,
    rtol: 1e-12, atol: 1e-12, eventTimeTolerance: 1e-8 });
  assert.equal(r.status, 'event'); assert.equal(r.events[0].name, 'impact:earth');
  close(r.finalTime, analytic, 2e-7); close(r.finalState[0], surface, 2e-7);
});

test('high-speed encounter cannot step through a small physical body', () => {
  const model = createPointMassModel({ id: 'fast-encounter', frame: 'inertial', timeScale: 'seconds',
    bodies: [{ id: 'target', gm: 1e-6, radiusKm: 1, stateAt: zero }] });
  const r = propagate(model, { initialState: [-100, 0, 0, 1000, 0, 0], t1: 1, initialStep: 1, maxStep: 1 });
  assert.equal(r.status, 'event'); close(r.finalState[0], -1, 2e-8); close(r.finalTime, 0.099, 1e-9);
});

test('body ephemerides are queried at intermediate stage times; input ownership is preserved', () => {
  const times = [], initial = [20, 0, 0, 0, 0.1, 0];
  const model = createPointMassModel({ id: 'moving', frame: 'inertial', timeScale: 'seconds',
    bodies: [{ id: 'moving', gm: 1, stateAt: t => { times.push(t); return [t, 0, 0, 1, 0, 0]; } }] });
  propagate(model, { initialState: initial, t1: 1 });
  assert.ok(times.some(t => t > 0 && t < 1)); assert.deepEqual(initial, [20, 0, 0, 0, 0.1, 0]);
});

test('point-mass derivative output can alias the input', () => {
  const model = earthModel(6378), state = new Float64Array([7000, 30, -20, 1, 7, 0.1]);
  const expected = model.derivative(0, state);
  closeVector(model.derivative(0, state, state), expected, 0);
});

test('invalid bodies, missing/invalid ephemerides and origin convention mistakes fail loudly', () => {
  const base = { id: 'test', frame: 'inertial', timeScale: 'seconds', bodies: [{ id: 'earth', gm: GM.earth, stateAt: zero }] };
  assert.throws(() => createPointMassModel({ ...base, bodies: [] }));
  assert.throws(() => createPointMassModel({ ...base, bodies: [...base.bodies, ...base.bodies] }), /unique/);
  assert.throws(() => createPointMassModel({ ...base, originBodyId: 'missing' }), /originBodyId/);
  assert.throws(() => createPointMassModel({ ...base, frame: '' }), /frame/);
  const bad = createPointMassModel({ ...base, bodies: [{ id: 'earth', gm: 1, stateAt: () => [1, 2, 3] }] });
  assert.throws(() => bad.derivative(0, [2, 3, 4, 0, 0, 0]), /6 numbers/);
  const origin = createPointMassModel({ ...base, originBodyId: 'earth', bodies: [{ id: 'earth', gm: 1, stateAt: () => [1, 0, 0, 0, 0, 0] }] });
  assert.throws(() => origin.derivative(0, [2, 0, 0, 0, 0, 0]), /must be zero/);
  assert.throws(() => propagate(earthModel(6378), { initialState: [6000, 0, 0, 0, 0, 0], t1: 1 }), /inside/);
  assert.throws(() => earthModel(0).derivative(0, zero()), /singularity/);
});

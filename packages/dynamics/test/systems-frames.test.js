import test from 'node:test';
import assert from 'node:assert/strict';
import { GM, EARTH_MOON, SUN_EARTH, createSystem, systemFromGM, dimensionalizeState,
  normalizeState, rotatingToInertial, inertialToRotating, readJplOrbit } from '../src/index.js';
import { close, closeVector, moonCatalog, sunCatalog, safeCatalog } from './helpers.js';

test('catalog profiles preserve normalization and do not substitute a mean distance', () => {
  for (const [system, catalog] of [[EARTH_MOON, moonCatalog], [SUN_EARTH, sunCatalog]]) {
    close(system.mu, Number(catalog.system.mass_ratio), 0);
    close(system.lengthKm, Number(catalog.system.lunit), 0);
    close(system.timeSeconds, Number(catalog.system.tunit), 0);
    assert.ok(Object.isFrozen(system));
  }
  assert.notEqual(EARTH_MOON.lengthKm, 384400);
  const physical = systemFromGM({ id: 'mean-distance-de440', gmPrimary: GM.earth, gmSecondary: GM.moon, lengthKm: 384400 });
  close(physical.timeSeconds ** 2 * (GM.earth + GM.moon) / 384400 ** 3, 1, 1e-15);
  assert.notEqual(physical.mu, EARTH_MOON.mu);
});

test('dimensional state scaling round trip includes velocity scale and preserves inputs', () => {
  const state = [0.8, -0.1, 0.2, 0.03, 0.1, -0.01];
  const copy = [...state], dimensional = dimensionalizeState(state, EARTH_MOON);
  close(dimensional[0], 0.8 * EARTH_MOON.lengthKm, 0);
  close(dimensional[4], 0.1 * EARTH_MOON.lengthKm / EARTH_MOON.timeSeconds, 1e-16);
  closeVector(normalizeState(dimensional, EARTH_MOON), state, 2e-16);
  assert.deepEqual(state, copy);
});

test('frame transform includes omega cross r and inertial origin velocity', () => {
  const options = { angle: Math.PI / 2, angularRate: 0.1, origin: [3, 4, 5, 6, 7, 8] };
  const state = [10, 0, 2, 0, 0, 3];
  closeVector(rotatingToInertial(state, options), [3, 14, 7, 5, 7, 11], 2e-15);
  closeVector(inertialToRotating([3, 14, 7, 5, 7, 11], options), state, 2e-15);
});

test('frame transform velocities match differentiated positions for moving input/origin', () => {
  const state = [100, -40, 15, 0.7, -0.2, 0.3], origin = [1, 2, 3, 0.1, 0.2, -0.1];
  const rate = -0.03, angle = 0.7, dt = 1e-4;
  const expected = rotatingToInertial(state, { angle, angularRate: rate, origin });
  const at = t => rotatingToInertial(state.map((v, i) => i < 3 ? v + t * state[i + 3] : v),
    { angle: angle + t * rate, angularRate: rate, origin: origin.map((v, i) => i < 3 ? v + t * origin[i + 3] : v) });
  const before = at(-dt), after = at(dt);
  for (let i = 0; i < 3; i++) close((after[i] - before[i]) / (2 * dt), expected[i + 3], 2e-10);
});

test('arbitrary frame and scale round trips', () => {
  for (const angle of [-8, -1.3, 0, 2.4]) {
    const options = { angle, angularRate: -0.02, origin: [1, -2, 3, -4, 5, 6] };
    const state = [100, -200, 300, -0.2, 0.3, 0.4];
    closeVector(inertialToRotating(rotatingToInertial(state, options), options), state, 1e-13);
  }
});

test('catalog parser uses field names, converts numbers, and carries provenance', () => {
  const orbit = readJplOrbit(safeCatalog, 0, { primaryRadiusKm: 6378 });
  const shuffled = structuredClone(safeCatalog);
  shuffled.fields.reverse(); shuffled.data.forEach(row => row.reverse());
  closeVector(readJplOrbit(shuffled).state, orbit.state, 0);
  assert.equal(orbit.system.primaryRadiusKm, 6378);
  assert.equal(orbit.provenance.family, 'halo');
  assert.ok(orbit.period > 0 && orbit.state instanceof Float64Array);
  assert.equal(typeof safeCatalog.data[0][0], 'string');
});

test('malformed profiles, frames, and catalogs are rejected', () => {
  for (const change of [{ mu: 0 }, { mu: 0.6 }, { lengthKm: 0 }, { timeSeconds: NaN },
    { primaryRadiusKm: -1 }, { primaryRadiusKm: EARTH_MOON.lengthKm }, { id: '' }]) {
    assert.throws(() => createSystem({ ...EARTH_MOON, ...change }));
  }
  assert.throws(() => normalizeState([1, 2, 3], EARTH_MOON));
  assert.throws(() => rotatingToInertial([0, 0, 0, 0, 0, 0], { angle: NaN, angularRate: 1 }));
  assert.throws(() => readJplOrbit(safeCatalog, -1));
  for (const mutate of [
    c => { c.signature.version = '2.0'; }, c => { c.fields.pop(); },
    c => { c.data[0][0] = ''; }, c => { c.data[0][0] = null; },
    c => { c.system.mass_ratio = 'garbage'; }, c => { c.fields[1] = c.fields[0]; },
  ]) { const c = structuredClone(safeCatalog); mutate(c); assert.throws(() => readJplOrbit(c)); }
});

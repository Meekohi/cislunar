import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createCR3BP, propagate, planeCrossing } from '@cislunar/dynamics';
import { defaultConfig, getPreset } from '../src/presets.js';
import { runScenario, continuationOf, appendSegment, exportRun } from '../src/simulation.js';
import seed from '../../scenarios/data/earth-moon-cycler-33.json' with { type: 'json' };
import reference from './fixtures/cycler-33-reference.json' with { type: 'json' };

const id = 'earth-moon-cycler-33';

test('cycler preserves published normalization and matches independent SciPy reference', () => {
  const preset = getPreset(id), config = defaultConfig(id);
  assert.equal(preset.system.mu, 0.012150584270572);
  assert.equal(preset.system.lengthKm, 384400);
  assert.equal(config.rtol, 1e-12);
  assert.ok(Math.abs(config.duration * preset.system.timeSeconds / 86400 - 84.8097248287711) < 1e-10);
  const r = runScenario({ ...config, sampleCount: reference.times.length });
  assert.equal(r.status, 'finished'); assert.equal(r.events.length, 0);
  assert.ok(Math.abs(r.initialJacobi - seed.published.jacobi) < 1e-14);
  assert.ok(r.maxJacobiError < 1e-9);
  assert.ok(r.endpointOffsetKm < 0.01, `position closure ${r.endpointOffsetKm} km`);
  for (let i = 0; i < reference.times.length; i++) {
    assert.ok(Math.abs(r.times[i] - reference.times[i]) < 1e-13);
    for (let j = 0; j < 6; j++) assert.ok(Math.abs(r.states[6*i+j] - reference.states[i][j]) < 1e-7,
      `sample ${i}, component ${j} differs from independent DOP853 reference`);
    assert.equal(r.states[6*i+2], 0); assert.equal(r.states[6*i+5], 0);
  }
  const hash = createHash('sha256').update(readFileSync(new URL('../../scenarios/data/earth-moon-cycler-33.json', import.meta.url))).digest('hex');
  assert.equal(hash, reference.seedSha256);
  assert.equal(exportRun(r, 'rotating').source.table, 'Table I, Earth-Moon (3,3) row');
});

test('cycler completes three prograde circuits around each body and clears both surfaces', () => {
  const p = getPreset(id), model = createCR3BP(p.system);
  const r = propagate(model, { initialState: p.state, t1: p.duration, rtol: 1e-12, atol: 1e-14,
    events: [planeCrossing({ name: 'axis' }),
      { name: 'perilune', direction: 1, evaluate: (_t, s) => (s[0]-1+p.system.mu)*s[3]+s[1]*s[4]+s[2]*s[5] }] });
  const crossings = r.events.filter(e => e.name === 'axis' && e.time < p.duration - 1e-5);
  assert.equal(crossings.filter(e => e.state[0] < -p.system.mu && e.state[4] < 0).length, 3);
  assert.equal(crossings.filter(e => e.state[0] > 1-p.system.mu && e.state[4] > 0).length, 3);
  assert.equal(r.status, 'finished');
  const lunarAltitudes = r.events.filter(e => e.name === 'perilune').map(e =>
    Math.hypot(e.state[0]-1+p.system.mu,e.state[1],e.state[2])*p.system.lengthKm-p.system.secondaryRadiusKm);
  const expectedMinimum = Math.min(...reference.closestApproaches.find(e => e.body === 'Moon').altitudesKm);
  assert.ok(Math.abs(Math.min(...lunarAltitudes)-expectedMinimum) < 0.01);
  assert.ok(Math.min(...lunarAltitudes) > 3000);
});

test('cycler continues through four periods with complete history and no seed resets', () => {
  let r = runScenario(defaultConfig(id));
  for (let count = 2; count <= 4; count++) {
    const next = runScenario(r.config, continuationOf(r));
    assert.deepEqual(Array.from(next.states.slice(0, 6)), Array.from(r.states.slice(-6)));
    r = appendSegment(r, next);
    assert.equal(r.status, 'finished'); assert.equal(r.initialTime, 0);
    const expected = reference.fourPeriodStates[count-1];
    // This near-bifurcation seed accumulates phase error: this is a finite-horizon
    // regression envelope, not the metre-scale one-period closure criterion above.
    const positionErrorKm = Math.hypot(...r.states.slice(-6, -3).map((v,i) => v-expected[i]))*r.preset.system.lengthKm;
    assert.ok(positionErrorKm < 5, `period ${count}: ${positionErrorKm} km from DOP853`);
    assert.equal(r.times.length, count * 1600 + 1);
  }
});

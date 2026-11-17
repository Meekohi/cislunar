import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCR3BP, createSystem, propagate, GM } from '@cislunar/dynamics';
import { getEarthMoonPreset, EARTH_MOON_SYSTEM } from '@cislunar/scenarios/earth-moon';
import { ephemeris, cr3bpToEphemeris, ephemerisToCr3bp, synodicClock, datedModel, cyclerGuess, correctCycler, targetSegments } from '../src/index.js';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/moon-sun-50d.json', import.meta.url)));
const moon = ephemeris(fixture.moon), sun = ephemeris(fixture.sun), mu = EARTH_MOON_SYSTEM.mu;
const cycler11 = getEarthMoonPreset('earth-moon-cycler-11');

test('CR3BP <-> dated frame conversion round-trips and matches the CR3BP for a circular Moon', () => {
  const t = moon.start + 5 * 86400e3, q = cycler11.state, back = ephemerisToCr3bp(cr3bpToEphemeris(q, t, { mu, moon }), t, { mu, moon });
  assert.ok(back.every((x, i) => Math.abs(x - q[i]) < 1e-12));
  // Circular Moon consistent with the CR3BP: the converted trajectory in the dated point-mass model
  // reproduces the CR3BP (8.7 days, Earth-centered with indirect terms).
  const L = 384400, n0 = Math.sqrt((GM.earth + GM.moon) / L ** 3);
  const circ = { start: 0, end: 1e13, stateAt: t => { const a = n0 * t / 1000; return [L * Math.cos(a), L * Math.sin(a), 0, -L * n0 * Math.sin(a), L * n0 * Math.cos(a), 0]; } };
  const t0 = 4e8, t1 = t0 + 2 / n0 * 1000;
  assert.ok(Math.abs(synodicClock(circ, t0, t1).end - 2) < 1e-9);
  const cr = propagate(createCR3BP(createSystem({ id: 'c', mu, lengthKm: L, timeSeconds: 1 / n0 })), { initialState: q, t1: 2, rtol: 1e-13, atol: 1e-15 });
  const pm = propagate(datedModel(circ, null), { initialState: cr3bpToEphemeris(q, t0, { mu, moon: circ }), t0: t0 / 1000, t1: t1 / 1000, rtol: 1e-13, atol: 1e-10 });
  const out = ephemerisToCr3bp(Array.from(pm.finalState), t1, { mu, moon: circ });
  assert.ok(Math.hypot(...out.slice(0, 3).map((x, i) => x - cr.finalState[i])) * L < .1, 'point-mass and CR3BP differ by more than 100 m');
});

test('level-1 targeting reaches every patch position and reports the burns', () => {
  const t0 = moon.start + 86400e3, guess = cyclerGuess({ seed: cycler11.state, mu, moon, t0, durationSeconds: 5 * 86400 });
  const times = guess.times.map(t => t / 1000), model = datedModel(moon, sun);
  const r = targetSegments({ model, times, positions: guess.states.map(s => s.slice(0, 3)), velocities: guess.states.map(s => s.slice(3)) });
  assert.ok(r && r.burns.length === times.length - 2);
  for (let i = 0; i < times.length - 1; i++) {
    const end = propagate(model, { initialState: r.states[i], t0: times[i], t1: times[i + 1], rtol: 1e-11, atol: 1e-9 }).finalState;
    assert.ok(Math.hypot(...[0, 1, 2].map(a => end[a] - guess.states[i + 1][a])) < 1e-2);
  }
});

test('the (1,1) cycler corrects to a continuous ballistic trajectory of the real Earth-Moon-Sun model', () => {
  const t0 = moon.start + 86400e3, duration = cycler11.duration * EARTH_MOON_SYSTEM.timeSeconds;
  const guess = cyclerGuess({ seed: cycler11.state, mu, moon, t0, durationSeconds: duration });
  const r = correctCycler({ guess, moon, sun });
  assert.equal(r.ballistic, true); assert.equal(r.burns.length, 0);
  assert.ok(r.stats.maxPositionDefectKm < 1e-3 && r.stats.maxVelocityDefectKmS < 1e-6);
  // The dense trajectory is continuous across patch points (no jumps between 10-minute samples).
  let fastest = 0; for (let i = 1; i < r.samples.length; i++) fastest = Math.max(fastest, Math.hypot(...[1, 2, 3].map(a => r.samples[i][a] - r.samples[i - 1][a])) / ((r.samples[i][0] - r.samples[i - 1][0]) / 1000));
  assert.ok(fastest < 5, `apparent speed ${fastest} km/s`);
  // Real-world departures from the idealized pattern are reported, not hidden.
  assert.ok(r.stats.meanDeviationKm > 1000 && r.stats.closestLunarAltitudeKm > 1000);
});

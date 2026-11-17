import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GM, rotatingToInertial } from '@cislunar/dynamics';
import { BODY_ORBIT_PRESETS, SATELLITE_SYSTEM, EARTH_SIDEREAL_SECONDS } from '../src/body-orbits.js';
import { defaultConfig } from '../src/presets.js';
import { runScenario, continuationOf, appendSegment, exportRun } from '../src/simulation.js';

test('satellite seeds have the requested inertial circular speed, altitude, and inclination', () => {
  for (const p of BODY_ORBIT_PRESETS) {
    const { system: s, elements: e } = p;
    const bodyX = p.focusBody === 0 ? -s.mu : 1-s.mu;
    const state = rotatingToInertial(p.state, { angle: 0, angularRate: 1 });
    const r = Math.hypot(state[0]-bodyX, state[1], state[2])*s.lengthKm;
    const v = Math.hypot(state[3], state[4]-bodyX, state[5])*s.velocityKmS;
    const gm = p.focusBody === 0 ? GM.earth : GM.moon;
    assert.ok(Math.abs(r-e.radiusKm) < 1e-7, p.id);
    assert.ok(Math.abs(v*v*r/gm-1) < 1e-12, p.id);
    assert.ok(Math.abs(Math.atan2(state[5],state[4]-bodyX)*180/Math.PI-e.inclinationDeg) < 1e-10, p.id);
    assert.ok(Math.abs(p.duration*s.timeSeconds-e.periodSeconds) < 1e-9);
  }
});

test('Earth GEO is a sidereal-day seed while the lunar synchronous trial lies beyond the Hill scale', () => {
  const geo = BODY_ORBIT_PRESETS.find(p => p.id === 'earth-geo');
  const lunar = BODY_ORBIT_PRESETS.find(p => p.id === 'moon-synchronous');
  assert.ok(Math.abs(geo.elements.periodSeconds-EARTH_SIDEREAL_SECONDS) < 1e-9);
  assert.ok(Math.abs(geo.elements.altitudeKm-35786) < 1);
  assert.ok(Math.abs(lunar.duration-2*Math.PI) < 1e-14);
  assert.ok(lunar.elements.radiusKm > lunar.elements.approximateHillRadiusKm);
  assert.match(lunar.note, /not stable lunar GEO/);
  const r = runScenario(defaultConfig(lunar.id));
  const finalRadius = Math.hypot(r.states.at(-6)-1+SATELLITE_SYSTEM.mu,r.states.at(-5),r.states.at(-4))*SATELLITE_SYSTEM.lengthKm;
  assert.equal(r.status, 'finished');
  assert.ok(finalRadius > 2*lunar.elements.radiusKm, 'Earth perturbation must not be suppressed into an artificial lunar circle');
});

test('low Earth and lunar orbits follow the analytic two-body limit while retaining third-body perturbations', () => {
  for (const id of ['earth-leo', 'earth-polar', 'moon-low', 'moon-polar']) {
    const p = BODY_ORBIT_PRESETS.find(p => p.id === id), r = runScenario(defaultConfig(id));
    const s = p.system, e = p.elements, bodyX = p.focusBody === 0 ? -s.mu : 1-s.mu;
    const inclination = e.inclinationDeg*Math.PI/180;
    let maxErrorKm = 0;
    for (let i = 0; i < r.times.length; i++) {
      const t = r.times[i];
      const center = rotatingToInertial([bodyX,0,0,0,0,0], { angle:t, angularRate:1 });
      const theta = 2*Math.PI*t/r.config.duration;
      const expected = [Math.cos(theta),Math.sin(theta)*Math.cos(inclination),Math.sin(theta)*Math.sin(inclination)].map(v => v*e.radiusKm);
      const error = Math.hypot(...expected.map((v,j) => (r.inertialStates[i*6+j]-center[j])*s.lengthKm-v));
      maxErrorKm = Math.max(maxErrorKm,error);
    }
    assert.equal(r.status,'finished');
    assert.ok(maxErrorKm < 2, `${id}: ${maxErrorKm} km from the isolated two-body limit`);
    assert.ok(maxErrorKm > 1e-5, 'third-body perturbation should be present');
    assert.ok(r.maxJacobiError < 1e-8);
  }
});

test('all body presets propagate, continue from exact endpoints, and export their construction', () => {
  for (const p of BODY_ORBIT_PRESETS) {
    const a = runScenario(defaultConfig(p.id));
    assert.equal(a.status,'finished',p.id);
    const b = runScenario(a.config,continuationOf(a));
    const r = appendSegment(a,b), output = exportRun(r,'inertial');
    assert.equal(r.segmentCount,2); assert.equal(r.initialTime,0);
    assert.equal(output.source.elements.centralBody,p.elements.centralBody);
    assert.equal(output.source.elements.altitudeKm,p.elements.altitudeKm);
    assert.equal(output.samples.length,3201);
  }
});

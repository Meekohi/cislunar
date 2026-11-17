// File I/O belongs to consumers; nothing in src/ imports node:fs.
import { readFileSync } from 'node:fs';
import { createCR3BP, readJplOrbit, propagate } from '@cislunar/dynamics';

const catalog = JSON.parse(readFileSync(new URL('../test/fixtures/jpl-earth-moon-halo.json', import.meta.url), 'utf8'));
const orbit = readJplOrbit(catalog, 0, { primaryRadiusKm: 6378.1363 });
const model = createCR3BP(orbit.system);
const trajectory = propagate(model, { initialState: orbit.state, t1: orbit.period, rtol: 1e-12, atol: 1e-14 });
const times = Array.from({ length: 201 }, (_, i) => orbit.period * i / 200);
const samples = trajectory.sample(times);
let jacobiDrift = 0;
for (let i = 0; i < times.length; i++) {
  jacobiDrift = Math.max(jacobiDrift, Math.abs(model.jacobi(samples.states.subarray(6 * i, 6 * i + 6)) - orbit.jacobi));
}
const delta = trajectory.finalState.map((v, i) => v - orbit.state[i]);
console.log(JSON.stringify({
  model: trajectory.model.id,
  status: trajectory.status,
  periodDays: orbit.period * orbit.system.timeSeconds / 86400,
  positionClosureKm: Math.hypot(...delta.slice(0, 3)) * orbit.system.lengthKm,
  velocityClosureKmS: Math.hypot(...delta.slice(3)) * orbit.system.velocityKmS,
  maxSampledJacobiDrift: jacobiDrift,
  samples: times.length,
  ...trajectory.stats,
}, null, 2));

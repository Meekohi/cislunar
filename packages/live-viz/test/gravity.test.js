import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decodeField, layers, sample } from '../src/gravity/field.js';
import { project, unproject } from '../src/gravity/globe.js';
import { reliefRadius } from '../src/gravity/relief.js';
import { orderShellFragments } from '../src/gravity/shells.js';

// Bilinearly evaluated from the original NASA NetCDF and PDS float grids before packing.
// Cover both longitude hemispheres, the southern hemisphere, and the wrap at 0°.
const reference = [
  [-16, 33, 254.20254, 299.32330],
  [-95, -20, 648.30292, 209.63048],
  [59, 17, 517.17951, 319.32001],
  [0, 0, 183.31985, 178.42482],
  [180, 40, -0.59282, 21.14554],
  [0, 90, -19.05886, -6.33018],
  [-1, -90, 36.29242, 128.49519],
];
for (const [i, id] of ['mascons', 'free-air'].entries()) {
  test(`${id} matches source values within the 0.05 mGal encoding bound`, () => {
    const raw = gunzipSync(readFileSync(new URL(`../public/gravity/${id}.grid`, import.meta.url)));
    const field = decodeField(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), layers[id]);
    for (const [lon, lat, ...values] of reference) {
      const result = sample(field, lon, lat);
      assert.ok(Math.abs(result - values[i]) < 0.05001, `${lon}, ${lat}: ${result} vs ${values[i]}`);
      assert.ok(Math.abs(result - sample(field, lon + 360, lat)) < 1e-9);
    }
  });
}

test('orthographic sampling is north-up and east-right across the antimeridian', () => {
  const view = { lon: 178, sin: 0.5, cos: Math.sqrt(3) / 2 };
  const p = project(-178, 44, view);
  assert.ok(p.visible && p.x > 0 && p.y > 0);
  const q = unproject(p.x, p.y, view);
  assert.ok(Math.abs(q.lat - 44) < 1e-10 && Math.abs(q.lon + 178) < 1e-10);
  assert.equal(project(0, 0, view).visible, false);
  assert.equal(unproject(1, 1, view), null);
});

test('the relief scale preserves the order of signed gravity values above the reference sphere', () => {
  const radii = [-3000, -200, 0, 200, 3000].map(reliefRadius);
  assert.ok(radii[0] > 1);
  assert.ok(radii.every((r, i) => !i || r > radii[i - 1]));
  assert.deepEqual(radii.slice(1, 4).map(r => Math.round((r - 1) * 100)), [9, 18, 27]);
});

test('crossing translucent shells paint the nearer color last and preserve picking depths', () => {
  function surface(left, top, width, depth, colors) {
    const data = new Uint8ClampedArray(Uint32Array.from(colors).buffer);
    return { left, top, depth, image: { width, height: depth.length / width, data } };
  }
  const inner = surface(1, 1, 3, [4, 1, 3], [11, 12, 13]);
  const outer = surface(0, 0, 4, [0, 0, 0, 0, 0, 2, 2, -Infinity], [0, 0, 0, 0, 0, 21, 22, 0]);
  orderShellFragments(inner, outer);
  assert.deepEqual([...new Uint32Array(inner.image.data.buffer)], [21, 12, 13]);
  assert.deepEqual([...new Uint32Array(outer.image.data.buffer)], [0, 0, 0, 0, 0, 11, 22, 0]);
  assert.deepEqual(inner.depth, [4, 1, 3]);
  assert.deepEqual(outer.depth.slice(5), [2, 2, -Infinity]);
});

test('nested shells match independent degree-1200 point solves and preserve their ordering', () => {
  const model = JSON.parse(readFileSync(new URL('../public/gravity/shells.json', import.meta.url)));
  // Radial departures in meters from Brent roots of |MakeGravGridPoint| - target.
  const roots = [
    [33, -16, 1502.861, 919.393, 367.388],
    [-20, -95, 732.226, 25.372, -48.242],
    [17, 59, 1414.581, 634.133, 112.640],
    [70, 178, -447.083, -491.204, -408.532],
  ];
  let previousOuter = 0, previousLevel = Infinity;
  for (const [i, level] of model.shells.entries()) {
    const raw = gunzipSync(readFileSync(new URL(`../public/gravity/${level.id}.grid`, import.meta.url)));
    const field = decodeField(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
      { width: 720, height: 361, cellCentered: false, unitsPerCount: 1 });
    for (const [lat, lon, ...meters] of roots) {
      assert.ok(Math.abs(sample(field, lon, lat) - meters[i]) < 0.51);
      assert.equal(sample(field, lon, lat), sample(field, lon + 360, lat));
    }
    const radius = (model.radiusKm + level.nominalKm) * 1000;
    assert.ok(Math.abs(model.gm / radius ** 2 - level.level) < 1e-13);
    assert.ok(level.level < previousLevel);
    assert.ok(level.nominalKm + 12 * level.minMeters / 1000 > previousOuter);
    previousLevel = level.level;
    previousOuter = level.nominalKm + 12 * level.maxMeters / 1000;
  }
});

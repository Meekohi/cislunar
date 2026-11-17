import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MakeTime, RotateVector, Rotation_EQJ_EQD, SiderealTime, Vector } from 'astronomy-engine';
import { parseLaunchList, mergeLaunches, launchTimes, supplementalForLaunches, designatorPrefix, padPosition,
  compileCatalog, catalogFrame, satelliteState } from '../src/index.js';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/launches-sample.json', import.meta.url)));

test('Launch Library 2 records normalize to compact launches and malformed records are rejected', () => {
  const broken = { ...fixture.launchLibrary.results[0], id: 'broken', pad: { latitude: 'x', longitude: 0 } };
  const { launches, rejected } = parseLaunchList({ results: [...fixture.launchLibrary.results, broken] });
  assert.equal(launches.length, 4); assert.deepEqual(rejected, [{ id: 'broken', reason: 'Invalid pad coordinates' }]);
  const starship = launches.find(l => l.name.startsWith('Starship'));
  assert.equal(starship.designator, '2026-256'); assert.equal(starship.net, Date.parse('2026-11-13T22:47:36Z'));
  assert.equal(starship.flown, true); assert.equal(starship.netPrecision, 'Second');
  assert.ok(Math.abs(starship.pad.lat - 25.99677) < 1e-9 && starship.pad.lon < -97);
  const failure = launches.find(l => l.status === 'Failure');
  assert.equal(failure.flown, true); assert.equal(failure.designator, null);
  const tbd = launches.find(l => l.netPrecision === 'Month');
  assert.equal(tbd.flown, false); assert.equal(launchTimes(launches).size, 2);
  assert.throws(() => parseLaunchList({ detail: 'Request was throttled.' }), /Launch Library/);
});

test('merging keeps newer schedule data by id and chronological order', () => {
  const { launches } = parseLaunchList(fixture.launchLibrary);
  const moved = { ...launches[0], net: Math.max(...launches.map(l => l.net)) + 1, status: 'Hold' };
  const merged = mergeLaunches(launches, [moved]);
  assert.equal(merged.length, launches.length); assert.equal(merged.at(-1).status, 'Hold');
  assert.ok(merged.every((l, i) => !i || merged[i - 1].net <= l.net));
});

test('supplemental records fill only launches with no official elements and propagate with 9-digit IDs', () => {
  const chosen = supplementalForLaunches(['2026-256', '2026-244'], fixture.official.records, fixture.supplemental.records);
  assert.deepEqual([...new Set(chosen.map(r => designatorPrefix(r.OBJECT_ID)))], ['2026-256']);
  const net = Date.parse('2026-11-13T22:47:36Z');
  const { objects, rejected } = compileCatalog(chosen, { launchTimes: new Map([['2026-256', net]]) });
  assert.equal(rejected.length, 0); assert.ok(objects.every(o => o.id.length === 9 && o.launch === net));
  assert.equal(satelliteState(objects[0], net - 1000), null);
  assert.equal(satelliteState(objects[0], Date.parse(objects[0].record.EPOCH + 'Z')).length, 6);
  const before = catalogFrame(objects, net - 1000), after = catalogFrame(objects, net + 86_400_000);
  assert.equal(before.prelaunch, objects.length); assert.equal(before.failures, 0); assert.ok(!before.valid.some(Boolean));
  assert.equal(after.prelaunch, 0); assert.ok(after.valid.every(Boolean));
  assert.equal(designatorPrefix('UNKNOWN'), null);
});

test('pad positions rotate with Earth: J2000 vector recovers geodetic longitude from sidereal time', () => {
  for (const [lat, lon, iso] of [[25.99677, -97.15799, '2026-11-13T22:47:36Z'], [-39.262833, 177.864469, '2026-11-14T05:30:00Z'], [62.9273, 40.45, '2027-03-01T00:00:00Z']]) {
    const time = Date.parse(iso), p = padPosition(lat, lon, time), radius = Math.hypot(...p);
    assert.ok(radius > 6356 && radius < 6379, `radius ${radius}`);
    const t = MakeTime(new Date(time)), d = RotateVector(Rotation_EQJ_EQD(t), new Vector(...p.map(x => x / 149597870.7), t));
    const longitude = ((Math.atan2(d.y, d.x) * 180 / Math.PI - SiderealTime(t) * 15 + 540) % 360) - 180;
    assert.ok(Math.abs(longitude - lon) < 1e-6, `longitude ${longitude}`);
    // Geodetic latitude exceeds geocentric latitude away from the equator.
    const geocentric = Math.asin(d.z / Math.hypot(d.x, d.y, d.z)) * 180 / Math.PI;
    assert.ok(Math.abs(geocentric) <= Math.abs(lat) && Math.abs(lat) - Math.abs(geocentric) < .2);
  }
});

test('modeled ascent leaves the pad vertically, inserts into the group plane and coasts continuously', async () => {
  const { ascentModel, ephemeris } = await import('../src/index.js');
  const net = Date.parse('2026-11-13T22:47:36Z'), lat = 25.99677, lon = -97.15799;
  const chosen = supplementalForLaunches(['2026-256'], [], fixture.supplemental.records);
  const { objects } = compileCatalog(chosen);
  const groupStates = objects.map(o => satelliteState(o, net + 540000));
  const model = ascentModel({ lat, lon, net, groupStates }), series = ephemeris(model);
  const start = series.stateAt(net), pad = padPosition(lat, lon, net);
  assert.ok(Math.hypot(...start.slice(0, 3).map((x, i) => x - pad[i])) < 1);
  assert.ok(model.altitudeKm > 150 && model.altitudeKm < 400 && Math.abs(model.crossPlaneKm) < 300);
  // Compare with the pad at the same instant: in inertial axes the pad itself moves with Earth's rotation.
  const early = series.stateAt(net + 30000), padNow = padPosition(lat, lon, net + 30000), r0 = Math.hypot(...padNow), climb = Math.hypot(...early.slice(0, 3)) - r0;
  const ground = Math.acos(early.slice(0, 3).reduce((s, x, i) => s + x * padNow[i], 0) / Math.hypot(...early.slice(0, 3)) / r0) * 6378;
  assert.ok(climb > 3 * ground, `climb ${climb} vs downrange ${ground}`);
  const speed = t => Math.hypot(...series.stateAt(t).slice(3));
  assert.ok(Math.abs(speed(model.insertionTime - 5000) - speed(model.insertionTime + 5000)) < .5);
  assert.ok(Math.abs(Math.hypot(...series.stateAt(model.insertionTime + 600000).slice(0, 3)) - 6378.137 - model.altitudeKm) < 1e-6);
});

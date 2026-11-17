import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog, satelliteState, catalogFrame, frameAt, multiply, epochMs, classify, ephemeris, hermite, moonBasis, numericalOrbit, DAY } from '../src/index.js';

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)));
const reference=read('./fixtures/independent-states.json');
const snapshot=read('../../catalog-viz/public/data/catalog.json');
const bodies=read('../../catalog-viz/public/data/ephemerides.json').bodies;
const norm=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const identity={matrix:[1,0,0,0,1,0,0,0,1],rate:Array(9).fill(0)};

test('GP import and elapsed time reproduce independent Vallado C++ SGP4 states within 1 cm',()=>{
  for(const fixture of reference.fixtures){
    const object=compileCatalog([fixture.record]).objects[0];
    const state=satelliteState(object,fixture.time,identity);
    assert.ok(norm(state.slice(0,3),fixture.teme.slice(0,3))<1e-5);
    assert.ok(norm(state.slice(3),fixture.teme.slice(3))<1e-8);
  }
});
test('TEME alignment agrees with independent Astropy GCRS checks within 25 m and 1 cm/s',()=>{
  for(const fixture of reference.fixtures){
    const object=compileCatalog([fixture.record]).objects[0],state=satelliteState(object,fixture.time);
    assert.ok(norm(state.slice(0,3),fixture.gcrs.slice(0,3))<.025);
    assert.ok(norm(state.slice(3),fixture.gcrs.slice(3))<1e-5);
  }
});
test('UTC parsing retains submillisecond epochs and rejects incompatible GP records',()=>{
  assert.equal(epochMs('2026-11-08T12:00:00'),Date.UTC(2026,10,8,12));
  assert.ok(Math.abs(epochMs('2026-11-08T12:00:00.123456')-Date.UTC(2026,10,8,12)-123.456)<.001);
  const record=reference.fixtures[0].record;
  const result=compileCatalog([record,record,{...record,NORAD_CAT_ID:900001,REF_FRAME:'GCRF'},{...record,NORAD_CAT_ID:900002,MEAN_MOTION:null}]);
  assert.equal(result.objects.length,1);assert.equal(result.rejected.length,3);
  assert.throws(()=>epochMs('bad date'));
});
test('full cached catalog propagates in finite batches and marks failures, with element-age accounting',()=>{
  const {objects,rejected}=compileCatalog(snapshot.records),time=Date.parse(snapshot.fetchedAt),frame=catalogFrame(objects,time);
  assert.equal(rejected.length,0);assert.ok(objects.length>1000);assert.equal(frame.states.length,6*objects.length);
  assert.ok(frame.states.every(Number.isFinite));assert.equal(frame.failures,objects.length-frame.valid.reduce((a,b)=>a+b,0));
  assert.equal(frame.stale,objects.filter(o=>Math.abs(o.epoch-time)>7*DAY).length);
});
test('120-second display interpolation remains within 20 m of direct SGP4 in a distributed catalog sample',()=>{
  const {objects}=compileCatalog(snapshot.records),time=Date.parse(snapshot.fetchedAt);
  for(const object of objects.filter((_,i)=>i%37===0)){
    const a=satelliteState(object,time),b=satelliteState(object,time+120000),middle=satelliteState(object,time+60000);
    if(!a||!b||!middle)continue;
    assert.ok(norm(Array.from(hermite(a,b,60,120).slice(0,3)),middle.slice(0,3))<.02,object.id);
  }
});
test('cubic ephemeris interpolation matches separately requested Horizons holdout states',()=>{
  const fixtures=read('./fixtures/horizons-midpoints.json');
  for(const [name,fixture] of Object.entries(fixtures)){
    const series=ephemeris({samples:fixture.brackets});
    for(const row of fixture.samples){
      const state=series.stateAt(row[0]);
      assert.ok(norm(Array.from(state.slice(0,3)),row.slice(1,4))<(name==='lro'?.01:.001),name);
    }
  }
});
test('ephemerides reject out-of-coverage requests and malformed time grids; Moon-aligned axes are orthonormal',()=>{
  const moon=ephemeris(bodies.moon),s=moon.stateAt(moon.start+1234567),basis=moonBasis(s),mapped=multiply(basis,s);
  assert.ok(Math.abs(mapped[0]-Math.hypot(...s.slice(0,3)))<1e-8);assert.ok(Math.abs(mapped[1])+Math.abs(mapped[2])<1e-8);
  for(let i=0;i<3;i++)assert.ok(Math.abs(Math.hypot(...basis.slice(i*3,i*3+3))-1)<1e-14);
  assert.throws(()=>moon.stateAt(moon.start-1),/coverage/);assert.throws(()=>moon.stateAt(moon.end+1),/coverage/);
  assert.throws(()=>ephemeris({samples:[bodies.moon.samples[0],bodies.moon.samples[0]]}),/Invalid/);
});
test('regime labels classify circular LEO, MEO, GEO and eccentric HEO by documented rules',()=>{
  assert.equal(classify({MEAN_MOTION:15,ECCENTRICITY:.001}),'LEO');
  assert.equal(classify({MEAN_MOTION:2,ECCENTRICITY:.01}),'MEO');
  assert.equal(classify({MEAN_MOTION:1.0027,ECCENTRICITY:.001}),'GEO');
  assert.equal(classify({MEAN_MOTION:2,ECCENTRICITY:.7}),'HEO');
});
test('test spacecraft uses the shared numerical core and preserves circular radius over a short arc',()=>{
  const epoch=Date.parse(snapshot.fetchedAt),radius=6778.1363,orbit=numericalOrbit({epoch,altitudeKm:400,inclinationDeg:51.6,durationSeconds:600,moon:ephemeris(bodies.moon),sun:ephemeris(bodies.sun)});
  assert.equal(orbit.status,'finished');assert.equal(orbit.samples[0][0],epoch);assert.equal(orbit.samples.at(-1)[0],epoch+600000);
  for(const row of orbit.samples)assert.ok(Math.abs(Math.hypot(...row.slice(1,4))-radius)<.01);
  assert.throws(()=>numericalOrbit({epoch,altitudeKm:-1,inclinationDeg:51.6,durationSeconds:600}),/Invalid/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSSCLocations, positionEphemeris, ephemeris, coveredState, pathWindow, DAY } from '../src/index.js';
const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)));

test('position interpolation reproduces a cubic and its derivative without claiming source velocities',()=>{
  const epoch=Date.UTC(2026,10,8), f=t=>[t**3-2*t,3*t*t,4*t+1];
  const provider=positionEphemeris({samples:[0,1,2,3,4].map(t=>[epoch+t*1000,...f(t)])});
  const s=provider.stateAt(epoch+1500);
  [0.375,6.75,7,4.75,9,4].forEach((expected,i)=>assert.ok(Math.abs(s[i]-expected)<1e-12));
  assert.equal(coveredState(provider,epoch-1),null);assert.throws(()=>provider.stateAt(epoch+5000),/coverage/);
});
test('missing intervals stay missing and no interpolation stencil bridges a gap',()=>{
  const provider=positionEphemeris({maxGapMs:2000,samples:[[0,0,0,0],[1000,1,0,0],[10000,100,0,0],[11000,101,0,0]]});
  assert.equal(provider.stateAt(5000),null);assert.equal(provider.stateAt(500)[0],.5);assert.equal(provider.stateAt(10500)[0],100.5);
  assert.throws(()=>positionEphemeris({samples:[[0,0,0,0],[0,1,1,1]]}),/Invalid/);
});
test('SSCWeb adapter decodes typed payloads and refuses the wrong frame or unsuccessful results',()=>{
  const wrap=(type,v)=>[type,v], list=v=>wrap('java.util.ArrayList',v);
  const data={Id:'artemisp1pred',Time:list([wrap('javax.xml.datatype.XMLGregorianCalendar','2026-11-08T00:00:00Z')]),Coordinates:list([{CoordinateSystem:'GEI_J_2000',X:list([100]),Y:list([200]),Z:list([300])}])};
  const response=wrap('gov.nasa.gsfc.sscweb.schema.Response',{Result:{StatusCode:'SUCCESS',StatusSubCode:'SUCCESS',Data:list([data])}});
  assert.deepEqual(parseSSCLocations(response)[0].samples,[[Date.UTC(2026,10,8),100,200,300]]);
  data.Coordinates[1][0].CoordinateSystem='GSE';assert.throws(()=>parseSSCLocations(response),/GEI_J_2000/);
  assert.throws(()=>parseSSCLocations({Result:{StatusCode:'ERROR'}}),/SSCWeb/);
});
test('ARTEMIS interpolation matches separately requested one-minute source samples within 50 m',()=>{
  const fixtures=read('./fixtures/ssc-holdouts.json');
  for(const fixture of fixtures.data.filter(d=>d.id!=='moon')){
    const provider=positionEphemeris({samples:fixture.brackets});
    for(const row of fixture.samples){const state=provider.stateAt(row[0]);assert.ok(Math.hypot(...row.slice(1).map((x,i)=>x-state[i]))<.05);}
  }
});
test('SSCWeb Moon cross-check stays in the same broad frame; documented source discrepancy is not corrected away',()=>{
  const fixture=read('./fixtures/ssc-holdouts.json').data.find(d=>d.id==='moon'),moon=ephemeris({samples:fixture.brackets});
  for(const row of fixture.samples){const state=moon.stateAt(row[0]);const difference=Math.hypot(...row.slice(1).map((x,i)=>x-state[i]));assert.ok(difference>10&&difference<25);}
});
test('long path budgets retain orbital resolution, source bounds, and an entire TESS-scale window',()=>{
  const short=pathWindow({time:0,horizon:14*DAY,period:5400000,eccentricity:.01});
  assert.equal(short.limited,true);assert.ok(short.count<=4096);assert.ok((short.end-short.start)/short.count<30000);
  const long=pathWindow({time:15*DAY,horizon:14*DAY,period:13.7*DAY,start:0,end:32*DAY});
  assert.equal(long.limited,false);assert.equal(long.end-long.start,28*DAY);assert.ok(long.count<=4096);
  const clipped=pathWindow({time:DAY,horizon:3*DAY,period:13.7*DAY,start:0,end:2*DAY});
  assert.equal(clipped.start,0);assert.equal(clipped.end,2*DAY);
});

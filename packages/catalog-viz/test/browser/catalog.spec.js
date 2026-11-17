import { checkPickedRotation, checkPlaneRotation, checkMovingMoonDrag } from '../../../../test/browser/pivot-rotation.js';
import { test,expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { checkCursorZoom, screenPosition } from '../../../../test/browser/cursor-zoom.js';

async function start(page){
  const errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  await page.goto('/');await page.waitForFunction(()=>window.catalogDiagnostics?.().batchMs>0);await expect(page.locator('#loading')).toBeHidden();
  return errors;
}
test('loads the real catalog, filters populations, searches and pins paths, exports source-bearing states',async({page})=>{
  const errors=await start(page);await page.locator('#play').click();
  const diagnostics=await page.evaluate(()=>catalogDiagnostics());expect(diagnostics.count).toBeGreaterThan(1000);expect(diagnostics.horizon).toBe(86400000);await expect(page.locator('[data-horizon="86400"]')).toHaveAttribute('aria-pressed','true');expect(diagnostics.pins).toContain('25544');
  await page.locator('#search').fill('25544');await expect(page.locator('#results .result')).toHaveCount(1);
  await page.locator('#results input').uncheck();await expect(page.locator('#pinned')).not.toContainText('ISS (ZARYA)');
  await page.locator('#results input').check();await expect(page.locator('#pinned')).toContainText('ISS (ZARYA)');
  await page.locator('#groups input[value=LEO]').uncheck();await expect(page.locator('#results .result')).toHaveCount(0);
  await page.locator('#groups input[value=LEO]').check();
  const downloadPromise=page.waitForEvent('download');await page.locator('#export').click();const download=await downloadPromise;
  const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);const payload=JSON.parse(Buffer.concat(chunks).toString());
  expect(payload.satellites.find(s=>s.id==='25544').state).toHaveLength(6);expect(payload.satellites[0].omm.EPOCH).toBeTruthy();expect(payload.catalog.source).toContain('celestrak.org');expect(payload.ephemerides.moon.frame).toBe('ICRF');
  expect(errors).toEqual([]);
});
test('continuous accelerated playback crosses batches, pauses, changes frames and guards ephemeris bounds',async({page})=>{
  const errors=await start(page);await page.locator('#rate').selectOption('300');
  const begin=await page.evaluate(()=>catalogDiagnostics().time);
  await expect.poll(()=>page.evaluate(()=>catalogDiagnostics().time),{timeout:15000}).toBeGreaterThan(begin+130000);
  await page.locator('#play').click();const paused=await page.evaluate(()=>catalogDiagnostics().time);
  await page.waitForTimeout(300);expect(await page.evaluate(()=>catalogDiagnostics().time)).toBe(paused);
  await page.locator('#rotating').click();await expect(page.locator('#rotating')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'System',exact:true}).click();await page.locator('#xy').click();
  await page.locator('[data-horizon="21600"]').click();await expect(page.locator('#horizon')).toHaveAttribute('data-value','21600');
  await page.locator('#epoch').fill('2099-01-01T00:00:00');await page.locator('#jump').click();await expect(page.locator('#message')).toContainText('Choose a UTC time');
  expect(await page.evaluate(()=>catalogDiagnostics().time)).toBe(paused);
  await page.locator('#snapshot').click();await expect(page.locator('#message')).toHaveText('');await page.waitForFunction(()=>catalogDiagnostics().batchMs>0);
  await page.screenshot({path:'test-results/catalog-system.png'});expect(errors).toEqual([]);
});
test('numerically propagates a new spacecraft alongside catalog satellites and LRO',async({page})=>{
  const errors=await start(page);await page.locator('#play').click();
  await page.getByText('Add a test spacecraft',{exact:true}).click();await page.locator('#add-custom').click();
  await page.waitForFunction(()=>catalogDiagnostics().custom);await expect(page.locator('#custom-status')).toContainText('numerical propagation');
  await page.getByRole('button',{name:'Moon',exact:true}).click();await page.locator('#lro').uncheck();await page.locator('#lro').check();
  await page.screenshot({path:'test-results/catalog-moon.png'});
  await page.locator('#remove-custom').click();expect(await page.evaluate(()=>catalogDiagnostics().custom)).toBe(false);expect(errors).toEqual([]);
});
test('fits mobile layout and retains arcball navigation without page overflow',async({page})=>{
  await page.setViewportSize({width:390,height:844});const errors=await start(page);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const canvas=page.locator('canvas'),box=await canvas.boundingBox();
  const before=await page.evaluate(()=>catalogDiagnostics().camera);
  await page.mouse.move(box.x+box.width*.4,box.y+box.height*.5);await page.mouse.down();await page.mouse.move(box.x+box.width*.7,box.y+box.height*.65,{steps:6});await page.mouse.up();
  expect(await page.evaluate(()=>catalogDiagnostics().camera)).not.toEqual(before);
  await page.locator('#rotating').click();await expect(page.locator('#rotating')).toHaveAttribute('aria-pressed','true');
  await page.screenshot({path:'test-results/catalog-mobile.png',fullPage:true});expect(errors).toEqual([]);
});
test('an expired or partially refreshed cache starts at a covered epoch without extrapolating bodies',async({page})=>{
  const snapshot=JSON.parse(readFileSync(new URL('../../public/data/catalog.json',import.meta.url)));
  snapshot.fetchedAt='2099-01-01T00:00:00Z';
  await page.clock.setFixedTime(new Date(snapshot.fetchedAt));
  await page.route('**/data/catalog.json',route=>route.fulfill({json:snapshot}));
  const errors=await start(page);
  expect(await page.evaluate(()=>catalogDiagnostics().time)).toBeLessThan(Date.parse(snapshot.fetchedAt));
  await expect(page.locator('#message')).toContainText('cached');expect(errors).toEqual([]);
});
test('interesting presets expose TESS, both ARTEMIS predictions and catalog formations with bounded paths',async({page})=>{
  const errors=await start(page);await page.locator('#play').click();
  await page.locator('[data-preset=tess]').click();await expect(page.locator('#horizon')).toHaveAttribute('data-value','1209600');await expect(page.locator('[data-horizon="1209600"]')).toHaveAttribute('aria-pressed','true');
  await page.waitForFunction(()=>catalogDiagnostics().trackSamples.tess?.count>1000);
  let state=await page.evaluate(()=>catalogDiagnostics());expect(state.missions).toEqual(['tess']);expect(state.pins).toHaveLength(0);
  expect(state.trackSamples.tess.end-state.trackSamples.tess.start).toBeGreaterThan(13*86400000);
  await page.screenshot({path:'test-results/tess-resonance.png'});
  await page.locator('[data-preset=artemis]').click();await page.locator('#rotating').click();
  await expect(page.locator('#artemisp1')).toBeChecked();await expect(page.locator('#artemisp2-status')).toContainText('long-term prediction');
  state=await page.evaluate(()=>catalogDiagnostics());expect(state.missions).toEqual(['artemisp1','artemisp2']);expect(state.trackSamples.artemisp1.count).toBeLessThanOrEqual(8193);
  const downloadPromise=page.waitForEvent('download');await page.locator('#export').click();const download=await downloadPromise,stream=await download.createReadStream(),chunks=[];for await(const c of stream)chunks.push(c);
  const payload=JSON.parse(Buffer.concat(chunks).toString());expect(payload.missions.artemisp1.state).toHaveLength(6);expect(payload.missions.artemisp1.velocityType).toContain('estimated');expect(payload.missions.artemisp1.source.frame).toBe('GEI_J_2000');
  await page.screenshot({path:'test-results/artemis-pair.png'});
  await page.locator('[data-preset=mms]').click();await page.waitForFunction(()=>catalogDiagnostics().trackSamples['40482']);
  state=await page.evaluate(()=>catalogDiagnostics());expect(state.pins).toEqual(['40482','40483','40484','40485']);expect(state.missions).toHaveLength(0);
  await page.locator('[data-preset=proba3]').click();await expect(page.locator('#pinned')).toContainText('PROBA-3');expect(await page.evaluate(()=>catalogDiagnostics().pins)).toEqual(['62256','62258']);
  expect(errors).toEqual([]);
});

for(const frame of ['inertial','rotating']) test(`${frame}: cursor zoom, Moon following and repeated camera fits remain stable`,async({page})=>{
  const errors=await start(page);await page.locator('#play').click();await page.locator('#'+frame).click();
  const canvas=page.locator('canvas'),read=()=>page.evaluate(()=>catalogCameraDiagnostics());
  await page.locator('[data-fit=earth]').click();const fitted=await read();
  const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down({button:'right'});await page.mouse.move(x+80,y+45,{steps:5});await page.mouse.up({button:'right'});
  await page.mouse.down();await page.mouse.move(x+120,y+95,{steps:5});await page.mouse.up();
  await checkCursorZoom(page,canvas,read);
  await page.locator('[data-fit=earth]').click();
  const refitted=await read();expect(refitted.position).toEqual(fitted.position);
  refitted.quaternion.forEach((v,i)=>expect(v).toBeCloseTo(fitted.quaternion[i],10));
  await page.locator('[data-fit=moon]').click();
  const {anchor,cursor,box:area}=await checkCursorZoom(page,canvas,read);
  await page.mouse.move(...cursor);await page.mouse.wheel(0,-240);await page.waitForTimeout(100);const before=await read();
  await page.locator('#rate').selectOption('1000');const time=await page.evaluate(()=>catalogDiagnostics().time);await page.locator('#play').click();
  await expect.poll(()=>page.evaluate(()=>catalogDiagnostics().time),{timeout:15000}).toBeGreaterThan(time+180000);
  await page.locator('#play').click();const after=await read();
  const moved=anchor.map((v,i)=>v+after.moon[i]-before.moon[i]),p=screenPosition(moved,after,area);
  expect(Math.hypot(p[0]-cursor[0],p[1]-cursor[1])).toBeLessThan(.2);
  await page.locator('#xy').click();await checkCursorZoom(page,canvas,read);expect(errors).toEqual([]);
});

 test('picked body and orbital-plane pivots preserve framing; moving Moon follows throughout drag and release', async ({page}) => {
  const errors=await start(page);await page.locator('#play').click();
  const canvas=page.locator('canvas'),read=()=>page.evaluate(()=>catalogCameraDiagnostics());
  for(const body of ['earth','moon']) {
    await page.locator(`[data-fit=${body}]`).click();
    await checkPickedRotation(page,canvas,read,body,'right');
  }
  await page.locator('[data-fit=moon]').click();await page.locator('#rate').selectOption('1000');
  await checkMovingMoonDrag(page,canvas,read,page.locator('#play'));
  await page.locator('#rotating').click();await page.locator('[data-fit=earth]').click();await page.locator('#xy').click();
  await checkPlaneRotation(page,canvas,read);expect(errors).toEqual([]);
});

import { checkPickedRotation, checkPlaneRotation, checkMovingMoonDrag } from '../../../../test/browser/pivot-rotation.js';
import { test, expect } from '@playwright/test';
import { checkCursorZoom, screenPosition } from '../../../../test/browser/cursor-zoom.js';
const pane = (page, frame = 'rotating') => page.locator(`.orbit-pane[data-frame="${frame}"]`);
const selected = page => page.locator('.orbit-row.selected');
async function ready(page) { await expect(page.locator('#clock-state')).toHaveText('Paused · forecast ready', { timeout: 60000 }); }
async function start(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('#clock-state')).toHaveText('Playing · sliding forecast', { timeout: 60000 });
  await page.locator('#play').click(); await ready(page); return errors;
}
test('autoplays once the initial 2 TU forecast is ready', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let releaseWorkers;
  const workerGate = new Promise(resolve => { releaseWorkers = resolve; });
  await page.route('**/assets/orbit.worker-*.js', async route => { await workerGate; await route.continue(); });
  await page.goto('/');
  await expect(page.locator('#horizon')).toHaveValue('2');
  await expect(page.locator('#clock-state')).toHaveText('Buffering · waiting for solver');
  await page.waitForTimeout(250);
  await expect(page.locator('#time')).toHaveText('0.0000');
  releaseWorkers();
  await expect(page.locator('#clock-state')).toHaveText('Playing · sliding forecast', { timeout: 60000 });
  await expect(page.locator('#play')).toHaveText('Ⅱ Pause');
  await expect.poll(async () => Number(await page.locator('#time').textContent())).toBeGreaterThan(0);
  await page.locator('#play').click(); await ready(page);
  const paused = await page.locator('#time').textContent();
  await page.waitForTimeout(300);
  await expect(page.locator('#time')).toHaveText(paused);
  expect(errors).toEqual([]);
});
test('all presets selectable together, horizon changes, export preserves zero and shared model provenance', async ({ page }) => {
  test.setTimeout(90000);
  const errors = await start(page);
  await expect(page.locator('#orbit-list input')).toHaveCount(19);
  await expect(selected(page)).toHaveCount(6);
  await page.locator('#select-all').click(); await ready(page);
  await expect(selected(page)).toHaveCount(19);
  await expect(page.locator('input[value="sun-earth-halo"]')).toHaveCount(0);
  await expect(page.locator('.body-label')).toHaveCount(4);
  await expect(page.locator('.body-label').filter({ hasText: /^Moon$/ })).toHaveCount(2);
  await expect(page.locator('.equilibrium-label')).toHaveCount(10);
  await expect(page.locator('.orbit-row.error')).toHaveCount(0);
  await page.locator('#horizon').fill('2'); await page.locator('#horizon').press('Tab'); await ready(page);
  await expect(page.locator('[data-id="lunar-impact"] .orbit-status')).toContainText('Impact forecast');
  await page.locator('#horizon').fill('1.2'); await page.locator('#horizon').press('Tab'); await ready(page);
  const downloadPromise = page.waitForEvent('download'); await page.locator('#export').click();
  const download = await downloadPromise;
  const stream = await download.createReadStream(); const chunks = []; for await (const c of stream) chunks.push(c);
  const data = JSON.parse(Buffer.concat(chunks).toString());
  expect(data.horizon).toBe(1.2); expect(data.trajectories).toHaveLength(19);
  expect(data.schemaVersion).toBe(3);
  expect(data.displayFrames).toEqual(['inertial', 'rotating']);
  expect(data.system.lengthKm).toBe(384400);
  for (const orbit of data.trajectories) {
    expect(orbit.samples[0][0]).toBe(0);
    expect(orbit.samples.every(([t], i, samples) => i === 0 || t > samples[i - 1][0])).toBe(true);
    expect(orbit.system).toEqual(data.system);
    expect(orbit.sampleFrame).toBe('shared Earth-Moon barycentric rotating');
    expect(orbit.source.adaptation.original.system).toBeDefined();
  }
  const halo = data.trajectories.find(p => p.id === 'earth-moon-halo');
  expect(halo.source.adaptation.original.system.lengthKm).toBeGreaterThan(389000);
  expect(halo.source.adaptation.correction.positionClosureKm).toBeLessThan(.01);
  await page.locator('#horizon').fill('0.2'); await page.locator('#horizon').press('Tab'); await ready(page);
  await page.locator('#lagrange').check();
  await pane(page).locator('[data-fit="selected"]').click();
  await page.screenshot({ path: 'test-results/live-all.png' });
  expect(errors).toEqual([]);
});
test('clock crosses former horizon continuously, pauses, catches up new selections, and resets', async ({ page }) => {
  test.setTimeout(90000);
  const errors = await start(page);
  await page.locator('#select-none').click();
  await page.locator('#horizon').fill('0.02'); await page.locator('#horizon').press('Tab');
  await page.locator('input[value="earth-geo"]').check();
  await page.locator('input[value="moon-low"]').check(); await ready(page);
  await page.locator('#speed').selectOption('0.1'); await page.locator('#play').click();
  await expect.poll(async () => Number(await page.locator('#time').textContent()), { timeout: 20000 }).toBeGreaterThan(.08);
  await page.locator('#play').click();
  const paused = await page.locator('#time').textContent(); await page.waitForTimeout(300);
  expect(await page.locator('#time').textContent()).toBe(paused);
  await page.locator('input[value="moon-polar"]').check(); await ready(page);
  expect(await page.locator('#time').textContent()).toBe(paused);
  await pane(page).locator('[data-fit="moon"]').click(); await pane(page).locator('[data-xy]').click();
  await page.screenshot({ path: 'test-results/live-moon.png' });
  await page.locator('#reset').click(); await ready(page);
  await expect(page.locator('#time')).toHaveText('0.0000');
  await expect(selected(page)).toHaveCount(3);
  await page.locator('#select-none').click(); await expect(page.locator('.empty')).toHaveCount(2);
  for (const frame of ['inertial', 'rotating']) await expect(pane(page, frame).locator('.empty')).toBeVisible();
  await expect(page.locator('#play')).toBeDisabled();
  await expect(page.locator('.body-label').filter({ hasText: /^Moon$/ })).toHaveCount(2);
  await page.locator('input[value="earth-leo"]').check(); await ready(page);
  await expect(page.locator('.body-label')).toHaveCount(4);
  expect(errors).toEqual([]);
});
test('both frames share workers and controls, with side-by-side desktop and stacked narrow layouts', async ({ page }) => {
  const errors = await start(page);
  expect(page.workers()).toHaveLength(6);
  await expect(page.locator('.viewport canvas')).toHaveCount(2);
  await expect(page.locator('#lagrange')).toBeChecked();
  await expect(page.locator('.equilibrium-label')).toHaveCount(10);
  await page.locator('#lagrange').uncheck();
  await expect(page.locator('.equilibrium-label:visible')).toHaveCount(0);
  await page.locator('#lagrange').check();
  await expect(page.locator('input[value="earth-leo"]')).toBeChecked();
  await expect(page.locator('input[value="earth-meo"]')).toBeChecked();
  const left = await pane(page, 'inertial').boundingBox(), right = await pane(page).boundingBox();
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width - 1);
  expect(right.y).toBeCloseTo(left.y, 0);
  await page.screenshot({ path: 'test-results/live-default.png' });
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect(page.locator('.equilibrium-label:visible')).toHaveCount(10);
  await page.screenshot({ path: 'test-results/live-wide.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#play')).toBeVisible();
  const top = await pane(page, 'inertial').boundingBox(), bottom = await pane(page).boundingBox();
  expect(bottom.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/live-mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('arcball rotates freely, stops on release, and preserves a panned pivot through XY and resize', async ({ page }) => {
  const errors = await start(page);
  await pane(page).locator('[data-fit="earth"]').click();
  await pane(page).locator('[data-xy]').click();
  const canvas = pane(page).locator('canvas');
  const box = await canvas.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const before = await canvas.screenshot();
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 100, y + 110, { steps: 12 }); await page.mouse.up();
  const rotated = await canvas.screenshot();
  expect(rotated.equals(before)).toBe(false);
  await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(rotated)).toBe(true);

  await pane(page).locator('[data-fit="earth"]').click(); await pane(page).locator('[data-xy]').click();
  const earth = pane(page).locator('.body-label').filter({ hasText: /^Earth$/ });
  const original = await earth.boundingBox();
  for (const button of ['middle']) {
    const previous = await earth.boundingBox();
    await page.mouse.move(x, y); await page.mouse.down({ button });
    await page.mouse.move(x + 45, y + 20, { steps: 8 }); await page.mouse.up({ button });
    await expect.poll(async () => (await earth.boundingBox()).x - previous.x).toBeCloseTo(45, 0);
    await expect.poll(async () => (await earth.boundingBox()).y - previous.y).toBeCloseTo(20, 0);
  }
  const panned = await earth.boundingBox();
  await pane(page).locator('[data-xy]').click();
  expect((await earth.boundingBox()).x).toBeCloseTo(panned.x, 0);
  expect((await earth.boundingBox()).y).toBeCloseTo(panned.y, 0);
  await page.mouse.move(x, y); await page.mouse.wheel(0, -240);
  await expect.poll(async () => (await earth.boundingBox()).x - original.x).toBeGreaterThan(panned.x - original.x + 1);
  await page.setViewportSize({ width: 1250, height: 900 });
  await pane(page).locator('[data-fit="earth"]').click(); await pane(page).locator('[data-xy]').click();
  await expect(earth).toBeVisible();
  await page.screenshot({ path: 'test-results/live-arcball.png' });
  expect(errors).toEqual([]);
});

for (const frame of ['inertial', 'rotating']) test(`${frame}: Moon button sets the right-drag pivot and preserves it through zoom, XY and playback`, async ({ page }) => {
  const errors = await start(page);
  const view = pane(page, frame), other = pane(page, frame === 'inertial' ? 'rotating' : 'inertial');
  await view.locator('[data-fit="moon"]').click();
  await expect(view.locator('.pivot-label')).toHaveText('Pivot: Moon');
  await expect(view.locator('[data-fit="moon"]')).toHaveAttribute('aria-pressed', 'true');
  const moon = view.locator('.body-label').filter({ hasText: /^Moon$/ });
  const canvas = view.locator('canvas'), otherCanvas = other.locator('canvas');
  const box = await canvas.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  const centered = async () => {
    await expect.poll(async () => {
      const body = await moon.boundingBox(), area = await canvas.boundingBox();
      return body ? body.x - area.x - area.width / 2 - 10 : Infinity;
    }).toBeCloseTo(0, 0);
    await expect.poll(async () => {
      const body = await moon.boundingBox(), area = await canvas.boundingBox();
      return body ? body.y - area.y - area.height / 2 + 8 : Infinity;
    }).toBeCloseTo(0, 0);
  };
  await centered();
  const before = await canvas.screenshot(), otherBefore = await otherCanvas.screenshot();
  await page.mouse.move(x, y); await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 80, y + 70, { steps: 10 }); await page.mouse.up({ button: 'right' });
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  await centered();
  expect((await otherCanvas.screenshot()).equals(otherBefore)).toBe(true);
  await page.mouse.move(x, y); await page.mouse.wheel(0, -180); await centered();
  await view.locator('[data-xy]').click(); await centered();
  await page.setViewportSize({ width: 1700, height: 1000 }); await centered();
  await page.locator('#speed').selectOption('0.1');
  const time = Number(await page.locator('#time').textContent());
  await page.locator('#play').click();
  await expect.poll(async () => Number(await page.locator('#time').textContent()), { timeout: 20000 }).toBeGreaterThan(time + .08);
  await page.locator('#play').click(); await ready(page); await centered();
  await page.locator('#reset').click(); await ready(page); await centered();
  await view.locator('[data-fit="earth"]').click();
  await expect(view.locator('.pivot-label')).toHaveText('Pivot: Earth');
  await expect(view.locator('[data-fit="moon"]')).toHaveAttribute('aria-pressed', 'false');
  await view.locator('[data-fit="system"]').click();
  await expect(view.locator('.pivot-label')).toHaveText('Pivot: System');
  expect(errors).toEqual([]);
});

for (const frame of ['inertial','rotating']) test(`${frame}: cursor zoom stays anchored after pan/rotation and preserves Moon-follow offset`, async ({page}) => {
  const errors=await start(page),view=pane(page,frame),canvas=view.locator('canvas');
  const read=()=>page.evaluate(frame=>liveCameraDiagnostics(frame),frame);
  await view.locator('[data-fit="earth"]').click();
  let box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down({button:'middle'});await page.mouse.move(x+45,y+25,{steps:5});await page.mouse.up({button:'middle'});
  await page.mouse.down({button:'right'});await page.mouse.move(x+90,y+80,{steps:5});await page.mouse.up({button:'right'});
  await checkCursorZoom(page,canvas,read);
  await view.locator('[data-fit="moon"]').click();
  const {anchor,cursor,box:area}=await checkCursorZoom(page,canvas,read);
  // Leave a real off-center zoom in place, then follow a moving Moon without
  // recentering it and undoing that zoom's lateral camera translation.
  await page.mouse.move(...cursor);await page.mouse.wheel(0,-240);
  await page.waitForTimeout(100);const before=await read();
  await page.locator('#speed').selectOption('0.1');
  const epoch=Number(await page.locator('#time').textContent());await page.locator('#play').click();
  await expect.poll(async()=>Number(await page.locator('#time').textContent()),{timeout:15000}).toBeGreaterThan(epoch+.025);
  await page.locator('#play').click();await ready(page);const after=await read();
  const moved=anchor.map((v,i)=>v+after.moon[i]-before.moon[i]);const projected=screenPosition(moved,after,area);
  expect(Math.hypot(projected[0]-cursor[0],projected[1]-cursor[1])).toBeLessThan(.2);
  await view.locator('[data-xy]').click();await checkCursorZoom(page,canvas,read);
  expect(errors).toEqual([]);
});

 test('picked body and orbital-plane pivots preserve framing; moving Moon follows throughout drag and release', async ({page}) => {
  const errors=await start(page),view=pane(page,'inertial'),canvas=view.locator('canvas');
  const read=()=>page.evaluate(()=>liveCameraDiagnostics('inertial'));
  for(const body of ['earth','moon']) {
    await view.locator(`[data-fit=${body}]`).click();
    await checkPickedRotation(page,canvas,read,body,'middle');
  }
  await view.locator('[data-fit=moon]').click();await page.locator('#speed').selectOption('0.1');
  await checkMovingMoonDrag(page,canvas,read,page.locator('#play'));
  const rotating=pane(page,'rotating');await rotating.locator('[data-fit=earth]').click();await rotating.locator('[data-xy]').click();
  await checkPlaneRotation(page,rotating.locator('canvas'),()=>page.evaluate(()=>liveCameraDiagnostics('rotating')));
  expect(errors).toEqual([]);
});

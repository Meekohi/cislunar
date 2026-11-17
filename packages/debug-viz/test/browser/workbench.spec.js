import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function ready(page) {
  await expect(page.locator('#run-message')).toContainText(/Trajectory ready|Stopped at surface impact/);
}
async function scrub(page, index) {
  await page.locator('#timeline').fill(String(index));
}

test('renders, scrubs, changes frames and cameras, plays, and exports the displayed trajectory', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto('/'); await ready(page);
  await expect(page.locator('#scene canvas')).toBeVisible();
  await expect(page.locator('#scene-error')).toBeHidden();
  await expect(page.locator('#current-x')).toHaveText('0.8233859');
  await page.screenshot({ path: testInfo.outputPath('desktop.png'), fullPage: true });
  const steps = await page.locator('#accepted-steps').textContent();
  await scrub(page, 800);
  const rotatingX = await page.locator('#current-x').textContent();
  await page.locator('[data-frame="inertial"]').click();
  await expect(page.locator('#current-x')).not.toHaveText(rotatingX);
  await expect(page.locator('#inspector-frame')).toContainText('Idealized inertial');
  await expect(page.locator('#accepted-steps')).toHaveText(steps);
  for (const view of ['xy', 'xz', 'yz', '3d']) {
    await page.locator(`[data-camera="${view}"]`).click();
    await expect(page.locator(`[data-camera="${view}"]`)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('#fit-system').click();
  await page.locator('#fit-orbit').click();
  await page.locator('#play').click();
  await expect.poll(() => page.locator('#timeline').inputValue()).not.toBe('800');
  await page.locator('#play').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloadPromise;
  const output = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(output.frame).toBe('idealized-barycentric-inertial-aligned-at-t0');
  expect(output.samples).toHaveLength(1601);
  expect(output.samples[800][1].toFixed(7)).not.toBe(rotatingX);
  expect(output.source.url).toContain('jpl.nasa.gov');
  await page.locator('#restart').click();
  await expect(page.locator('#elapsed')).toHaveText('0.000 TU');
  expect(errors).toEqual([]);
});

test('presets, edited runs, failed runs, and impact termination are visible', async ({ page }, testInfo) => {
  await page.goto('/'); await ready(page);
  await page.locator('#preset').selectOption('sun-earth-halo'); await ready(page);
  await expect(page.locator('#orbit-title')).toHaveText('Sun–Earth · L1 halo');
  await expect(page.locator('#range-name')).toHaveText('Altitude above Earth');
  await page.locator('#duration').fill('0.25');
  await page.locator('#state-vx').fill('0.001');
  await expect(page.locator('#run-message')).toContainText('Settings edited');
  await page.locator('#propagate').click(); await ready(page);
  await expect(page.locator('#timeline-end')).toHaveText('0.250 TU');
  await expect(page.locator('#current-vx')).toHaveText('0.0010000');
  await page.locator('#state-x').fill('1e200');
  await page.locator('#propagate').click();
  await expect(page.locator('#run-message')).toContainText('Run failed:');
  await expect(page.locator('#run-message')).toContainText('Previous trajectory retained');
  await expect(page.locator('#timeline-end')).toHaveText('0.250 TU');
  await page.locator('#preset').selectOption('earth-moon-l4'); await ready(page);
  await expect(page.locator('#orbit-title')).toHaveText('Earth–Moon · near L4');
  await page.locator('#preset').selectOption('lunar-impact'); await ready(page);
  await expect(page.locator('#trajectory-status')).toHaveText('SURFACE IMPACT');
  await expect(page.locator('#event-list')).toContainText('Moon surface');
  await scrub(page, 1600);
  await expect(page.locator('#altitude')).toHaveText('0 km');
  await expect(page.locator('#elapsed')).toHaveText('1.503 TU');
  await page.screenshot({ path: testInfo.outputPath('impact.png'), fullPage: true });
});

test('mobile layout fits the viewport and keeps the controls usable', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/'); await ready(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator('#scene canvas')).toBeVisible();
  await page.locator('[data-camera="xy"]').click();
  await scrub(page, 600);
  await expect(page.locator('#elapsed')).not.toHaveText('0.000 TU');
  await page.screenshot({ path: testInfo.outputPath('mobile.png'), fullPage: true });
});

test('continuous playback advances beyond the requested duration with complete exported history from zero', async ({ page }, testInfo) => {
  await page.goto('/'); await ready(page);
  await expect(page.locator('#continuous')).toBeChecked();
  await page.locator('#preset').selectOption('earth-moon-l4'); await ready(page);
  await page.locator('#duration').fill('0.2');
  await page.locator('#propagate').click(); await ready(page);
  for (let count = 2; count <= 6; count++) {
    await scrub(page, await page.locator('#timeline').getAttribute('max'));
    const endpoint = await page.locator('#elapsed').textContent();
    await page.locator('#play').click();
    await expect(page.locator('#segment-count')).toHaveText(String(count));
    await page.locator('#play').click();
    expect(parseFloat(await page.locator('#elapsed').textContent())).toBeGreaterThanOrEqual(parseFloat(endpoint));
    expect(Number(await page.locator('#timeline').getAttribute('max'))).toBe((count * 1600));
  }
  await expect(page.locator('#timeline-start')).toHaveText('0.000 TU');
  await expect(page.locator('#timeline-end')).toHaveText('1.200 TU');
  await expect(page.locator('#sample-count')).toHaveText('9,601');
  await page.locator('[data-frame="inertial"]').click();
  const downloadPromise = page.waitForEvent('download'); await page.locator('#export').click();
  const download = await downloadPromise;
  const output = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(output.history.truncated).toBe(false);
  expect(output.history.segmentCount).toBe(6);
  expect(output.samples).toHaveLength(9601);
  expect(output.samples[0][0]).toBe(0);
  expect(output.samples.at(-1)[0]).toBeCloseTo(1.2);
  await page.screenshot({ path: testInfo.outputPath('continuous.png'), fullPage: true });
  await page.locator('#continuous').uncheck();
  await scrub(page, 9599); await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Play trajectory');
  await expect(page.locator('#segment-count')).toHaveText('6');
  await page.locator('#reset-state').click(); await ready(page);
  await expect(page.locator('#segment-count')).toHaveText('1');
  await expect(page.locator('#timeline-start')).toHaveText('0.000 TU');
});

test('continuous playback still stops at impact and reports worker failures', async ({ page }) => {
  await page.goto('/'); await ready(page);
  await page.locator('#preset').selectOption('lunar-impact'); await ready(page);
  await page.locator('#duration').fill('1');
  await page.locator('#propagate').click(); await ready(page);
  await scrub(page, 1600); await page.locator('#play').click();
  await expect(page.locator('#segment-count')).toHaveText('2');
  await page.locator('#play').click();
  await expect(page.locator('#trajectory-status')).toHaveText('SURFACE IMPACT');
  await scrub(page, 3199); await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Play trajectory');
  await expect(page.locator('#altitude')).toHaveText('0 km');
  await expect(page.locator('#elapsed')).toHaveText('1.503 TU');
  await expect(page.locator('#segment-count')).toHaveText('2');
  await page.locator('#preset').selectOption('earth-moon-halo'); await ready(page);
  await page.route('**/propagation.worker-*.js', route => route.abort());
  await scrub(page, 1600); await page.locator('#play').click();
  await expect(page.locator('#stream-status')).toContainText('Continuation stopped:');
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Play trajectory');
  await expect(page.locator('#segment-count')).toHaveText('1');
  await expect(page.locator('#elapsed')).toHaveText('2.746 TU');
});

test('published cycler renders its full age-colored history across a continuation', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  await page.goto('/'); await ready(page);
  await page.locator('#preset').selectOption('earth-moon-cycler-33'); await ready(page);
  await expect(page.locator('#orbit-title')).toHaveText('Earth–Moon · (3,3) cycler');
  await expect(page.locator('#preset-note')).toContainText('84.81-day');
  await expect(page.locator('#tolerance')).toHaveValue('1e-12');
  await expect(page.locator('#event-count')).toHaveText('0');
  await page.locator('[data-camera="xy"]').click();
  await scrub(page, 1600); await page.locator('#play').click();
  await expect(page.locator('#segment-count')).toHaveText('2');
  await page.locator('#play').click();
  await expect(page.locator('#timeline-start')).toHaveText('0.000 TU');
  await expect(page.locator('.age-legend')).toContainText('Older → newer');
  await scrub(page, 3200);
  await page.screenshot({ path: testInfo.outputPath('cycler-rotating.png'), fullPage: true });
  await page.locator('[data-frame="inertial"]').click();
  await page.screenshot({ path: testInfo.outputPath('cycler-inertial.png'), fullPage: true });
  await page.locator('#restart').click();
  await expect(page.locator('#elapsed')).toHaveText('0.000 TU');
  await expect(page.locator('#current-x')).toHaveText('-0.3224776');
  expect(errors).toEqual([]);
});

test('Earth and lunar satellite presets frame the correct body and show its altitude', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  await page.goto('/'); await ready(page);
  for (const [id, body, altitude] of [
    ['earth-leo','Earth','400.0 km'], ['earth-meo','Earth','20,200.0 km'],
    ['earth-geo','Earth','35,786.0 km'], ['earth-polar','Earth','800.0 km'],
    ['moon-low','Moon','100.0 km'], ['moon-medium','Moon','3,000.0 km'],
    ['moon-polar','Moon','100.0 km'], ['moon-synchronous','Moon','86,634.8 km'],
  ]) {
    await page.locator('#preset').selectOption(id); await ready(page);
    await expect(page.locator('#range-name')).toHaveText(`Altitude above ${body}`);
    await expect(page.locator('#altitude')).toHaveText(altitude);
    await expect(page.locator('#event-count')).toHaveText('0');
    await expect(page.locator('#scene-error')).toBeHidden();
    if (id === 'earth-leo' || id === 'moon-low') {
      await expect(page.locator('.scene-label.body', { hasText: new RegExp(`^${body}$`) })).toBeVisible();
      await scrub(page,800);
      await page.screenshot({ path: testInfo.outputPath(`${id}.png`), fullPage:true });
    }
  }
  await expect(page.locator('#preset-note')).toContainText('not stable lunar GEO');
  await page.locator('[data-frame="inertial"]').click();
  await page.locator('#preset').selectOption('earth-geo'); await ready(page);
  await expect(page.locator('#range-name')).toHaveText('Altitude above Earth');
  await expect(page.locator('#inspector-frame')).toContainText('Idealized inertial');
  expect(errors).toEqual([]);
});

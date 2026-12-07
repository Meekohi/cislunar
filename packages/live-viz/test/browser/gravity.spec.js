import { test, expect } from '@playwright/test';

test('compares the same lunar location across fields and responds to map input', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Lunar Gravity Atlas' }).click();
  await expect(page.getByRole('heading', { name: 'Lunar gravity atlas' })).toBeVisible();
  await expect(page.locator('#value')).toHaveText('+254.2');
  await page.getByRole('button', { name: 'Orientale' }).click();
  await expect(page.locator('#value')).toHaveText('+648.3');
  const globe = page.locator('#globe');
  const framing = await globe.boundingBox();
  const mapPixels = () => globe.evaluate(canvas => canvas.toDataURL());
  const before = await mapPixels();
  await page.getByRole('button', { name: 'Free-air gravity' }).click();
  await expect(page.locator('#value')).toHaveText('+209.6');
  await expect(page.locator('#coordinates')).toHaveText(/20.00° S.*95.00° W/);
  expect(await globe.boundingBox()).toEqual(framing);
  await expect.poll(mapPixels).not.toBe(before);
  await page.getByRole('button', { name: 'Reset view' }).click();
  await globe.focus();
  await globe.press('ArrowRight');
  await globe.press('Enter');
  await expect(page.locator('#coordinates')).toHaveText(/12.00° N.*5.00° E/);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByLabel('Coordinate grid').uncheck();
  await globe.click();
  await expect(page.locator('#place')).toHaveText('Selected point');
});

test('recovers from a failed layer download and fits a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/gravity/mascons.grid', route => route.abort(), { times: 1 });
  await page.goto('/gravity.html');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('#value')).toHaveText('+254.2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('renders and picks the translucent relief beyond the lunar limb on both layers', async ({ page }) => {
  await page.goto('/gravity.html');
  await expect(page.locator('#value')).toHaveText('+254.2');
  const toggle = page.getByRole('checkbox', { name: '3D gravity surface' });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  const globe = page.locator('#globe');
  // Find a translucent pixel well outside the reference sphere, on the east limb.
  const limb = () => globe.evaluate(canvas => {
    const { width, height } = canvas;
    const y = Math.floor(height / 2);
    const row = canvas.getContext('2d').getImageData(0, y, width, 1).data;
    const baseRadius = Math.min(width, height) * 0.35;
    for (let x = Math.ceil(width / 2 + baseRadius * 1.06); x < width - 2; x++) {
      const alpha = row[4 * x + 3];
      // A run of translucent pixels distinguishes the shell from an antialiased outline.
      if (alpha > 100 && alpha < 220 && row[4 * (x + 2) + 3] === alpha) return {
        x: (x + 0.5) * canvas.clientWidth / width, y: (y + 0.5) * canvas.clientHeight / height,
      };
    }
    return null;
  });
  await expect.poll(limb).not.toBeNull();
  await globe.click({ position: await limb() });
  await expect(page.locator('#place')).toHaveText('Selected point');
  await expect(page.locator('#coordinates')).toContainText('° E');
  await page.getByRole('button', { name: 'Orientale' }).click();
  await expect(page.locator('#value')).toHaveText('+648.3');
  await page.getByRole('button', { name: 'Free-air gravity' }).click();
  await expect(page.locator('#value')).toHaveText('+209.6');
  await expect(toggle).toBeChecked();
  await expect.poll(limb).not.toBeNull();
  await toggle.uncheck();
  await expect(page.locator('#relief-scale')).toBeHidden();
  await expect.poll(limb).toBeNull();
  await expect(page.locator('#value')).toHaveText('+209.6');
});

test('compares equal-acceleration shells at one location and restores the surface view', async ({ page }) => {
  await page.goto('/gravity.html');
  await expect(page.locator('#value')).toHaveText('+254.2');
  await page.getByLabel('3D gravity surface').check();
  await page.getByRole('button', { name: '3D isosurfaces' }).click();
  await expect(page.locator('#value')).toHaveText('31.503');
  await expect(page.locator('#correction')).toHaveText('1.56848 m/s²');
  await expect(page.locator('#reading-unit')).toHaveText('km');
  await expect(page.getByLabel('3D gravity surface')).toBeHidden();
  const pixels = () => page.locator('#globe').evaluate(canvas => canvas.toDataURL());
  const nested = await pixels();
  await page.getByLabel('Show surrounding shells').uncheck();
  await expect.poll(pixels).not.toBe(nested);
  const physical = await pixels();
  await expect(page.getByRole('group', { name: 'Shape exaggeration' }).getByRole('radio')).toHaveCount(2);
  await expect(page.getByRole('radio', { name: '1×', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: '120×', exact: true }).check();
  await expect.poll(pixels).not.toBe(physical);
  await expect(page).toHaveURL(/\?gain=120#isosurfaces$/);
  await expect(page.locator('#value')).toHaveText('31.503');
  await page.getByRole('button', { name: /150 km/ }).click();
  await expect(page.locator('#value')).toHaveText('150.919');
  await page.getByRole('button', { name: /500 km/ }).click();
  await expect(page.locator('#value')).toHaveText('500.367');
  await expect(page.locator('#correction')).toHaveText('0.97887 m/s²');
  await page.getByRole('button', { name: 'Surface maps' }).click();
  await expect(page.locator('#value')).toHaveText('+254.2');
  await expect(page.getByLabel('3D gravity surface')).toBeChecked();
});

test('opens the 120× view with a faint outer shell and highlights it when selected', async ({ page }) => {
  await page.goto('/gravity.html?gain=120#isosurfaces');
  await expect(page.getByRole('radio', { name: '120×', exact: true })).toBeChecked();
  await expect(page.locator('#value')).toHaveText('31.503');
  const outerOpacity = () => page.locator('#globe').evaluate(canvas => {
    const { width, height } = canvas;
    const radius = Math.min(width, height) * 0.35;
    // Beyond 1.20 reference radii, only the 500 km shell can contribute.
    const x = Math.ceil(width / 2 + 1.20 * radius);
    const row = canvas.getContext('2d').getImageData(x, Math.floor(height / 2), width - x, 1).data;
    let max = 0;
    for (let i = 3; i < row.length; i += 4) max = Math.max(max, row[i]);
    return max;
  });
  await expect.poll(outerOpacity).toBeGreaterThan(0);
  expect(await outerOpacity()).toBeLessThanOrEqual(47);
  await page.getByRole('button', { name: /500 km/ }).click();
  await expect.poll(outerOpacity).toBeGreaterThan(180);
  await expect(page.locator('#value')).toHaveText('500.367');
  await page.getByRole('button', { name: /30 km/ }).click();
  await expect.poll(outerOpacity).toBeLessThanOrEqual(47);
  await page.getByLabel('Show surrounding shells').uncheck();
  await expect.poll(outerOpacity).toBe(0);
});

test('animates through intermediate shapes, retargets, and honors reduced motion', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  // Older bookmarks open at true scale and retain the requested view.
  await page.goto('/gravity.html?gain=12#isosurfaces');
  await expect(page).toHaveURL(/\/gravity\.html#isosurfaces$/);
  await expect(page.locator('#value')).toHaveText('31.503');
  // Sample the rendered center row while advancing the animation one frame at a time.
  const row = () => page.locator('#globe').evaluate(canvas => Array.from(canvas.getContext('2d')
    .getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data));
  // Canvas readback can round translucent colors differently after repeated sampling.
  const difference = (a, b) => a.length === b.length
    ? Math.max(...a.map((value, i) => Math.abs(value - b[i]))) : Infinity;
  const select = gain => page.getByRole('radio', { name: gain + '×', exact: true }).evaluate(input => input.click());
  await page.clock.fastForward(32);
  const initial = await row();
  await select(120);
  await page.clock.fastForward(200);
  const first = await row();
  expect(difference(first, initial)).toBeGreaterThan(3);
  await page.clock.fastForward(200);
  expect(difference(await row(), first)).toBeGreaterThan(3);
  await select(1);
  await page.clock.fastForward(1000);
  expect(difference(await row(), initial)).toBeLessThanOrEqual(3);
  await expect(page.locator('#value')).toHaveText('31.503');
  await expect(page).toHaveURL(/\/gravity\.html#isosurfaces$/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await select(120);
  await page.clock.fastForward(16);
  const exaggerated = await row();
  expect(difference(exaggerated, initial)).toBeGreaterThan(3);
  await page.clock.fastForward(1000);
  expect(difference(await row(), exaggerated)).toBeLessThanOrEqual(3);
  await select(1);
  await page.clock.fastForward(16);
  expect(difference(await row(), initial)).toBeLessThanOrEqual(3);
});

test('recovers from a missing shell grid independently of surface maps', async ({ page }) => {
  await page.route('**/gravity/iso-150.grid', route => route.abort(), { times: 1 });
  await page.goto('/gravity.html#isosurfaces');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('#value')).toHaveText('31.503');
});

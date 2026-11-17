import { test, expect } from '@playwright/test';

test('an Orbit Lab cycler is corrected into the dated Earth-Moon-Sun model and drawn with its idealized reference', async ({ page }) => {
  test.setTimeout(180000);
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/'); await page.waitForFunction(() => window.catalogDiagnostics?.().batchMs > 0); await page.locator('#play').click();
  await page.getByText('Add a test spacecraft', { exact: true }).click();
  await page.locator('[data-craft=cycler]').click(); await expect(page.locator('#cycler-form')).toBeVisible(); await expect(page.locator('#custom-form')).toBeHidden();
  await page.locator('#cycler-id').selectOption('earth-moon-cycler-11'); await page.locator('#cycler-cycles').fill('1');
  await page.locator('#run-cycler').click();
  await expect(page.locator('#cycler-status')).not.toHaveText('');
  await page.waitForFunction(() => catalogDiagnostics().cycler, null, { timeout: 150000 });
  const d = await page.evaluate(() => catalogDiagnostics());
  expect(d.customKind).toBe('cycler'); expect(d.cycler.ballistic).toBe(true); expect(d.cycler.stats.maxPositionDefectKm).toBeLessThan(1e-3);
  expect(d.trackSamples.custom.count).toBeGreaterThan(1000); expect(d.trackSamples['cycler-ref'].count).toBeGreaterThan(100); expect(d.horizon).toBe(1209600000);
  await expect(page.locator('#custom-status')).toContainText('Continuous ballistic trajectory');
  await page.locator('#rotating').click(); await page.getByRole('button', { name: 'System', exact: true }).click(); await page.locator('#xy').click();
  await page.locator('#epoch').fill(new Date(d.trackSamples.custom.start + 20 * 86400e3).toISOString().slice(0, 19)); await page.locator('#jump').click();
  await page.waitForTimeout(1500); await page.screenshot({ path: 'test-results/cycler-rotating.png' });
  await page.locator('#remove-custom').click(); expect(await page.evaluate(() => catalogDiagnostics().paths)).toBeLessThan(d.paths);
  expect(errors).toEqual([]);
});

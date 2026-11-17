import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../../public/data/launches.json', import.meta.url)));
async function start(page) {
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1')) external.push(request.url()); });
  await page.goto('/'); await page.waitForFunction(() => window.catalogDiagnostics?.().batchMs > 0);
  await page.locator('#play').click();
  return { errors, external };
}
// A flown launch with tracked objects inside ephemeris coverage, preferring SupGP-only groups.
const eph = JSON.parse(readFileSync(new URL('../../public/data/ephemerides.json', import.meta.url)));
// Viewer coverage is the Moon sample range, which matches the ephemeris start/stop dates.
const start0 = eph.bodies.moon.samples[0][0], stop0 = eph.bodies.moon.samples.at(-1)[0];
const grouped = new Set([...data.recentRecords, ...data.supplementalRecords].map(r => r.OBJECT_ID.slice(0, 8)));
const supOnly = new Set(data.supplementalRecords.map(r => r.OBJECT_ID.slice(0, 8)));
const candidates = data.launches.filter(l => l.flown && l.designator && grouped.has(l.designator) && l.net - 600000 > start0 && l.net < stop0);
const target = candidates.find(l => supOnly.has(l.designator)) ?? candidates[0];

test('launch selection jumps to T−5 min, hides objects before liftoff and highlights the group after', async ({ page }) => {
  test.skip(!target, 'No flown launch with tracked objects inside cached coverage');
  const { errors, external } = await start(page);
  await expect(page.locator('#timeline-ticks .tick')).not.toHaveCount(0);
  // Click the timeline at the target's x position; overlapping ticks resolve to the nearest launch.
  const box = await page.locator('#timeline').boundingBox();
  await page.mouse.click(box.x + box.width * (target.net - start0) / (stop0 - start0), box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().time)).toBe(target.net - 300000);
  await page.waitForFunction(() => catalogDiagnostics().batchMs > 0);
  const before = await page.evaluate(() => catalogDiagnostics());
  expect(before.launch).toBe(target.id); expect(before.highlighted).toBeGreaterThanOrEqual(0); expect(before.launchMembers).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().launchVisible)).toBe(0);
  await expect(page.locator('#health')).toContainText('not yet launched');
  expect(before.pads.some(label => label.includes('T−00:0'))).toBe(true);
  // Only upcoming launches within 24 hours have pads.
  const soon = data.launches.filter(l => l.net > before.time && l.net - before.time <= 86400000).length;
  expect(before.pads.length).toBe(soon);
  await expect(page.locator('#launch-detail')).toContainText(target.designator);
  await page.screenshot({ path: 'test-results/launch-prelaunch.png' });
  // Modeled ascent: vehicle flies, satellites stay hidden until insertion.
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().ascent?.altitudeKm)).toBeGreaterThan(100);
  await page.locator('#epoch').fill(new Date(target.net + 240000).toISOString().slice(0, 19)); await page.locator('#jump').click();
  await page.waitForFunction(() => catalogDiagnostics().batchMs > 0);
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().trackLabels.find(t => t?.includes('modeled')) ?? '')).toMatch(/modeled\n[\d,]+ km · \d+\.\d\d km\/s/);
  expect(await page.evaluate(() => catalogDiagnostics().launchVisible)).toBe(0);
  await page.screenshot({ path: 'test-results/launch-ascent.png' });
  // After liftoff the selected launch's pad is gone.
  expect(await page.evaluate(() => catalogDiagnostics().pads.some(label => label.includes('T+')))).toBe(false);
  // With a real deployment time, satellites stay hidden until it.
  const deploy = (target.timeline ?? []).find(e => /Deployment|Payload Separation|Spacecraft Separation|Dragon Separation/.test(e.event) && !/End$/.test(e.event))?.t;
  if (deploy) {
    await expect(page.locator('.launch-events summary')).toContainText('Event times');
    await page.locator('#epoch').fill(new Date(target.net + (deploy - 60) * 1000).toISOString().slice(0, 19)); await page.locator('#jump').click();
    await page.waitForFunction(() => catalogDiagnostics().batchMs > 0);
    expect(await page.evaluate(() => catalogDiagnostics().launchVisible)).toBe(0);
    await expect(page.locator('#launch-detail')).toContainText('real deployment time');
    // Just after deployment every satellite is with the modeled vehicle, not thousands of km away.
    await page.locator('#epoch').fill(new Date(target.net + (deploy + 60) * 1000).toISOString().slice(0, 19)); await page.locator('#jump').click();
    await page.waitForFunction(() => catalogDiagnostics().batchMs > 0);
    await expect.poll(() => page.evaluate(() => catalogDiagnostics().launchToVehicleKm?.n ?? 0)).toBeGreaterThan(0);
    expect((await page.evaluate(() => catalogDiagnostics().launchToVehicleKm)).max).toBeLessThan(100);
  }
  await page.locator('#epoch').fill(new Date(target.net + 3600000).toISOString().slice(0, 19)); await page.locator('#jump').click();
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().launchVisible)).toBe(before.launchMembers);
  await page.locator('[data-launch-pin]').click(); await expect(page.locator('#pinned .pin')).not.toHaveCount(0);
  // Satellites are labelled with names only; altitude/speed is for rockets.
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().trackLabels.filter(t => /STARLINK/.test(t)).length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => catalogDiagnostics().trackLabels.filter(t => /STARLINK/.test(t) && /km\/s/.test(t)).length)).toBe(0);
  // Markers behind Earth/Moon stay labelled, with a faded marker and a 'behind' label.
  await page.waitForTimeout(500);
  const markers = await page.evaluate(() => catalogMarkerDiagnostics());
  for (const m of markers) {
    expect(m.label.behind).toBe(m.behind);
    if (m.behind) expect(m.opacity).toBeLessThan(.5); else expect(m.opacity).toBe(1);
  }
  await page.screenshot({ path: 'test-results/launch-group.png' });
  await page.locator('#search').fill(target.designator); await expect(page.locator('#results .result')).not.toHaveCount(0);
  await page.locator('[data-launch-clear]').click(); expect(await page.evaluate(() => catalogDiagnostics().highlighted)).toBe(-1);
  expect(external).toEqual([]); expect(errors).toEqual([]);
});

test('live schedule polling is opt-in and merges Launch Library updates', async ({ page }) => {
  const upcoming = data.launches.find(l => !l.flown);
  test.skip(!upcoming, 'No upcoming launch cached');
  let calls = 0;
  await page.route('https://ll.thespacedevs.com/**', route => {
    calls++;
    const raw = { id: upcoming.id, name: `${upcoming.name} (moved)`, net: new Date(upcoming.net + 86400000).toISOString(), net_precision: { name: 'Minute' },
      status: { abbrev: 'Hold', name: 'On Hold' }, launch_designator: null, last_updated: new Date().toISOString(),
      rocket: { configuration: { full_name: upcoming.rocket } }, pad: { latitude: upcoming.pad.lat, longitude: upcoming.pad.lon, name: upcoming.pad.name, location: { name: upcoming.pad.location } } };
    route.fulfill({ json: { count: 1, next: null, results: [raw] }, headers: { 'access-control-allow-origin': '*' } });
  });
  const { errors } = await start(page);
  await page.waitForTimeout(500); expect(calls).toBe(0);
  await page.locator('#live-schedule').check();
  await expect(page.locator('#schedule-status')).toContainText('1 new or changed');
  await page.locator('[data-launch-list=upcoming]').click();
  await expect(page.locator('#launch-list')).toContainText('(moved)');
  expect(calls).toBe(1); expect(errors).toEqual([]);
});

test('pad and vehicle markers in front of Earth render steadily during playback (no depth flicker)', async ({ page }) => {
  test.skip(!target, 'No flown launch with tracked objects inside cached coverage');
  const { errors } = await start(page);
  await page.locator('[data-launch-list=recent]').click();
  await page.locator(`#launch-list [data-launch="${target.id}"]`).click(); await page.locator('[data-launch-jump]').click();
  await page.locator('#epoch').fill(new Date(target.net + 240000).toISOString().slice(0, 19)); await page.locator('#jump').click();
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().ascent?.altitudeKm)).toBeGreaterThan(100);
  // Paused, stepping 15 s per sample: each frame is still, so marker positions and the screenshot agree
  // (sampling during playback let markers move between the two and made the check flaky).
  let visible = 0, expected = 0;
  for (let i = 0; i < 20; i++) {
    await page.locator('#epoch').fill(new Date(target.net + 240000 + i * 15000).toISOString().slice(0, 19)); await page.locator('#jump').click();
    await page.waitForFunction(() => catalogDiagnostics().batchMs > 0); await page.waitForTimeout(150);
    const markers = await page.evaluate(() => catalogMarkerDiagnostics().filter(m => m.front));
    const shot = (await page.screenshot({ type: 'png' })).toString('base64');
    visible += await page.evaluate(async ({ shot, markers }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + shot; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      // Same hue as the marker colour (cosine similarity) and reasonably bright anywhere in the 3x3 centre.
      return markers.filter(m => {
        const t = [1, 3, 5].map(k => parseInt(m.color.slice(k, k + 2), 16)), d = g.getImageData(Math.round(m.x) - 1, Math.round(m.y) - 1, 3, 3).data;
        for (let k = 0; k < d.length; k += 4) {
          const p = [d[k], d[k + 1], d[k + 2]], dot = p.reduce((s, x, j) => s + x * t[j], 0) / (Math.hypot(...p) * Math.hypot(...t) || 1);
          if (dot > .985 && Math.max(...p) > 120) return true;
        }
        return false;
      }).length;
    }, { shot, markers });
    expected += markers.length;
  }
  expect(expected).toBeGreaterThan(0);
  expect(visible / expected).toBeGreaterThan(.97);
  expect(errors).toEqual([]);
});

test('a GTO launch replays with the rocket body defining a transfer-orbit ascent', async ({ page }) => {
  const gto = data.launches.find(l => l.mission?.orbit === 'GTO' && l.designator && l.net - 600000 > start0 && l.net < stop0 &&
    data.recentRecords.some(r => r.OBJECT_ID.startsWith(l.designator) && data.satcat[r.OBJECT_ID]?.type === 'R/B'));
  test.skip(!gto, 'No GTO launch with a catalogued rocket body inside coverage');
  const { errors } = await start(page);
  await page.locator('[data-launch-list=recent]').click();
  const item = page.locator(`#launch-list [data-launch="${gto.id}"]`);
  if (!await item.count()) { await page.locator('#epoch').fill(new Date(gto.net + 86400000).toISOString().slice(0, 19)); await page.locator('#jump').click(); }
  await page.locator(`#launch-list [data-launch="${gto.id}"]`).click();
  await expect(page.locator('[data-launch-jump]')).toBeEnabled();
  await page.locator('[data-launch-jump]').click();
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().ascent?.orbitSource)).toBe('rocket body');
  const a = await page.evaluate(() => catalogDiagnostics().ascent);
  expect(a.perigeeKm).toBeLessThan(400); expect(a.apogeeKm).toBeGreaterThan(30000);
  await expect(page.locator('#launch-detail')).toContainText('transfer orbit');
  // The real rocket body is pinned as a rocket and carries on from insertion with altitude/speed.
  await page.locator('#epoch').fill(new Date(a.insertionTime + 3 * 3600000).toISOString().slice(0, 19)); await page.locator('#jump').click();
  await expect.poll(() => page.evaluate(() => catalogDiagnostics().trackLabels.find(t => /R\/B/.test(t)) ?? '')).toMatch(/R\/B\n[\d,]+ km · \d+\.\d\d km\/s/);
  await page.getByRole('button', { name: 'GEO', exact: true }).click();
  await page.screenshot({ path: 'test-results/launch-gto.png' });
  // The raised payload never disappears: visible while climbing and after handover to its tracked orbit.
  await expect(page.locator('#launch-detail')).toContainText('modeled climbing smoothly');
  const payload = data.recentRecords.find(r => r.OBJECT_ID.startsWith(gto.designator) && data.satcat[r.OBJECT_ID]?.type === 'PAY');
  for (const [days, color] of [[1, '#c59bff'], [3, '#c59bff'], [7, null]]) {
    await page.locator('#epoch').fill(new Date(a.insertionTime + days * 86400000).toISOString().slice(0, 19)); await page.locator('#jump').click();
    await page.waitForFunction(() => catalogDiagnostics().batchMs > 0);
    await expect.poll(() => page.evaluate(() => catalogDiagnostics().launchVisible)).toBe(await page.evaluate(() => catalogDiagnostics().launchMembers));
    // Violet while the raising model drives it (handover ~5 days after first apogee), green afterwards.
    const shown = await page.evaluate(id => catalogDiagnostics().trackColors[id], String(payload.NORAD_CAT_ID));
    if (color) expect(shown).toBe(color); else expect(shown).not.toBe('#c59bff');
  }
  await page.screenshot({ path: 'test-results/launch-gto-raising.png' });
  expect(errors).toEqual([]);
});

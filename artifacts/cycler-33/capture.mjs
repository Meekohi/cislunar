import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

// Capture the running lab without changing application source or solver behavior.
const period = 19.50376413417416;
const frames = 480;
const directory = '/tmp/cislunar-cycler-33-frames';
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 850 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
await page.route(/\/src\/main\.js(?:\?.*)?$/, async route => {
  const response = await route.fetch();
  const source = (await response.text()).replaceAll('requestAnimationFrame(animate);', '/* manual capture clock */');
  await route.fulfill({ response, body: source + `
window.capture = {
  prepare(end) { for (const {worker} of active.values()) worker.postMessage({type:'target', target:end}); },
  ready(end) { return [...active.values()].every(v => !v.buffer.error && v.buffer.available >= end); },
  setup(end) {
    scene.horizon = end; scene.fit('selected'); scene.xy();
    scene.camera.position.sub(scene.focus).multiplyScalar(.79).add(scene.focus); scene.syncCamera();
    horizon = 5;
    scene.tracks.get('earth-moon-cycler-33').marker.material.size = 10;
    scene.tracks.get('earth-moon-cycler-33').label.textContent = 'Cycler';
  },
  draw(epoch) {
    time = epoch; updateUi(); scene.render(time, horizon, active, false);
    const track = scene.tracks.get('earth-moon-cycler-33');
    scene.placeLabel(track.label, track.marker.position, [], [-20]);
    document.querySelector('#capture-progress').style.width = (100 * time / ${period}) + '%';
  },
  stats() { const b = active.get('earth-moon-cycler-33').buffer; return { available: b.available, error: b.error, maxJacobiError: b.maxJacobiError, stats: b.stats }; }
};` });
});
await page.goto('http://127.0.0.1:5174');
await page.waitForFunction(() => window.capture);
await page.locator('#select-none').click();
await page.locator('input[value="earth-moon-cycler-33"]').check();
await page.locator('#lagrange').uncheck();
await page.addStyleTag({ content: `
  #app { grid-template-columns: 1fr; grid-template-rows: 60px minmax(0,1fr) 30px; }
  aside, .view-controls, .camera-tools, .gesture, .settings, .play-controls, .transport-footer { display:none!important; }
  .toolbar { min-height:90px; padding:15px 28px; }
  .toolbar::after { content:'(3,3) CYCLER'; color:#e1ede8; font-size:27px; letter-spacing:1px; }
  .frame-buttons button { pointer-events:none; }
  .transport { position:relative; padding:15px 28px; }
  .clock-line::after { content:'ONE COMPLETE CYCLE  /  84.69 DAYS'; color:#a3b8c7; font-size:12px; letter-spacing:1px; }
  .clock { font-size:25px; } #days { font-size:18px; color:#a0e8c4; margin-left:16px; }
  .legend { bottom:20px; } .viewport-heading { font-size:10px; }
  .scene-label { font-size:12px; opacity:1; }
  .header-tag { display:flex; } footer { font-size:10px; }
  #capture-progress { position:absolute; bottom:0; left:0; height:3px; background:#8ce8ba; }
` });
await page.evaluate(() => {
  document.querySelector('.transport').insertAdjacentHTML('beforeend', '<div id="capture-progress"></div>');
  document.querySelector('.header-tag').innerHTML = '<i></i> THREE CIRCUITS AROUND EACH BODY';
  document.querySelector('footer > span:first-child').textContent = 'EARTH–MOON CR3BP · ROTATING FRAME · 24-SECOND TIME-LAPSE';
});
await page.evaluate(end => window.capture.prepare(end), period + 5);
await page.waitForFunction(end => window.capture.ready(end), period + 5);
await page.evaluate(end => window.capture.setup(end), period);
// ResizeObserver and the browser must settle before fixing the frame.
await page.waitForTimeout(200);
await page.evaluate(() => window.capture.draw(0));
await page.screenshot({ path: `${directory}/start.png` });
if (process.argv.includes('--preview')) {
  await page.evaluate(end => window.capture.draw(end), period);
  await page.screenshot({ path: `${directory}/preview.png` });
} else {
  for (let i = 0; i <= frames; i++) {
    await page.evaluate(epoch => window.capture.draw(epoch), period * i / frames);
    await page.screenshot({ path: `${directory}/${String(i).padStart(4, '0')}.png` });
    if (i % 60 === 0) console.log(`Captured ${i}/${frames}`);
  }
  await page.screenshot({ path: 'artifacts/cycler-33/cycler-33-poster.png' });
}
const metadata = { periodTU: period, periodDays: period * 375190.2618946589 / 86400, frame: 'Earth–Moon rotating', fps:20, motionSeconds:24, size:[1200,850], errors, solver: await page.evaluate(() => window.capture.stats()) };
await writeFile('artifacts/cycler-33/capture-info.json', JSON.stringify(metadata, null, 2) + '\n');
await browser.close();
if (errors.length) throw new Error(errors.join('\n'));
console.log(JSON.stringify(metadata));

import { mountAppNavigation } from '@cislunar/app-shell';
import './style.css';
import { EARTH_MOON_PRESETS as PRESETS } from '@cislunar/scenarios/earth-moon';
import { OrbitBuffer, advanceClock } from './stream.js';
import { REFERENCE } from './coordinates.js';
import { LiveScene } from './scene.js';
import { sampleDenseStep } from '@cislunar/dynamics';
const $ = selector => document.querySelector(selector);
const colors = ['#b3a2ff','#ffcc88','#f2a2c0','#96c9ff','#ff9288','#7cddd3','#b4cdff','#f4d58b','#cfb0ff','#96e6ad','#a4c8e8','#e7b3ef','#e7cb95'];
const orbitColor = p => p.color ?? colors[PRESETS.indexOf(p) % colors.length];
const isCyclerOrResonant = p => p.id.includes('cycler') || p.id === 'earth-moon-resonant';
const groups = [ ['Earth satellites', p => p.id.startsWith('earth-') && !p.id.startsWith('earth-moon')], ['Moon satellites', p => p.id.startsWith('moon-')], ['Cyclers & resonance', isCyclerOrResonant], ['Libration & transport', p => !isCyclerOrResonant(p) && (p.id.startsWith('earth-moon') || p.id === 'lunar-impact')] ];
const frames = ['inertial', 'rotating'];
const paneMarkup = frame => `<section class="orbit-pane" data-frame="${frame}" aria-label="${frame === 'inertial' ? 'Inertial' : 'Rotating'} view">
  <div class="pane-toolbar"><div class="pane-title"><strong>${frame === 'inertial' ? 'Inertial' : 'Rotating'}</strong><span>${frame === 'inertial' ? 'Earth centered' : 'Earth–Moon frame'}</span></div>
  <div class="camera-tools" aria-label="${frame} camera controls">${[['system', 'System'], ['earth', 'Earth'], ['moon', 'Moon'], ['selected', 'Fit paths']].map(([mode, label]) => `<button data-fit="${mode}" aria-pressed="${mode === 'system'}" title="Center the view and rotation pivot on ${label.toLowerCase()}">${label}</button>`).join('')}<button data-xy title="Look down on the orbital plane around the current pivot">XY</button></div></div>
  <div id="viewport-${frame}" class="viewport"><div class="viewport-heading"><span>1 DU = 384,400 km</span><span class="pivot-label">Pivot: System</span></div><div class="empty" hidden>Select an orbit from the library to begin.</div></div>
</section>`;
$('#app').innerHTML = `
<header><a class="brand" href="./"><span class="brand-symbol">◉</span> CISLUNAR <span class="brand-divider">/</span> <span class="brand-subtitle">LIVE ORBIT LAB</span></a><span class="header-tag"><i></i> CONTINUOUS PROPAGATION</span></header>
<aside><div class="aside-title"><div><span class="eyebrow">TRAJECTORY LIBRARY</span><h1>Compare orbits</h1></div><span id="selected-count" class="count">0</span></div>
<p class="intro">One Earth, one Moon, one clock.<br>Compare trajectories in a shared model.</p>
<div class="selection-actions"><button id="select-all">Select all</button><button id="select-none">Clear</button></div>
<div id="orbit-list">${groups.map(([name, filter]) => `<section class="orbit-group"><h2>${name}</h2>${PRESETS.filter(filter).map(p => `<div class="orbit-row" data-id="${p.id}"><label><input type="checkbox" value="${p.id}"><span class="swatch" style="--color:${orbitColor(p)}"></span><span>${p.title.replace('Earth–Moon · ', '').replace('Earth · ', '').replace('Moon · ', '')}</span></label><div class="orbit-status">Not selected</div><details><summary>About this orbit</summary><p>${p.note}</p><a href="${p.provenance.url ?? p.provenance.sourceUrl ?? 'https://ssd.jpl.nasa.gov/tools/periodic_orbits.html'}" target="_blank" rel="noreferrer">Source ↗</a></details></div>`).join('')}</section>`).join('')}</div>
<div class="model-note"><span class="eyebrow">MODEL SCOPE</span><p>Shared Earth–Moon CR3BP · 384,400 km separation · 27.2846-day lunar period.</p><p>Circular, spherical-body gravity. Solar gravity and lunar eccentricity are omitted; this is not yet an ephemeris-based simulation.</p></div></aside>
<main><div class="toolbar"><div class="view-title"><span class="eyebrow">LIVE COMPARISON</span><strong>Two frames · one clock</strong></div><div class="view-controls"><label class="points-toggle"><input id="lagrange" type="checkbox" checked> L1–L5</label><button id="export">Export</button></div></div>
<div class="views">${frames.map(paneMarkup).join('')}</div>
<div class="view-key"><div class="legend"><span><i class="past"></i> Flown · fades over 2 TU</span><span><i class="cycler-history"></i> Cycler · full history</span><span><i class="future"></i> Projected · fading ahead</span><span title="Circular orbit reference; the Moon is stationary in the rotating frame"><i class="moon-reference"></i> Moon orbit reference</span></div><div class="gesture">Left / right-drag body or orbital plane to rotate · Middle / Shift-drag to pan · Scroll to zoom at cursor</div></div>
<div class="transport"><div class="clock-line"><div><span class="eyebrow">SIMULATION TIME</span><div class="clock"><span id="time">0.0000</span> <small>TU</small><span id="days">0.00 days</span></div></div><div class="play-controls"><button id="reset" title="Reset all selected orbits to time zero">↺ Reset</button><button id="play" class="primary">▶ Play</button></div></div><div class="settings"><label>Forecast ahead <span class="input-unit"><input id="horizon" type="number" min="0.02" max="5" step="0.1" value="2"> TU</span></label><label>Playback speed <select id="speed"><option value="physical">1× physical time</option><option value="0.001">0.001 TU / second</option><option value="0.01" selected>0.01 TU / second</option><option value="0.05">0.05 TU / second</option><option value="0.1">0.1 TU / second</option></select></label><div class="forecast-info"><span id="forecast-days"></span><span id="clock-state" role="status">Preparing forecast</span></div></div><div class="transport-footer"><span id="unit-note"></span><span>Tails fade over 2 TU · cyclers retain full history</span></div></div>
</main><footer><span>ADAPTIVE DOPRI 5(4) <b>·</b> DENSE-OUTPUT PLAYBACK <b>·</b> WORKER PER ORBIT</span><span id="health">Starting solvers…</span></footer>`;
mountAppNavigation('live');
let scenes;
try { scenes = frames.map(frame => new LiveScene($(`#viewport-${frame}`), frame)); }
catch (error) { $('#clock-state').textContent = `3D initialization failed: ${error.message}`; throw error; }
const active = new Map();
let time = 0, horizon = 2, playing = true, awaitingInitialForecast = true, lastFrame = performance.now(), lastRequest = 0, lastUi = 0;
function target() { return time + horizon; }
function select(id) {
  if (active.has(id)) return;
  const preset = PRESETS.find(p => p.id === id), buffer = new OrbitBuffer(preset);
  const worker = new Worker(new URL('./orbit.worker.js', import.meta.url), { type: 'module' });
  const samples = [[0, preset.state]], item = { worker, buffer, samples }; active.set(id, item);
  for (const scene of scenes) scene.add(preset, orbitColor(preset), samples);
  worker.onmessage = ({ data }) => {
    if (active.get(id) !== item) return;
    if (data.type === 'error') { buffer.error = data.message; worker.terminate(); }
    else {
      buffer.append(data);
      for (const step of data.steps) samples.push([step.validEnd, sampleDenseStep(step, step.validEnd)]);
      for (const scene of scenes) scene.append(id);
    }
  };
  worker.onerror = event => { buffer.error = event.message || 'Worker failed'; worker.terminate(); };
  worker.postMessage({ type: 'init', id, target: target() });
}
function deselect(id) { active.get(id)?.worker.terminate(); active.delete(id); for (const scene of scenes) scene.remove(id); }
for (const input of document.querySelectorAll('#orbit-list input')) {
  input.addEventListener('change', () => { if (input.checked) select(input.value); else deselect(input.value); updateUi(); });
}
$('#select-all').onclick = () => { for (const input of document.querySelectorAll('#orbit-list input')) { input.checked = true; select(input.value); } updateUi(); };
$('#select-none').onclick = () => { for (const input of document.querySelectorAll('#orbit-list input')) { input.checked = false; deselect(input.value); } playing = false; awaitingInitialForecast = false; updateUi(); };
$('#play').onclick = () => { if (active.size) playing = !playing; updateUi(); };
$('#reset').onclick = () => { const ids = [...active.keys()]; for (const id of ids) deselect(id); time = 0; playing = false; awaitingInitialForecast = false; for (const id of ids) select(id); updateUi(); };
$('#horizon').onchange = () => {
  const value = Number($('#horizon').value);
  if (!Number.isFinite(value) || value < .02 || value > 5) { $('#horizon').value = horizon; return; }
  horizon = value; requestForecast(); updateUi();
};
for (const scene of scenes) {
  const pane = scene.host.closest('.orbit-pane');
  for (const button of pane.querySelectorAll('[data-fit]')) button.onclick = () => scene.fit(button.dataset.fit);
  pane.querySelector('[data-xy]').onclick = () => scene.xy();
}
function requestForecast() { for (const { worker, buffer } of active.values()) if (!buffer.terminal && !buffer.error) worker.postMessage({ type: 'target', target: target() }); }
function updateUi() {
  $('#selected-count').textContent = active.size;
  $('#time').textContent = time.toFixed(4); $('#days').textContent = `${(time * REFERENCE.timeSeconds / 86400).toFixed(2)} days`;
  $('#play').textContent = playing ? 'Ⅱ Pause' : '▶ Play'; $('#play').disabled = active.size === 0;
  for (const empty of document.querySelectorAll('.empty')) empty.hidden = active.size > 0;
  $('#forecast-days').textContent = `${horizon} TU ≈ ${(horizon * REFERENCE.timeSeconds / 86400).toFixed(2)} days ahead`;
  let filling = 0, errors = 0, stopped = 0, catching = 0, samples = 0;
  for (const p of PRESETS) {
    const row = document.querySelector(`[data-id="${p.id}"]`), item = active.get(p.id), status = row.querySelector('.orbit-status');
    row.classList.toggle('selected', !!item); row.classList.toggle('error', !!item?.buffer.error);
    if (!item) { status.textContent = 'Not selected'; continue; }
    const b = item.buffer; samples += item.samples.length;
    if (b.error) { errors++; status.textContent = `Solver error: ${b.error}`; }
    else if (b.terminal) { stopped++; status.textContent = `${time >= b.available ? 'Impact' : 'Impact forecast'} at ${b.available.toFixed(4)} TU`; }
    else { const ahead = b.available - time; if (ahead < horizon * .99) filling++; if (ahead <= 1e-8) catching++;
      status.textContent = ahead < 0 ? `Catching up · ${b.available.toFixed(3)} TU` : `${Math.min(ahead, horizon).toFixed(3)} TU ahead · ${b.stats.acceptedSteps ?? 0} steps`; }
    status.title = `Computed through ${b.available.toFixed(5)} shared TU · max sampled |ΔC| = ${b.maxJacobiError.toExponential(2)} · ${b.preset.system.id}`;
  }
  $('#clock-state').textContent = !active.size ? 'No trajectories selected' : playing ? (awaitingInitialForecast || catching ? 'Buffering · waiting for solver' : 'Playing · sliding forecast') : filling ? 'Paused · filling forecast' : 'Paused · forecast ready';
  $('#health').textContent = `${active.size} orbits · ${samples.toLocaleString()} path vertices${stopped ? ` · ${stopped} impact forecasts` : ''}${errors ? ` · ${errors} errors` : ''}`;
  $('#unit-note').textContent = `1 TU = ${(REFERENCE.timeSeconds / 86400).toFixed(4)} days · speed uses this shared TU`;
}
$('#export').onclick = () => {
  const data = { schemaVersion: 3, model: 'Shared Earth-Moon CR3BP', system: REFERENCE, time, horizon,
    sharedUnits: { time: 'TU', position: 'DU', velocity: 'DU/TU', timeSeconds: REFERENCE.timeSeconds, lengthKm: REFERENCE.lengthKm }, displayFrames: frames,
    trajectories: [...active].map(([id, { buffer, samples }]) => ({ id, system: buffer.preset.system, source: buffer.preset.provenance,
      status: buffer.error ? 'error' : buffer.terminal ? 'impact' : 'active', error: buffer.error,
      availableCommonTU: buffer.available, events: buffer.events, stats: buffer.stats, maxSampledJacobiError: buffer.maxJacobiError,
      sampleFrame: 'shared Earth-Moon barycentric rotating', columns: ['tTU', 'x', 'y', 'z', 'vx', 'vy', 'vz'],
      samples: samples.map(([t, s]) => [t, ...s]) })) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'cislunar-live.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
for (const id of ['earth-moon-halo', 'earth-moon-cycler-33', 'earth-leo', 'earth-meo', 'earth-geo', 'moon-low']) { document.querySelector(`input[value="${id}"]`).checked = true; select(id); }
updateUi();
function animate(now) {
  const delta = Math.min((now - lastFrame) / 1000, .1); lastFrame = now;
  if (awaitingInitialForecast && [...active.values()].every(({ buffer: b }) => b.error || b.terminal || b.available >= target())) awaitingInitialForecast = false;
  if (playing && !awaitingInitialForecast && active.size && !document.hidden) {
    const speed = $('#speed').value === 'physical' ? 1 / REFERENCE.timeSeconds : Number($('#speed').value);
    time = advanceClock(time, delta * speed, [...active.values()].map(v => v.buffer));
    if ([...active.values()].every(v => v.buffer.error || (v.buffer.terminal && time >= v.buffer.available))) playing = false;
  }
  if (now - lastRequest > 100) { requestForecast(); lastRequest = now; }
  if (now - lastUi > 150) { updateUi(); lastUi = now; }
  for (const scene of scenes) scene.render(time, horizon, active, $('#lagrange').checked);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
// Read-only camera snapshots for navigation regression checks.
window.liveCameraDiagnostics = frame => {
  const s = scenes.find(s => s.frame === frame), c = s.camera;
  return { position:c.position.toArray(), quaternion:c.quaternion.toArray(), focus:s.focus.toArray(),
    rotationPivot:s.controls.rotationPivot?.toArray(), fov:c.fov, aspect:c.aspect, near:c.near, far:c.far, moon:s.moon.position.toArray() };
};
// Release workers on page navigation; hidden tabs pause the clock without a catch-up jump.
addEventListener('pagehide', () => { for (const { worker } of active.values()) worker.terminate(); });
document.addEventListener('visibilitychange', () => { lastFrame = performance.now(); });

import './style.css';
import { PRESETS, getPreset, defaultConfig } from './presets.js';
import { displayedState, exportRun, continuationOf, appendSegment, sampleIndexAt } from './simulation.js';
import { OrbitScene } from './scene.js';

const $ = id => document.getElementById(id);
const axes = ['x', 'y', 'z', 'vx', 'vy', 'vz'];
let result = null, worker = null, requestId = 0, frame = 'rotating', playing = false, playhead = 0, lastIndex = -1;
let extensionWorker = null, bufferedSegment = null, extensionError = '', settingsEdited = false;
let scene;
try { scene = new OrbitScene($('scene')); } catch (error) {
  $('scene-error').hidden = false;
  $('scene-error').textContent = 'The 3D view requires WebGL2. Enable hardware acceleration or try another browser. Propagation, telemetry and export still work.';
  console.error('WebGL initialization:', error.message);
}

for (const preset of PRESETS) {
  const option = document.createElement('option'); option.value = preset.id; option.textContent = preset.title; $('preset').append(option);
}

function message(text, kind = '') { $('run-message').textContent = text; $('run-message').className = `run-message ${kind}`; }
function setPlaying(value) {
  playing = value;
  $('play').textContent = playing ? 'Ⅱ' : '▶';
  $('play').setAttribute('aria-label', playing ? 'Pause trajectory' : 'Play trajectory');
  updateStreamStatus();
}
function updateStreamStatus() {
  $('stream-status').textContent = extensionError || (result?.status === 'event' ? 'Surface impact ends propagation.' :
    !$('continuous').checked ? 'Stops at the end of the computed trajectory.' :
    extensionWorker ? 'Computing next segment…' : bufferedSegment ? 'Next segment ready · full history from t=0.' :
    'Continues while playing · full history from t=0.');
  $('stream-status').classList.toggle('error', !!extensionError);
}
function clearExtension() {
  extensionWorker?.terminate(); extensionWorker = null; bufferedSegment = null; extensionError = '';
}
function requestExtension() {
  if (!playing || !result || worker || extensionWorker || bufferedSegment || extensionError ||
      !$('continuous').checked || result.status !== 'finished') return;
  const id = requestId;
  const fail = error => {
    extensionWorker?.terminate(); extensionWorker = null;
    extensionError = `Continuation stopped: ${error}. Computed trajectory retained.`;
    setPlaying(false);
  };
  try { extensionWorker = new Worker(new URL('./propagation.worker.js', import.meta.url), { type: 'module' }); }
  catch (error) { fail(error.message); return; }
  const current = extensionWorker;
  current.onmessage = ({ data }) => {
    if (data.id !== requestId || extensionWorker !== current) return;
    current.terminate(); extensionWorker = null;
    if (data.error) fail(data.error);
    else { bufferedSegment = data.result; updateStreamStatus(); }
  };
  current.onerror = event => {
    if (id === requestId && extensionWorker === current) fail(event.message || 'Worker unavailable');
  };
  current.postMessage({ id, config: result.config, continuation: continuationOf(result) });
  updateStreamStatus();
}
function setBusy(value) {
  $('propagate').disabled = value;
  $('propagate').firstElementChild.textContent = value ? 'Propagating…' : 'Propagate trajectory';
  $('cancel').hidden = !value;
  $('scenario-form').setAttribute('aria-busy', String(value));
}
function updateDuration() {
  const preset = getPreset($('preset').value), days = Number($('duration').value) * preset.system.timeSeconds / 86400;
  $('duration-days').textContent = Number.isFinite(days) ? `${days.toFixed(3)} days · 1 TU = ${(preset.system.timeSeconds / 86400).toFixed(3)} days` : '';
}
function loadInputs(id) {
  const config = defaultConfig(id), preset = getPreset(id);
  $('preset').value = id;
  axes.forEach((axis, i) => { $(`state-${axis}`).value = config.initialState[i]; });
  $('duration').value = config.duration; $('tolerance').value = String(config.rtol);
  $('preset-note').textContent = preset.note;
  updateDuration();
}
function getConfig() {
  return { presetId: $('preset').value, initialState: axes.map(axis => Number($(`state-${axis}`).value)),
    duration: Number($('duration').value), rtol: Number($('tolerance').value), sampleCount: 1601 };
}
function format(value, digits = 3) {
  if (value === 0) return '0';
  if (Math.abs(value) < 0.001 || Math.abs(value) >= 1e7) return value.toExponential(2);
  return value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
function plotDrift() {
  const svg = $('drift-plot');
  const errors = result.jacobiErrors, max = Math.max(result.maxJacobiError, 1e-16);
  const left = 62, right = 687, top = 10, bottom = 87;
  const x = i => left + timeFraction(result.times[i]) * (right - left);
  const y = v => (top + bottom) / 2 - v / max * (bottom - top) * 0.42;
  const path = Array.from(errors, (v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  svg.innerHTML = `<line x1="${left}" y1="${y(0)}" x2="${right}" y2="${y(0)}" stroke="#35495e" stroke-dasharray="3 5"/>
    <line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#26394d"/>
    <text x="0" y="${top + 5}" fill="#718ba5" font-family="monospace" font-size="9">+${max.toExponential(1)}</text>
    <text x="0" y="${bottom}" fill="#718ba5" font-family="monospace" font-size="9">−${max.toExponential(1)}</text>
    <text x="${left}" y="105" fill="#718ba5" font-family="monospace" font-size="9">${result.initialTime.toFixed(3)} TU</text>
    <text x="${right}" y="105" text-anchor="end" fill="#718ba5" font-family="monospace" font-size="9">${result.finalTime.toFixed(3)} TU</text>
    <path d="${path}" stroke="#85e5c5" stroke-width="1.2" fill="none" vector-effect="non-scaling-stroke"/>
    <line id="plot-cursor" x1="${left}" x2="${left}" y1="${top}" y2="${bottom}" stroke="#e9ba75" opacity=".7"/>`;
}
function timeFraction(time) {
  return (time - result.initialTime) / (result.finalTime - result.initialTime || 1);
}
function inspect(index) {
  if (!result) return;
  index = Math.max(0, Math.min(result.times.length - 1, index));
  const state = displayedState(result, index, frame), time = result.times[index];
  axes.forEach((axis, i) => { $(`current-${axis}`).textContent = Math.abs(state[i]) < 1e-12 ? state[i].toExponential(5) : state[i].toFixed(7); });
  const rotating = result.states.subarray(index * 6, index * 6 + 6), system = result.preset.system;
  const body = result.preset.focusBody ?? 1;
  const bodyX = body === 0 ? -system.mu : 1-system.mu;
  const radiusKm = body === 0 ? system.primaryRadiusKm : system.secondaryRadiusKm;
  const altitude = Math.hypot(rotating[0] - bodyX, rotating[1], rotating[2]) * system.lengthKm - radiusKm;
  $('altitude').replaceChildren(document.createTextNode(format(Math.abs(altitude) < 1e-3 ? 0 : altitude, 1) + ' '));
  const small = document.createElement('small'); small.textContent = 'km'; $('altitude').append(small);
  $('current-drift').textContent = `ΔC ${result.jacobiErrors[index].toExponential(3)}`;
  $('elapsed').textContent = `${time.toFixed(3)} TU`;
  $('elapsed-days').textContent = `${(time * system.timeSeconds / 86400).toFixed(3)} days elapsed`;
  $('timeline').value = index;
  const cursor = $('plot-cursor');
  if (cursor) { const x = 62 + timeFraction(time) * 625; cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); }
  scene?.setTime(index); lastIndex = index;
}
function acceptResult(next, continuing = false) {
  result = next; if (!continuing) playhead = result.initialTime;
  lastIndex = -1;
  $('orbit-title').textContent = result.preset.title;
  $('trajectory-status').textContent = result.status === 'event' ? 'SURFACE IMPACT' : 'PROPAGATED';
  $('trajectory-status').className = `status-badge ${result.status === 'event' ? 'impact' : ''}`;
  $('range-name').textContent = `Altitude above ${result.preset.bodies[result.preset.focusBody ?? 1]}`;
  $('accepted-steps').textContent = result.stats.acceptedSteps.toLocaleString();
  $('rejected-steps').textContent = result.stats.rejectedSteps.toLocaleString();
  $('evaluations').textContent = result.stats.evaluations.toLocaleString();
  $('compute-time').textContent = `${result.computeMs.toFixed(1)} ms`;
  $('sample-count').textContent = result.times.length.toLocaleString();
  $('jacobi').textContent = result.initialJacobi.toFixed(9);
  $('closure').textContent = `${format(result.endpointOffsetKm)} km`;
  $('max-drift').textContent = result.maxJacobiError.toExponential(3);
  $('event-count').textContent = result.events.length;
  $('event-list').className = `event-list ${result.events.length ? 'impact' : ''}`;
  $('event-list').textContent = result.events.length ? result.events.map(e => {
    const name = e.name === 'impact:secondary' ? result.preset.bodies[1] : result.preset.bodies[0];
    return `${name} surface · ${e.time.toFixed(6)} TU. Propagation terminated.`;
  }).join(' ') : 'No surface events in this propagation.';
  $('timeline').max = result.times.length - 1;
  $('timeline-start').textContent = `${result.initialTime.toFixed(3)} TU`;
  $('timeline-end').textContent = `${result.finalTime.toFixed(3)} TU`;
  $('segment-count').textContent = result.segmentCount;
  for (const id of ['play', 'restart', 'timeline', 'export']) $(id).disabled = false;
  const system = result.preset.system;
  $('system-units').textContent = `Current run: μ = ${system.mu}; 1 DU = ${system.lengthKm.toFixed(3)} km; 1 TU = ${system.timeSeconds.toFixed(3)} s. atol = ${(result.config.rtol / 100).toExponential(0)}.`;
  $('source-link').href = result.preset.provenance.url;
  plotDrift();
  const index = sampleIndexAt(result.times, playhead);
  if (continuing) scene?.updateTrajectory(result, index); else scene?.setResult(result);
  inspect(index); updateStreamStatus();
  const prefix = result.status === 'event' ? 'Stopped at surface impact.' : 'Trajectory ready.';
  if (settingsEdited) message('Settings edited. Propagate to apply. Playing the previous configuration.', 'pending');
  else message(`${prefix} ${result.stats.acceptedSteps} accepted steps.`, result.status === 'event' ? 'pending' : '');
}
function run() {
  if (!$('scenario-form').reportValidity()) return;
  clearExtension(); settingsEdited = false;
  setPlaying(false); worker?.terminate(); const id = ++requestId;
  setBusy(true); message('Propagating in worker…');
  try { worker = new Worker(new URL('./propagation.worker.js', import.meta.url), { type: 'module' }); }
  catch (error) { setBusy(false); message(`Unable to start propagation worker: ${error.message}`, 'error'); return; }
  const current = worker;
  const finish = () => { current.terminate(); if (worker === current) worker = null; setBusy(false); };
  current.onmessage = ({ data }) => {
    if (data.id !== requestId) return;
    finish();
    if (data.error) message(`Run failed: ${data.error}${result ? ' Previous trajectory retained.' : ''}`, 'error');
    else acceptResult(data.result);
  };
  current.onerror = event => {
    if (id !== requestId) return;
    finish(); message(`Worker failed: ${event.message || 'Unable to load module.'}`, 'error');
  };
  current.postMessage({ id, config: getConfig() });
}

$('scenario-form').addEventListener('submit', event => { event.preventDefault(); run(); });
$('preset').addEventListener('change', () => { loadInputs($('preset').value); run(); });
$('reset-state').addEventListener('click', () => { loadInputs($('preset').value); run(); });
for (const input of [...axes.map(axis => $(`state-${axis}`)), $('duration'), $('tolerance')]) input.addEventListener('input', () => {
  settingsEdited = true; updateDuration(); message('Settings edited. Propagate to apply.', 'pending');
});
$('cancel').addEventListener('click', () => {
  worker?.terminate(); worker = null; clearExtension(); setPlaying(false); ++requestId; setBusy(false);
  message(`Propagation cancelled.${result ? ' Previous trajectory retained.' : ''}`, 'pending');
});
$('play').addEventListener('click', () => {
  if (!result) return;
  if (playhead >= result.finalTime && (!$('continuous').checked || result.status === 'event' || extensionError)) {
    playhead = result.initialTime; inspect(0);
  }
  setPlaying(!playing);
  requestExtension();
});
$('restart').addEventListener('click', () => { setPlaying(false); playhead = result.initialTime; inspect(0); });
$('timeline').addEventListener('input', () => {
  setPlaying(false); const index = Number($('timeline').value); playhead = result.times[index]; inspect(index);
});
$('continuous').addEventListener('change', () => {
  clearExtension(); updateStreamStatus(); requestExtension();
});
for (const button of document.querySelectorAll('[data-frame]')) button.addEventListener('click', () => {
  frame = button.dataset.frame;
  document.querySelectorAll('[data-frame]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  $('inspector-frame').textContent = `${frame === 'rotating' ? 'Rotating' : 'Idealized inertial'} frame · DU & DU/TU`;
  scene?.setFrame(frame); if (result) inspect(sampleIndexAt(result.times, playhead));
});
for (const button of document.querySelectorAll('[data-camera]')) button.addEventListener('click', () => {
  document.querySelectorAll('[data-camera]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  scene?.setCamera(button.dataset.camera);
  $('scene-caption').textContent = button.dataset.camera === '3d' ? 'Drag to orbit · scroll to zoom · right-drag to pan' : 'Scroll to zoom · right-drag to pan · select 3D to orbit';
});
$('fit-orbit').addEventListener('click', () => scene?.fit('orbit'));
$('fit-system').addEventListener('click', () => scene?.fit('system'));
$('export').addEventListener('click', () => {
  if (!result) return;
  const blob = new Blob([JSON.stringify(exportRun(result, frame), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = `cislunar-${result.config.presetId}-${frame}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
let previous = performance.now(), animation;
function tick(now) {
  const delta = Math.min((now - previous) / 1000, 0.1); previous = now;
  if (playing && result) {
    requestExtension();
    playhead = Math.min(result.finalTime, playhead + delta * Number($('speed').value) * result.config.duration / 24);
    const index = sampleIndexAt(result.times, playhead);
    if (index !== lastIndex) inspect(index);
    if (playhead >= result.finalTime) {
      if ($('continuous').checked && result.status === 'finished' && !extensionError) {
        if (bufferedSegment) {
          const next = bufferedSegment; bufferedSegment = null;
          acceptResult(appendSegment(result, next), true); requestExtension();
        }
        // Hold the exact endpoint if the worker is behind. Never extrapolate.
      } else setPlaying(false);
    }
  }
  scene?.render(); animation = requestAnimationFrame(tick);
}
loadInputs(PRESETS[0].id); run(); animation = requestAnimationFrame(tick);
if (import.meta.hot) import.meta.hot.dispose(() => { worker?.terminate(); clearExtension(); cancelAnimationFrame(animation); scene?.dispose(); });

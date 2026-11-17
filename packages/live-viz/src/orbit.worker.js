import { getEarthMoonPreset as getPreset } from '@cislunar/scenarios/earth-moon';
import { createCR3BP } from '@cislunar/dynamics';
import { orbitStream } from './stream.js';
let iterator, preset, model, initialJacobi, target = 0, time = 0, state, timer = null, terminal = false;
let maxJacobiError = 0, events = [], stats = {};
function pump() {
  timer = null;
  if (terminal || time >= target) return;
  try {
    const start = performance.now(), steps = [];
    do {
      const next = iterator.next();
      if (next.done) {
        terminal = true; time = next.value.finalTime; state = next.value.finalState;
        events = next.value.events; stats = next.value.stats; break;
      }
      const step = next.value;
      steps.push(step.dense); time = step.time; state = step.state; stats = step.stats;
      maxJacobiError = Math.max(maxJacobiError, Math.abs(model.jacobi(state) - initialJacobi));
      if (step.status === 'event') { terminal = true; events = step.events; break; }
    } while (time < target && performance.now() - start < 8 && steps.length < 256);
    postMessage({ type: 'steps', steps, time, state, terminal, events, stats, maxJacobiError });
    if (!terminal && time < target) timer = setTimeout(pump, 0);
  } catch (error) { terminal = true; postMessage({ type: 'error', message: error.message }); }
}
self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    preset = getPreset(data.id); iterator = orbitStream(data.id);
    model = createCR3BP(preset.system); initialJacobi = model.jacobi(preset.state); state = preset.state;
  }
  target = data.target;
  if (!timer && !terminal && time < target) timer = setTimeout(pump, 0);
};

import { createCR3BP, createPropagation, sampleDenseStep } from '@cislunar/dynamics';
import { getEarthMoonPreset as getPreset } from '@cislunar/scenarios/earth-moon';

/** One uninterrupted solver; request horizons do not enter its integration options. */
export function orbitStream(id) {
  const preset = getPreset(id), model = createCR3BP(preset.system);
  const rtol = preset.rtol ?? 1e-11;
  return createPropagation(model, { initialState: preset.state, rtol, atol: rtol / 100 });
}

/** Retain only present/future dense output. The renderer keeps all path vertices. */
export class OrbitBuffer {
  constructor(preset) {
    this.preset = preset; this.steps = []; this.cursor = 0;
    this.available = 0; this.terminal = false; this.error = null; this.events = [];
    this.endpoint = preset.state.slice(); this.stats = {}; this.maxJacobiError = 0;
  }
  append(message) {
    this.steps.push(...message.steps);
    this.available = message.time;
    this.endpoint = message.state;
    this.terminal = message.terminal; this.events = message.events; this.stats = message.stats;
    this.maxJacobiError = message.maxJacobiError;
  }
  stateAt(time) {
    const t = time;
    if (time === 0) return this.preset.state;
    if (time >= this.available) {
      if (this.terminal || time === this.available) return this.endpoint;
      throw new RangeError('Playback must not extrapolate beyond available propagation');
    }
    while (this.cursor + 1 < this.steps.length && this.steps[this.cursor].validEnd < t) this.cursor++;
    const step = this.steps[this.cursor];
    if (!step || t < step.start) throw new RangeError('Dense playback only moves forward; reset to rewind');
    const state = sampleDenseStep(step, Math.min(t, step.validEnd));
    if (this.cursor > 512) { this.steps.splice(0, this.cursor); this.cursor = 0; }
    return state;
  }
}

export function advanceClock(time, delta, buffers) {
  let end = time + Math.max(0, delta);
  for (const buffer of buffers) {
    if (!buffer.terminal && !buffer.error) end = Math.min(end, buffer.available);
  }
  return Math.max(time, end);
}

// Consumer adapter only. Force models, integration, events, invariants and frame transforms
// are all provided by the shared package. This module is also exercised without a browser.
import { createCR3BP, propagate, lagrangePoints, rotatingToInertial } from '@cislunar/dynamics';
import { getPreset } from './presets.js';

export function runScenario(config, continuation = null) {
  const preset = getPreset(config.presetId);
  if (!Array.isArray(config.initialState) || config.initialState.length !== 6 || !config.initialState.every(Number.isFinite)) {
    throw new TypeError('Enter six finite initial-state values.');
  }
  if (!Number.isFinite(config.duration) || config.duration < 0.001 || config.duration > 50) throw new RangeError('Duration must be between 0.001 and 50 TU.');
  if (!Number.isFinite(config.rtol) || config.rtol < 1e-12 || config.rtol > 1e-6) throw new RangeError('Relative tolerance must be between 1e-12 and 1e-6.');
  const count = config.sampleCount ?? 1601;
  if (!Number.isInteger(count) || count < 2 || count > 5001) throw new RangeError('Sample count must be between 2 and 5001.');
  const model = createCR3BP(preset.system);
  const startTime = continuation?.time ?? 0;
  const startState = continuation?.state ?? config.initialState;
  if (!Number.isFinite(startTime) || startTime < 0 || startTime + config.duration <= startTime) {
    throw new RangeError('Continuation time must be nonnegative and allow numerical progress.');
  }
  const initialJacobi = model.jacobi(config.initialState);
  if (!Number.isFinite(initialJacobi) || !config.initialState.slice(0, 3).every(v => Number.isFinite(Math.fround(v)))) {
    throw new RangeError('Initial state exceeds the numerical range of this viewer.');
  }
  const result = propagate(model, { initialState: startState, t0: startTime, t1: startTime + config.duration,
    rtol: config.rtol, atol: config.rtol / 100, maxSteps: 50000 });
  const times = Float64Array.from({ length: count }, (_, i) => i === count - 1 ? result.finalTime : startTime + (result.finalTime - startTime) * i / (count - 1));
  const { states } = result.sample(times);
  const inertialStates = new Float64Array(states.length), jacobiErrors = new Float64Array(count);
  let maxJacobiError = 0;
  for (let i = 0; i < count; i++) {
    const state = states.subarray(i * 6, i * 6 + 6);
    inertialStates.set(rotatingToInertial(state, { angle: times[i], angularRate: 1 }), i * 6);
    jacobiErrors[i] = model.jacobi(state) - initialJacobi;
    if (!Number.isFinite(jacobiErrors[i]) || !state.slice(0, 3).every(v => Number.isFinite(Math.fround(v)))) {
      throw new RangeError('Trajectory exceeds the numerical range of this viewer.');
    }
    maxJacobiError = Math.max(maxJacobiError, Math.abs(jacobiErrors[i]));
  }
  const endpointOffsetKm = Math.hypot(...result.finalState.slice(0, 3).map((v, i) => v - config.initialState[i])) * preset.system.lengthKm;
  return { config: structuredClone({ ...config, sampleCount: count }), preset: structuredClone(preset),
    status: result.status, initialTime: startTime, finalTime: result.finalTime, segmentCount: 1,
    events: result.events.map(e => ({ ...e, state: Array.from(e.state) })),
    stats: result.stats, initialJacobi, maxJacobiError, endpointOffsetKm,
    points: lagrangePoints(preset.system), times, states, inertialStates, jacobiErrors, stepTimes: result.stepTimes };
}

/** Restart the core from the exact endpoint, never from a plotted/interpolated position. */
export function continuationOf(result) {
  if (result.status !== 'finished') throw new RangeError('Cannot continue past a terminal event.');
  return { time: result.finalTime, state: Array.from(result.states.slice(-6)) };
}

/** Preserve every trajectory sample from t=0; deduplicate the shared endpoint. */
export function appendSegment(previous, next) {
  if (previous.status !== 'finished' || next.initialTime !== previous.finalTime ||
      JSON.stringify(previous.config) !== JSON.stringify(next.config) ||
      !previous.states.slice(-6).every((v, i) => v === next.states[i])) {
    throw new RangeError('Segments must share a configuration and an exact endpoint.');
  }
  const total = previous.times.length + next.times.length - 1;
  const join = (key, width = 1) => {
    const data = new Float64Array(total * width);
    data.set(previous[key]); data.set(next[key].subarray(width), previous[key].length);
    return data;
  };
  const times = join('times');
  // Accepted-step history is not needed for rendering. Cap it separately too.
  const stepTimes = Float64Array.from([...previous.stepTimes, ...next.stepTimes.slice(1)]
    .filter(t => t >= times[0]).slice(-50001));
  return { ...next, initialTime: times[0], segmentCount: previous.segmentCount + 1,
    times, states: join('states', 6), inertialStates: join('inertialStates', 6), jacobiErrors: join('jacobiErrors'), stepTimes,
    stats: Object.fromEntries(Object.keys(next.stats).map(key => [key, previous.stats[key] + next.stats[key]])),
    computeMs: (previous.computeMs ?? 0) + (next.computeMs ?? 0),
    maxJacobiError: Math.max(previous.maxJacobiError, next.maxJacobiError),
    events: [...previous.events, ...next.events] };
}

/** Locate the cached sample at or immediately before an absolute simulation time. */
export function sampleIndexAt(times, time) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (times[mid] <= time) lo = mid; else hi = mid - 1;
  }
  return lo;
}

export function displayedState(result, index, frame) {
  if (!Number.isInteger(index) || index < 0 || index >= result.times.length) throw new RangeError('Sample index outside trajectory');
  if (!['rotating', 'inertial'].includes(frame)) throw new RangeError('Unknown display frame');
  return (frame === 'inertial' ? result.inertialStates : result.states).slice(index * 6, index * 6 + 6);
}

export function exportRun(result, frame) {
  if (!['rotating', 'inertial'].includes(frame)) throw new RangeError('Unknown display frame');
  return { schemaVersion: 1, model: 'CR3BP', frame: frame === 'rotating' ? 'barycentric-synodic' : 'idealized-barycentric-inertial-aligned-at-t0',
    units: { time: 'TU', position: 'DU', velocity: 'DU/TU' }, system: result.preset.system,
    source: result.preset.provenance, config: result.config, status: result.status,
    history: { startTime: result.initialTime, endTime: result.finalTime, segmentCount: result.segmentCount,
      truncated: result.initialTime > 0, scope: 'all computed trajectory samples; diagnostics are cumulative from t=0' },
    events: result.events, eventStateFrame: 'barycentric-synodic',
    diagnostics: { initialJacobi: result.initialJacobi, maxSampledJacobiError: result.maxJacobiError,
      endpointOffsetKm: result.endpointOffsetKm, ...result.stats },
    columns: ['t', 'x', 'y', 'z', 'vx', 'vy', 'vz'],
    samples: Array.from(result.times, (t, i) => [t, ...displayedState(result, i, frame)]) };
}

import { integrate, createIntegrator } from './integrator.js';
import { callable, finite, vector } from './validation.js';

/** Six-state convenience wrapper. Model impact events and step limits are always applied. */
export function propagate(model, { initialState, t0 = 0, t1, events = [], ...options }) {
  callable(model?.derivative, 'model.derivative');
  vector(initialState, 6); finite(t0, 't0'); finite(t1, 't1');
  if ('derivative' in options || 'stepLimit' in options) throw new TypeError('Use integrate() for custom derivative/stepLimit');
  model.validateState?.(t0, initialState);
  const result = integrate({ ...options, derivative: model.derivative.bind(model),
    stepLimit: model.stepLimit?.bind(model), initialState, t0, t1, events: [...(model.events ?? []), ...events] });
  return Object.freeze({ ...result, model: Object.freeze({ id: model.id, frame: model.frame,
    units: model.units, timeScale: model.timeScale, ...(model.profile ? { profile: model.profile } : {}) }) });
}

/** Persistent six-state propagation with the same model impact guards as propagate(). */
export function createPropagation(model, { initialState, t0 = 0, events = [], ...options }) {
  callable(model?.derivative, 'model.derivative');
  vector(initialState, 6); finite(t0, 't0');
  if ('derivative' in options || 'stepLimit' in options) throw new TypeError('Use createIntegrator() for custom derivative/stepLimit');
  model.validateState?.(t0, initialState);
  return createIntegrator({ ...options, derivative: model.derivative.bind(model),
    stepLimit: model.stepLimit?.bind(model), initialState, t0, events: [...(model.events ?? []), ...events] });
}

/** A geometric section crossing in the current state coordinates. */
export function planeCrossing({ name = 'section', axis = 1, value = 0, direction = 0, terminal = false } = {}) {
  if (![0, 1, 2].includes(axis)) throw new RangeError('axis must be 0, 1 or 2');
  finite(value, 'value');
  return Object.freeze({ name, direction, terminal, evaluate: (_t, state) => state[axis] - value });
}

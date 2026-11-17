import { runScenario } from './simulation.js';

self.onmessage = ({ data: { id, config, continuation } }) => {
  try {
    const start = performance.now();
    const result = runScenario(config, continuation);
    result.computeMs = performance.now() - start;
    self.postMessage({ id, result }, [result.times.buffer, result.states.buffer, result.inertialStates.buffer,
      result.jacobiErrors.buffer, result.stepTimes.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};

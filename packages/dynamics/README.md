# @cislunar/dynamics

Standalone JavaScript ES module package for trajectory propagation. No runtime dependencies, rendering, DOM, timers, file access, or network access. Works through the same public exports in Node and browser modules/workers. The application owns data loading, scheduling, and visualization.

## Quick start

From the repository root, Node 22 or later:

```sh
npm install
npm test
npm run example
```

No build step is required. In a workspace consumer, import `@cislunar/dynamics`; a browser without a bundler can import `/packages/dynamics/src/index.js` from a local HTTP server. An installed standalone package includes only the core source, this README, and notices.

```js
import { EARTH_MOON, createCR3BP, lagrangePoints, propagate } from '@cislunar/dynamics';

const model = createCR3BP(EARTH_MOON);
const points = lagrangePoints(EARTH_MOON);
const initialState = [...points.L4, 0.001, 0, 0];
const trajectory = propagate(model, {
  initialState,
  t0: 0,
  t1: 2 * Math.PI,
  rtol: 1e-11,
  atol: 1e-13,
});

const state = trajectory.stateAt(0.5); // Fresh Float64Array, canonical rotating frame.
const samples = trajectory.sample([0, 0.5, 1]); // Packed six-states, no new propagation.
```

## State and model contracts

A spacecraft state is `[x, y, z, vx, vy, vz]`. Public state inputs may be arrays or typed arrays of finite numbers; outputs are `Float64Array`. Input states are copied by the propagator. Model configuration is frozen. Returned state arrays belong to the caller; mutating them does not change the trajectory's internal interpolation data.

| Model | Position / velocity | Time | Frame |
| --- | --- | --- | --- |
| `createCR3BP(system)` | length units / length units per time unit | Canonical time units (TU) | Barycentric, rotating; +x toward the smaller primary, +z along angular momentum |
| `createPointMassModel(options)` | km / km/s | Seconds in the explicitly named time scale | Common nonrotating axes; inertial origin or selected primary origin |

The primary period in CR3BP is **2π TU**. `EARTH_MOON` and `SUN_EARTH` preserve the JPL catalog's mass ratio, length unit, and time unit; they are not interchangeable with a profile derived from DE440 GMs. The named Sun–Earth catalog uses μ=3.0542e-6, not the Earth-only DE440 ratio. Both profiles include spherical collision proxies; their radii are not gravity-harmonic models.

- `createSystem({id, mu, lengthKm, timeSeconds, primaryRadiusKm=0, secondaryRadiusKm=0})` defines a complete CR3BP profile. `0 < mu <= 0.5`; zero radius explicitly disables that surface event.
- `systemFromGM({id, gmPrimary, gmSecondary, lengthKm, ...radii})` derives μ and TU from dimensional constants. `GM` exports DE440 Sun/Earth/Moon values; `AU_KM` exports the astronomical unit.
- `dimensionalizeState(state, system)` / `normalizeState(state, system)` scale positions and velocities **without** changing axes or origin. Convert time separately with `system.timeSeconds`.
- `lagrangePoints(system)` returns frozen L1–L5 coordinate arrays. L1–L3 use bracketed roots; L4/L5 are analytic.
- A CR3BP model exposes `derivative(t,state,out?)` and `jacobi(state)`. Jacobi convention: `C = x²+y²+2(1−μ)/r1+2μ/r2−|v|²`.

## Propagation and interpolation

`propagate(model, options)` integrates a six-state with the model's impact events and encounter step limits. It delegates to the generic `integrate(options)` API, which supports arbitrary state dimension and a callback `derivative(t, state, out)` that **fills every output component**. Numerical callbacks must be deterministic and must not mutate their input states. The generic integrator has no built-in bodies or collision protection.

The solver is an adaptive Dormand–Prince 5(4) pair with a Shampine quartic continuous extension. It accepts a step when the maximum component of the embedded error divided by `atol[i] + rtol * max(abs(y[i]), abs(yNext[i]))` is at most one. Tolerances control local estimates, not guaranteed global position errors. [Algorithm references](NOTICE.md).

| Option | Default | Meaning |
| --- | --- | --- |
| `initialState`, `t1` | Required | Initial six-state and requested final time |
| `t0` | `0` | Initial time; `t1 < t0` integrates backward |
| `rtol` | `1e-10` | Relative tolerance, at least 16 machine epsilons |
| `atol` | `1e-12` | Positive scalar or one positive value per component |
| `initialStep` | Automatically selected | Positive initial step magnitude |
| `maxStep` | `Infinity` | Maximum step magnitude in the model's time units |
| `minStep` | `0` | Optional minimum; a shorter final remainder is allowed |
| `maxSteps` | `100000` | Total accepted plus rejected step budget |
| `events` | `[]` | Additional scalar crossing events |
| `eventTimeTolerance` | `1e-11` | Absolute root-time bracket tolerance, in model time units |
| `signal` | None | Optional abort signal, checked at derivative evaluations |

For dimensional states, choose distinct position and velocity absolute tolerances, e.g. `[1e-6,1e-6,1e-6,1e-10,1e-10,1e-10]` in km and km/s. For long absolute epoch values, floating-point time spacing limits root precision. A scenario-relative clock plus an explicit epoch can avoid losing small increments.

The result includes:

- `status`: `finished` or `event`; `initialTime`, `finalTime`, `initialState`, `finalState`, `dimension`.
- `stateAt(t)`: interpolated state; rejects extrapolation beyond actual integration endpoints, including after impact.
- `sample(times)`: `{times, states, dimension}` with packed states; arbitrary order and duplicate times are allowed. These arrays can be transferred to another worker or rendering layer.
- `stepTimes`: actual accepted endpoints; output sampling never changes the integration step sequence.
- `events`: chronological in integration direction, each with name, time, state, and terminal flag.
- `stats`: accepted/rejected steps and derivative evaluation count. `propagate` also attaches model/frame/unit metadata.

Dense segments are retained in memory, proportional to accepted steps × state dimension. For large surveys, run bounded arcs and retain only required samples. Propagation is synchronous: run it in an application-owned worker for interactive tools. A normal main-thread abort cannot interrupt the same blocked thread; a worker can also be terminated by its owner.

Invalid input throws `TypeError`/`RangeError`. Solver underflow, step-budget exhaustion, incomplete/nonfinite derivative output, and cancellation throw `IntegrationError`, which carries the last accepted time/state and statistics. Exceptions from user callbacks or ephemeris providers propagate to the caller.

## Events and physical surfaces

```js
import { planeCrossing } from '@cislunar/dynamics';
const section = planeCrossing({ name: 'y=0 descending', axis: 1, direction: -1, terminal: true });
// Pass events: [section] to propagate().
```

Custom event shape: `{name, evaluate(t,state), direction: 0|1|-1, terminal: boolean}`. `direction` refers to increasing physical time, even during backward integration. Exact roots at the initial state are always recorded; an initial terminal root stops immediately regardless of direction. A root already recorded at an accepted endpoint is not recorded again on the next step.

Root localization uses dense output, so event timestamps do not depend on display cadence. The first terminal event in integration order truncates the trajectory. Positive configured body radii add terminal `impact:<body>` events; starting inside a body is rejected. RK stage evaluations may extend slightly inside a surface to bracket its first crossing, but returned trajectories stop at that surface.

Events detect endpoint sign changes. Tangencies and multiple crossings within a single step can be missed. Encounter step limits reduce this risk for ordinary trajectories; they are not a general collision-detection proof for arbitrarily accelerating ephemerides. Set `maxStep` according to encounter/event timescales and verify critical close approaches with tighter settings.

## Sun/Earth/Moon gravity with caller-provided ephemerides

```js
import { createPointMassModel, GM } from '@cislunar/dynamics';

// getEarthState/getMoonState/getSunState are supplied by the application.
// Each returns a geometric six-state in the SAME inertial frame and time scale.
const model = createPointMassModel({
  id: 'sun-earth-moon:my-ephemeris-version',
  frame: 'solar-system-barycentric-ICRF',
  timeScale: 'TDB-seconds-from-J2000',
  bodies: [
    { id: 'earth', gm: GM.earth, radiusKm: 6378.1363, stateAt: getEarthState },
    { id: 'moon', gm: GM.moon, radiusKm: 1737.4, stateAt: getMoonState },
    { id: 'sun', gm: GM.sun, radiusKm: 695700, stateAt: getSunState },
  ],
});
```

States are evaluated at every required stage/event time. Providers must return mutually consistent positions **and velocities**, have sufficient interpolation accuracy, and reject requests outside their coverage. Callers own loading/caching ephemerides and recording their version/checksums. The primary motions are prescribed; this is restricted spacecraft propagation, not mutual integration of the massive bodies.

For an Earth-centered formulation, set `originBodyId: 'earth'`, use a zero six-state for Earth, and provide Sun/Moon **relative-to-Earth** states in nonrotating axes. The model subtracts each third body's acceleration of the origin. Do not pass barycentric ephemerides to that configuration. A frame string describes the caller's convention; it does not perform a transformation.

The core does not yet bundle ephemerides, convert UTC/TDB, interpolate ephemeris tables, apply nonspherical gravity/SRP/relativity, implement maneuvers, or validate against GMAT. These must be added before treating the point-mass model as a precision mission analysis tool.

## Frame transforms

`rotatingToInertial(state, {angle, angularRate, origin})` and its inverse implement rotation around +z, including the `ω × r` velocity term and optional inertial origin six-state. Angles are radians; with dimensional states, angular rate is rad/s. The same formulas work in consistent canonical units with rate 1. They do not implement lunar-plane orientation, precession, or a real epoch-dependent ICRF transform; those require ephemerides and additional rotations.

## JPL catalog import

`readJplOrbit(parsedJSON, index=0, {primaryRadiusKm=0})` validates API version 1.0 and maps columns by field names. It returns `{system, state, period, jacobi, stability, provenance}`. The catalog gives only the secondary radius: pass a primary radius explicitly to enable primary-surface collision detection. Preserve the source query and file hash separately.

The original Earth–Moon research snapshot filtered to 3–3.01 TU contains mathematically periodic trajectories that intersect the Moon. It is retained as an impact regression, not a safe operational orbit. The example uses the additional Jacobi-filtered fixture in `test/fixtures/`, which clears the Moon. A catalog orbit's existence or stability index does not establish physical feasibility.

## Validation

`npm test` covers both primary pairs, analytic two-body trajectories, JPL periodic closure, Jacobi drift, independent SciPy DOP853 reference states, equivalent inertial/rotating propagation, surface impacts, frame velocities, numerical convergence, backward integration, events, and failure paths. Tests run offline with Node's standard test runner.

The checked-in DOP853 fixtures have an optional Python regeneration script; Python/SciPy are not runtime or test dependencies. See [fixture provenance](test/fixtures/README.md) in the repository. Validation is for the implemented mathematical models, not proof of flight-level accuracy or long-term stability.

## Persistent propagation

`createPropagation(model, options)` is the forward-only, six-state streaming counterpart to `propagate`; `createIntegrator(options)` is its generic arbitrary-dimension counterpart. They use the same RK method, tolerances, events, and model encounter guards. They have no final time (`t1` is ignored), default to unlimited step attempts, and retain no trajectory history. Each `.next()` yields one accepted step while preserving the adaptive step size and FSAL derivative. Scheduling and storage belong to the consumer.

```js
import { createPropagation, sampleDenseStep } from '@cislunar/dynamics';
const iterator = createPropagation(model, { initialState, rtol: 1e-11, atol: 1e-13 });
const next = iterator.next();
if (!next.done) {
  const { time, state, dense, events, stats, status } = next.value;
  const midpoint = sampleDenseStep(dense, (dense.start + dense.validEnd) / 2);
  // Store/transfer this accepted step, then call next() when more coverage is needed.
}
```

Yielded records contain native `time`, `state`, cumulative `stats`, newly detected `events`, and a serializable `dense` record. `status === 'event'` marks a terminal step; all other yielded steps are continuing propagation. Output arrays belong to the consumer. `sampleDenseStep` evaluates only within `[dense.start, dense.validEnd]`, including a truncated terminal step; it rejects extrapolation. A terminal event at the initial state returns immediately without yielding a step. Iterator completion returns `{status, finalTime, finalState, stats, events}`; terminal events already yielded are not repeated in the completion record.

Input validation for the generic generator runs on the first `.next()`. The model wrapper validates its initial state immediately. Default initial step is 0.001 native time units (subject to model limits and adaptive rejection); set `initialStep` for other physical scales. A finite `maxSteps` or `signal` can limit a stream. Stop using `.return()` or by releasing the iterator. Finite `propagate`/`integrate` behavior and backward propagation remain unchanged.

## Variational equations and multiple shooting

`propagateSTM(model, { initialState, t0, t1 })` integrates a six-state model together with its 6×6 state transition matrix, using `model.jacobian(t, state)` when present (analytic for `createCR3BP` and `createPointMassModel`) and central differences otherwise. `multipleShooting({ times, states, segment, scale })` corrects patch points to a continuous trajectory with minimum-norm Newton steps in scaled variables; `J Jᵀ` is block tridiagonal and solved in O(N) (`blockTridiagonalSolve`), with a backtracking line search. Tests: analytic Jacobians against finite differences, the STM against finite differences of full propagations along the published (3,3) cycler, and recovery of a continuous (3,3) cycler from patch points perturbed by ~2×10⁻⁴ DU (≤ 8 iterations to 10⁻¹⁰).

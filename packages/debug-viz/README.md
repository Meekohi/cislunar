# Cislunar debug workbench

A local Three.js viewer for the shared `@cislunar/dynamics` package. No physics code or visualization dependencies were added to the core.

From the repository root, with Node 22.12+ or a current supported release:

```sh
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. `npm run build` emits a static application into this package's `dist/`; `npm run preview` serves it on port 4173. Catalog data is bundled, so running the app makes no external data requests.

## Controls

- Choose Earth–Moon or Sun–Earth L1 halo, a perturbed Earth–Moon L4 state, a published Earth–Moon (3,3) cycler, or a lunar-impact regression. Choosing a preset propagates it immediately.
- Edit the six rotating-frame initial-state components, segment duration, and tolerance, then select **Propagate trajectory**. **Reset seed** restores all preset settings and propagates. **Cancel** terminates the worker; failed/cancelled runs retain the previous trajectory.
- Drag to orbit, scroll/pinch to zoom, and right-drag/two-finger drag to pan. Choose **XY/XZ/YZ** for camera alignment, **Fit orbit** for the trajectory and nearby body, or **System** for both bodies and L1–L5.
- Switch **Rotating/Inertial** without repropagating. Scrub the timeline or play the cached samples. At 1×, the configured segment duration takes 24 seconds of foreground playback; this is an accelerated rate, not one simulated second per wall-clock second. The rate does not change as history grows and does not affect solver timesteps.
- **Keep propagating** is enabled by default. While playing, the worker computes one segment ahead and playback continues from the exact endpoint. Uncheck it to stop at the end of the currently computed trajectory. Pause and scrubbing stop the playback clock; at most one pending look-ahead computation finishes while paused. **Restart playback from zero** rewinds to t=0; **Propagate trajectory** starts a fresh run from t=0.
- Inspect position, velocity, secondary-body altitude, solver statistics, endpoint position offset, surface events, and sampled Jacobi drift. **Export trajectory JSON** saves the selected frame, all computed samples, constants, settings, diagnostics, events, and seed provenance.

## Cycler example

Select **Earth–Moon · (3,3) cycler**, then **XY** to see the planar geometry. It makes three prograde circuits around each body in approximately 84.81 days, using the published Table I seed from Ross and Roberts-Tsoukkas (2026). Its default tolerance is 10⁻¹². Continuous playback integrates subsequent cycles without resetting the seed. See the [reproduction note](../../docs/08-cycler-preset.md) for normalization, independent validation, and limitations.

## Earth and Moon satellite examples

Additional presets cover Earth LEO (400 km), MEO (20,200 km), GEO (sidereal-day seed), and polar (800 km), plus lunar low (100 km), medium (3,000 km), polar (100 km), and a synchronous-radius trial. Camera fitting and altitude telemetry use the selected central body. The lunar **GEO analogue (trial)** is intentionally not presented as a stable stationary orbit: Earth strongly perturbs the nominal synchronous seed. All are constructed circular initial conditions propagated in Earth–Moon CR3BP. See [construction, assumptions, and validation](../../docs/09-earth-and-lunar-satellite-presets.md).

## Architecture and numerical contract

```text
form → propagation.worker.js → simulation.js → @cislunar/dynamics
                ↓ transferable Float64 arrays
          main.js → scene.js (Three.js) + telemetry/plot/export
```

`simulation.js` is a consumer adapter: model construction, adaptive integration, collision events, dense sampling, frame transforms, and Jacobi calculations all call the core. Each worker segment returns 1,601 uniformly timed dense-output samples including the exact final endpoint or terminal event. Subsequent segments start at that endpoint with absolute simulation time, the original configuration, and the original Jacobi baseline. Boundary samples are deduplicated. Playback chooses those samples and never extrapolates past an impact. Positions are converted to Float32 only for rendering; telemetry and export retain Float64 values. Lagrange markers follow the same core frame transform as the bodies.

Each segment duration is bounded to 0.001–50 TU, its integration budget to 50,000 steps, and the UI offers relative tolerances from 10⁻⁸ to 10⁻¹². Absolute tolerance is relative tolerance / 100. A new run terminates both the current and look-ahead workers; stale results cannot replace the current run.

There is no total-duration cutoff in continuous mode. The viewer preserves every computed trajectory sample from t=0, plus one look-ahead segment. The visible trail, drift plot, scrubbing range, and export all keep the complete history; nothing is silently discarded or decimated. Memory use and export size therefore grow with the run. Only the solver’s internal step-time diagnostic array is capped (it is separate from trajectory samples). Solver counters, compute time, maximum sampled Jacobi drift, and endpoint offset remain cumulative from t=0. If computation falls behind, playback holds the last valid endpoint until data arrives. Impacts and solver failures stop continuation. The camera stays fixed across continuation; **Fit orbit** reframes the full trajectory when needed.

Continuation integrates the trajectory; it never loops a seed or applies stationkeeping. Small perturbations and numerical errors in unstable halo seeds can therefore grow into visibly different or escaping trajectories after several periods. Continuous operation does not imply unlimited prediction accuracy.

The current view uses **spatial CR3BP**, separately for each primary pair. It does not yet expose the core's prescribed-ephemeris model. Canonical units are DU and TU = 1/n, so a primary revolution takes 2π TU. Each catalog's normalization is preserved. “Inertial” means barycentric axes aligned with the rotating axes at t=0, with angular rate 1 rad/TU; it has no real epoch or ICRF alignment. Velocity transforms include the rotation term. The omitted third massive body, noncircular primary motion, and other perturbations are absent.

Body spheres use physical radii at the same distance scale as the trajectory. Locator dots, spacecraft, and Lagrange markers have enlarged screen sizes. Lighting is illustrative. The projected path is translucent grey, fading to invisible at the far end of the computed future. As playback advances, it fills in green. The completed trail is age-colored from darker green (oldest) to mint (newest), relative to the selected playback time. The GPU computes these colors from timestamps without rewriting every vertex each frame. Perfectly repeated paths overlap in the rotating frame; the inertial view often separates successive cycles more clearly. Inertial-view body and Lagrange locations are shown at the selected time, while the trajectory spans the whole propagation.

Jacobi drift is a sampled numerical diagnostic, not a position error certificate. End/start position offset is always measured in the rotating frame and is only an orbit-closure diagnostic for a complete periodic orbit. The L4 perturbation is not a corrected periodic orbit. The published cycler preset is propagated directly from its source seed; general cycler design, surveillance, and tracking tools are not implemented. See the [research notes](../../docs/README.md) for those next stages.

Exports use schema version 1. Sample columns are `t,x,y,z,vx,vy,vz`, in the indicated display frame and canonical units. Event states are explicitly labeled `barycentric-synodic` even when the sampled trajectory is exported in inertial coordinates. The `history` object records window endpoints, segment count, and whether earlier samples were discarded. Normal runs export the full sampled history starting at zero, with `truncated: false`. The source metadata refers to the preset seed; `config.initialState` records the actual state used after any edits.

## Validation

```sh
npm test
npx playwright install chromium --only-shell
# On Linux, if browser libraries are missing:
npx playwright install-deps chromium
npm run test:browser
```

The root test command runs the existing core suite plus adapter checks for both halo closures, impact endpoints, frame/export consistency, edited initial conditions, input validation, segmented-versus-uninterrupted propagation, complete-history preservation, and later-segment impacts. Playwright builds and serves the production bundle, then checks rendering, camera/frame controls, playback/scrubbing, all presets, edited/failed runs, surface termination, JSON download, mobile layout, continuation past multiple segment boundaries, full-history export, and continuation-worker failure handling. Chromium uses software WebGL in these tests. Screenshots and failure traces are written under `test-results/` and ignored by version control.

The viewer requires WebGL2 for its 3D viewport. If unavailable, propagation, telemetry, and export remain usable and the viewport reports the limitation. The production build currently includes a roughly 590 kB minified JavaScript bundle dominated by Three.js; Vite reports its default 500 kB advisory.

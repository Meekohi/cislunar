# Proposed JavaScript implementation and validation

These are engineering recommendations drawn from the research. The first [standalone dynamics package](../packages/dynamics/README.md) now implements the foundation and tests; its README describes current capabilities and limitations. The remaining stages below are a roadmap, not claims of completed precision analysis.

The [debug workbench](../packages/debug-viz/README.md) implements the first part of concept visualization: catalog halos, perturbed L4 motion, L1–L5 markers, rotating/idealized-inertial views, playback, state inspection, impact termination, and Jacobi-drift diagnostics. It consumes the core from a worker; rendering never advances the integrator. Jacobi surfaces, ephemeris visualization, and orbit design remain open.

## Build order

1. **Dynamics foundation:** vector/state operations, explicit unit profiles, CR3BP derivatives, bracketed Lagrange-point solver, adaptive integration, collision and section-crossing events.
2. **Concept visualization:** Earth–Moon and Sun–Earth rotating/inertial views, L1–L5, Jacobi surfaces, catalog halo trajectories, time scrubbing. Label model, epoch applicability, scale exaggeration, and frame.
3. **Orbit design:** differential correction, variational equations, continuation, manifolds, cycler reproduction, numerical residual reporting.
4. **Ephemeris mode:** Sun/Earth/Moon trajectories, validated interpolation, gravity perturbations, maneuvers, scenario serialization.
5. **Sensing:** occultation, illumination, exclusions, sensor/tasking model, detection and coverage metrics.
6. **Tracking study:** estimator, observation errors, Monte Carlo ensembles, constellation search, comparison with ephemeris truth.

NASA's [modeling reference, §§5–8](https://ntrs.nasa.gov/citations/20220014814) provides the numerical and model-transition basis. The saved catalog seeds make phase 2 possible without implementing every orbit-family generator first.

## Computational design

Use JavaScript `Number`/`Float64Array` for states and integration. Run propagation and ensembles in workers so render-frame timing never determines the physical time step. Use an adaptive embedded Runge–Kutta method with component-aware error scales and dense output; investigate other integrators only when accuracy or long-duration performance warrants it. Bound close-approach steps and locate events independently of display samples.

Keep authoritative states separate from GPU/render coordinates. Render relative to a nearby origin, particularly when showing Sun–Earth and Earth–Moon scales together. Cache computed trajectories; associate every cache entry with model, constants, initial state, and solver settings. Interpolation accuracy must be tested, not inferred from visual smoothness.

For ephemerides, prepare a versioned, bounded date-range dataset offline and interpolate it in the browser. Compare interpolated positions **and velocities** against the source. A later SPICE/WASM route is possible but needs its own package and performance evaluation. [Park et al. (2021)](https://doi.org/10.3847/1538-3881/abd414) explain DE440/DE441; [Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html) provides vector-query conventions. No particular JavaScript astrodynamics package has been selected or validated in this research pass.

## Minimum data contract

Each scenario should serialize:

```text
schemaVersion, scenarioId, modelId, constantsProfileId
frame { origin, axes, orientationDefinition }
epoch { value, format, timeScale }, stateUnits, initialState
ephemeris { version, dateRange, sourceFiles, checksums }
forces, maneuvers, solver { method, tolerances, maxStep }
targets, observers, sensors, tasking, estimator, randomSeed
requirements, provenance
```

For catalog states, retain the API signature/version, query, field order, primary pair, family, branch, mass ratio, length/time units, period, and stability convention. The archived [Earth–Moon](../research/data/jpl-earth-moon-l1-halo.json) and [Sun–Earth](../research/data/jpl-sun-earth-l1-halo.json) samples contain 66 and 27 northern L1 halo seeds respectively, filtered to 3–3.01 catalog time units. They are seed tables, not propagated paths or cycler datasets. [JPL API](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html).

Implementation finding: propagated Earth–Moon seeds from that period range intersect the Moon's surface. They remain useful impact regressions but must not be presented as physically viable halo examples. The core tests/example use an additional [JPL fixture filtered by Jacobi constant](../packages/dynamics/test/fixtures/README.md), and check orbit closure with surface events enabled.

## Acceptance checks before making quantitative claims

| Layer | Evidence required |
| --- | --- |
| Frames/units | Position and velocity round trips; known rotated-state case; UTC/TDB conversion checks |
| Lagrange points | Small force residual and agreement with matching-profile JPL coordinates |
| CR3BP | Jacobi drift and step-tolerance convergence; independent trajectory comparison |
| Periodic families | Position/velocity closure, event residuals, stability eigenvalues, correct branch |
| Ephemeris propagation | Independent GMAT/SPICE-compatible comparison with matching force settings |
| Sensors | Known occultation/tangent/exclusion cases; documented brightness calibration |
| Tracking | Monte Carlo errors versus covariance, blind intervals, bias and model-mismatch sensitivity |
| Constellation | Held-out epochs/targets, scheduling capacity, failures, and explicit requirement compliance |

Set numerical error budgets below the eventual science/engineering accuracy requirement. Solver tolerance alone is not a position-accuracy certificate. Conservation of Jacobi C is a CR3BP check; it is not expected in a solar-forced or maneuvering model. Do not use the same simplified model for both truth and estimation as the only validation.

## Open work

- Extend the [implemented (3,3) cycler reproduction](08-cycler-preset.md) to additional families and perturbations. The 2026 follow-up supplies a full-precision seed; the 2025 summary tables alone are not a ready-to-use state catalog.
- Validate any chosen analytic halo coefficient implementation against the cited conventions and a numerical solution.
- Select an Apollo route ensemble and numerical tracking/service requirements.
- Calibrate a sensor model; add multi-target capacity and observer navigation uncertainty.
- Extend the literature review for concrete economic inputs once transport/sensing models exist.

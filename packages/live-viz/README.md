# Live orbit lab

An Earth–Moon Three.js viewer consuming `@cislunar/dynamics` and nineteen presets from `@cislunar/scenarios/earth-moon`. Every trajectory uses the same force model, clock, Moon and L1–L5 locations. The first debug workbench retains the original published normalizations for reproduction. Run from the repository root:

```sh
npm run dev:live
# http://127.0.0.1:5174
npm run build:live
npm run preview:live
npm run test:browser:live
```

Select any combination of orbits using the left checkboxes. Playback starts automatically when the initial forecast is ready. **Forecast ahead** defaults to **2 shared TU** and accepts 0.02–5 TU. Adjust it while running or paused. **Reset** restarts selected orbits at zero; adding an orbit during playback integrates it from zero to the current epoch before the clock advances again. Use Earth/Moon camera buttons for satellite detail, Fit paths for the selected history and forecast, or XY for planar cyclers. L1–L5 is visible by default and can be toggled off. The default selection includes Earth LEO, MEO and GEO, the L1 halo, the cycler, and low lunar orbit. The **Inertial** and **Rotating** panes appear side by side on wide screens and stack on narrow screens. They share selection, playback, forecast and L1–L5 visibility; each pane has an independent camera. A dotted 384400 km lunar orbit reference remains visible in both frames; in the rotating frame the Moon itself is stationary. The System camera includes the whole reference circle and all five Lagrange points.

Navigation uses [Three.js ArcballControls](https://threejs.org/docs/pages/ArcballControls.html): left- or right-drag for unrestricted rotation, wheel to zoom toward the cursor, and middle-drag or Shift/Ctrl + left-drag to pan. Rotation stops on release. Touch supports rotation and two-finger pan/pinch. Each pane’s System, Earth, Moon and Fit paths buttons center both the view and its rotation pivot; the active pivot is labeled above the canvas. XY looks down the display z-axis around the current view focus. Starting a rotation on Earth or Moon picks its center without recentering the view. Starting on empty space picks a point on the Earth–Moon orbital plane; near edge-on or unusably distant intersections fall back to a camera-facing plane through the focus. Selecting Moon also follows its motion in the inertial pane continuously, including throughout a drag and release, while retaining any offset introduced by cursor zoom. Panning switches to a custom pivot, releasing body following; clicking a camera button recenters it. Cursor zoom uses Arcball’s camera-facing plane through the view focus, so it remains stable when the Earth–Moon plane is edge-on. Ctrl-wheel (trackpad pinch) uses the same dolly instead of changing the field of view. Hidden control gizmos remain attached to the scene graph so camera fits and body-follow updates cannot leave stale pivot matrices.

The common time unit is the constructed satellite profile's TU: about **4.3425 days**, not one lunar period. All propagation and playback use this same TU. The lunar orbital period is 2π TU, approximately **27.2846 days**. Speed defaults to 0.01 shared TU per wall-clock second; a **1× physical time** option is available. This is responsive continuous playback, not a hard real-time execution guarantee. If a solver falls behind, the clock waits rather than extrapolating. Hidden tabs do not accumulate elapsed simulation time.

Each selected orbit owns one worker, one persistent adaptive integrator and one shared history array. Both panes read the same samples and build their own frame-specific geometry; adding a second pane does not duplicate the solver or exported samples. It retains its accepted state, adaptive step size, and FSAL derivative throughout the run. A sliding target asks for enough accepted steps to cover `now + horizon`; it does not restart the solver or prescribe a fixed propagation chunk. Workers yield CPU time after about 8 ms or 256 accepted steps so new targets can be processed. An accepted step may overshoot the forecast boundary; display clipping and dense interpolation handle the exact horizon.

Playback uses the core's quartic dense output. Only present/future dense polynomials are retained by the viewer; the core iterator itself keeps no growing history. Ordinary green tails fade to transparent over 2 TU, independently of the forecast setting. Cyclers retain visible history from t=0 in distinct amber and coral colors. All forecasts are grey and fade to invisible at the horizon. All accepted path vertices remain available for export. Reducing the horizon hides already computed future data without rewinding the solver. The visible path is a polyline through accepted endpoints; marker positions use dense interpolation. Full path history grows in memory over long sessions; Reset releases it. Turning an orbit off releases its worker and data; selecting it again reconstructs its history from zero.

Impact events stop only their own solver, and their marker remains at its final event position. Other orbits continue. An impact known in the cached future is labeled **Impact forecast** until the shared clock reaches it. Worker failures are surfaced per orbit. The live tool is a forward-only playback comparison; use the original debug workbench for arbitrary initial-state editing and historical scrubbing.

## Shared Earth–Moon model

`EARTH_MOON_SYSTEM` is the existing satellite profile, derived with `systemFromGM`: Earth GM = 398600.435507 km³/s², Moon GM = 4902.800118 km³/s², separation = 384400 km. Its TU = sqrt(L³/(GMearth + GMmoon)) = 375190.2618946589 seconds. All workers use exactly this profile, including spherical surface radii of 6378.1363 km and 1737.4 km. Each pane shows one Earth, one Moon and one optional L1–L5 set, independently of trajectory selection, using the same physical states. Sun–Earth orbits are excluded from this viewer.

This is a circular restricted three-body approximation, using DE440 gravitational **constants**, not DE440 body ephemerides. Solar perturbations, lunar eccentricity/inclination, gravity harmonics, atmosphere, epoch and stationkeeping remain omitted. The project focuses on Earth–Moon dynamics; a later realism step is a dated, ephemeris-driven force model including the Sun's perturbations, even though Sun–Earth orbit families are not a priority.

The display is Earth-centered. In the rotating view it translates each barycentric position by `[mu, 0, 0]`. In the inertial view it additionally rotates by the sample's own time in TU. The Moon is exactly `[1, 0, 0]` in the rotating view and `[cos(t), sin(t), 0]` in the inertial view. There are no per-preset body rotation rates.

### Adapted research seeds

The shared catalog adapts canonical geometry to the common system; it does **not** preserve original dimensional trajectories. Satellite seeds already use this system and remain unchanged. L4 is recomputed at the shared mass ratio. The impact example retains its dimensionless initial state and terminates at the common lunar radius.

The halo and cycler start from published dimensionless seeds, with small numerical corrections for the changed mass ratio. The halo holds initial z fixed and adjusts initial x, vy and half period to satisfy y = vx = vz = 0 at half period. The planar cycler holds initial x fixed and adjusts vy and half period to satisfy y = vx = 0. This gives periods of approximately **11.926082 days** and **84.694703 days** respectively in the common physical scale. The latter replaces the source normalization's 84.809725-day cycler period.

The library also includes seven distinct additions, with one representative per family rather than nearby variants or mirrored copies:

| Addition | Shared-model period | What to compare |
| --- | --- | --- |
| (1,1) cycler | 44.692 days | One circuit about each body, versus three for the existing cycler; coral full-history trail |
| L2 southern NRHO | 6.514 days | Narrow three-dimensional loop, close lunar passage and distant southern arc |
| Distant retrograde | 13.032 days | Broad retrograde loop around the Moon |
| Lunar butterfly | 14.912 days | Folded, multi-lobed three-dimensional lunar motion |
| L1 planar Lyapunov | 12.067 days | Flat neck-region loop for comparison with the L1 halo |
| L2 vertical | 22.929 days | Large north/south excursion through the orbital plane |
| 2:1 resonant | 27.209 days | Eccentric Earth-centered resonant path |

The (1,1) seed comes from [Ross and Roberts-Tsoukkas, Table I](https://arxiv.org/html/2606.29189v1#S0.T1); the other six come from the [JPL periodic-orbit catalog](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html). Full API responses are archived under `research/data/expanded-orbits`; the shipped subset records each query, row and SHA-256. Source stability indices describe the original catalog seeds and are not recomputed for the adapted model. These are idealized family examples, not flight trajectories.

The same half-period correction handles the added planar and spatial families. The L2 vertical orbit starts at z=0 with nonzero vz: it holds vz fixed and adjusts x, vy and half period to satisfy y=z=vx=0. The other spatial examples hold z fixed and satisfy y=vx=vz=0. Every corrected orbit must pass the full-period closure and no-impact checks.

The corrected states and verification residuals are bundled in [earth-moon-common-seeds.json](../scenarios/data/earth-moon-common-seeds.json), along with the original states, periods and systems. Regenerate from the repository root:

```sh
node packages/scenarios/scripts/generate-earth-moon-seeds.js
```

The offline script uses Newton shooting with central finite differences and the shared core at rtol 2e-13, atol 2e-15. It rejects impacts, nonconvergence and full-period closure above 10 m or 0.1 mm/s. The viewer uses rtol 1e-12 for all corrected periodic orbits. Tests check the actual persistent stream's one-period closure below 20 m and 0.2 mm/s, and verify the cycler still makes three circuits around each body. These are numerical reproduction checks, not real-world position accuracy or a guarantee against long-term instability. No automatic periodic resets or stationkeeping are applied.

### Export

JSON **schema version 3** identifies the shared CR3BP model and profile. Every trajectory's six-state samples and event states use **shared barycentric rotating DU and DU/TU**, and all sample/event times use the shared TU. `sharedUnits` supplies the physical conversion factors. `source.adaptation` preserves the original source normalization, state and period, the adaptation method, and correction diagnostics where applicable. Source normalizations are metadata only; they do not drive any body or trajectory in this viewer. `events` replaces the former `eventsNativeTU` field; the time column is `tTU`. `displayFrames: ["inertial", "rotating"]` replaces version 2’s singular `displayFrame`; trajectory samples and their shared rotating-frame units are unchanged and exported once per orbit. Display frames remain metadata, not a conversion of exported states. Computed coverage can extend past the visible forecast horizon.

## Validation

`npm test` includes analytic persistent-solver accuracy, FSAL evaluation counts, mutation isolation, terminal events/cancellation, all nineteen shared-model streams compared against finite propagation, Moon geometry at 60/120 days, corrected orbit closure/circuit counts, physical frame conversion, late-selection buffering and no extrapolation. Browser tests cover the simultaneous catalog, expanding/shrinking horizons, continuous playback past an initially computed horizon, pause/reset/selection, impact forecasts, both simultaneous frames, shared workers and export provenance, one Moon and one Lagrange-point set per pane through selection changes, independent cameras, right-drag around the Moon, pivot persistence through zoom/XY/playback/reset/resize, subpixel cursor anchoring over repeated wheel/trackpad zoom reversals, preservation of off-center Moon-follow framing, body/plane picking without a press-time snap, continuous Moon following during dragging and release, and wide/stacked narrow layouts. As with the first viewer, Chromium needs its platform libraries and `npx playwright install chromium --only-shell`.

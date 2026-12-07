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

## Lunar gravity atlas

Open the **Lunar Gravity Atlas** navigation link or visit `/gravity.html` on the live viewer. Drag the orthographic globe to rotate it, zoom with the wheel or buttons, and click a point to sample the active field. With the globe focused, arrow keys rotate and Enter samples the center. Both layers use east-positive lunar principal-axis coordinates and a 1,738 km reference sphere. Switching layers keeps the camera, sample location, and color scale. Orbit propagation uses its existing force models.

Enable **3D gravity surface** to see the selected field as a translucent sheet above a shaded reference sphere. Height increases monotonically with gravity disturbance in both layers. A disturbance of −200, 0, or +200 mGal gives a displayed height of 9%, 18%, or 27% of the reference radius. The exaggerated height follows `h/R = 0.18 + 0.18 g/(200 + |g|)` for `g` in mGal. The mesh samples the field every 0.5° (1° while dragging). Clicking the visible sheet, including where it extends beyond the lunar limb, samples the original science grid at that location.

### Equal-gravity shells

**3D isosurfaces** shows three nested levels of the **magnitude of the Moon’s gravitational acceleration**, including its central term. Each level is the spherical reference value `GM/(R+h)²` at a nominal altitude of 30, 150 or 500 km above the 1,738 km reference sphere. The radius at a given longitude and latitude is solved from the three components of the static GRGM1200A field in lunar principal axes. The calculation excludes centrifugal acceleration and external bodies. [NASA model and coefficients](https://pgda.gsfc.nasa.gov/products/50) · [PDS coefficient table and label](https://pds-geosciences.wustl.edu/grail/grail-l-lgrs-5-rdr-v1/grail_1001/shadr/gggrx_1200a_sha.lbl)

Pick a nominal altitude to color that shell by its signed departure in meters. The same colors apply to all levels. Unselected shells appear as faint outlines around the selected level. **Shape exaggeration** animates between true scale (1×) and 120×. With reduced motion enabled, the shape switches immediately. A 1 km physical rise above nominal altitude appears as a 120 km rise at 120×. At this scale the Moon is drawn faintly so deep troughs remain visible, and the two inner shells can cross in the visualization. The readout and color legend always show physical values. Shorter-wavelength features fade faster with altitude because a degree-`l` acceleration term scales as `(R/r)^(l+2)` relative to the reference sphere. [GRAIL gravity-field formulation](https://doi.org/10.1002/2014GL060027)

To reproduce the shell assets, install NumPy, SciPy and pyshtools (generated with 4.14.1), then run `python3 packages/live-viz/scripts/prepare-gravity.py --shells /tmp/grail-sources`. The generator reads the verified coefficient file’s radius and GM, restores the degree-zero term, and evaluates the vector magnitude through degree 719 on five radii bracketing each nominal shell. It interpolates in radius and solves for the target at each node of a 0.5° grid. Stored departures are rounded to the nearest meter. Independent degree-1200 point evaluations check the resulting gravities at six sites per shell. The browser interpolates the stored departures between nodes. [Grid evaluator](https://shtools.github.io/SHTOOLS/pymakegravgriddh.html) · [Point evaluator](https://shtools.github.io/SHTOOLS/pymakegravgridpoint.html)

### Surface map sources

| Layer | Source and interpretation |
| --- | --- |
| Mascons (default) | GRGM1200B RM1, λ = 1. Goddard removed the estimated attraction of terrain using a crustal density of 2,500 kg/m³ and retained harmonic degrees 7–900. The map highlights buried mass variations on basin scales. [Goossens et al. (2020)](https://doi.org/10.1029/2019JE006086) · [NASA product and confidence maps](https://pgda.gsfc.nasa.gov/products/75) · [original NetCDF grid](https://pgda.gsfc.nasa.gov/data/MoonRM1/boug_rm1_1e0_d2500_lm900.grd) |
| Free-air gravity | GRGM1200A radial gravity disturbance through degree 900. This field includes contributions from topography and the lunar interior. These two maps use different gravity solutions and harmonic bands, so their difference includes more than the terrain correction. [Lemoine et al. (2014)](https://doi.org/10.1002/2014GL060027) · [Goossens et al. (2016) and NASA map products](https://pgda.gsfc.nasa.gov/products/50) · [PDS image label](https://pds-geosciences.wustl.edu/grail/grail-l-lgrs-5-rdr-v1/grail_1001/rsdmap/gggrx_1200a_dist_l900.lbl) |

The browser evaluates both maps by bilinear interpolation in their original grids. The mascon file has 3,605 × 1,803 nodes including the repeated 360° meridian and both poles. The free-air image has 5,760 × 2,880 cell centers at 16 samples per degree. Within half a cell of a free-air pole, the atlas interpolates between the outermost ring and its longitude mean at the pole. Gravity is in milligals (1 mGal = 0.00001 m/s²). The nonlinear color scale spans −3,000 to +3,000 mGal with more contrast around zero. Spatial resolving power varies by location. The NASA product guides include regional uncertainty and degree-strength maps.

To reproduce the bundled grids, run the following from the repository root with Python, NumPy and SciPy installed. Supply a cache directory for the two original files.

```sh
python3 packages/live-viz/scripts/prepare-gravity.py /tmp/grail-sources
```

The script verifies the source SHA-256 hashes, preserves native sample positions and rounds values to 0.1 mGal (maximum encoding error 0.05 mGal). It then stores row-wise differences as gzip-compressed little-endian int16 values. The static build includes these files and loads each on first selection. The precision of the encoding describes the map representation. Scientific uncertainty comes from the underlying GRAIL solutions.

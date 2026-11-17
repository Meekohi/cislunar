# Earth–Moon (3,3) cycler reproduction

Select **Earth–Moon · (3,3) cycler** in the debug workbench and choose **XY**. The preset is the Earth–Moon (3,3) row of Table I in Ross and Roberts-Tsoukkas, *Stable Families of Ballistic Prograde Cyclers in the Restricted Three-Body Problem* (2026), [versioned PDF, p. 4](https://arxiv.org/pdf/2606.29189v1#page=4). The [local PDF](../research/papers/ross-2026-stable-ballistic-cyclers.pdf) and [seed record](../packages/scenarios/data/earth-moon-cycler-33.json) preserve its provenance.

The orbit makes three prograde circuits around each primary per rotating-frame cycle. This is a planar ballistic CR3BP example. Solar gravity, primary eccentricity, and operational stationkeeping are absent. The paper reports planar and vertical linear stability indices; this implementation does not independently recompute those indices or establish real-world stability.

## Seed and conventions

The published values are `mu = 0.012150584270572`, `x0 = -0.322477620583087`, `C = 3.183379082910527`, and `T = 19.503763587070285 TU`. Set `y = z = vx = vz = 0`. At that position, derive the negative velocity root from the core's Jacobi function:

```js
vy = -Math.sqrt(model.jacobi([x0, 0, 0, 0, 0, 0]) - C);
// approximately -1.8181485824589383 DU/TU
```

The sign selects the prograde crossing to the left of Earth. No fitted correction is applied to the published seed. The seed's original state and source constants travel with exported trajectories even after user edits.

For dimensional display, use **384400 km/DU** and **27.321661 days per 2π TU**, following the authors' [2025 normalization, p. 3](https://ross.aoe.vt.edu/papers/ross-roberts-tsoukkas-2025-AAS-25-621.pdf). This makes the period approximately **84.809725 days**. The lunar spherical collision proxy is 1740 km as in that paper; Earth uses the existing 6378.1363 km viewer proxy. These constants intentionally differ from the JPL halo presets. The 2025 paper's representative (3,3) member has a different period; it is not the seed used here.

## Reproduction checks

The [tests](../packages/debug-viz/test/cycler.test.js) check the initial Jacobi constant, planar invariance, absence of impact, and three crossings each of the prograde Earth-side and Moon-side sections over `[0,T)`. At default `rtol=1e-12`, `atol=1e-14`, the JavaScript integration closes its first cycle to about **2.95 m** in position. Lunar closest approach is about **3489.59 km altitude**, verified with a radial-extremum event rather than just plot samples.

An [independent SciPy DOP853 reference](../packages/debug-viz/test/fixtures/cycler-33-reference.json) uses separately written vector-gravity equations at `rtol=3e-14`, `atol=1e-15`, and `max_step=0.01 TU`. Its first-cycle position closure is about **0.13 m**. The optional [generator](../packages/debug-viz/test/fixtures/generate-cycler-reference.py) needs NumPy/SciPy; the normal Node tests use the archived reference without Python or network access.

Continuous playback carries the exact computed endpoint into the next solve. Errors accumulate: the default JavaScript run's endpoint position offsets after two, three, and four nominal cycles are approximately **0.175, 1.00, and 3.29 km**. The four-cycle regression uses a 5 km position envelope against the independent reference, separately from the tighter one-cycle check. These finite-horizon comparisons are not unlimited accuracy guarantees. A low Jacobi drift alone does not bound trajectory phase error.

Full sampled history now remains available from t=0 in the trajectory, time scrubber, drift plot, and export. Darker green marks older elapsed trajectory and mint marks newer trajectory; the projected future is translucent grey fading to invisible farther ahead. Inertial viewing helps distinguish cycles that overlap in the rotating frame.

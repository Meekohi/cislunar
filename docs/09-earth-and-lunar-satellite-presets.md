# Earth and lunar satellite presets

Eight constructed satellite examples are available in the debug workbench. Each starts from a two-body circular initial condition and then propagates with the shared **Earth–Moon CR3BP**. These are illustrative osculating seeds, not corrected periodic orbits or operational satellite ephemerides.

| Preset | Initial altitude | Inclination to model plane | Nominal two-body period |
| --- | ---: | ---: | ---: |
| Earth LEO | 400 km | 51.6° | 92.56 min |
| Earth MEO | 20,200 km | 55° | 11.98 h |
| Earth GEO | 35,786.03 km | 0° | 23.93447 h |
| Earth polar | 800 km | 90° | 100.87 min |
| Moon low | 100 km | 0° | 117.79 min |
| Moon medium | 3,000 km | 45° | 8.13 h |
| Moon polar | 100 km | 90° | 117.79 min |
| Moon GEO analogue (trial) | 86,634.82 km | 0° | 27.2846 days |

Earth LEO/MEO/GEO terminology follows [NASA's orbit overview](https://science.nasa.gov/earth/earth-observatory/catalog-of-earth-satellite-orbits/). The selected altitudes and inclinations are illustrative design choices. Lunar “medium” is a descriptive preset name, not an official lunar MEO regime. Polar examples are defined relative to the model's orbital plane. Earth polar is not Sun-synchronous: this force model omits the J2 effect required for that behavior.

## Construction and units

The [seed builder](../packages/scenarios/src/body-orbits.js) uses the core's DE440 Earth and Moon gravitational parameters, a circular Earth–Moon separation of 384400 km, and `systemFromGM` to derive consistent canonical units. Spherical collision radii are 6378.1363 km for Earth and 1737.4 km for the Moon. The resulting primary period is about 27.2846 days; this is the idealized circular model period, not a replacement for a measured lunar ephemeris. JPL halo and published cycler presets retain their separate source normalizations.

For radius `r = bodyRadius + altitude`, the body-relative speed and nominal period are:

```text
v = sqrt(GM_body / r)
T = 2π sqrt(r³ / GM_body)
```

At t=0, position points along +x relative to the selected body; the tangential velocity is tilted by the specified inclination. The builder adds that body's barycentric velocity and calls the core's `inertialToRotating` transform, including the rotation-velocity term. One nominal period is the initial segment duration. Continued propagation uses computed endpoints without resetting the orbit.

Earth GEO uses the [JPL mean sidereal day](https://ssd.jpl.nasa.gov/astro_par.html), 86164.09054 seconds, to calculate its radius. It assumes Earth's equator is aligned with the model plane. GEO is synchronous with Earth's spin, not with the slower Earth–Moon rotating frame shown in this viewer. There is no Earth-fixed ground-track view or stationkeeping model.

## Why the lunar GEO analogue is a trial

The Moon is [tidally locked to Earth](https://science.nasa.gov/moon/facts/). Within this circular model, its spin period is therefore 2π TU. Applying the two-body synchronous-radius formula gives a radius near 88372 km, while the approximate lunar Hill radius is only about 61274 km. In canonical units, these are `mu^(1/3)` and `(mu/3)^(1/3)` respectively.

The conclusion here is a model inference: this circular lunar seed cannot be treated as a passive stable lunar counterpart to Earth GEO. Full CR3BP propagation shows a large departure from the starting radius instead of a stationary lunar circle. The preset is explicitly labeled **GEO analogue (trial)** so this behavior can be inspected.

## Display and validation

**Fit orbit** uses the chosen central body, including its physical radius, so low Earth orbits are no longer framed together with the distant Moon. The altitude inspector likewise switches between Earth and Moon. Both bodies' gravity remains active regardless of camera focus. **System** still shows the full primary pair and Lagrange points.

The [tests](../packages/debug-viz/test/body-orbits.test.js) recover the inertial circular speed and inclination, verify the GEO period, compare low orbits with the analytic isolated-body limit, verify measurable third-body perturbations, and continue every preset. Browser checks cover all eight selections, central-body altitude, and close-up rendering. Solar gravity, atmospheric drag, J2, lunar mascons, terrain, and actual equator orientations remain outside this viewer's force model.

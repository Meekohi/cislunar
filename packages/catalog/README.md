# Catalog state providers

Renderer-independent adapters for real satellite elements, dated ephemerides, and numerical test spacecraft. The dependency-free numerical integrator remains in `@cislunar/dynamics`; this package adds `satellite.js` 7.1.0 and Astronomy Engine 2.1.19. It works in Node or an application-owned browser worker.

```js
import { compileCatalog, catalogFrame, ephemeris } from '@cislunar/catalog';

const { objects, rejected } = compileCatalog(snapshot.records);
const frame = catalogFrame(objects, Date.parse(snapshot.fetchedAt));
// frame.states: packed Float64Array [x,y,z,vx,vy,vz,...], km and km/s.
// frame.valid: one byte per object; failed states are zero-filled, not usable.
const moon = ephemeris(horizons.bodies.moon);
const moonState = moon.stateAt(frame.time);
```

All provider epochs are Unix milliseconds interpreted as UTC. GP epoch fractions beyond a millisecond are retained for SGP4 elapsed-time calculations, to the precision available in a JavaScript number. `satelliteState(object, time)` returns a six-component state or `null` on propagation failure. GP objects retain their original record for provenance/export. `catalogFrame` reports failures and the count more than seven days from their element epoch; this age threshold is only a visual flag.

SGP4 uses the library's WGS-72 constants and fitted mean elements. It does **not** turn a GP record into a new point-mass initial condition. The frame adapter rotates TEME through the true equator/equinox of date to J2000 equatorial axes, using Astronomy Engine's precession/nutation and equation of equinoxes. Velocity includes the time derivative of the rotation. This is an approximate alignment with the Horizons ICRF axes, not a full EOP-aware GCRS implementation. The current independent Astropy fixtures differ by approximately 1–16 m in position. That comparison measures the adapter, not the accuracy of the satellite's actual predicted position.

`ephemeris({ samples })` accepts strictly ordered rows `[utcMilliseconds,x,y,z,vx,vy,vz]`. Cubic Hermite interpolation returns position **and its derivative**, and rejects requests outside coverage. `moonBasis(state)` returns the row-major inertial-to-Moon-aligned rotation: +x points toward the Moon, +z follows its instantaneous orbital angular momentum. It transforms positions; rotating-frame velocities would also require the basis derivative.

`numericalOrbit({ epoch, altitudeKm, inclinationDeg, durationSeconds, moon, sun })` creates a circular Earth seed in J2000-like axes and uses the shared adaptive integrator with Earth, Moon and Sun point-mass forces and indirect third-body terms. It returns sampled states for at most one day. It is a deliberately separate hypothetical trajectory: no J2, drag, solar radiation pressure, maneuvers or covariance.

The regime labels are display categories derived from mean elements: LEO apogee below 2,000 km; GEO period within 90 minutes of a sidereal day and eccentricity below 0.1 (includes inclined/drifting objects); MEO perigee at least 2,000 km and apogee below 42,164 km geocentric radius; HEO is the remainder. They are not authoritative mission classifications, and GEO does not necessarily mean geostationary.

`parseSSCLocations(response)` decodes SSCWeb JSON and accepts only successful results with complete `GEI_J_2000` position arrays. `positionEphemeris(series)` accepts `[utcMilliseconds,x,y,z]` rows, evaluates a local cubic polynomial with up to four neighboring points, and returns its derivative as an estimated velocity. It throws outside coverage and returns `null` across intervals exceeding `maxGapMs` (three minutes by default). The interpolation stencil never crosses those gaps. `coveredState(provider,time)` returns `null` outside provider coverage for UI use.

`pathWindow` bounds a requested catalog path by its source coverage and vertex budget. Its cadence scales with orbital period and eccentricity to keep perigee resolved. It shortens the time window rather than undersampling a short-period orbit over weeks.

Launch helpers: `parseLaunchList(ll2Response)` normalizes Launch Library 2 records and rejects ones without a NET or valid pad coordinates. `mergeLaunches` replaces by id. `launchTimes(launches)` maps flown designators to NET. `compileCatalog(records, { launchTimes })` attaches `designator`/`launch` to objects, and `satelliteState`/`catalogFrame` return no state before launch (`catalogFrame` counts these as `prelaunch`, not failures). `supplementalForLaunches` keeps operator-supplied records only for launches with no official GP. `ascentModel({ lat, lon, net, groupStates, insertionStates, seconds, coastSeconds })` prefers rocket-body `insertionStates` for the insertion orbit (elliptical orbits insert at the real perigee direction and coast to apogee). It returns Hermite samples for an illustrative ascent and coast. Plane and radius come from the group states; the climb profile (`ascentProfile`) and downrange rate are calibrated to Falcon webcast telemetry (see `ASCENT`). `alignToVehicle`/`alignedState` shift launch-group objects along their own orbits to meet the modeled vehicle at deployment, decaying to raw SGP4 at the element epoch ('phase'), or model a raised payload's climb with `orbitRaisingModel` before handing over ('raised'); `satelliteState` applies an object's `display` alignment, and `rawSatelliteState` is plain SGP4. `planLaunch` combines `releaseOrbit`, `inSync`, `raiseSchedule` (researched schedules in `DEPLOYMENT_RESEARCH`, with sources), `ascentModel` and the alignment functions into a per-object deployment plan. `durationSeconds` parses LL2 ISO 8601 offsets. `launchEvents(launch)` returns the real SECO and deployment times from a detailed-mode timeline, which `mergeLaunches` keeps when a normal-mode update arrives. `padPosition(lat, lon, time)` returns a WGS-84 sea-level pad in Earth-centered J2000 axes via Astronomy Engine (Earth rotation, precession, nutation; no polar motion).

## Validation and sources

`npm test --workspace @cislunar/catalog` runs twenty-five tests. Saved fixtures require no network or Python at test time:

- Independent Python `sgp4` 2.27, using Vallado's C++ implementation, plus Astropy 8.0.2 GCRS transformations for ISS, NAVSTAR 43 and TDRS 3 at four dates each. Raw TEME states agree within 1 cm; approximate J2000 alignment is checked within 25 m and 1 cm/s. The fixture generator is in `scripts/generate-reference.py`.
- Separately requested Horizons midpoint states validate the cached interpolation. The two tested Moon points differ by about 7 mm, Sun points by less than 1 mm, and LRO points by about 0.64 m. These are sparse interpolation checks, not source-trajectory uncertainty estimates.
- A distributed sample of the cached catalog compares 120-second Hermite display intervals with direct midpoint SGP4, with a 20 m test threshold. A wider development sample had a maximum of 6.7 m. Highly eccentric/decaying objects and other dates can have larger errors; exports of displayed states share this interpolation approximation.
- SSCWeb parsing, wrong-frame rejection, cubic interpolation/derivative recovery, missing intervals, and multi-day sampling budgets. A separate one-minute source request checks ARTEMIS interpolation against its two-minute cache: maximum differences were about 33 m (P1) and 27 m (P2) in the checked hour. A Moon cross-check documents an approximately 18 km difference between SSCWeb and Horizons; it does not establish precision frame agreement or calibrate the spacecraft predictions.
- Launch parsing against trimmed real LL2/SupGP responses (`test/fixtures/launches-sample.json`), pre-launch hiding, SupGP placeholder IDs, and pad longitude recovered from sidereal time to 1e-6°.
- Coverage rejection, finite full-catalog propagation, epoch preservation, import validation, frame geometry, regime classification and a numerically propagated circular test arc.

References: [CelesTrak GP formats](https://celestrak.org/NORAD/documentation/gp-data-formats.php), [satellite.js propagation](https://shashwatak.github.io/satellite-js/docs/propagation), [Astronomy Engine](https://github.com/cosinekitty/astronomy), [Astropy satellite coordinates](https://docs.astropy.org/en/stable/coordinates/satellites.html), [Python SGP4](https://github.com/brandon-rhodes/python-sgp4), [Horizons manual](https://ssd.jpl.nasa.gov/horizons/manual.html). Exact Horizons requests are retained in the source cache and fixture files.

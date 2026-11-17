# Catalog observatory — viewer 3

A separate real-satellite viewer, built on the reusable [catalog providers](../catalog/README.md) and the existing dynamics core. The first two viewers retain their idealized CR3BP scenarios.

```sh
npm install
npm run dev:catalog
# http://127.0.0.1:5175

npm run build:catalog
npm run preview:catalog
# http://127.0.0.1:4175

npm test
npm run test:browser:catalog
```

Browser tests use Playwright Chromium: install with `npx playwright install chromium --only-shell` and, where needed, the OS libraries via `npx playwright install-deps chromium`. Production output is `packages/catalog-viz/dist/`. No account, API key, or external network request is needed to run the bundled snapshot.

## Controls

- All catalog markers are initially enabled. Filter LEO, MEO, GEO and HEO populations; search by name/NORAD ID, or click a dot. Pin up to eight paths using the checkboxes. ISS, NAVSTAR 43 and TDRS 3 are initially pinned when present. Pinned paths remain available independently of population filters.
- **Interesting orbits** provides TESS, ARTEMIS P1/P2, the MMS quartet, the Proba-3 pair, THEMIS A/D/E and XMM-Newton. A preset replaces the current catalog pins and mission selection, selects a useful path window and fits the camera. Mission checkboxes allow combinations afterward.
- Inertial and Rotating buttons switch between Earth-centered J2000-like axes and a frame aligned with the actual Moon. Standard arcball: drag to rotate, right/middle or Shift-drag to pan, scroll to zoom toward the cursor. Ctrl-wheel/trackpad pinch also zooms rather than changing the field of view. Starting a rotation on Earth or Moon picks its center without recentering the camera. Empty space picks the Earth–Moon orbital plane, with a camera-facing fallback for edge-on or unusably distant intersections. Satellite clicks still select paths; satellites do not yet become tracked rotation pivots. Earth/GEO/Moon/System fit the camera; Moon follows the Moon during playback, including throughout a drag and release, while retaining the framing offset introduced by cursor zoom. XY looks down the display z-axis. Cursor zoom uses a camera-facing plane through the current focus rather than the Earth–Moon orbital plane, avoiding unstable intersections when viewed edge-on. Camera fits explicitly rebase Arcball; its hidden pivot stays in the scene graph so the next wheel event sees an updated matrix.
- Playback starts at 1×, with rates up to 1,000×. It uses the current UTC if inside the cache, otherwise the catalog retrieval epoch (clamped to coverage if the caches differ). Pause, jump to a UTC date, return to Now or return to Snapshot epoch.
- Path window defaults to one hour on either side, adjustable from ten minutes to fourteen days on each side. Paths are clipped to source coverage; short-period paths use a shorter interval when necessary to preserve orbital detail within their vertex budget. Future paths fade from translucent grey to invisible and become green as time advances. Green is an **earlier prediction from the same element set**, not measured flight history. A bounded sliding window keeps memory stable.
- LRO, L1–L5 and a dotted Moon orbit reference are enabled. Lagrange markers are scaled instantaneous circular-model approximations, not equilibria of the actual ephemeris force model. The dotted reference traces the cached Moon positions, not an idealized circular orbit.
- Add one hypothetical spacecraft with an Earth altitude and inclination. It runs through the shared numerical integrator for up to 24 hours, alongside the public catalog. Changing it replaces the previous test spacecraft; it is never represented as a real satellite. It disappears outside its computed interval.
- **Launches** lists recent and upcoming launches from Launch Library 2. Selecting one shows its vehicle, pad, NET precision, status and tracked objects (grouped by international designator, e.g. `2026-256`), and highlights that group in orange regardless of population filters. Ticks on the timeline under the viewport jump to five minutes before T−0; clicking elsewhere on the timeline seeks. Pads with a launch within three days of the clock get a marker on the rotating Earth with a countdown, pulsing within 20 minutes of T−0. Hollow ticks mark imprecise (day/month) NETs. **Pin payloads** pins up to eight payloads of the selected launch, and the search box also matches designators.
- Selecting a launch with tracked objects draws a **modeled vehicle path** (yellow) with a moving, altitude-labelled marker. The orbital plane and insertion altitude come from the group's elements, back-propagated to insertion; on recent launches those planes pass within roughly 20–200 km of the pad. Insertion uses the real SECO time from the Launch Library timeline when one exists (18 of 50 cached launches); otherwise it uses 535 s, the median of 27 Falcon ascents. The climb shape is calibrated to Falcon 9/Heavy webcast telemetry from 2016–2019 ([shahar603/Telemetry-Data](https://github.com/shahar603/Telemetry-Data), Unlicense): altitude fraction is smoothstep(s/0.70) (rms 0.023), downrange fraction is s^2.31 (rms 0.009), and downrange at insertion is 2.85 km per second of ascent. After insertion the vehicle coasts on a circular orbit until ten minutes after deployment ends. No public ascent trajectory exists for current launches (FlightClub's simulations need an API key; Horizons starts after separation), so this is a calibrated illustration, not a reconstruction. The card lists the real event times (Max-Q, MECO, SECO, deployment, landing).
- Group objects stay hidden until the real deployment time when the timeline has one (e.g. T+35:01 for Starship Flight 15, about T+1:02 for Falcon 9 Starlink), otherwise until insertion. After that they appear at SGP4 back-propagations of the earliest elements in the snapshot. With stale elements their along-track position near launch can disagree with the modeled vehicle by tens of degrees; the card gives the element age.
- Pinned, test and modeled-vehicle labels show altitude above a spherical Earth (km). Catalog dots behind Earth or the Moon are hidden analytically in the shader; a highlighted launch group is drawn faintly instead.
- **Live schedule updates** (off by default) polls the Launch Library 2 `upcoming` endpoint from the browser every 15 minutes and merges changed NETs and statuses. It never adds satellite elements; those require a data refresh. The anonymous limit is 15 requests per hour per IP address, shared with any other use from that address.
- Export pinned states, original GP records, UTC, frame, source hashes/URLs, ephemeris provenance and any numerical test trajectory as JSON. Exported states always use the inertial provider frame, regardless of the display frame.

## Data snapshot and refreshing

The included CelesTrak **active** GP snapshot was fetched **2026-11-08 20:52 UTC** and contains **16,896 objects**. It is not the full tracked-debris catalog. At the bundled epoch, one object fails SGP4 and some have elements more than seven days from the requested time; the status bar computes these counts dynamically. A failed object is omitted, and invalid path samples create gaps. Staleness is a flag, not a quantified uncertainty bound.

JPL Horizons supplies geometric Earth-centered ICRF position/velocity vectors for Moon (301), Sun (10), LRO (-85) and TESS (-95), with **UTC explicitly requested** and no light-time or aberration correction. The bundled coverage is **2026-11-05 through 2026-12-07**. Moon/Sun samples are hourly; LRO samples every two minutes and TESS every fifteen minutes. The source identifies DE441 for the planetary/lunar ephemerides and `558day_20261007_01` for the current LRO prediction. Full source headers, query URLs, fetch times, units and coverage accompany the data.

TESS uses the same geometric vector pipeline as LRO. Its approximately 13.7-day, 2:1 lunar-resonant orbit is described by the [NASA TESS Science Support Center](https://heasarc.gsfc.nasa.gov/docs/tess/what-is-tess.html). Its default preset requests fourteen days on either side; near a cache boundary only the covered portion is drawn.

ARTEMIS P1/P2 use SSCWeb's explicit `artemisp1pred` and `artemisp2pred` **six-year prediction** series, sampled every two minutes in Earth-centered `GEI_J_2000` axes over the same cache window. These are not the human-spaceflight Artemis missions. As checked on 2026-11-08, the reconstructed P1/P2 series ended October 12/15; the prediction series extended to September 2032. Long coverage is not an accuracy guarantee. [SSCWeb provenance](https://sscweb.gsfc.nasa.gov/sscweb_data_provenance.html) identifies Berkeley prediction files; the response does not provide their navigation solution epoch. Retrieval time is not presented as that epoch.

SSCWeb supplies positions only. A local cubic interpolator estimates the displayed velocity; exported mission states explicitly identify it as an estimated derivative. Missing intervals remain gaps, and no trajectory is extrapolated beyond its actual samples. [SSCWeb defines GEI_J_2000](https://sscweb.gsfc.nasa.gov/users_guide/Appendix_C.html) as mean equator/equinox J2000. These axes are approximately aligned with Horizons ICRF. However, an independent Moon-source check differed by **about 18 km** during 2026-11-08 00:00–01:00 UTC. The cause is not established; source trajectories are preserved without an invented recentering correction. ARTEMIS is suitable here for illustrating orbit geometry, not precision lunar clearance or navigation analysis. Horizons remains the sole displayed Moon and gravity reference.

The MMS and Proba-3 presets use existing GP records, so they show overall orbits rather than precision formation geometry. [MMS](https://mmsvis.gsfc.nasa.gov/) and [Proba-3](https://www.esa.int/Enabling_Support/Operations/Proba-3_operations) would need mission-quality ephemerides for close formation analysis.

**Launches** (`launches.json`) come from four public, no-account sources, verified on 2026-11-17:

- [Launch Library 2](https://ll.thespacedevs.com/docs/) 2.3.0 `launches/` with `net__gte`/`net__lte`, `mode=detailed` (one ~1.7 MB request, including timelines). The window runs from 30 days before ephemeris coverage to one day after it, so objects launched shortly before coverage are still grouped. Each launch keeps NET, NET precision, window, status, failure reason, international designator, provider, vehicle, mission orbit and pad coordinates.
- CelesTrak `GROUP=last-30-days` GP elements, added ahead of the active snapshot so fresher records win for the same NORAD ID.
- CelesTrak SATCAT `GROUP=last-30-days`, for object types (payload / rocket body / debris).
- CelesTrak [SupGP](https://celestrak.org/NORAD/elements/supplemental/) `FILE=starlink`: SpaceX-supplied Starlink elements. These are used **only** for launches that have no official GP records yet, so nothing is drawn twice. They often exist days before official elements: Starship Flight 15 (2026-256) had 26 SupGP objects and no official GP three days after launch. Their NORAD IDs can be temporary placeholders, e.g. 799501782.

Classified payloads (e.g. USSF-627, 2026-255) have launches but no public elements, and the card says so. `npm run data:refresh:launches` refreshes only this file, honoring the same two-hour minimum interval. `--responses DIR` replays raw responses saved in `DIR` (`launchLibrary.json`, `recentGP.json`, `satcat.json`, `supplemental.json`) and fetches the rest, with replay recorded in provenance. Historic replays of older launches would need Space-Track `gp_history` (free account, user agreement) and are not implemented.

CAPSTONE is not shown: its published Horizons trajectory currently ends on 2026-08-14, before this catalog snapshot. Do not extend its last state to imply a current orbit.

```sh
npm run data:refresh:catalog
```

The refresh command caches the GP response for at least two hours, following [CelesTrak's usage policy](https://celestrak.org/usage-policy.php). It makes no automatic retry after a failed HTTP response. It builds a 32-day Horizons window around the catalog retrieval day and reuses existing entries for the same window, fetching newly added targets. It also refreshes `missions.json` from the [SSCWeb REST API](https://sscweb.gsfc.nasa.gov/WebServices/REST/) for that window. SSCWeb predictions are reused while the cached window matches. Each file is replaced atomically after validation; if a later request fails, the command exits and reports the error, leaving its previous ephemeris cache intact. The browser never polls the upstream services. Refresh before a session, reload the dev viewer, or rebuild the production app. The `sha256` value is the hash of the original downloaded GP response bytes before JSON reserialization.

Playback stops at the edge of body-ephemeris coverage instead of extrapolating. A fixed GP snapshot can technically propagate much farther, but prediction accuracy degrades and maneuvers/decay are not known. There are no public uncertainty estimates attached to these markers.

## Performance and architecture

One worker initializes each SGP4 record once and returns packed, transferable state arrays for the whole catalog. The main thread draws the population in one GPU point-cloud draw call. Two successive position/velocity batches are joined with cubic Hermite interpolation **in the vertex shader**; the propagation interval is 10–120 simulated seconds depending on playback rate. The viewer prefetches one interval, bounds queued work and holds the clock if propagation falls behind. It does not integrate thousands of spacecraft through the numerical solver or precompute months of tracks.

Only pinned objects get detailed sampled paths. Each catalog path has at most 4,097 samples, and there are at most eight. Paths are resampled as their window slides. Mission paths have at most 8,193 samples each. JPL trajectories use cached cubic Hermite interpolation; SSCWeb uses local position interpolation. Catalog sampling includes an eccentricity-dependent resolution limit, and shorter bounded windows refresh according to their own duration rather than the full requested horizon. The one hypothetical spacecraft uses adaptive Earth–Moon–Sun point-mass integration, sampled separately for display.

In development, warmed Node propagation took roughly 16–29 ms for one 16,896-object state batch. Browser startup batches were about 80–100 ms for two states per object; the software-WebGL browser check rendered around 25–40 fps. These are measurements on this machine, not device-independent guarantees. The status bar shows measured browser batch time and frame rate. WASM is not needed for this catalog size; Vite omits satellite.js's unused WASM/pthreads barrel export so it does not require shared-memory hosting headers.

The [provider documentation](../catalog/README.md) explains frame approximations, interpolation checks and force-model limits. This viewer establishes the real-data pipeline; surveillance coverage, sensor pointing/detection, navigation covariance, precise Earth orientation, lunar gravity harmonics and maneuver modeling remain future work.

Sources: [CelesTrak GP formats](https://celestrak.org/NORAD/documentation/gp-data-formats.php), [Horizons vectors and spacecraft trajectories](https://ssd.jpl.nasa.gov/horizons/manual.html), [Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html), [satellite.js](https://github.com/shashwatak/satellite-js).

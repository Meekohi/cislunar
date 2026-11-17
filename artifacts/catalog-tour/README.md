# Catalog observatory tour

A 40-second, 1200 × 800 animation at 20 fps. Simulation advances exactly 300 seconds per movie second, beginning at 2026-11-08 21:00 UTC. Counts refer to the cached CelesTrak active catalog fetched on November 8, 2026, rather than a current census. All catalog populations remain visible throughout.

- **LEO:** 16,081 catalog objects; ISS, Hubble and Sentinel-2A highlighted.
- **MEO:** 179 objects; GPS NAVSTAR 43, Galileo GSAT0101 and GLONASS Cosmos 2564 highlighted.
- **GEO:** 589 objects; GOES-18, GOES-19 and Himawari-9 highlighted. This catalog group includes near-geosynchronous objects, not exclusively ideal geostationary orbits.
- **Lunar scale:** TESS's predicted orbit and the Moon, with the Earth satellite populations retained for scale.

The camera eases outward at 8–12, 18–22 and 28–33 seconds. The view stays inertial throughout. Highlighted orbit colors identify missions; the dimmer portions are future predictions. Bodies remain to scale; satellite markers are enlarged. Source coverage limits the TESS path's historical segment.

`capture.mjs` drives the actual Catalog Observatory renderer, worker-based SGP4 propagation and cached JPL Horizons ephemerides. A Playwright route injects a capture-only manual clock and camera controls; application source is unchanged. PNG capture speed does not change the encoded simulation rate. `capture-info.json` records timing, sources, selections and browser errors.

To reproduce, start the catalog development server, then run from the repository root:

```sh
node artifacts/catalog-tour/capture.mjs --preview
node artifacts/catalog-tour/capture.mjs
python artifacts/catalog-tour/encode.py
```

`CATALOG_URL` can point at another local server (default `http://127.0.0.1:5175/`). Chromium must be installed with its platform libraries. Encoding needs Pillow and ffmpeg, or the `imageio-ffmpeg` Python package. Frames are written under `/tmp/cislunar-catalog-tour-frames`; final GIF, MP4 and validation metadata are written here. Only recording-specific styles, narration and trajectory colors are added.

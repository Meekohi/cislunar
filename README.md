# Cislunar simulation tools

The shared dynamics core lives in [packages/dynamics](packages/dynamics/README.md). It is a standalone JavaScript ES module package with no visualization or runtime dependencies. The separate [debug workbench](packages/debug-viz/README.md) consumes its sampled trajectories, runs propagation in a worker, and renders with Three.js.

```sh
npm install
npm test
npm run example
npm run dev
```

Requires Node 22.12+ (or a current supported Node release) for the repository commands. Open **http://127.0.0.1:5173** for the workbench. The core itself uses browser-compatible JavaScript and can run in application-owned workers.

Implemented: spatial CR3BP, Earth–Moon/Sun–Earth L1–L5, adaptive propagation and dense sampling, section/impact events, unit/frame transforms, JPL orbit-seed import, and prescribed-ephemeris point-mass gravity including origin-acceleration corrections.

The workbench includes Earth–Moon and Sun–Earth halo presets, a published Earth–Moon (3,3) cycler, Earth LEO/MEO/GEO/polar and lunar satellite examples, L1–L5 markers, rotating/inertial views, editable initial states, continuous playback with full history and age coloring, scrubbing, Jacobi drift, impact diagnostics, and JSON export. It exposes the idealized CR3BP model. The third viewer below adds dated ephemerides and real satellite elements; precision perturbations, orbit correction/design, and tracking analysis remain separate next steps.

`npm run build` produces the static app in `packages/debug-viz/dist/`; `npm run preview` serves that build. `npm run test:browser` builds and tests the app in Chromium (first install the browser with `npx playwright install chromium --only-shell`; Linux may also require `npx playwright install-deps chromium`).

Research and citations: [docs/](docs/README.md) · [source collection](research/README.md).

The **Lunar gravity atlas** opens from the Live Orbit Lab or Catalog Observatory navigation. Run `npm run dev:live` and open **http://127.0.0.1:5174/gravity.html**. Rotate the globe to inspect GRAIL mascon and free-air gravity values at the same location. Open **3D isosurfaces** to compare equal-acceleration shells at nominal altitudes of 30, 150 and 500 km. The live viewer build and website export include the surface and shell grids. [Data and reproduction notes](packages/live-viz/README.md#lunar-gravity-atlas)

To build static copies for meekohi.com, run `npm run export:website -- --site /path/to/prepared-site` from this checkout. This replaces only the generated `apps/cislunar/live/` and `apps/cislunar/catalog/` folders in a prepared website directory containing `index.html`. Both viewers link directly to Home and each other; no app directory or project landing page is required. The live homepage and its project thumbnail are maintained separately. Development links switch between ports 5174/5175; set `VITE_SITE_HOME` when starting the dev servers to override the Home link. Exporting does not publish the website. `scripts/update-ftps.py` (backup, then verified publish of a reviewed `plan.json`) uploads over FTPS using `FTPS_HOST`, `FTPS_USER` and `FTPS_PASSWORD` (or `FTPS_PASSWORD_B64`) from a git-ignored `.env`; see `.env.example`. Deployment records and server backups are kept locally in `artifacts/deployments/` (git-ignored).

The second viewer, [Live orbit lab](packages/live-viz/README.md), runs with **`npm run dev:live`** at **http://127.0.0.1:5174**. It offers twelve Earth–Moon presets as simultaneous checkboxes, one shared CR3BP model and physical clock, and a continuously sliding forecast (default 1 shared TU, adjustable). Each orbit uses a persistent worker integrator; the forecast fades grey and fills green during playback, with history retained from zero. Its adapted catalog comes from [@cislunar/scenarios](packages/scenarios/README.md); the original workbench retains source normalizations. The live viewer has one Moon and one L1–L5 set, with halo/cycler seeds corrected for the shared mass ratio. `npm run build:live` and `npm run test:browser:live` build and exercise this viewer separately.

The third viewer, [Catalog observatory](packages/catalog-viz/README.md), runs with **`npm run dev:catalog`** at **http://127.0.0.1:5175**. It displays a cached catalog of 16,896 real satellites with worker-based SGP4 propagation, GPU-interpolated markers, population filters, search, pinned paths, UTC playback and arcball navigation. Moon, Sun and LRO use dated JPL Horizons vectors; a separate control adds a numerical test spacecraft. [@cislunar/catalog](packages/catalog/README.md) keeps those state providers independent of rendering. Use `npm run data:refresh:catalog` to update the cached sources, `npm run build:catalog` to build, and `npm run test:browser:catalog` for browser checks.

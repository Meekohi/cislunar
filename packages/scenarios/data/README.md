# Bundled seed provenance

These files are single-row subsets of archived NASA/JPL responses, retrieved 2026-11-08. Each preserves the API signature, field order, system normalization, family/branch, and full-precision row, with a `provenance` object containing the original query, repository source file, SHA-256, and row index. `count` describes the subset. See the [JPL API specification](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html).

| File | Original archive | Purpose |
| --- | --- | --- |
| `earth-moon-halo.json` | [Core fixture](../../dynamics/test/fixtures/jpl-earth-moon-halo.json), row 0 | Noncolliding northern L1 halo, Jacobi filter 3.17–3.171 |
| `sun-earth-halo.json` | [Research archive](../../../research/data/jpl-sun-earth-l1-halo.json), row 0 | Northern L1 halo, period filter 3–3.01 TU |
| `lunar-impact.json` | [Research archive](../../../research/data/jpl-earth-moon-l1-halo.json), row 0 | Period 3–3.01 TU seed that intersects the Moon; deliberately tests surface termination |

The L4 example is constructed directly from the core's Earth–Moon profile and L4 location with velocity `[0.008, 0, 0.004]` DU/TU; it is not a catalog orbit. Governing conventions are documented in the [NASA modeling reference](https://ntrs.nasa.gov/citations/20220014814).

`earth-moon-cycler-33.json` is a separate paper-derived seed, not a JPL response. It transcribes the Earth–Moon (3,3) row from [Ross and Roberts-Tsoukkas (2026), Table I](https://arxiv.org/pdf/2606.29189v1#page=4), checked against the rendered PDF. It records the raw published values, normalization sources, source hashes, velocity reconstruction, and model limitations. See the [reproduction note](../../../docs/08-cycler-preset.md).

`earth-moon-common-seeds.json` is a derived local record for the live viewer's shared Earth–Moon model. It contains corrected halo and (3,3) cycler seeds, original source states/normalizations, and full-period numerical closure diagnostics. Regenerate it with `node packages/scenarios/scripts/generate-earth-moon-seeds.js`. It is a new adaptation, not a transcription of a published orbit. The original JSON source records above are unchanged. See [the live viewer documentation](../../live-viz/README.md).

# Research source collection

Collected **2026-11-08** for the cislunar JavaScript simulation project. Read the [concept notes](../docs/README.md) and [annotated bibliography](../docs/07-annotated-bibliography.md) for interpretation.

- `papers/`: 11 PDF papers/reports/books. They are not redistributed in the public repository (git-ignored); each entry in `sources.json` gives its original URL, so they can be downloaded into `papers/` locally. Archived HTML copies in `reference/` are likewise local-only.
- `reference/`: 5 official HTML reference snapshots, a cycler-paper HTML snapshot, Richardson metadata, and video metadata.
- `data/`: 2 raw, filtered JPL periodic-orbit API responses.
- [sources.json](sources.json): 21 records with source URLs, retrieval date, local paths, file sizes, SHA-256 hashes, authors, and access status. Paths are relative to this folder.
- [verification.json](verification.json): source-integrity, local-link, equilibrium, and initial-state Jacobi checks. These cover the original 19-source collection. Subsequent cycler validation is documented in [the reproduction note](../docs/08-cycler-preset.md). These are static checks, not trajectory or tracking validation.

This is a selected primary-source collection. Conference studies, preprints, technical reports, and reference documentation have different validation scopes; the bibliography makes those distinctions. Downloaded copies retain their original notices. Public accessibility is not a blanket open-source license; this collection does not relicense third-party works.

## Papers

| Source ID | Local document |
| --- | --- |
| `folta2022` | [NASA cislunar modeling reference](papers/folta-2022-cislunar-modeling-reference.pdf) |
| `koon2022` | [Three-body dynamics and mission design](papers/koon-2022-three-body-mission-design.pdf) |
| `park2021` | [DE440/DE441 ephemerides](papers/park-2021-de440-de441.pdf) |
| `ross2026` | [Ballistic cycler initial conditions, Table I](papers/ross-2026-stable-ballistic-cyclers.pdf) |
| `ross2025` | [Stable prograde Earth–Moon cyclers](papers/ross-2025-prograde-earth-moon-cyclers.pdf) |
| `cycler2015` | [Genova/Aldrin free-return cycler](papers/2015-three-petal-cycler.pdf) |
| `wittal2022` | [Cycler mission design for lunar logistics](papers/wittal-2022-lunar-logistics-cycler.pdf) |
| `apollo1969` | [Apollo 11 mission report](papers/nasa-1969-apollo-11-mission-report.pdf) |
| `clareson2024` | [Estimation-based constellation design](papers/clareson-2024-estimation-constellation.pdf) |
| `wilmer2022` | [NRHO surveillance](papers/wilmer-2022-nrho-surveillance.pdf) |
| `sechrest2024` | [Ground optical surveillance demonstrations](papers/sechrest-2024-ground-optical-demonstrations.pdf) |

## Reference and data snapshots

| Source ID | Local artifact |
| --- | --- |
| `ross2026-html` | [Cycler-paper HTML snapshot](reference/ross-2026-stable-ballistic-cyclers.html) |
| `jpl-periodic` | [Periodic-orbit API specification](reference/jpl-periodic-orbits-api.html) |
| `jpl-horizons` | [Horizons manual](reference/jpl-horizons-manual.html) |
| `jpl-constants` | [Astrodynamic parameters](reference/jpl-astrodynamic-parameters.html) |
| `naif-time` | [SPICE time conventions](reference/naif-time.html) |
| `naif-frames` | [SPICE frame conventions](reference/naif-frames.html) |
| `richardson1980` | [NTRS metadata; full text unavailable there](reference/richardson-1980-ntrs-metadata.json) |
| `video2026` | [YouTube oEmbed metadata](reference/video-oembed.json) |
| `jpl-earth-moon-sample` | [66 Earth–Moon northern L1 halo seeds](data/jpl-earth-moon-l1-halo.json) |
| `jpl-sun-earth-sample` | [27 Sun–Earth northern L1 halo seeds](data/jpl-sun-earth-l1-halo.json) |

Both API queries filter period to 3–3.01 **catalog time units**, not days. They contain initial conditions, not sampled paths. Preserve each response's `system`, `fields`, and `signature`; do not substitute the 384400-km Earth–Moon mean-distance convention into the catalog's normalization. The manifest records the exact queries.

Subsequent propagation found Moon intersections in Earth–Moon seeds from this period range. Do not assume physical feasibility from catalog inclusion. A noncolliding example and independent trajectory references are recorded separately under the [dynamics test fixtures](../packages/dynamics/test/fixtures/README.md).

HTML files are reference snapshots, not complete offline mirrors; linked assets may require network access. No full video transcript, SPICE kernels, or executable research software is bundled. Numerical tables in scanned documents must be checked visually before use.

## Provenance and access limits

Richardson (1980) is **metadata-only**; accessible halo-series treatment is archived in Koon et al. The video captions were read for the short timestamped summary, but are not included verbatim. The DE440 article was recovered from its current JPL document URL after an older URL returned 404; the manifest preserves that attempted URL.

To verify a local source, compute SHA-256 over its bytes and compare with its manifest entry. To refresh a source, retrieve its recorded URL, inspect the returned file type and version, and update the hash/retrieval date explicitly. Do not silently replace snapshots that support a simulation result.

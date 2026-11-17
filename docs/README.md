# Cislunar simulation research

Research collected **2026-11-08**. This is a foundation for a JavaScript simulation and visualization tool, with a later path to quantitative spacecraft-tracking studies.

Start with the concept notes below, then the [annotated bibliography](07-annotated-bibliography.md). Original documents, reference snapshots, and source provenance are in [research/](../research/README.md).

| Note | Purpose |
| --- | --- |
| [1. Scope and video](01-scope-and-video.md) | Relate the motivating video to testable simulation questions |
| [2. Dynamics, frames, and time](02-dynamics-frames-and-time.md) | Define gravity models, units, and transformations |
| [3. Lagrange points and analytic approximations](03-lagrange-points.md) | Compute Earth–Moon and Sun–Earth L1–L5; distinguish exact and approximate results |
| [4. Orbit families, transfers, and cyclers](04-orbits-transfers-and-cyclers.md) | Explain halo orbits, manifolds, free returns, and recurring transport |
| [5. Surveillance and Apollo CLOC](05-surveillance-and-apollo-cloc.md) | Specify the experiment needed to estimate a satellite count |
| [6. Implementation and validation](06-implementation-and-validation.md) | Translate research into a staged JavaScript implementation |
| [8. Cycler preset reproduction](08-cycler-preset.md) | Published (3,3) seed, normalization, independent checks, and limitations |
| [9. Earth and lunar satellite presets](09-earth-and-lunar-satellite-presets.md) | LEO/MEO/GEO analogues, circular seed construction, central-body views, and limitations |
| [7. Annotated bibliography](07-annotated-bibliography.md) | Summarize each source, its relevance, and limitations |

The proposed architecture has two modes: fast conceptual exploration using idealized dynamics and precomputed orbits, and epoch-specific analysis using ephemerides and numerical propagation. A displayed trajectory should always identify its model and reference frame. NASA's [modeling reference](https://ntrs.nasa.gov/citations/20220014814) is the principal implementation reference.

The first [standalone dynamics core](../packages/dynamics/README.md) is now implemented with tests. It includes CR3BP, L1–L5, adaptive propagation, frame/unit conversions, events, and a prescribed-ephemeris point-mass model. A separate [debug visualization](../packages/debug-viz/README.md) now provides interactive CR3BP trajectories and numerical diagnostics. Constellation optimization is not implemented. These notes do not establish a required satellite count; that result depends on the target population, tracking-error requirement, sensor design, launch epochs, and observation schedule.

The [Live orbit lab](../packages/live-viz/README.md) adds simultaneous orbit selection and continuous propagation with a sliding forecast. It now uses one Earth–Moon CR3BP model for all twelve presets, with corrected halo/cycler seeds, one Moon and one L1–L5 set. Original research normalizations remain in the first debug tool. The project prioritizes Earth–Moon dynamics; later physical realism will require a dated lunar ephemeris and solar perturbations, rather than adding Sun–Earth orbit families.

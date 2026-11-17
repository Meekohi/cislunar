# Annotated bibliography

Source IDs match [research/sources.json](../research/sources.json). Dates distinguish publication from retrieval. PDFs were downloaded and relevant sections reviewed; this is a focused foundation, not an exhaustive literature survey. Local copies and SHA-256 hashes are indexed in [research/README.md](../research/README.md).

## Dynamics and analytic methods

**`folta2022` — Folta, Bosanac, Elliott, Mann, Mesarch, and Rosales.** *Astrodynamics Convention and Modeling Reference for Lunar, Cislunar, and Libration Point Orbits.* NASA/TP–20220014814, version 1.1, December 2022. [NASA record](https://ntrs.nasa.gov/citations/20220014814) · [local PDF](../research/papers/folta-2022-cislunar-modeling-reference.pdf).

The main implementation reference: coordinate/time conventions, transformations, integration, CR3BP, and higher-fidelity forces. Read §§2–4 for frames/time, §5 for numerics, §6 for restricted dynamics, and §§7–8 for forces and applications. Its conventions provide a basis for independent model comparisons; individual example missions do not define project defaults.

**`koon2022` — Koon, Lo, Marsden, and Ross.** *Dynamical Systems, the Three-Body Problem and Space Mission Design.* Marsden Books, 2022 version; ISBN 978-0-615-24095-4. [Author-hosted source](https://ross.aoe.vt.edu/books/index.html) · [local PDF](../research/papers/koon-2022-three-body-mission-design.pdf).

Mathematical foundation for invariant structures and low-energy transfers. Useful sections: §2.5 for equilibria; chapters 3–4 for manifold connections; chapter 5 for four-body approximations; §§6.4–6.9 for halo construction. Normalizations and potential/Jacobi conventions must be checked before transferring formulas between sources.

**`richardson1980` — D. L. Richardson.** “Analytic construction of periodic orbits about the collinear points.” *Celestial Mechanics* 22, 241–253 (1980). [DOI: 10.1007/BF01229511](https://doi.org/10.1007/BF01229511) · [NASA record](https://ntrs.nasa.gov/citations/19810026235) · [local metadata](../research/reference/richardson-1980-ntrs-metadata.json).

Foundational third-order approximation for halo-type motion, useful for fast illustrations and correction seeds. **Metadata/abstract reviewed only:** NASA has no full-text download for this record. The accessible Koon §6.6 treatment supplies equations for follow-up. Do not describe the original paper as locally archived or the truncated solution as exact.

**`park2021` — Park, Folkner, Williams, and Boggs.** “The JPL Planetary and Lunar Ephemerides DE440 and DE441.” *The Astronomical Journal* 161:105 (2021). [DOI: 10.3847/1538-3881/abd414](https://doi.org/10.3847/1538-3881/abd414) · [local PDF](../research/papers/park-2021-de440-de441.pdf).

Explains the observational fits, dynamical modeling, coordinates, and coverage of DE440/DE441. DE440 is the recommended member of that pair for modern-epoch analysis; DE441 extends much further in time. This supports using a measured ephemeris instead of hand-authored circular Sun/Earth/Moon paths for the analysis mode. It does not supply spacecraft states or a ready browser implementation. CC BY 4.0; retain article attribution.

## Cyclers and transport

**`ross2026` — Shane D. Ross and Michael Roberts-Tsoukkas.** *Stable Families of Ballistic Prograde Cyclers in the Restricted Three-Body Problem.* arXiv:2606.29189v1 (2026). [Source](https://arxiv.org/pdf/2606.29189v1) · [local PDF](../research/papers/ross-2026-stable-ballistic-cyclers.pdf).

Table I supplies explicit starting positions, Jacobi constants, periods, and planar/vertical stability indices. The viewer now uses its Earth–Moon (3,3) row; see the [reproduction note](08-cycler-preset.md). This follow-up extends the 2025 paper's stability analysis but still uses idealized CR3BP dynamics.

**`ross2025` — Shane D. Ross and Michael Roberts-Tsoukkas.** “Stable, Low-Energy Prograde Earth-Moon Cycler Orbits.” AAS 25-621 (2025). [Author-hosted paper](https://www.ross.aoe.vt.edu/papers/ross-roberts-tsoukkas-2025-AAS-25-621.pdf) · [local PDF](../research/papers/ross-2025-prograde-earth-moon-cyclers.pdf).

Most directly relevant cycler-family construction in this collection. Read pp. 2–3 for assumptions, pp. 8–10 for correction/continuation, and pp. 11–15 for family/stability results and limitations. A useful reproduction target before adding solar perturbations. Its planar stability result alone does not certify operational lifetime or three-dimensional stability.

**`cycler2015` — Anthony L. Genova and Buzz Aldrin.** “A Free-Return Earth-Moon Cycler Orbit for an Interplanetary Cruise Ship” (2015 manuscript). [NASA record, labeled “3-Petal Earth-Moon Cycler”](https://ntrs.nasa.gov/citations/20150018049) · [local PDF](../research/papers/2015-three-petal-cycler.pdf).

Provides a recurring circumlunar transport example with explicit solar influence and phasing maneuvers. Useful for distinguishing a maintained cycler from an ideal autonomous periodic orbit and for separating encounter cadence from lunar arrival cadence. The PDF title differs from the catalog label; the manifest records both rather than treating them as different papers.

**`wittal2022` — Matthew M. Wittal, Stéphane Miaule, and Benjamin W. Asher.** “Earth-Moon Cycler Mission Design for Lunar Logistics.” IAC-22-C1.6.6 (2022). [NASA record](https://ntrs.nasa.gov/citations/20220013595) · [local PDF](../research/papers/wittal-2022-lunar-logistics-cycler.pdf).

Connects cycler selection to cargo handling and lunar logistics, including high-inclination configurations. Its transfer comparisons and Δv table help define simulator outputs beyond orbit shape. Vehicle and program assumptions reflect the study date; they are not current procurement facts or universal cost estimates.

**`apollo1969` — NASA Manned Spacecraft Center, Mission Evaluation Team.** *Apollo 11 Mission Report*, MSC-00171, November 1969. [NASA record](https://ntrs.nasa.gov/citations/19700008096) · [local PDF](../research/papers/nasa-1969-apollo-11-mission-report.pdf).

Historical source for mission phases, event times, and maneuver evaluation, especially §§4 and 7. Useful for grounding an Apollo-like route and eventually checking a historical reconstruction. Scanned text/OCR may be imperfect; verify numerical inputs against the page image. The report is not a machine-readable continuous ephemeris.

## Surveillance and estimation

**`clareson2024` — Thomas H. Clareson, Matthew C. Fox, Dominic K. Amato, and Hang Woon Lee.** “Embedded State Estimation for Optimization of Cislunar Space Domain Awareness Constellation Design.” Archived [arXiv v1, 2024](https://arxiv.org/abs/2410.06425v1); journal version: *Journal of Spacecraft and Rockets* 62(3), 898–914 (2025), [DOI: 10.2514/1.A36102](https://doi.org/10.2514/1.A36102). [Local preprint](../research/papers/clareson-2024-estimation-constellation.pdf).

Primary method reference for optimizing observer placement using estimation performance. Read §II for the EKF and observation model, §III for experiments, and the conclusion for omitted effects. The study varies sensor fidelity and tasking. Its simplified range/exclusion model and orbital target sample must be extended before making Apollo-route performance claims; simultaneous multi-target capacity also needs explicit treatment.

**`wilmer2022` — Adam P. Wilmer and Robert A. Bettinger.** “Near-Rectilinear Halo Orbit Surveillance using Cislunar Periodic Orbits.” AMOS (2022). [Institutional record](https://scholar.afit.edu/facpub/2483/) · [local PDF](../research/papers/wilmer-2022-nrho-surveillance.pdf).

Compares touring periodic orbits and L1/L2 halo observers, incorporating magnitude and exclusion geometry. Useful for early sensor-geometry screening and showing that wide spatial reach does not automatically improve coverage of a particular target. Read the scenario assumptions before reusing visibility results; this is not a general orbit-determination accuracy guarantee.

Copyright © 2022 Advanced Maui Optical and Space Surveillance Technologies Conference (AMOS) – [www.amostech.com](https://amostech.com/TechnicalPapers/2022/Poster/Wilmer.pdf).

**`sechrest2024` — Sechrest, Vance, Ward, Priedhorsky, Hill, Vestrand, and Wozniak.** “Ground-based Cislunar Space Surveillance Demonstrations at Los Alamos National Laboratory.” AAS/AIAA Astrodynamics Specialist Conference 2023; LA-UR-23-28731; [arXiv v1, 2024](https://arxiv.org/abs/2412.03339v1). [Local PDF](../research/papers/sechrest-2024-ground-optical-demonstrations.pdf).

Measured observations using 36-cm telescopes supply reality checks for photometric simulation. The paper reports CAPSTONE at approximately g=19.57 and Orion at g=15.53 under different favorable observing geometries. Target shape, phase, range, and background matter; these values cannot be converted into a general telescope detection range or all-month surveillance guarantee.

## Data and operational references

**`jpl-periodic` — NASA/JPL, [Three-Body Periodic Orbits API](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html).** [Local specification](../research/reference/jpl-periodic-orbits-api.html). Supplies orbit seeds and model metadata; check API version, units, column names, and family/branch. Archived filtered responses are indexed as `jpl-earth-moon-sample` and `jpl-sun-earth-sample`. No cycler-family coverage is assumed.

**`jpl-horizons` — NASA/JPL, [Horizons System Manual](https://ssd.jpl.nasa.gov/horizons/manual.html).** [Local snapshot](../research/reference/jpl-horizons-manual.html). Reference for geometric state vectors, centers, epochs, frames, and output settings. Cache inputs and output metadata for reproducibility; no planetary ephemeris kernels are bundled here.

**`jpl-constants` — NASA/JPL, [Astrodynamic Parameters](https://ssd.jpl.nasa.gov/astro_par.html).** [Local snapshot](../research/reference/jpl-astrodynamic-parameters.html). Source for the dimensional DE440 GM values and unit conversions. Keep this profile separate from a periodic-orbit catalog's own normalization.

**`naif-time` and `naif-frames` — NASA/JPL NAIF, [Time](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/time.html) and [Frames](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/frames.html) required reading.** [Local time reference](../research/reference/naif-time.html) · [local frames reference](../research/reference/naif-frames.html). Authoritative conventions for time conversion and state transformations; essential integration references rather than JavaScript libraries.

**`video2026` — American Foreign Policy Council channel, [The Strategic Importance of Cislunar Space](https://www.youtube.com/watch?v=kdpOdSMzXTA).** [Metadata](../research/reference/video-oembed.json) · [timestamped summary](01-scope-and-video.md). Motivation and terminology only; captions reviewed, full transcript not redistributed, publication date not independently verified.

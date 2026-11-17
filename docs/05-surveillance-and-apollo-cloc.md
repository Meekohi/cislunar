# Surveillance and the Apollo CLOC experiment

There is no defensible satellite count until “accurately track” has a numerical definition. **Visibility**, **detection**, **reacquisition**, and **state-estimation accuracy** are separate outputs. A spacecraft may remain in view while its range remains weakly constrained by angles-only observations.

The closest methodological source is [Clareson et al.](https://arxiv.org/abs/2410.06425): constellation selection incorporates an extended Kalman filter and is evaluated on targets outside the optimization set. Its archived version uses CR3BP dynamics and a simplified measurement model; its conclusion leaves visual-magnitude constraints and higher-fidelity dynamics to future work. It is a starting method, not an Apollo-CLOC count.

## Required scenario inputs

| Category | Specification required |
| --- | --- |
| Route ensemble | Departure dates, parking orbit, injection state, lunar arrival, return leg, dispersions, maneuvers |
| Target | Dimensions, attitude/reflectance assumptions, maneuver behavior, cooperative or passive tracking |
| Sensor | Aperture, band, throughput, noise, field of view, exposure, angular error, slew and cadence limits |
| Background | Solar/lunar/Earth exclusion, occultation, target eclipse, scattered light; weather for ground sensors |
| Estimator | Initial uncertainty, observer-state uncertainty, process noise, initialization and association method |
| Service requirement | Position/velocity error thresholds, confidence, acquisition delay, maximum gaps, prediction horizon |
| Architecture | Candidate orbits and phases, ground support, mission duration, failures, stationkeeping budget |

Use an Apollo-like translunar/return ensemble first, with a separately labeled historical Apollo 11 case derived from [the mission report, §§4 and 7](https://ntrs.nasa.gov/citations/19700008096). A reconstructed historical state needs a documented coordinate/time convention and maneuver history. Do not assume every flown Apollo trajectory was an unmodified free return.

## Measurement and accuracy model

For observer position \(\mathbf r_o\), target position \(\mathbf r_t\), and relative vector \(\mathbf d=\mathbf r_t-\mathbf r_o\), an illustrative inertial angles-only measurement is

\[
\alpha=\operatorname{atan2}(d_y,d_x),\qquad
\delta=\operatorname{atan2}(d_z,\sqrt{d_x^2+d_y^2}),\qquad
\mathbf y=h(\mathbf X)+\boldsymbol\epsilon.
\]

Transform to the actual sensor frame and handle angular wrap/poles. An epoch-consistent observation model eventually needs light time, pointing bias, and observer error. The scaling \(\sigma_\perp\approx\rho\sigma_\theta\) illustrates the range penalty: **1 arcsecond at 384400 km is about 1.86 km transverse uncertainty**, not total three-dimensional orbit error. This number is a unit conversion, not an assumed sensor capability.

A local covariance model propagates \(P^-_{k+1}=\Phi P^+_k\Phi^T+Q\). Measurements contribute through their Jacobians \(H\) and covariance \(R\). Temporal dynamics and multiple viewing directions can constrain range; a fixed number of instantaneous lines of sight does not guarantee six-state observability. See [Clareson et al., §II](https://arxiv.org/abs/2410.06425).

Evaluate line-of-sight obstruction against finite bodies, FOV and exclusion gates, then detection probability/SNR and scheduling. Account for range, illumination phase, target attitude, background, and trailing rather than using distance alone. [Sechrest et al.](https://arxiv.org/abs/2412.03339) supply measured optical observations of CAPSTONE and Orion under favorable conditions; these are calibration cases, not continuous-coverage demonstrations.

## Proposed constellation-sizing workflow

1. Specify thresholds, then generate route and uncertainty ensembles over multiple lunar/solar phases.
2. Enumerate candidate observer families and phases; include ground support as an explicit option.
3. Screen with visibility/detectability and maximum-gap metrics.
4. Simulate noisy observations, scheduling, and estimation for promising architectures.
5. Search increasing satellite count, retaining feasible configurations and cost/performance tradeoffs.
6. Validate on held-out dates and targets, with force-model mismatch, maneuvers, and observer failures.

Report time-dependent error, 95th-percentile errors, acquisition success, worst gaps, covariance consistency, and Monte Carlo pass rates. Define whether compliance must hold at every epoch or for a specified service fraction. A successful search establishes the **smallest count found under stated assumptions**, not a global mathematical minimum.

[Wilmer and Bettinger (2022)](https://scholar.afit.edu/facpub/2483/) compare 12-observer architectures tracking two NRHO targets over 30 days; their reported 99.28% average visibility for one configuration is useful evidence about geometry. It does not establish that 12 satellites suffice for accurate tracking of all Earth–Moon transfers.

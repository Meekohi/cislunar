# Orbit families, transfers, and cyclers

| Concept | Meaning | Practical representation |
| --- | --- | --- |
| Lyapunov orbit | Planar periodic motion near a collinear equilibrium | Analytic seed, numerical correction |
| Halo orbit | Three-dimensional periodic orbit family near a collinear point | Richardson seed or catalog state, then propagation |
| Lissajous / quasi-periodic orbit | Motion with generally incommensurate oscillations | Numerical trajectory or validated series |
| NRHO | Near-rectilinear portion of a halo family | Corrected catalog/mission state; resolve close approach |
| DRO | Distant retrograde motion around the secondary in the rotating frame | Catalog state or numerical family |
| Invariant manifold | States approaching/departing an unstable invariant orbit | Variational equations and numerical propagation |
| Free return | Lunar encounter followed by Earth return without a nominal return-injection burn | Targeted transfer, not necessarily a repeatable orbit |
| Cycler | Repeated encounters with Earth and Moon | Numerically designed recurring trajectory |

References for the family definitions and construction: [Folta et al., §6](https://ntrs.nasa.gov/citations/20220014814), [Koon et al., chapters 3–6](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf), and the [JPL catalog](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html).

## What can be evaluated quickly?

Exact L4/L5 coordinates, scalar roots for L1–L3, linearized oscillations, and truncated halo series are fast. General cycler motion still requires integration. For interactive playback, cache numerically computed trajectories and interpolate them with a measured error bound. A visual curve alone is not an orbit solution.

Periodic orbits satisfy \(\mathbf X(T)-\mathbf X(0)=0\). Differential correction updates an initial guess to reduce this residual, using the state transition matrix \(\dot\Phi=A(t)\Phi\), \(\Phi(0)=I\). Continuation follows neighboring solutions. The monodromy matrix \(\Phi(T)\) gives local stability information. These are numerical tools, including when an analytic seed is available. [Koon et al., chapter 6](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf).

## Cycler evidence to implement first

[Ross and Roberts-Tsoukkas (2025)](https://www.ross.aoe.vt.edu/papers/ross-roberts-tsoukkas-2025-AAS-25-621.pdf) construct prograde ballistic cycler families in the **planar CR3BP**, using manifold intersections, differential correction, and continuation. Their Table 4 gives representative (1,1), (2,1), and (3,1) periods of approximately **44.75, 84.53, and 64.31 days**. Stable intervals vary greatly in width. The conclusion identifies three-dimensional dynamics, lunar eccentricity, and solar gravity as further work. Thus “ballistic and stable” must retain its model qualification.

[Genova and Aldrin (2015)](https://ntrs.nasa.gov/citations/20150018049) provide a useful contrasting free-return cycler with solar gravity and phasing maneuvers. The manuscript reports an average **39 m/s per month** for its example, rather than universal zero-propellant operation. [Wittal et al. (2022)](https://ntrs.nasa.gov/citations/20220013595) examine cyclers as logistics infrastructure and discuss transfer costs. Keep these distinct from the new planar ballistic families.

The viewer now includes a published (3,3) seed from the authors’ 2026 follow-up. See the [reproduction and validation note](08-cycler-preset.md). This is a different family member from the representative (3,3) orbit in the 2025 table.

## Transfers and economic interpretation

Patched conics and Lambert boundary-value solutions can seed point-to-point transfers; they do not capture all low-energy multi-body routes. Manifolds provide structured transfer opportunities, but compatible position, velocity, and epoch are still required. Geometric intersections on a plot do not establish rendezvous. [Koon et al., chapters 4–5](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf).

Proposed comparison metrics: delivery cadence, time of flight, payload mass, total maneuver Δv, insertion/capture cost, navigation uncertainty, and stationkeeping over the mission lifetime. Count the taxi spacecraft's boarding and departure costs separately from the cycler's maintenance cost. A passive path is not proof of a profitable transport system.

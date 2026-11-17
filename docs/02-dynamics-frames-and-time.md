# Dynamics, frames, and time

## Choose the model to match the question

| Model | Useful for | Important limitation |
| --- | --- | --- |
| Two-body / patched conics | Transfer intuition and initial guesses | Does not describe libration-point dynamics |
| Circular restricted three-body problem (CR3BP) | L1–L5, orbit families, Jacobi surfaces | Circular primaries; no independent third massive body |
| Bicircular restricted four-body problem (BCR4BP) | Rapid solar-phase sensitivity studies | Prescribed circular primary motion is an approximation |
| Ephemeris-driven restricted multi-body model | Epoch-specific Sun/Earth/Moon propagation | Accuracy depends on forces, ephemerides, and numerical error |

“Restricted” means spacecraft mass does not affect the primaries. The requested Sun, Earth, Moon, and spacecraft constitute a restricted **four-body** model. Earth–Moon and Sun–Earth CR3BPs are separate approximations, not two force fields to add together. See [Folta et al., §§6–7](https://ntrs.nasa.gov/citations/20220014814) and [Koon et al., chapter 5](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf).

## Point-mass propagation

For inertial spacecraft position **r** and primary positions **rᵢ(t)**:

\[
\ddot{\mathbf r}=\sum_i GM_i\frac{\mathbf r_i-\mathbf r}{\lVert\mathbf r_i-\mathbf r\rVert^3}+\mathbf a_{\rm other}.
\]

For an Earth-centered, nonrotating formulation, let **r** be relative to Earth and **Rⱼ** the Moon/Sun positions relative to Earth:

\[
\ddot{\mathbf r}=-GM_E\frac{\mathbf r}{r^3}
+\sum_{j\in\{M,S\}}GM_j\left[
\frac{\mathbf R_j-\mathbf r}{\lVert\mathbf R_j-\mathbf r\rVert^3}
-\frac{\mathbf R_j}{R_j^3}\right]+\mathbf a_{\rm other}.
\]

The second term in brackets subtracts Earth's acceleration. Omitting it incorrectly treats the accelerating origin as inertial. These Newtonian expressions are the point-mass baseline; they do not reproduce every effect included in a precision ephemeris. [Folta et al., §7.1](https://ntrs.nasa.gov/citations/20220014814).

Near the Moon, assess nonspherical lunar gravity; near Earth, assess Earth harmonics. Add solar radiation pressure, eclipses, and finite/impulsive maneuvers according to the error budget. A point-mass model must terminate on body impact rather than passing through the singularity. [Folta et al., §§7.2–7.6](https://ntrs.nasa.gov/citations/20220014814).

## Units and constants

Use km, seconds, km/s, and km³/s² in dimensional propagation. These [JPL DE440 constants](https://ssd.jpl.nasa.gov/astro_par.html) form one consistent starting profile:

| Quantity | Value |
| --- | ---: |
| Earth GM | 398600.435507 km³/s² |
| Moon GM | 4902.800118 km³/s² |
| Sun GM | 132712440041.279419 km³/s² |
| Astronomical unit | 149597870.700 km |

CR3BP normalization uses distance \(L\), mass ratio \(\mu=GM_2/(GM_1+GM_2)\), time \(T=\sqrt{L^3/(GM_1+GM_2)}\), and velocity \(L/T\). Its primary orbital period is **2π time units**. Keep independently defined catalog profiles intact; see [the Lagrange-point note](03-lagrange-points.md).

## Coordinate and epoch contract

Store origin, axis convention, frame, time scale, epoch, units, and ephemeris version with every state. Use one inertial-axis convention, such as ICRF/J2000-compatible equatorial axes, for propagation. Earth–Moon rotating coordinates are excellent for explaining orbit families. Velocity conversion must include rotation:

\[
\mathbf r_I=\mathbf r_O+R\mathbf r_R,\qquad
\mathbf v_I=\mathbf v_O+R\mathbf v_R+\dot R\mathbf r_R.
\]

Here rotating coordinates are dimensional; normalize separately. A pulsating frame with changing length scale needs additional scale-derivative terms. [NAIF frames reference](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/frames.html).

Use TDB seconds from J2000 internally when consuming SPICE ephemerides; display UTC with a documented conversion. JavaScript `Date` is not a TDB clock. [NAIF time reference](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/time.html).

Request geometric vectors for dynamics, not apparent positions corrected for light time. Horizons distinguishes Earth center (399), Moon (301), Sun (10), and Earth–Moon barycenter (3). Record the output header and settings. Apparent observation modeling is a separate step. [Horizons manual](https://ssd.jpl.nasa.gov/horizons/manual.html).

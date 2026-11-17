# Lagrange points and analytic approximations

## Equations for both primary pairs

In dimensionless barycentric rotating coordinates, put the larger primary at \((-\mu,0,0)\) and the smaller at \((1-\mu,0,0)\). Define

\[
r_1^2=(x+\mu)^2+y^2+z^2,\quad r_2^2=(x-1+\mu)^2+y^2+z^2,
\]
\[
\Omega=\tfrac12(x^2+y^2)+\frac{1-\mu}{r_1}+\frac{\mu}{r_2}.
\]

Then

\[
\ddot x-2\dot y=\Omega_x,\quad
\ddot y+2\dot x=\Omega_y,\quad
\ddot z=\Omega_z.
\]

The conserved Jacobi quantity is \(C=2\Omega-(\dot x^2+\dot y^2+\dot z^2)\). Allowed positions satisfy \(2\Omega\ge C\); the boundary is a zero-velocity surface. This convention omits the additive constant used by some texts. [Ross and Roberts-Tsoukkas, equations 1–5](https://www.ross.aoe.vt.edu/papers/ross-roberts-tsoukkas-2025-AAS-25-621.pdf); spatial extension: [Folta et al., §6](https://ntrs.nasa.gov/citations/20220014814).

## Exact equilibria and fast approximations

The triangular points have exact CR3BP coordinates:

\[
L_{4,5}=\left(\tfrac12-\mu,\ \pm\tfrac{\sqrt3}{2},\ 0\right).
\]

For L1–L3, set \(y=z=0\) and solve

\[
f(x)=x-\frac{(1-\mu)(x+\mu)}{|x+\mu|^3}
-\frac{\mu(x-1+\mu)}{|x-1+\mu|^3}=0.
\]

Use a bracketed scalar solver in the intervals between the primaries (L1), beyond the smaller primary (L2), and beyond the larger primary (L3). Stay away from both singular endpoints. This is cheap enough for interactive use; a general elementary closed form is unnecessary. For small \(\mu\), define \(\rho=(\mu/3)^{1/3}\):

\[
x_{L1}\simeq1-\mu-\rho,\quad
x_{L2}\simeq1-\mu+\rho,\quad
x_{L3}\simeq-1-\frac{5\mu}{12}.
\]

These are leading approximations, useful as labels or seeds, not replacements for the root solve. [Koon et al., §§2.5–2.6](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf).

L1–L3 are linearly unstable equilibria. L4/L5 are linearly stable in the ideal CR3BP for \(0<\mu<(1-\sqrt{23/27})/2\approx0.0385209\); both primary pairs satisfy this condition. This does not establish long-term stability after adding solar/lunar perturbations. [Koon et al., §2.5](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf).

## Reproducible catalog benchmarks

Values below are from the archived JPL responses, not computed with the DE440 profile above. Coordinates are dimensionless and barycentric; L4/L5 have \(y=\pm0.866025403784439\).

| Quantity | Earth–Moon catalog | Sun–Earth catalog |
| --- | ---: | ---: |
| μ | 0.01215058560962404 | 0.0000030542 |
| L (km) | 389703.264829278 | 149597870.7 |
| T (s) | 382981.289129055 | 5022635.34820215 |
| L1 x | 0.836915125772357 | 0.989970922056916 |
| L2 x | 1.15568216544488 | 1.01009043578556 |
| L3 x | −1.00506264581028 | −1.00000127258333 |
| L4/L5 x | 0.487849414390376 | 0.4999969458 |

Sources: [Earth–Moon snapshot](../research/data/jpl-earth-moon-l1-halo.json), [Sun–Earth snapshot](../research/data/jpl-sun-earth-l1-halo.json), [API specification](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html). The named Sun–Earth catalog's μ differs from an Earth-only DE440 calculation; preserve the supplied definition instead of silently replacing it. Likewise, its Earth–Moon distance unit is not 384400 km.

The [static verification](../research/verification.json) checks these coordinates against the equilibrium equation and an independent bisection solve. The Sun–Earth metadata leave a dimensionless force residual of about 1.2×10⁻¹¹; treat the displayed catalog coordinates as finite-precision references, and solve again with the chosen profile when tighter residuals are required.

In a Sun/Earth/Moon ephemeris model these ideal points become moving reference markers, not five exact stationary equilibria for each pair. They must be labeled by primary pair and approximation.

For nearby halo illustrations, Richardson's third-order series supplies an analytic approximation, followed by numerical correction for a periodic orbit. It is not a closed-form solution for general three-body motion. [Richardson, 1980](https://doi.org/10.1007/BF01229511); accessible formulas and coefficient conventions: [Koon et al., §6.6](https://ross.aoe.vt.edu/books/Ross_3BodyProblem_Book_2022.pdf).

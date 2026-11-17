# Numerical methods and attribution

The integrator uses the Dormand–Prince 5(4) pair and a Shampine quartic continuous extension. Mathematical coefficient tables were checked against the official [SciPy RK45 source](https://github.com/scipy/scipy/blob/main/scipy/integrate/_ivp/rk.py), accessed 2026-11-08. The JavaScript step control, trajectory ownership, and event handling are implemented in this package. SciPy is not a runtime dependency.

References:

- J. R. Dormand and P. J. Prince, “A family of embedded Runge-Kutta formulae,” Journal of Computational and Applied Mathematics 6(1), 19–26 (1980).
- L. W. Shampine, “Some Practical Runge-Kutta Formulas,” Mathematics of Computation 46(173), 135–150 (1986).
- NASA/TP–20220014814, [Astrodynamics Convention and Modeling Reference](https://ntrs.nasa.gov/citations/20220014814), for coordinate conventions and force models.
- NASA/JPL [Periodic Orbits API](https://ssd-api.jpl.nasa.gov/doc/periodic_orbits.html), for catalog normalization and reference seeds.
- NASA/JPL [Astrodynamic Parameters](https://ssd.jpl.nasa.gov/astro_par.html), for DE440 GMs.

The SciPy notice is retained below for the referenced coefficient tables:

```text
Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above
   copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided
   with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived
   from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

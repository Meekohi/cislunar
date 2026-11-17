# Cycler reference

`cycler-33-reference.json` is an offline SciPy DOP853 propagation of the bundled published (3,3) seed. Its metadata records the seed SHA-256, solver version/tolerances, 33 one-period state samples, closest-approach events, closure residuals, and four successive period endpoints. The independent Python RHS expresses vector gravity with rotating-frame inertial terms; it does not import the JavaScript core.

To regenerate, run `python generate-cycler-reference.py` from any directory using a disposable environment with NumPy and SciPy. It performs no downloads. `npm test` needs only Node and the archived JSON. See the [reproduction note](../../../../docs/08-cycler-preset.md) for acceptance criteria and limits.

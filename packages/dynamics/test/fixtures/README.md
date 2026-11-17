# Reference data

- `jpl-earth-moon-halo.json` is a raw JPL API response retrieved 2026-11-08, filtered to Earth–Moon northern L1 halo orbits with Jacobi C from 3.17 to 3.171. The 11 rows include a physically noncolliding test case. Its exact URL and SHA-256 are in `jpl-earth-moon-halo.provenance.json`.
- The original Earth–Moon and Sun–Earth responses are loaded from `research/data/`; their provenance is in `research/sources.json`. The original Earth–Moon period filter includes Moon-intersecting paths, used here to test impact termination.
- `dop853-reference.json` contains independent SciPy DOP853 integrations of the first noncolliding Earth–Moon fixture row and the first Sun–Earth research row. It records solver version and tolerances. The generator independently expresses the rotating equations using vector gravity and Coriolis/centrifugal terms. These references check another integrator, not another physical force model.

Optional regeneration, in a disposable environment with NumPy/SciPy:

```sh
python packages/dynamics/test/fixtures/generate-reference.py
```

The initial references used SciPy 1.18.1, `rtol=3e-14`, `atol=1e-15`, and a maximum step of 0.02 TU. Regeneration performs no downloads. `npm test` requires only Node and the checked-in JSON files.

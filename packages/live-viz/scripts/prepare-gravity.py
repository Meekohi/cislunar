"""Prepare GRAIL surface grids or solve equal-acceleration shells for the atlas."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen
from shutil import copyfileobj

import numpy as np
from scipy.io import netcdf_file

PGDA = "https://pgda.gsfc.nasa.gov/data/MoonRM1/"
PDS = "https://pds-geosciences.wustl.edu/grail/grail-l-lgrs-5-rdr-v1/grail_1001/rsdmap/"
OUTPUT = Path(__file__).resolve().parents[1] / "public/gravity"


def source(cache, url, digest):
    path = cache / url.rsplit("/", 1)[1]
    if not path.exists():
        temp = path.with_suffix(".part")
        with urlopen(url, timeout=120) as response, temp.open("wb") as f:
            copyfileobj(response, f)
        if hashlib.sha256(temp.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected download from {url}")
        temp.replace(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected source data in {path}")
    return path


def pack(name, field, counts_per_unit=10):
    # Signed scaled samples, then horizontal differences to improve compression.
    rounded = np.rint(field * counts_per_unit)
    if not np.isfinite(rounded).all() or rounded.min() < -32768 or rounded.max() > 32767:
        raise ValueError("Field exceeds the int16 encoding")
    values = rounded.astype("<i2")
    values[:, 1:] = np.diff(values, axis=1)
    output = OUTPUT / f"{name}.grid"
    output.write_bytes(gzip.compress(values.tobytes(), compresslevel=9, mtime=0))
    print(f"{output.name}: {field.shape}, {output.stat().st_size:,} bytes")


def prepare_shells(cache):
    from pyshtools.gravmag import MakeGravGridDH, MakeGravGridPoint
    from scipy.interpolate import BarycentricInterpolator

    url = PDS.replace("rsdmap/", "shadr/gggrx_1200a_sha.tab")
    path = source(cache, url, "fa04c3dce9376948ad243f3df74144e2602f12d183ea4d179604ed0a79da7ded")
    header = np.loadtxt(path, delimiter=",", max_rows=1)
    radius, gm = header[0] * 1000, header[1] * 1e9  # SI, from the coefficient file header
    degree = 719
    entries = np.loadtxt(path, delimiter=",", skiprows=1, usecols=(0, 1, 2, 3))
    n, m = entries[:, :2].astype(int).T
    coefficients = np.zeros((2, 1201, 1201))
    coefficients[0, 0, 0] = 1  # PDS supplies GM separately
    coefficients[0, n, m], coefficients[1, n, m] = entries[:, 2:].T
    model = {"radiusKm": radius / 1000, "gm": gm, "degree": degree, "shells": []}
    solved = []
    for height in (30, 150, 500):
        nominal = radius + 1000 * height
        level = gm / nominal ** 2
        offsets = np.linspace(-8000, 8000, 5)
        maps = []
        for offset in offsets:
            # Nonrotating vector magnitude in m/s². DH grid is 0.125° × 0.25°.
            magnitude = MakeGravGridDH(coefficients, gm, radius, a=nominal + offset, f=0,
                                       lmax=degree, sampling=1, normal_gravity=0, extend=True)[3]
            maps.append(magnitude[::4, :-1:2].copy())
        maps = np.array(maps)
        assert maps.shape == (5, 361, 720)
        assert (np.diff(maps, axis=0) < 0).all()
        assert (maps[0] > level).all() and (maps[-1] < level).all()
        # Interpolate radially at each angular node. Evaluate the same five
        # Lagrange basis polynomials with a different radius in each column.
        polynomial = BarycentricInterpolator(offsets, np.eye(len(offsets)))
        lo = np.full(maps.shape[1:], offsets[0])
        hi = np.full_like(lo, offsets[-1])
        for _ in range(20):
            mid = (lo + hi) / 2
            weights = polynomial(mid)
            above = np.einsum("ijk,kij->ij", weights, maps) > level
            lo = np.where(above, mid, lo)
            hi = np.where(above, hi, mid)
        meters = np.rint((lo + hi) / 2)
        solved.append((height, level, meters))
    # Complete the grid syntheses before switching the SHTOOLS Legendre
    # workspace to degree 1200 for independent point checks.
    for height, level, meters in solved:
        nominal = radius + 1000 * height
        for lat, lon in [(33, -16), (-20, -95), (17, 59), (0, 0), (70, 178), (-82, -132)]:
            delta = meters[(90 - lat) * 2, (lon % 360) * 2]
            vector = MakeGravGridPoint(coefficients, gm, radius, nominal + delta, lat, lon)
            assert abs(np.linalg.norm(vector) - level) < 1.2e-6
        name = f"iso-{height}"
        pack(name, meters, counts_per_unit=1)
        model["shells"].append({"id": name, "nominalKm": height, "level": level,
                                "minMeters": int(meters.min()), "maxMeters": int(meters.max())})
        print(model["shells"][-1], flush=True)
    (OUTPUT / "shells.json").write_text(json.dumps(model, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="Directory for the original NASA files")
    parser.add_argument("--shells", action="store_true", help="Generate 3D isosurfaces (requires pyshtools)")
    args = parser.parse_args()
    cache = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    if args.shells:
        prepare_shells(cache)
        return
    path = source(cache, PGDA + "boug_rm1_1e0_d2500_lm900.grd",
                  "75f9e3080523b5598b4b00b13dbbc64c92fdd2463e01ad9ab1a0d302d776609d")
    with netcdf_file(path, mmap=False) as grid:
        values = grid.variables["z"].data
        np.testing.assert_allclose(grid.variables["lon"].data, np.linspace(0, 360, 3605))
        np.testing.assert_allclose(grid.variables["lat"].data, np.linspace(-90, 90, 1803))
        np.testing.assert_array_equal(values[:, 0], values[:, -1])
        # Store north first and omit the duplicate 360° endpoint.
        pack("mascons", values[::-1, :-1])
    path = source(cache, PDS + "gggrx_1200a_dist_l900.img",
                  "6492802da75a3bcde2c0cbcb2383ed8848a86a331e6121109bf9eac1b7173d09")
    pack("free-air", np.fromfile(path, dtype="<f4").astype(np.float64).reshape(2880, 5760))


if __name__ == "__main__":
    main()

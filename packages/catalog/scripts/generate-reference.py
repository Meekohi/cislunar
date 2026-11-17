"""Regenerate independent SGP4/GCRS fixtures; requires sgp4 2.27 and astropy 8.0.2.

Run from any directory. Uses the bundled IERS table without network downloads.
This is an optional development tool, not a runtime/test dependency.
"""
import json
from pathlib import Path
from datetime import datetime, timezone
from sgp4.api import Satrec
from sgp4.omm import initialize
from astropy.coordinates import TEME, GCRS, CartesianRepresentation, CartesianDifferential
from astropy.time import Time
from astropy import units as u
from astropy.utils import iers

iers.conf.auto_download = False
package = Path(__file__).resolve().parent.parent
records = json.loads((package.parent / 'catalog-viz/public/data/catalog.json').read_text())['records']
fixtures = []
for identifier in [25544, 24876, 19548]:
    record = next(r for r in records if r['NORAD_CAT_ID'] == identifier)
    satellite = Satrec()
    initialize(satellite, record)
    epoch = datetime.fromisoformat(record['EPOCH']).replace(tzinfo=timezone.utc).timestamp() * 1000
    for offset in [-7200, 0, 7200, 86400]:
        milliseconds = int(epoch) + offset * 1000
        time = Time(milliseconds / 1000, format='unix', scale='utc')
        error, position, velocity = satellite.sgp4(time.jd1, time.jd2)
        if error:
            raise RuntimeError(f'SGP4 error {error}')
        representation = CartesianRepresentation(position * u.km, differentials=CartesianDifferential(velocity * u.km/u.s))
        state = TEME(representation, obstime=time).transform_to(GCRS(obstime=time))
        fixtures.append({'record': record, 'time': milliseconds, 'teme': list(position) + list(velocity),
                         'gcrs': state.cartesian.xyz.to_value(u.km).tolist() + state.velocity.d_xyz.to_value(u.km/u.s).tolist()})
(package / 'test/fixtures/independent-states.json').write_text(json.dumps({
    'source': 'Independent Python sgp4 2.27 + Astropy 8.0.2 TEME -> GCRS, bundled IERS; auto_download=False',
    'fixtures': fixtures,
}, indent=2))

import { GM, systemFromGM, inertialToRotating } from '@cislunar/dynamics';

// A consistent physical normalization for constructed satellite seeds. JPL catalog
// presets retain their own published normalization and are not converted to this one.
export const SATELLITE_SYSTEM = systemFromGM({ id: 'de440-earth-moon-circular-384400',
  gmPrimary: GM.earth, gmSecondary: GM.moon, lengthKm: 384400,
  primaryRadiusKm: 6378.1363, secondaryRadiusKm: 1737.4 });
export const EARTH_SIDEREAL_SECONDS = 86164.09054;

const sources = {
  earth: 'https://science.nasa.gov/earth/earth-observatory/catalog-of-earth-satellite-orbits/',
  moon: 'https://science.nasa.gov/moon/facts/',
  constants: 'https://ssd.jpl.nasa.gov/astro_par.html',
};

function circularSeed({ id, title, body, altitudeKm, inclinationDeg = 0, synchronous = false, note }) {
  const system = SATELLITE_SYSTEM;
  const gm = body === 0 ? GM.earth : GM.moon;
  const bodyRadiusKm = body === 0 ? system.primaryRadiusKm : system.secondaryRadiusKm;
  const spinPeriod = body === 0 ? EARTH_SIDEREAL_SECONDS : 2 * Math.PI * system.timeSeconds;
  const radiusKm = synchronous ? Math.cbrt(gm * (spinPeriod / (2 * Math.PI)) ** 2) : bodyRadiusKm + altitudeKm;
  const speedKmS = Math.sqrt(gm / radiusKm);
  const periodSeconds = 2 * Math.PI * Math.sqrt(radiusKm ** 3 / gm);
  const inclination = inclinationDeg * Math.PI / 180;
  const bodyX = body === 0 ? -system.mu : 1-system.mu;
  const radius = radiusKm / system.lengthKm, speed = speedKmS / system.velocityKmS;
  // At t=0: relative position on +x, velocity inclined about +x. Include the
  // primary's barycentric velocity, then use the core's full velocity transform.
  const inertial = [bodyX + radius, 0, 0, 0, bodyX + speed*Math.cos(inclination), speed*Math.sin(inclination)];
  const state = Array.from(inertialToRotating(inertial, { angle: 0, angularRate: 1 }));
  const elements = { centralBody: body === 0 ? 'Earth' : 'Moon', radiusKm, altitudeKm: radiusKm-bodyRadiusKm,
    inclinationDeg, eccentricity: 0, speedKmS, periodSeconds, synchronous,
    inclinationReference: 'idealized Earth-Moon orbital plane; equators aligned for GEO analogy' };
  if (body === 1 && synchronous) elements.approximateHillRadiusKm = system.lengthKm * Math.cbrt(system.mu / 3);
  return { id, title, subtitle: 'Constructed osculating circular seed', system, state,
    duration: periodSeconds / system.timeSeconds, bodies: ['Earth', 'Moon'], focusBody: body,
    note, elements,
    provenance: { source: 'Constructed two-body circular initial condition, propagated in Earth-Moon CR3BP',
      url: body === 0 ? sources.earth : sources.moon, references: sources, elements,
      gravitationalParametersKm3S2: { earth: GM.earth, moon: GM.moon },
      construction: 'v=sqrt(GM/r); T=2*pi*sqrt(r^3/GM). Add central-body barycentric velocity and convert to synodic coordinates.',
      limitations: 'Osculating seed, not a corrected periodic CR3BP orbit. No atmosphere, J2, lunar mascons, Sun, actual equator orientation, epoch, or stationkeeping.' } };
}

export const BODY_ORBIT_PRESETS = [
  circularSeed({ id: 'earth-leo', title: 'Earth · LEO · 400 km', body: 0, altitudeKm: 400, inclinationDeg: 51.6,
    note: '400 km circular seed, inclined 51.6° to the model plane. Illustrative LEO, not the ISS ephemeris. No atmospheric drag or J2.' }),
  circularSeed({ id: 'earth-meo', title: 'Earth · MEO · 20,200 km', body: 0, altitudeKm: 20200, inclinationDeg: 55,
    note: '20,200 km circular seed at 55° to the model plane. Navigation-like MEO, not a specific GPS satellite.' }),
  circularSeed({ id: 'earth-geo', title: 'Earth · GEO · synchronous', body: 0, synchronous: true,
    note: 'GEO-like circular seed: one sidereal day, about 35,786 km altitude. Assumes Earth’s equator matches the model plane; no stationkeeping.' }),
  circularSeed({ id: 'earth-polar', title: 'Earth · polar · 800 km', body: 0, altitudeKm: 800, inclinationDeg: 90,
    note: '800 km circular seed at 90° to the model plane. A polar illustration, not a Sun-synchronous orbit; J2 is omitted.' }),
  circularSeed({ id: 'moon-low', title: 'Moon · low · 100 km', body: 1, altitudeKm: 100,
    note: '100 km low lunar circular seed. Includes Earth’s gravity, but no lunar mascons or terrain. Not a frozen-orbit design.' }),
  circularSeed({ id: 'moon-medium', title: 'Moon · medium · 3,000 km', body: 1, altitudeKm: 3000, inclinationDeg: 45,
    note: '3,000 km circular lunar seed at 45° to the model plane. “Medium” is an illustrative altitude, not an official lunar MEO classification.' }),
  circularSeed({ id: 'moon-polar', title: 'Moon · polar · 100 km', body: 1, altitudeKm: 100, inclinationDeg: 90,
    note: '100 km circular lunar seed at 90° to the model plane. A polar illustration with spherical gravity, not a reconstructed LRO orbit.' }),
  circularSeed({ id: 'moon-synchronous', title: 'Moon · GEO analogue (trial)', body: 1, synchronous: true,
    note: 'Synchronous-radius trial, not stable lunar GEO. Its two-body radius lies beyond the approximate lunar Hill radius; Earth strongly disturbs it.' }),
];

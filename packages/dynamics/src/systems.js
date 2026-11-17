import { label, nonnegative, positive, vector } from './validation.js';

/** km^3/s^2; JPL DE440 values. Distinct from the catalog normalization. */
export const GM = Object.freeze({ sun: 132712440041.279419, earth: 398600.435507, moon: 4902.800118 });
export const AU_KM = 149597870.7;

/** A complete, immutable CR3BP normalization. A time unit is 1/n, not a period. */
export function createSystem({ id, mu, lengthKm, timeSeconds, primaryRadiusKm = 0, secondaryRadiusKm = 0 }) {
  label(id, 'id');
  positive(mu, 'mu');
  if (mu > 0.5) throw new RangeError('mu must be at most 0.5 (smaller primary second)');
  positive(lengthKm, 'lengthKm');
  positive(timeSeconds, 'timeSeconds');
  nonnegative(primaryRadiusKm, 'primaryRadiusKm');
  nonnegative(secondaryRadiusKm, 'secondaryRadiusKm');
  if (primaryRadiusKm + secondaryRadiusKm >= lengthKm) throw new RangeError('primary surfaces must not overlap');
  return Object.freeze({ id, mu, lengthKm, timeSeconds, velocityKmS: lengthKm / timeSeconds,
    primaryRadiusKm, secondaryRadiusKm });
}

export function systemFromGM({ id, gmPrimary, gmSecondary, lengthKm, primaryRadiusKm = 0, secondaryRadiusKm = 0 }) {
  positive(gmPrimary, 'gmPrimary');
  positive(gmSecondary, 'gmSecondary');
  positive(lengthKm, 'lengthKm');
  return createSystem({ id, mu: gmSecondary / (gmPrimary + gmSecondary), lengthKm,
    timeSeconds: Math.sqrt(lengthKm ** 3 / (gmPrimary + gmSecondary)), primaryRadiusKm, secondaryRadiusKm });
}

// Catalog values are preserved exactly. Radii are spherical collision proxies, not gravity harmonics.
export const EARTH_MOON = createSystem({ id: 'jpl-earth-moon', mu: 0.01215058560962404,
  lengthKm: 389703.264829278, timeSeconds: 382981.289129055, primaryRadiusKm: 6378.1363, secondaryRadiusKm: 1737.1 });
export const SUN_EARTH = createSystem({ id: 'jpl-sun-earth', mu: 3.0542e-6,
  lengthKm: AU_KM, timeSeconds: 5022635.34820215, primaryRadiusKm: 695700, secondaryRadiusKm: 6378 });

/** Dimensionalize a six-state without changing its axes or origin. Returns a new array. */
export function dimensionalizeState(state, system) {
  vector(state, 6);
  const p = createSystem(system);
  return Float64Array.from(state, (v, i) => v * (i < 3 ? p.lengthKm : p.velocityKmS));
}

export function normalizeState(state, system) {
  vector(state, 6);
  const p = createSystem(system);
  return Float64Array.from(state, (v, i) => v / (i < 3 ? p.lengthKm : p.velocityKmS));
}

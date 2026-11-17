import { createSystem } from './systems.js';
import { nonnegative, positive } from './validation.js';

/** Parse already-loaded JPL JSON; no I/O and no implicit replacement of catalog units. */
export function readJplOrbit(catalog, index = 0, { primaryRadiusKm = 0 } = {}) {
  if (catalog?.signature?.version !== '1.0' || catalog.signature.source !== 'NASA/JPL Three-Body Periodic Orbits API') {
    throw new TypeError('Unsupported JPL catalog signature/version');
  }
  if (!Array.isArray(catalog.data) || !Number.isSafeInteger(index) || index < 0 || index >= catalog.data.length) {
    throw new RangeError('Orbit index outside catalog');
  }
  if (!Array.isArray(catalog.fields) || new Set(catalog.fields).size !== catalog.fields.length) throw new TypeError('Invalid catalog fields');
  const required = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'jacobi', 'period', 'stability'];
  if (!required.every(k => catalog.fields.includes(k))) throw new TypeError('Missing catalog fields');
  const row = catalog.data[index];
  if (!Array.isArray(row) || row.length !== catalog.fields.length) throw new TypeError('Invalid catalog row');
  const parse = value => {
    if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '' || !Number.isFinite(Number(value))) {
      throw new TypeError('Invalid catalog number');
    }
    return Number(value);
  };
  const record = Object.fromEntries(catalog.fields.map((k, i) => [k, parse(row[i])]));
  const s = catalog.system;
  if (!s || typeof s.name !== 'string' || !s.name.trim()) throw new TypeError('Missing catalog system');
  const system = createSystem({ id: `jpl:${s.name}`, mu: parse(s.mass_ratio), lengthKm: parse(s.lunit),
    timeSeconds: parse(s.tunit), primaryRadiusKm, secondaryRadiusKm: parse(s.radius_secondary) });
  positive(record.period, 'period'); nonnegative(record.stability, 'stability');
  return Object.freeze({ system, state: Float64Array.from(required.slice(0, 6), k => record[k]),
    period: record.period, jacobi: record.jacobi, stability: record.stability,
    provenance: Object.freeze({ source: catalog.signature.source, apiVersion: catalog.signature.version,
      family: catalog.family, branch: catalog.branch, librationPoint: catalog.libration_point, row: index }) });
}

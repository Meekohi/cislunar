export function finite(value, name) {
  if (!Number.isFinite(value)) throw new TypeError(`${name} must be finite`);
  return value;
}

export function positive(value, name) {
  finite(value, name);
  if (value <= 0) throw new RangeError(`${name} must be positive`);
  return value;
}

export function nonnegative(value, name) {
  finite(value, name);
  if (value < 0) throw new RangeError(`${name} must be nonnegative`);
  return value;
}

export function vector(value, size, name = 'state') {
  if ((!Array.isArray(value) && !ArrayBuffer.isView(value)) || value.length !== size) {
    throw new TypeError(`${name} must contain ${size} numbers`);
  }
  for (let i = 0; i < size; i++) finite(value[i], `${name}[${i}]`);
  return value;
}

export function label(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} is required`);
  return value;
}

export function callable(value, name) {
  if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  return value;
}

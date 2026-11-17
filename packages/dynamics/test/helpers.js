import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const readJson = relative => JSON.parse(readFileSync(new URL(relative, import.meta.url), 'utf8'));
export const safeCatalog = readJson('./fixtures/jpl-earth-moon-halo.json');
export const moonCatalog = readJson('../../../research/data/jpl-earth-moon-l1-halo.json');
export const sunCatalog = readJson('../../../research/data/jpl-sun-earth-l1-halo.json');
export function close(actual, expected, tolerance, message = '') {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}; tolerance ${tolerance}`);
}
export function closeVector(actual, expected, tolerance) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) close(actual[i], expected[i], tolerance, `component ${i}`);
}
export const distance = (a, b) => Math.hypot(...Array.from(a, (v, i) => v - b[i]));

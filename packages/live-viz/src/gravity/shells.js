import { colorTable, fetchField, stops } from './field.js';
import { RadialSurface } from './relief.js';

// All shells share one departure scale, in meters, so loss of short-scale detail is visible.
const meterTicks = [-3000, -1500, -750, -250, 0, 250, 750, 1500, 3000];
export const shellStops = stops.map(([, color], i) => [meterTicks[i], color]);
const focused = { colors: colorTable(shellStops), alpha: 186, rim: 55 };
const context = { tint: [114, 203, 215], alpha: 2, rim: 45 };
const transitionMs = 750;
const maxGain = 120;

// At 120× the 30 km shell can cross the 150 km shell. Order their translucent
// fragments back to front while retaining each shell's depth buffer for picking.
export function orderShellFragments(inner, outer) {
  const left = Math.max(inner.left, outer.left), top = Math.max(inner.top, outer.top);
  const right = Math.min(inner.left + inner.image.width, outer.left + outer.image.width);
  const bottom = Math.min(inner.top + inner.image.height, outer.top + outer.image.height);
  const innerColors = new Uint32Array(inner.image.data.buffer);
  const outerColors = new Uint32Array(outer.image.data.buffer);
  for (let y = top; y < bottom; y++) {
    let i = (y - inner.top) * inner.image.width + left - inner.left;
    let j = (y - outer.top) * outer.image.width + left - outer.left;
    for (let x = left; x < right; x++, i++, j++) {
      if (outer.depth[j] === -Infinity || inner.depth[i] <= outer.depth[j]) continue;
      const color = innerColors[i];
      innerColors[i] = outerColors[j];
      outerColors[j] = color;
    }
  }
}

export async function fetchShells() {
  const response = await fetch('./gravity/shells.json');
  if (!response.ok) throw new Error('Could not load shell levels');
  const { radiusKm, shells } = await response.json();
  const layout = { width: 720, height: 361, cellCentered: false, unitsPerCount: 1 };
  const levels = await Promise.all(shells.map(async shell => ({
    ...shell, field: await fetchField(shell.id, layout),
  })));
  return new GravityShells(radiusKm, levels);
}

export class GravityShells {
  constructor(radiusKm, levels) {
    this.radiusKm = radiusKm;
    this.levels = levels;
    this.index = 0;
    this.showOthers = true;
    this.gain = 1;
    this.surfaces = [];
  }

  get active() { return this.levels[this.index]; }

  setGain(gain, animate = false) {
    if (animate && this.gain !== gain) {
      // Retarget from the last displayed shape, including on rapid clicks.
      this.transition = { from: this.gain, to: gain, start: performance.now() };
    } else {
      this.gain = gain;
      this.transition = null;
    }
  }

  advanceGain(time) {
    if (!this.transition) return false;
    const { from, to, start } = this.transition;
    const t = Math.max(0, (time - start) / transitionMs);
    if (t >= 1) {
      this.gain = to;
      this.transition = null;
      return false;
    }
    this.gain = from + (to - from) * t * t * (3 - 2 * t);
    return true;
  }

  draw(ctx, width, height, r, view, meshStep) {
    const visible = [];
    for (const [i, level] of this.levels.entries()) {
      if (i !== this.index && !this.showOthers) continue;
      if (!this.surfaces[i]) {
        const radiusFor = meters => 1 + (level.nominalKm + this.gain * meters / 1000) / this.radiusKm;
        // A fixed bound avoids reallocating the raster as the shell grows.
        const maxRadius = 1 + (level.nominalKm + maxGain * level.maxMeters / 1000) / this.radiusKm;
        this.surfaces[i] = new RadialSurface(level.field, radiusFor, maxRadius);
      }
      const surface = this.surfaces[i];
      surface.rasterize(width, height, r, view, meshStep, i === this.index ? focused : context);
      visible.push(surface);
    }
    if (this.gain > 12 && this.showOthers) orderShellFragments(visible[0], visible[1]);
    for (const surface of visible) surface.paint(ctx);
    return this.surfaces[this.index];
  }
}

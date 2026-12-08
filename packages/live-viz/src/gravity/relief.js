import { colorTable, sample } from './field.js';

const RAD = Math.PI / 180;
const STEP = 0.5; // Mesh spacing in lunar longitude and latitude, in degrees.
const COLUMNS = 360 / STEP;
const ROWS = 180 / STEP + 1;
const colors = colorTable();
const reliefStyle = { colors, alpha: 152, rim: 0 };

// A common monotonic scale keeps both signed fields above the reference sphere.
// The central half of the height range covers -200 to +200 mGal.
export function reliefRadius(gravity) {
  return 1.18 + 0.18 * gravity / (200 + Math.abs(gravity));
}

export class RadialSurface {
  constructor(field, radiusFor = reliefRadius, maxRadius = 1.36) {
    this.field = field;
    this.radiusFor = radiusFor;
    this.maxRadius = maxRadius;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    const count = ROWS * COLUMNS;
    this.directions = new Float32Array(3 * count);
    this.projected = new Float32Array(3 * count);
    this.samples = new Float32Array(count);
    for (let row = 0; row < ROWS; row++) {
      const lat = 90 - row * STEP;
      const north = Math.sin(lat * RAD), ring = Math.cos(lat * RAD);
      for (let column = 0; column < COLUMNS; column++) {
        const lon = column * STEP, i = row * COLUMNS + column;
        this.samples[i] = sample(field, lon, lat);
        this.directions[3 * i] = ring * Math.sin(lon * RAD);
        this.directions[3 * i + 1] = north;
        this.directions[3 * i + 2] = ring * Math.cos(lon * RAD);
      }
    }
  }

  rasterize(width, height, radius, view, meshStep, style = reliefStyle) {
    // Crop the transparent raster to the part of the shell visible in the viewport.
    const half = Math.ceil(this.maxRadius * radius + 1);
    const left = Math.max(0, Math.floor(width / 2) - half);
    const top = Math.max(0, Math.floor(height / 2) - half);
    this.left = left;
    this.top = top;
    const w = width - 2 * left, h = height - 2 * top;
    if (this.canvas.width !== w || this.canvas.height !== h || !this.image) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.image = this.ctx.createImageData(w, h);
      this.depth = new Float32Array(w * h);
    }
    this.image.data.fill(0);
    this.depth.fill(-Infinity);
    this.radius = radius;
    this.view = view;
    this.style = style;
    const sin = Math.sin(view.lon * RAD), cos = Math.cos(view.lon * RAD);
    const stride = meshStep * (style.tint ? 2 : 1);
    const p = this.projected, directions = this.directions;
    for (let row = 0; row < ROWS; row += stride) {
      for (let col = 0; col < COLUMNS; col += stride) {
        const vertex = row * COLUMNS + col, i = 3 * vertex;
        const shellRadius = this.radiusFor(this.samples[vertex]);
        const x = directions[i] * shellRadius, y = directions[i + 1] * shellRadius, z = directions[i + 2] * shellRadius;
        const forward = sin * x + cos * z;
        p[i] = w / 2 + radius * (cos * x - sin * z);
        p[i + 1] = h / 2 - radius * (view.cos * y - view.sin * forward);
        p[i + 2] = view.sin * y + view.cos * forward;
      }
    }
    for (let row = 0; row < ROWS - 1; row += stride) {
      for (let col = 0; col < COLUMNS; col += stride) {
        const a = row * COLUMNS + col;
        const b = row * COLUMNS + (col + stride) % COLUMNS;
        const c = a + stride * COLUMNS, d = b + stride * COLUMNS;
        this.triangle(a, b, c);
        this.triangle(b, d, c);
      }
    }
  }

  paint(ctx) {
    this.ctx.putImageData(this.image, 0, 0);
    ctx.drawImage(this.canvas, this.left, this.top);
  }

  triangle(a, b, c) {
    const p = this.projected, w = this.image.width, h = this.image.height;
    const ia = 3 * a, ib = 3 * b, ic = 3 * c;
    const x = p[ia], y = p[ia + 1], z = p[ia + 2];
    const bx = p[ib] - x, by = p[ib + 1] - y;
    const cx = p[ic] - x, cy = p[ic + 1] - y;
    const area = bx * cy - by * cx;
    if (area <= 0) return; // Back-facing or degenerate.
    const minX = Math.max(0, Math.ceil(Math.min(x, p[ib], p[ic]) - 0.5));
    const maxX = Math.min(w - 1, Math.floor(Math.max(x, p[ib], p[ic]) - 0.5));
    const minY = Math.max(0, Math.ceil(Math.min(y, p[ib + 1], p[ic + 1]) - 0.5));
    const maxY = Math.min(h - 1, Math.floor(Math.max(y, p[ib + 1], p[ic + 1]) - 0.5));
    if (minX > maxX || minY > maxY) return;

    // Screen-space normal for a fixed light at the viewer's upper left.
    const bz = p[ib + 2] - z, cz = p[ic + 2] - z;
    const nx = (by * cz - bz * cy) * this.radius;
    const ny = (bz * cx - bx * cz) * this.radius;
    const norm = Math.sqrt(nx * nx + ny * ny + area * area);
    const light = (-0.45 * nx - 0.55 * ny + 0.70 * area) / norm;
    const shade = 0.60 + 0.48 * Math.max(0, light);
    const { colors, tint, alpha, rim } = this.style;
    const opacity = alpha + rim * (1 - area / norm) ** 3;
    const g = this.samples[a], gb = this.samples[b] - g, gc = this.samples[c] - g;
    const data = this.image.data;
    for (let py = minY; py <= maxY; py++) {
      const dy = py + 0.5 - y;
      for (let px = minX; px <= maxX; px++) {
        const dx = px + 0.5 - x;
        const u = (dx * cy - dy * cx) / area;
        const v = (bx * dy - by * dx) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const i = py * w + px, depth = z + u * bz + v * cz;
        if (depth <= this.depth[i]) continue;
        this.depth[i] = depth;
        const index = tint ? 0 : (3000 + Math.max(-3000, Math.min(3000, Math.round(g + u * gb + v * gc)))) * 3;
        const rgb = tint ?? colors;
        data[i * 4] = rgb[index] * shade;
        data[i * 4 + 1] = rgb[index + 1] * shade;
        data[i * 4 + 2] = rgb[index + 2] * shade;
        data[i * 4 + 3] = opacity;
      }
    }
  }

  radiusAt(lon, lat) {
    const column = ((lon % 360) + 360) % 360 / STEP;
    const row = Math.min(ROWS - 1, Math.max(0, (90 - lat) / STEP));
    const left = Math.floor(column), top = Math.floor(row);
    const right = (left + 1) % COLUMNS, bottom = Math.min(top + 1, ROWS - 1);
    const u = column - left, v = row - top;
    const r = (y, x) => this.radiusFor(this.samples[y * COLUMNS + x]);
    if (u + v <= 1) return (1 - u - v) * r(top, left) + u * r(top, right) + v * r(bottom, left);
    return (u + v - 1) * r(bottom, right) + (1 - v) * r(top, right) + (1 - u) * r(bottom, left);
  }

  // x and y are orthographic coordinates in units of the reference radius, north up.
  depthAt(x, y) {
    if (!this.image) return -Infinity;
    const px = Math.floor(this.image.width / 2 + x * this.radius);
    const py = Math.floor(this.image.height / 2 - y * this.radius);
    if (px < 0 || px >= this.image.width || py < 0 || py >= this.image.height) return -Infinity;
    return this.depth[py * this.image.width + px];
  }

  pick(x, y) {
    const z = this.depthAt(x, y);
    if (!Number.isFinite(z)) return null;
    const { lon, sin, cos } = this.view;
    const radius = Math.hypot(x, y, z);
    const lat = Math.asin(Math.max(-1, Math.min(1, (y * cos + z * sin) / radius))) / RAD;
    const longitude = lon + Math.atan2(x, z * cos - y * sin) / RAD;
    return { lon: ((longitude + 540) % 360) - 180, lat };
  }
}

import { colorTable, sample } from './field.js';
import { RadialSurface } from './relief.js';

const RAD = Math.PI / 180;
const colors = colorTable();
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const wrap = angle => ((angle + 180) % 360 + 360) % 360 - 180;

export function project(lon, lat, view) {
  const delta = (lon - view.lon) * RAD, phi = lat * RAD;
  const x = Math.cos(phi) * Math.sin(delta);
  const north = Math.sin(phi), forward = Math.cos(phi) * Math.cos(delta);
  const depth = north * view.sin + forward * view.cos;
  return {
    x, y: north * view.cos - forward * view.sin,
    depth, visible: depth >= 0,
  };
}

export function unproject(x, y, view) {
  const distance = x * x + y * y;
  if (distance > 1) return null;
  const z = Math.sqrt(1 - distance);
  return {
    lon: wrap(view.lon + Math.atan2(x, z * view.cos - y * view.sin) / RAD),
    lat: Math.asin(clamp(y * view.cos + z * view.sin, -1, 1)) / RAD,
  };
}

export class GravityGlobe {
  constructor(canvas, onPick) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPick = onPick;
    this.zoom = 1;
    this.graticule = true;
    this.reliefEnabled = false;
    this.point = { lon: -16, lat: 33 };
    this.center(0, 12);
    this.bindInput();
    new ResizeObserver(() => this.schedule()).observe(canvas);
  }

  center(lon, lat) {
    this.view = { lon: wrap(lon), lat, cos: Math.cos(lat * RAD), sin: Math.sin(lat * RAD) };
    this.schedule();
  }

  zoomBy(factor) {
    this.zoom = clamp(this.zoom * factor, 1, 8);
    this.schedule();
  }

  get radius() {
    const fit = (this.shells || this.reliefEnabled) ? 0.35 : 0.438;
    return Math.min(this.canvas.clientWidth, this.canvas.clientHeight) * fit * this.zoom;
  }

  bindInput() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, ...this.view, moved: false };
    });
    canvas.addEventListener('pointermove', event => {
      const drag = this.drag;
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      if (drag.moved) this.center(drag.lon - dx / this.radius / RAD,
        clamp(drag.lat + dy / this.radius / RAD, -90, 90));
    });
    canvas.addEventListener('pointerup', event => {
      if (this.drag?.id !== event.pointerId) return;
      if (!this.drag.moved) {
        const rect = canvas.getBoundingClientRect();
        if ((this.shells || this.reliefEnabled) && this.frame) {
          cancelAnimationFrame(this.frame);
          this.frame = 0;
          this.draw();
        }
        const x = (event.clientX - rect.left - rect.width / 2) / this.radius;
        const y = (rect.height / 2 - event.clientY + rect.top) / this.radius;
        const point = (this.shells || this.reliefEnabled)
          ? this.drawnSurface?.pick(x, y)
          : unproject(x, y, this.view);
        if (point) this.onPick(point);
      }
    });
    canvas.addEventListener('lostpointercapture', () => {
      this.drag = null;
      this.schedule();
    });
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      this.zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });
    canvas.addEventListener('keydown', event => {
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      if (event.key === 'Enter') this.onPick({ lon: this.view.lon, lat: this.view.lat });
      else if (directions[event.key]) {
        event.preventDefault();
        const [dx, dy] = directions[event.key], step = 5 / this.zoom;
        this.center(this.view.lon + dx * step, clamp(this.view.lat + dy * step, -90, 90));
      }
    });
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(time => { this.frame = 0; this.draw(time); });
  }

  draw(time = performance.now()) {
    const { canvas, ctx, view, field } = this;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const animating = this.shells?.advanceGain(time);
    const meshStep = animating ? 4 : this.drag?.moved ? 2 : 1;
    // Limit pixel work in motion. The final frame uses the full-resolution grid.
    const scale = meshStep > 1 ? Math.min(1, 440 / Math.min(w, h))
      : Math.min(devicePixelRatio, 2, 1250 / Math.min(w, h));
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    ctx.clearRect(0, 0, width, height);
    this.drawnSurface = null;
    if (!field) return;
    const r = this.radius * scale, cx = width / 2, cy = height / 2;
    const left = Math.max(0, Math.floor(cx - r)), top = Math.max(0, Math.floor(cy - r));
    const right = Math.min(width, Math.ceil(cx + r)), bottom = Math.min(height, Math.ceil(cy + r));
    const pixels = ctx.createImageData(right - left, bottom - top);
    const data = pixels.data;
    // At 120×, exaggerated valleys can pass inside the lunar reference sphere.
    const referenceOpacity = 1 - 0.82 * Math.max(0, ((this.shells?.gain ?? 1) - 12) / (120 - 12));
    for (let row = top; row < bottom; row++) {
      const y = (cy - row - 0.5) / r, y2 = y * y;
      const half = Math.sqrt(Math.max(0, 1 - y2)) * r;
      const start = Math.max(left, Math.ceil(cx - half - 0.5));
      const end = Math.min(right, Math.floor(cx + half - 0.5) + 1);
      let i = ((row - top) * pixels.width + start - left) * 4;
      for (let col = start; col < end; col++, i += 4) {
        const x = (col + 0.5 - cx) / r, d = 1 - x * x - y2;
        const z = Math.sqrt(Math.max(0, d));
        if (this.reliefEnabled || this.shells) {
          // A neutral reference sphere makes the suspended colored sheet visible inside the limb.
          const gray = 65 + 112 * Math.max(0, -0.45 * x + 0.55 * y + 0.70 * z);
          data[i] = gray; data[i + 1] = gray + 5; data[i + 2] = gray + 8;
        } else {
          const lon = view.lon + Math.atan2(x, z * view.cos - y * view.sin) / RAD;
          const lat = Math.asin(clamp(y * view.cos + z * view.sin, -1, 1)) / RAD;
          const c = (3000 + clamp(Math.round(sample(field, lon, lat)), -3000, 3000)) * 3;
          data[i] = colors[c]; data[i + 1] = colors[c + 1]; data[i + 2] = colors[c + 2];
        }
        data[i + 3] = referenceOpacity * Math.min(255, Math.max(0, d * r * 128));
      }
    }
    ctx.putImageData(pixels, left, top);
    if (this.graticule) this.drawGrid(cx, cy, r, scale);
    const p = project(this.point.lon, this.point.lat, view);
    let markerRadius = 1, visible = p.visible;
    if (this.shells) {
      this.drawnSurface = this.shells.draw(ctx, width, height, r, view, meshStep);
    } else if (this.reliefEnabled) {
      if (this.relief?.field !== field) this.relief = new RadialSurface(field);
      this.relief.rasterize(width, height, r, view, meshStep);
      this.relief.paint(ctx);
      this.drawnSurface = this.relief;
    }
    if (this.drawnSurface) {
      markerRadius = this.drawnSurface.radiusAt(this.point.lon, this.point.lat);
      const nearest = this.drawnSurface.depthAt(p.x * markerRadius, p.y * markerRadius);
      visible = Number.isFinite(nearest) && p.depth * markerRadius >= nearest - 0.025;
    }
    if (visible) {
      ctx.beginPath();
      ctx.arc(cx + p.x * r * markerRadius, cy - p.y * r * markerRadius, 7 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = '#15242e'; ctx.lineWidth = 4 * scale; ctx.stroke();
      ctx.lineWidth = 1.7 * scale; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    if (animating) this.schedule();
  }

  drawGrid(cx, cy, radius, scale) {
    const ctx = this.ctx;
    ctx.beginPath();
    const line = (start, end, coordinates) => {
      let pen = false;
      for (let angle = start; angle <= end; angle += 2) {
        const [lon, lat] = coordinates(angle);
        const p = project(lon, lat, this.view);
        if (p.visible) {
          const x = cx + radius * p.x, y = cy - radius * p.y;
          if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        pen = p.visible;
      }
    };
    for (let lat = -60; lat <= 60; lat += 30) line(-180, 180, lon => [lon, lat]);
    for (let lon = -180; lon < 180; lon += 30) line(-90, 90, lat => [lon, lat]);
    ctx.strokeStyle = 'rgba(19, 39, 49, 0.28)'; ctx.lineWidth = 0.8 * scale; ctx.stroke();
  }
}

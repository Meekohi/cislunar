import * as THREE from 'three';
import { PivotControls } from '@cislunar/view-controls';
import { position, bodyPosition, REFERENCE } from './coordinates.js';
import { lagrangePoints } from '@cislunar/dynamics';

export class LiveScene {
  constructor(host, frame = 'rotating') {
    this.host = host; this.frame = frame; this.tracks = new Map(); this.time = 0; this.horizon = 2;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#080f17');
    this.camera = new THREE.PerspectiveCamera(43, 1, .00001, 10000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); host.append(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label', `Interactive ${frame} orbit view`);
    this.focus = new THREE.Vector3();
    this.camera.position.set(0, -1, 2);
    // Keep Arcball's hidden pivot in the scene graph so its matrices update
    // after camera fits/rebases. Detached gizmos retain a stale matrix and the
    // second wheel event can zoom around the previous pivot instead.
    this.controls = new PivotControls(this.camera, this.renderer.domElement, this.scene);
    this.controls.setGizmosVisible(false);
    this.controls.enableAnimations = false;
    this.controls.enableFocus = false;
    this.controls.cursorZoom = true;
    // Trackpad pinch is delivered as Ctrl-wheel by browsers. Keep it a dolly,
    // not Arcball's default FOV/vertigo operation.
    this.controls.setMouseAction('ZOOM', 'WHEEL', 'CTRL');
    this.controls.minDistance = 1e-6;
    this.controls.maxDistance = 100;
    this.controls.setMouseAction('ROTATE', 2);
    this.controls.setMouseAction('PAN', 1);
    this.controls.setMouseAction('PAN', 0, 'SHIFT');
    this.controls.setMouseAction('PAN', 2, 'SHIFT');
    this.controls.unsetMouseAction('WHEEL', 'SHIFT');
    this.controls.unsetMouseAction(1, 'SHIFT');
    this.interacting = false;
    this.controls.addEventListener('start', () => { this.interacting = true; this.scene.updateMatrixWorld(true); });
    this.controls.addEventListener('end', () => { this.interacting = false; });
    this.renderer.domElement.addEventListener('pointerdown', event => {
      if (event.button === 1 || event.shiftKey || event.ctrlKey) this.setPivotMode('custom');
    }, { capture: true });
    this.renderer.domElement.addEventListener('touchstart', event => {
      if (event.touches.length > 1) this.setPivotMode('custom');
    }, { passive: true });
    this.controls.addEventListener('change', () => this.controls.copyFocus(this.focus));
    this.scene.add(new THREE.AmbientLight(0xb3c6df, 2));
    const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(-3, -2, 4); this.scene.add(sun);
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(6378.1363 / REFERENCE.lengthKm, 40, 24),
      new THREE.MeshStandardMaterial({ color: '#477c9b', roughness: 1 })); this.scene.add(this.earth);
    this.earthLabel = this.label('Earth', 'body-label');
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(REFERENCE.secondaryRadiusKm / REFERENCE.lengthKm, 32, 20),
      new THREE.MeshStandardMaterial({ color: '#858f99', roughness: 1 }));
    this.scene.add(this.moon); this.moonLabel = this.label('Moon', 'body-label');
    this.controls.pickContext = () => ({
      bodies: [{ name: 'earth', center: this.earth.position, radius: 6378.1363 / REFERENCE.lengthKm },
        { name: 'moon', center: this.moon.position, radius: REFERENCE.secondaryRadiusKm / REFERENCE.lengthKm }],
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
    });
    this.controls.onPivot = ({ name }) => {
      this.setPivotMode(name);
      if (name === 'moon') this.followPosition = this.moon.position.clone();
    };
    // The full circular locus is the same in either display frame. In the
    // rotating frame this is a spatial reference, not a moving Moon's trail.
    const lunarCircle = Array.from({ length: 256 }, (_, i) =>
      new THREE.Vector3().fromArray(bodyPosition(1, i * 2 * Math.PI / 256, 'inertial')));
    this.moonOrbit = new THREE.Points(new THREE.BufferGeometry().setFromPoints(lunarCircle),
      new THREE.PointsMaterial({ color: '#8aa6bc', size: 2, sizeAttenuation: false, transparent: true, opacity: .65, depthWrite: false }));
    this.scene.add(this.moonOrbit);
    this.equilibria = Object.entries(lagrangePoints(REFERENCE)).map(([name, state]) => {
      const marker = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)),
        new THREE.PointsMaterial({ color: '#8ca8b8', size: 4, sizeAttenuation: false }));
      this.scene.add(marker);
      return { marker, state, label: this.label(name, 'equilibrium-label') };
    });
    const grid = new THREE.GridHelper(4, 40, 0x223440, 0x101c26); grid.rotation.x = Math.PI / 2; grid.position.z = -.03; this.scene.add(grid);
    this.grid = grid;
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(host);
    this.fit('system');
  }
  label(text, cls = '') { const el = document.createElement('span'); el.className = `scene-label ${cls}`; el.textContent = text; this.host.append(el); return el; }
  add(preset, color, samples = [[0, preset.state]]) {
    const cycler = preset.id.includes('cycler');
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { now: { value: 0 }, horizon: { value: this.horizon },
        history: { value: 2 }, cycler: { value: cycler }, orbitColor: { value: new THREE.Color(color) } },
      vertexShader: `attribute float epoch; varying float t; void main(){t=epoch;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform float now; uniform float horizon; uniform float history;
      uniform bool cycler; uniform vec3 orbitColor; varying float t;
      void main(){float ahead=t-now;if(ahead>horizon)discard;
        if(ahead>0.){float a=.6*pow(max(0.,1.-ahead/horizon),1.5);
          gl_FragColor=vec4(.67,.72,.78,a);}
        else if(cycler){float age=exp(ahead/history);
          gl_FragColor=vec4(orbitColor*mix(.55,1.,age),mix(.45,1.,age));}
        else{if(ahead<=-history)discard;float age=1.+ahead/history;
          gl_FragColor=vec4(mix(vec3(.10,.40,.29),vec3(.39,1.,.72),age),smoothstep(0.,1.,age));}}` });
    const track = { preset, cycler, material, capacity: 0, samples, count: 0,
      line: new THREE.Line(new THREE.BufferGeometry(), material),
      marker: new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)),
        new THREE.PointsMaterial({ color, size: 7, sizeAttenuation: false, depthTest: false })),
      label: this.label(preset.title.replace('Earth–Moon · ', '').replace(' · ', ' ')) };
    track.label.style.color = color;
    track.line.frustumCulled = false; track.marker.frustumCulled = false; track.marker.renderOrder = 5;
    this.scene.add(track.line, track.marker); this.tracks.set(preset.id, track);
    this.write(track, true);
  }
  append(id) { this.write(this.tracks.get(id)); }
  write(track, rebuild = false) {
    const n = track.samples.length;
    if (n > track.capacity) {
      track.capacity = Math.max(1024, track.capacity * 2, n);
      track.line.geometry.dispose(); track.line.geometry = new THREE.BufferGeometry();
      track.line.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(track.capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
      track.line.geometry.setAttribute('epoch', new THREE.BufferAttribute(new Float32Array(track.capacity), 1).setUsage(THREE.DynamicDrawUsage)); rebuild = true;
    }
    const positions = track.line.geometry.attributes.position, epochs = track.line.geometry.attributes.epoch;
    const from = rebuild ? 0 : track.count;
    for (let i = from; i < n; i++) { const [t, s] = track.samples[i]; positions.array.set(position(s, t, this.frame), i * 3); epochs.array[i] = t; }
    positions.addUpdateRange(from * 3, (n - from) * 3); epochs.addUpdateRange(from, n - from);
    positions.needsUpdate = epochs.needsUpdate = true; track.count = n; track.line.geometry.setDrawRange(0, n);
  }
  remove(id) {
    const t = this.tracks.get(id); if (!t) return;
    for (const object of [t.line, t.marker]) { this.scene.remove(object); object.geometry.dispose(); object.material.dispose(); }
    t.label.remove();
    this.tracks.delete(id);
  }
  resize() {
    const { width, height } = this.host.getBoundingClientRect();
    if (!width || !height) return;
    const aspect = width / height;
    const ratio = Math.min(1, this.camera.aspect) / Math.min(1, aspect);
    this.camera.position.sub(this.focus).multiplyScalar(ratio).add(this.focus);
    this.renderer.setSize(width, height); this.camera.aspect = aspect; this.camera.updateProjectionMatrix();
    this.syncCamera();
  }
  syncCamera() {
    this.controls.target.copy(this.focus);
    this.controls.setCamera(this.camera);
    this.controls.update();
    this.scene.updateMatrixWorld(true);
    this.camera.updateMatrixWorld();
  }
  setPivotMode(mode) {
    this.pivotMode = mode;
    const pane = this.host.closest('.orbit-pane');
    if (!pane) return;
    for (const button of pane.querySelectorAll('[data-fit]')) button.setAttribute('aria-pressed', String(button.dataset.fit === mode));
    const names = { system: 'System', earth: 'Earth', moon: 'Moon', selected: 'Selected paths', custom: 'Custom' };
    pane.querySelector('.pivot-label').textContent = `Pivot: ${names[mode]}`;
  }
  fit(mode = 'selected') {
    this.setPivotMode(mode);
    // System overview includes the complete lunar circle and all five points.
    let center = new THREE.Vector3(.08, 0, 0), radius = 1.2;
    if (mode === 'earth') { center.set(0, 0, 0); radius = .14; }
    if (mode === 'moon') {
      center.fromArray(bodyPosition(1, this.time, this.frame)); radius = .045;
      this.followPosition = center.clone();
    }
    if (mode === 'selected' && this.tracks.size) {
      const bounds = new THREE.Box3();
      for (const t of this.tracks.values()) for (let i = 0; i < t.count; i++) {
        if (t.samples[i][0] > this.time + this.horizon) break;
        // Include the segment crossing the fade boundary, but not invisible history.
        if (!t.cycler && i + 1 < t.count && t.samples[i + 1][0] <= this.time - t.material.uniforms.history.value) continue;
        bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(t.line.geometry.attributes.position, i));
      }
      if (!bounds.isEmpty()) { center = bounds.getCenter(new THREE.Vector3()); radius = Math.max(.025, bounds.getSize(new THREE.Vector3()).length() / 2); }
    }
    this.focus.copy(center); this.camera.up.set(0, 1, 0);
    this.camera.position.copy(center).add(new THREE.Vector3(0, -1.4 * radius, 2.7 * radius).divideScalar(Math.min(1, this.camera.aspect)));
    this.camera.near = radius / 10000; this.camera.far = Math.max(10000, radius * 100);
    this.camera.updateProjectionMatrix(); this.syncCamera();
  }
  xy() { const distance = this.camera.position.distanceTo(this.focus); this.camera.up.set(0, 1, 0); this.camera.position.copy(this.focus).add(new THREE.Vector3(0, 0, distance)); this.syncCamera(); }
  placeLabel(label, point, occupied, offsets = [0]) {
    const v = point.clone().project(this.camera), x = (v.x + 1) / 2 * this.host.clientWidth, y = (1 - v.y) / 2 * this.host.clientHeight;
    const offset = offsets.find(dy => y + dy > 0 && y + dy < this.host.clientHeight - 25 &&
      !occupied.some(p => Math.abs(p[0] - x) < 100 && Math.abs(p[1] - y - dy) < 20));
    const width = Math.min(160, label.textContent.length * 6 + 12);
    const visible = v.z > -1 && v.z < 1 && x > 0 && x < this.host.clientWidth - width && offset !== undefined;
    label.hidden = !visible;
    if (visible) { label.style.transform = `translate(${x + 10}px,${y + offset - 8}px)`; occupied.push([x, y + offset]); }
  }
  render(time, horizon, buffers, showPoints) {
    this.time = time; this.horizon = horizon;
    this.moon.position.fromArray(bodyPosition(1, time, this.frame));
    // Keep a selected Moon pivot attached to the moving Moon in inertial view.
    // Translate the live gesture and its starting pose together, even mid-drag.
    if (this.pivotMode === 'moon' && !this.followPosition.equals(this.moon.position)) {
      const delta = this.moon.position.clone().sub(this.followPosition);
      this.controls.translateFrame(delta); this.controls.copyFocus(this.focus);
      this.followPosition.copy(this.moon.position);
    }
    this.camera.updateMatrixWorld();
    const occupied = []; this.placeLabel(this.earthLabel, this.earth.position, occupied);
    this.placeLabel(this.moonLabel, this.moon.position, occupied);
    for (const e of this.equilibria) {
      e.marker.visible = showPoints; e.label.hidden = true;
      e.marker.position.fromArray(position(e.state, time, this.frame));
      if (showPoints) this.placeLabel(e.label, e.marker.position, occupied, [0, -24, 24, -48, 48]);
    }
    for (const [id, t] of this.tracks) {
      const buffer = buffers.get(id)?.buffer;
      t.material.uniforms.now.value = time; t.material.uniforms.horizon.value = horizon;
      // Late-selected orbits remain hidden until they catch up to the shared epoch.
      const ready = buffer && (buffer.available >= time || buffer.terminal);
      t.marker.visible = !!ready; t.label.hidden = true;
      if (ready) {
        const epoch = buffer.terminal ? Math.min(time, buffer.available) : time;
        const p = position(buffer.stateAt(epoch), epoch, this.frame);
        t.marker.position.fromArray(p); this.placeLabel(t.label, t.marker.position, occupied);
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}

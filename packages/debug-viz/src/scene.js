import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { rotatingToInertial } from '@cislunar/dynamics';

const MINT = 0x85e5c5, AMBER = 0xe9ba75;

export class OrbitScene {
  constructor(host) {
    this.host = host;
    this.labelsHost = host.querySelector('#scene-labels');
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x0b111b);
    this.renderer.domElement.setAttribute('aria-label', 'Orbit viewport');
    host.prepend(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.00001, 100);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(1, -1, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.screenSpacePanning = true;
    this.scene.add(new THREE.AmbientLight(0xc6d8f3, 1.2));
    const light = new THREE.DirectionalLight(0xffffff, 2.5); light.position.set(-3, -4, 6); this.scene.add(light);
    this.content = new THREE.Group(); this.scene.add(this.content);
    this.labels = [];
    this.frame = 'rotating'; this.index = 0; this.view = '3d'; this.focus = 'orbit';
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(host);
    this.resize();
  }
  resize() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height; this.camera.updateProjectionMatrix();
  }
  clear() {
    for (const child of [...this.content.children]) {
      child.traverse(object => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach(m => m.dispose()); else object.material?.dispose();
      });
      this.content.remove(child);
    }
    this.labelsHost.replaceChildren(); this.labels = [];
    this.path = null; this.trail = null; this.grid = null;
  }
  label(text, object, kind = '') {
    const element = document.createElement('span'); element.className = `scene-label ${kind}`;
    element.textContent = text; this.labelsHost.append(element); this.labels.push({ element, object });
  }
  dot(color, size) {
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]);
    const dot = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false }));
    dot.renderOrder = 5; this.content.add(dot); return dot;
  }
  setResult(result) {
    this.clear(); this.result = result; this.index = 0;
    const radii = [result.preset.system.primaryRadiusKm, result.preset.system.secondaryRadiusKm];
    const names = result.preset.bodies;
    this.bodies = radii.map((r, i) => {
      const isSun = names[i] === 'Sun';
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(r / result.preset.system.lengthKm, 40, 24),
        new THREE.MeshStandardMaterial({ color: isSun ? 0xe9b964 : names[i] === 'Earth' ? 0x4b83aa : 0x9ba6b5,
          roughness: 0.95, emissive: isSun ? 0x845015 : 0x060a10, emissiveIntensity: isSun ? 0.7 : 0.15 }));
      this.content.add(mesh);
      const marker = this.dot(isSun ? 0xe9b964 : 0xa8c2df, 4); this.label(names[i], mesh, 'body');
      return { mesh, marker };
    });
    this.points = Object.entries(result.points).map(([name, xyz]) => {
      const marker = this.dot(AMBER, 5); this.label(name, marker); return { marker, xyz };
    });
    const lineGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.baseline = new THREE.Line(lineGeometry, new THREE.LineDashedMaterial({ color: 0x40536b, dashSize: 0.004, gapSize: 0.004, transparent: true, opacity: 0.4 }));
    this.content.add(this.baseline);
    this.craft = this.dot(0xc8ffeb, 8); this.label('S/C', this.craft, 'craft');
    this.rebuildPath(); this.fit('orbit'); this.setTime(0);
  }
  rebuildPath() {
    for (const path of [this.path, this.trail]) if (path) {
      this.content.remove(path); path.geometry.dispose(); path.material.dispose();
    }
    const states = this.frame === 'rotating' ? this.result.states : this.result.inertialStates;
    const coordinates = new Float32Array(this.result.times.length * 3);
    for (let i = 0; i < this.result.times.length; i++) coordinates.set(states.subarray(i * 6, i * 6 + 3), i * 3);
    const pathGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(coordinates, 3));
    pathGeometry.setAttribute('sampleTime', new THREE.BufferAttribute(Float32Array.from(this.result.times), 1));
    this.path = new THREE.Line(pathGeometry, new THREE.ShaderMaterial({
      uniforms: { playbackTime: { value: this.result.times[this.index] ?? 0 },
        forecastEnd: { value: this.result.finalTime }, grey: { value: new THREE.Color(0xb3b3b3) } },
      vertexShader: `attribute float sampleTime;
        uniform float playbackTime;
        uniform float forecastEnd;
        varying float lookAhead;
        void main() {
          lookAhead = clamp((sampleTime-playbackTime) / max(forecastEnd-playbackTime, 0.000000001), 0.0, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `uniform vec3 grey;
        varying float lookAhead;
        void main() {
          gl_FragColor = vec4(grey, 0.55 * pow(1.0-lookAhead, 1.5));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    }));
    const trailGeometry = this.path.geometry.clone();
    // Age coloring stays on the GPU: moving the playhead only updates one uniform.
    this.trail = new THREE.Line(trailGeometry, new THREE.ShaderMaterial({
      uniforms: { playbackTime: { value: this.result.times[this.index] ?? 0 },
        historyStart: { value: this.result.times[0] },
        oldColor: { value: new THREE.Color(0x398c70) }, newColor: { value: new THREE.Color(MINT) } },
      vertexShader: `attribute float sampleTime;
        uniform float playbackTime;
        uniform float historyStart;
        varying float recency;
        void main() {
          recency = clamp((sampleTime-historyStart) / max(playbackTime-historyStart, 0.000000001), 0.0, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `uniform vec3 oldColor;
        uniform vec3 newColor;
        varying float recency;
        void main() {
          gl_FragColor = vec4(mix(oldColor, newColor, recency * recency), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    }));
    this.path.renderOrder = 1; this.trail.renderOrder = 2;
    this.content.add(this.path, this.trail);
  }
  updateTrajectory(result, index) {
    this.result = result;
    this.rebuildPath(); this.setTime(index);
  }
  position(xyz, time) {
    return this.frame === 'rotating' ? xyz : rotatingToInertial([...xyz, 0, 0, 0], { angle: time, angularRate: 1 }).slice(0, 3);
  }
  setTime(index) {
    if (!this.result) return;
    this.index = index;
    const time = this.result.times[index], mu = this.result.preset.system.mu;
    const positions = [[-mu, 0, 0], [1 - mu, 0, 0]].map(xyz => this.position(xyz, time));
    this.bodies.forEach((body, i) => { body.mesh.position.fromArray(positions[i]); body.marker.position.copy(body.mesh.position); });
    this.points.forEach(p => p.marker.position.fromArray(this.position(p.xyz, time)));
    this.baseline.geometry.attributes.position.setXYZ(0, ...positions[0]);
    this.baseline.geometry.attributes.position.setXYZ(1, ...positions[1]);
    this.baseline.geometry.attributes.position.needsUpdate = true; this.baseline.computeLineDistances();
    const states = this.frame === 'rotating' ? this.result.states : this.result.inertialStates;
    this.craft.position.fromArray(states, index * 6); this.trail.geometry.setDrawRange(0, index + 1);
    this.path.geometry.setDrawRange(index, this.result.times.length - index);
    this.path.material.uniforms.playbackTime.value = time;
    this.trail.material.uniforms.playbackTime.value = time;
  }
  setFrame(frame) {
    this.frame = frame;
    if (!this.result) return;
    this.rebuildPath(); this.setTime(this.index); this.fit(this.focus);
  }
  fit(focus = this.focus) {
    if (!this.result) return;
    this.focus = focus;
    const bounds = new THREE.Box3();
    const states = this.frame === 'rotating' ? this.result.states : this.result.inertialStates;
    for (let i = 0; i < states.length; i += 6) bounds.expandByPoint(new THREE.Vector3(states[i], states[i + 1], states[i + 2]));
    const mu = this.result.preset.system.mu;
    if (focus === 'system') {
      // Include full primary/marker motion so the overview remains useful while playing.
      if (this.frame === 'inertial') {
        bounds.expandByPoint(new THREE.Vector3(-1.2, -1.2, 0)); bounds.expandByPoint(new THREE.Vector3(1.2, 1.2, 0));
      } else for (const xyz of [[-mu, 0, 0], [1 - mu, 0, 0], ...Object.values(this.result.points)]) bounds.expandByPoint(new THREE.Vector3(...xyz));
    } else {
      const bodyIndex = this.result.preset.focusBody ?? 1;
      const body = this.position([bodyIndex === 0 ? -mu : 1-mu, 0, 0], this.result.times[this.index]);
      const system = this.result.preset.system;
      const radius = (bodyIndex === 0 ? system.primaryRadiusKm : system.secondaryRadiusKm) / system.lengthKm;
      bounds.expandByPoint(new THREE.Vector3(...body).addScalar(radius));
      bounds.expandByPoint(new THREE.Vector3(...body).addScalar(-radius));
    }
    this.center = bounds.getCenter(new THREE.Vector3());
    this.radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.00001);
    this.controls.target.copy(this.center);
    const distance = this.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.55 / Math.min(this.camera.aspect, 1);
    const vectors = { '3d': [0.6, -1, 0.75], xy: [0, 0, 1], xz: [0, -1, 0], yz: [1, 0, 0] };
    this.camera.up.set(0, this.view === 'xy' ? 1 : 0, this.view === 'xy' ? 0 : 1);
    this.camera.position.copy(this.center).add(new THREE.Vector3(...vectors[this.view]).normalize().multiplyScalar(distance));
    // Preserve depth precision when zoomed to a 100 km lunar orbit. A near
    // plane five orders below the fitted scale lets grid lines fight body surfaces.
    this.camera.near = Math.max(this.radius / 100, 1e-7); this.camera.far = Math.max(distance * 100, 100);
    this.camera.updateProjectionMatrix(); this.camera.lookAt(this.center);
    this.controls.minDistance = this.radius * 0.015; this.controls.maxDistance = Math.max(distance * 30, 10);
    this.controls.enableRotate = this.view === '3d'; this.controls.update();
    if (this.grid) { this.content.remove(this.grid); this.grid.geometry.dispose(); this.grid.material.dispose(); }
    this.grid = new THREE.GridHelper(this.radius * 9, 36, 0x273c50, 0x1c2a3a);
    // In satellite close-ups use a floor beneath the body/arc rather than a
    // plane cutting through the body's equator and obscuring its lower hemisphere.
    const gridZ = focus === 'orbit' && this.result.preset.focusBody !== undefined ? bounds.min.z-this.radius*0.1 : 0;
    this.grid.rotation.x = Math.PI / 2; this.grid.position.set(this.center.x, this.center.y, gridZ);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.5; this.content.add(this.grid);
  }
  setCamera(view) { this.view = view; this.fit(); }
  render() {
    this.controls.update(); this.renderer.render(this.scene, this.camera);
    const width = this.host.clientWidth, height = this.host.clientHeight;
    const point = new THREE.Vector3();
    for (const { element, object } of this.labels) {
      object.getWorldPosition(point); point.project(this.camera);
      const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2;
      const visible = point.z >= -1 && point.z <= 1 && x > 5 && x < width - 35 && y > 130 && y < height - 80;
      element.style.display = visible ? '' : 'none'; element.style.left = `${x}px`; element.style.top = `${y}px`;
    }
  }
  dispose() { this.resizeObserver.disconnect(); this.controls.dispose(); this.clear(); this.renderer.dispose(); }
}

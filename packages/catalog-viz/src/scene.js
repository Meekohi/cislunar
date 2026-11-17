import * as THREE from 'three';
import { PivotControls } from '@cislunar/view-controls';
import { DISPLAY_SCALE as SCALE, moonBasis, multiply, hermite, padPosition } from '@cislunar/catalog';
import { lagrangePoints, EARTH_MOON } from '@cislunar/dynamics';

export const COLORS = { LEO: '#57dcb7', MEO: '#e9bd69', GEO: '#88adff', HEO: '#ca91eb' };
export const LAUNCH_COLOR = '#ff9f5a';
// Rockets (modeled vehicle, rocket bodies): larger yellow markers drawn beneath satellite markers.
export const ROCKET_COLOR = '#ffd84a', ROCKET_SIZE = 13;
// Satellites whose displayed position still comes from the launch model (not yet in sync with their tracked orbit).
export const LAUNCH_MODE_COLOR = '#c59bff';
const IDENTITY = [1,0,0,0,1,0,0,0,1];
export class CatalogScene {
  constructor(host, moon, sun) {
    this.host = host; this.moonEphemeris = moon; this.sunEphemeris = sun; this.frame = 'inertial'; this.tracks = new Map(); this.labels = []; this.pads = new Map();
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#080f17');
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.camera = new THREE.PerspectiveCamera(43, 1, .000001, 1000);
    // Near/far span 1e-6..1000 display units (sub-metre to beyond the Moon). A linear depth
    // buffer cannot separate km-scale offsets near Earth at that ratio, so markers flickered
    // against the Earth mesh; logarithmic depth keeps relative precision at every scale.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true }); this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement); this.renderer.domElement.setAttribute('aria-label', 'Real satellite catalog in three dimensions');
    this.camera.position.set(0,-.07,.08); this.focus = new THREE.Vector3();
    // Hidden gizmos still need scene-graph matrix updates after camera rebases.
    this.controls = new PivotControls(this.camera, this.renderer.domElement, this.scene);
    this.controls.setGizmosVisible(false);
    this.controls.enableAnimations = false; this.controls.enableFocus = false;
    this.controls.cursorZoom = true;
    this.controls.setMouseAction('ZOOM', 'WHEEL', 'CTRL');
    this.controls.minDistance = 1e-6; this.controls.maxDistance = 100;
    this.interacting = false;
    this.controls.addEventListener('start', () => { this.interacting = true; this.scene.updateMatrixWorld(true); });
    this.controls.addEventListener('end', () => { this.interacting = false; });
    this.controls.setMouseAction('PAN', 1); this.controls.setMouseAction('PAN', 0, 'SHIFT');
    this.controls.unsetMouseAction('WHEEL', 'SHIFT'); this.controls.unsetMouseAction(1, 'SHIFT');
    this.controls.addEventListener('change', () => this.controls.copyFocus(this.focus));
    this.scene.add(new THREE.AmbientLight('#9eb4cd', 1.3));
    this.light = new THREE.DirectionalLight('white', 3); this.scene.add(this.light);
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(6378.1363/SCALE, 64, 40), new THREE.MeshStandardMaterial({ color: '#376780', roughness: 1 })); this.root.add(this.earth);
    const wire = new THREE.Mesh(new THREE.SphereGeometry(6385/SCALE, 24, 12), new THREE.MeshBasicMaterial({ color: '#74a7bb', wireframe: true, transparent: true, opacity: .09, depthWrite: false })); this.root.add(wire);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(1737.4/SCALE, 40, 28), new THREE.MeshStandardMaterial({ color: '#969a9e', roughness: 1 })); this.root.add(this.moon);
    this.addLabel('Earth', this.earth); this.addLabel('Moon', this.moon);
    this.controls.pickContext = () => {
      this.scene.updateMatrixWorld(true);
      const normal = this.frame === 'rotating' || !this.basis ? new THREE.Vector3(0, 0, 1) :
        new THREE.Vector3(...this.basis.slice(6, 9));
      return {
        bodies: [{ name: 'earth', center: this.earth.getWorldPosition(new THREE.Vector3()), radius: 6378.1363 / SCALE },
          { name: 'moon', center: this.moon.getWorldPosition(new THREE.Vector3()), radius: 1737.4 / SCALE }],
        plane: new THREE.Plane(normal, 0),
      };
    };
    this.controls.onPivot = ({ name, point }) => {
      this.followMoon = name === 'moon';
      this.followPosition = this.followMoon ? point.clone() : null;
    };
    const lunarPoints = moon.source.samples.filter((_,i) => i%2===0).map(r => new THREE.Vector3(r[1]/SCALE,r[2]/SCALE,r[3]/SCALE));
    this.moonOrbit = new THREE.Points(new THREE.BufferGeometry().setFromPoints(lunarPoints), new THREE.PointsMaterial({ color: '#8fa7bc', size: 1.8, sizeAttenuation: false, transparent: true, opacity: .5 })); this.root.add(this.moonOrbit);
    this.lagrange = Object.entries(lagrangePoints(EARTH_MOON)).map(([name,state]) => {
      const marker = this.marker('#819cac', 4); this.root.add(marker); this.addLabel(`${name} ≈`, marker, 'muted'); return { state, marker };
    });
    const equator = Array.from({length:181},(_,i)=>new THREE.Vector3(Math.cos(i*Math.PI/90)*42164/SCALE,Math.sin(i*Math.PI/90)*42164/SCALE,0));
    this.equator = new THREE.Line(new THREE.BufferGeometry().setFromPoints(equator), new THREE.LineBasicMaterial({ color: '#203345', transparent:true, opacity:.6 })); this.root.add(this.equator);
    this.observer = new ResizeObserver(()=>this.resize()); this.observer.observe(host); this.fit('earth');
  }
  // Markers render in the transparent pass after paths (renderOrder) so a path line at the
  // same depth never paints over its own marker. They skip the depth test (a sprite near the
  // limb would be half-clipped by Earth); when their centre is behind Earth or the Moon they
  // are drawn faded instead (see render), and their labels get the 'behind' style.
  marker(color, size = 7) {
    const points=new THREE.Points(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3)), new THREE.PointsMaterial({color,size,sizeAttenuation:false,transparent:true,depthTest:false}));
    points.renderOrder=2; return points;
  }
  addLabel(text, object, cls = '') {
    const el=document.createElement('span'); el.className=`scene-label ${cls}`; el.textContent=text; this.host.append(el);
    const entry={el,object}; this.labels.push(entry); return entry;
  }
  // launchIds: one float per object, the index of its launch group or -1.
  catalog(objects, launchIds = new Float32Array(objects.length).fill(-1)) {
    this.objects = objects; this.launchIds = launchIds; this.highlighted = -1;
    const count=objects.length, geometry=new THREE.BufferGeometry(), colors=new Float32Array(count*3), groups=new Float32Array(count);
    objects.forEach((o,i)=>{ new THREE.Color(COLORS[o.group]).toArray(colors,i*3); groups[i]=['LEO','MEO','GEO','HEO'].indexOf(o.group); });
    geometry.setAttribute('launch',new THREE.BufferAttribute(launchIds,1));
    for(const key of ['position','velocity','nextPosition','nextVelocity']) geometry.setAttribute(key,new THREE.BufferAttribute(new Float32Array(count*3),3));
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3)); geometry.setAttribute('group',new THREE.BufferAttribute(groups,1)); geometry.setAttribute('valid',new THREE.BufferAttribute(new Float32Array(count),1));
    // Earth/Moon occlusion is analytic in the shader (depthTest off) so that a highlighted
    // launch group stays faintly visible behind the bodies instead of drawing through them.
    this.material = new THREE.ShaderMaterial({transparent:true,depthWrite:false,depthTest:false,vertexColors:true,
      uniforms:{fraction:{value:0},duration:{value:1},groups:{value:new THREE.Vector4(1,1,1,1)},size:{value:2.8*this.renderer.getPixelRatio()},selected:{value:-1},accent:{value:new THREE.Color(LAUNCH_COLOR)},cameraLocal:{value:new THREE.Vector3()},moonLocal:{value:new THREE.Vector3()},earthRadius:{value:6378.1363/SCALE},moonRadius:{value:1737.4/SCALE}},
      vertexShader:`attribute vec3 velocity; attribute vec3 nextPosition; attribute vec3 nextVelocity; attribute float group; attribute float valid; attribute float launch;
        uniform float fraction; uniform float duration; uniform vec4 groups; uniform float size; uniform float selected; uniform vec3 accent;
        uniform vec3 cameraLocal; uniform vec3 moonLocal; uniform float earthRadius; uniform float moonRadius;
        varying vec3 tint; varying float show; varying float alpha;
        float behind(vec3 p,vec3 center,float radius){vec3 d=p-cameraLocal;float len=length(d);d/=len;vec3 oc=center-cameraLocal;float t=dot(oc,d);
          if(t<=0.||t>=len)return 0.;vec3 q=oc-t*d;return dot(q,q)<radius*radius?1.:0.;}
        void main(){float u=fraction;float u2=u*u;float u3=u2*u;
          vec3 p=(2.*u3-3.*u2+1.)*position+(u3-2.*u2+u)*duration*velocity+(-2.*u3+3.*u2)*nextPosition+(u3-u2)*duration*nextVelocity;
          bool hit=selected>-.5&&abs(launch-selected)<.5;
          show=valid*(hit?1.:(group<.5?groups.x:group<1.5?groups.y:group<2.5?groups.z:groups.w));
          float hidden=max(behind(p,vec3(0.),earthRadius),behind(p,moonLocal,moonRadius));
          tint=hit?accent:color;alpha=hit?(hidden>.5?.22:1.):selected>-.5?.3:.86;
          if(hidden>.5&&!hit)show=0.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);gl_PointSize=hit?size*(hidden>.5?1.3:1.9):size;}`,
      fragmentShader:`varying vec3 tint;varying float show;varying float alpha;void main(){float r=length(gl_PointCoord-vec2(.5));if(show<.5||r>.5)discard;gl_FragColor=vec4(tint,alpha*smoothstep(.5,.25,r));}`});
    this.cloud=new THREE.Points(geometry,this.material); this.cloud.frustumCulled=false; this.root.add(this.cloud);
  }
  batch(pair) {
    this.pair=pair; this.cloud.visible=true; const geometry=this.cloud.geometry;
    for(let i=0;i<this.objects.length;i++) {
      geometry.attributes.valid.array[i]=pair.a.valid[i]&&pair.b.valid[i]?1:0;
      for(let k=0;k<3;k++) {
        geometry.attributes.position.array[i*3+k]=pair.a.states[i*6+k]/SCALE;
        geometry.attributes.velocity.array[i*3+k]=pair.a.states[i*6+k+3]/SCALE;
        geometry.attributes.nextPosition.array[i*3+k]=pair.b.states[i*6+k]/SCALE;
        geometry.attributes.nextVelocity.array[i*3+k]=pair.b.states[i*6+k+3]/SCALE;
      }
    }
    for(const attribute of Object.values(geometry.attributes)) attribute.needsUpdate=true;
    this.material.uniforms.duration.value=(pair.b.time-pair.a.time)/1000;
  }
  highlightLaunch(index) { this.highlighted=index; if(this.material)this.material.uniforms.selected.value=index; }
  // pads: [{key,lat,lon,text,emphasis,pulse}] — markers sit on the rotating Earth.
  setPads(pads) {
    const keep=new Set(pads.map(p=>p.key));
    for(const [key,pad] of this.pads)if(!keep.has(key)){this.root.remove(pad.marker);pad.marker.geometry.dispose();pad.marker.material.dispose();pad.label.el.remove();this.labels=this.labels.filter(l=>l!==pad.label);this.pads.delete(key);}
    for(const pad of pads){
      let entry=this.pads.get(pad.key);
      if(!entry){const marker=this.marker(LAUNCH_COLOR,6);this.root.add(marker);entry={marker,label:this.addLabel('',marker,'pad-label')};this.pads.set(pad.key,entry);}
      Object.assign(entry,pad);entry.label.el.textContent=pad.text;entry.label.el.classList.toggle('emphasis',!!pad.emphasis);
    }
  }
  filter(groups) { this.visibleGroups=groups; this.material?.uniforms.groups.value.set(...['LEO','MEO','GEO','HEO'].map(g=>groups.has(g)?1:0)); }
  setTrack(id, name, samples, color='#83ffd0', { altitude=false, rocket=false, dashed=false }={}) {
    this.removeTrack(id);
    const marker=this.marker(rocket?ROCKET_COLOR:color,rocket?ROCKET_SIZE:7); if(rocket)marker.renderOrder=1;
    this.root.add(marker); const label=this.addLabel(name,marker,'selected-label'); label.el.style.color=rocket?ROCKET_COLOR:color;
    // Dashed tracks (idealized references) are drawn in full, in their colour, with a dash every ~6 h.
    const material=dashed?new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{now:{value:0},horizon:{value:3600},tint:{value:new THREE.Color(color)}},
      vertexShader:`#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float epoch;varying float t;void main(){t=epoch;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader:`#include <logdepthbuf_pars_fragment>
        uniform vec3 tint;varying float t;void main(){
        #include <logdepthbuf_fragment>
        if(fract(t/21600.)>.55)discard;gl_FragColor=vec4(tint,.55);}`}):new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{now:{value:0},horizon:{value:3600}},
      vertexShader:`#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float epoch;varying float t;void main(){t=epoch;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader:`#include <logdepthbuf_pars_fragment>
        uniform float now;uniform float horizon;varying float t;void main(){
        #include <logdepthbuf_fragment>
        float d=t-now;if(abs(d)>horizon)discard;
        if(d>0.)gl_FragColor=vec4(.7,.75,.8,.55*pow(max(0.,1.-d/horizon),1.5));
        else gl_FragColor=vec4(mix(vec3(.09,.38,.27),vec3(.37,1.,.70),exp(d/horizon)),.85);}`});
    const line=new THREE.LineSegments(new THREE.BufferGeometry(),material); line.frustumCulled=false; this.scene.add(line);
    const track={id,name,altitude,samples,marker,label,line,material,color:rocket?ROCKET_COLOR:color,baseColor:rocket?ROCKET_COLOR:color,origin:samples[0]?.[0]??0}; this.tracks.set(id,track); this.writeTrack(track);
  }
  writeTrack(track) {
    const positions=[],epochs=[];
    const convert=(time,state)=> {
      const p=this.frame==='rotating'?multiply(moonBasis(this.moonEphemeris.stateAt(time)),state):state;
      return [p[0]/SCALE,p[1]/SCALE,p[2]/SCALE];
    };
    for(let i=1;i<track.samples.length;i++) {
      const a=track.samples[i-1],b=track.samples[i];
      if(!a[1]||!b[1]||a[0]<this.moonEphemeris.start||b[0]>this.moonEphemeris.end)continue;
      positions.push(...convert(...a),...convert(...b)); epochs.push((a[0]-track.origin)/1000,(b[0]-track.origin)/1000);
    }
    track.line.geometry.dispose(); track.line.geometry=new THREE.BufferGeometry();
    track.line.geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3)); track.line.geometry.setAttribute('epoch',new THREE.Float32BufferAttribute(epochs,1));
  }
  // Recolour a track's marker and label (e.g. launch mode -> normal), only when it changes.
  setTrackColor(id, color) {
    const t=this.tracks.get(id); if(!t||t.color===color)return;
    t.color=color; t.marker.material.color.set(color); t.label.el.style.color=color;
  }
  removeTrack(id) {
    const t=this.tracks.get(id); if(!t)return;
    this.root.remove(t.marker); this.scene.remove(t.line); t.marker.geometry.dispose();t.marker.material.dispose();t.line.geometry.dispose();t.material.dispose();t.label.el.remove();
    this.labels=this.labels.filter(l=>l!==t.label);this.tracks.delete(id);
  }
  setFrame(frame) { this.frame=frame;for(const track of this.tracks.values())this.writeTrack(track); }
  displayPosition(position) { return this.frame==='rotating'?multiply(this.basis,position):position; }
  syncCamera() {
    // setCamera rebases Arcball's internal pivot even when the public target
    // equals its previous value (e.g. Earth -> pan/zoom -> Earth again).
    this.controls.target.copy(this.focus);this.controls.setCamera(this.camera);
    this.controls.update();this.scene.updateMatrixWorld(true);this.camera.updateMatrixWorld();
  }
  fit(target) {
    this.followMoon=target==='moon'||target==='lunar';this.followPosition=null;
    let center=new THREE.Vector3(),radius=.045;
    if(target==='geo')radius=.14;
    if(target==='transfer')radius=.27;
    if(target==='high')radius=.8;
    if(target==='system'){center.set(.1,0,0);radius=1.3;}
    if(target==='moon'&&this.moonState){center.fromArray(this.displayPosition(this.moonState)).multiplyScalar(1/SCALE);radius=.018;}
    if(target==='lunar'&&this.moonState){center.fromArray(this.displayPosition(this.moonState)).multiplyScalar(1/SCALE);radius=.13;}
    this.focus.copy(center); this.controls.target.copy(center);
    const distance=radius/Math.sin(THREE.MathUtils.degToRad(this.camera.fov/2))/Math.min(1,this.camera.aspect||1);
    this.camera.up.set(0,0,1);this.camera.position.copy(center).add(new THREE.Vector3(0,-.7,1).normalize().multiplyScalar(distance));this.syncCamera();
  }
  xy() { const distance=this.camera.position.distanceTo(this.focus); this.camera.up.set(0,1,0);this.camera.position.copy(this.focus).add(new THREE.Vector3(0,0,distance));this.syncCamera(); }
  resize() { const {width,height}=this.host.getBoundingClientRect();this.camera.aspect=width/Math.max(1,height);this.camera.updateProjectionMatrix();this.renderer.setSize(width,height); }
  state(index,time=this.time) {
    if(!this.pair?.a.valid[index]||!this.pair.b.valid[index])return null;
    return hermite(this.pair.a.states,this.pair.b.states,(time-this.pair.a.time)/1000,(this.pair.b.time-this.pair.a.time)/1000,index*6);
  }
  occluded(world) {
    const ray=world.clone().sub(this.camera.position),distance=ray.length();ray.normalize();
    for(const [body,radius] of [[this.earth,6378.1363/SCALE],[this.moon,1737.4/SCALE]]) {
      const delta=body.getWorldPosition(new THREE.Vector3()).sub(this.camera.position),along=delta.dot(ray);
      if(along>0&&along<distance&&delta.lengthSq()-along*along<radius*radius)return true;
    }
    return false;
  }
  pick(clientX,clientY) {
    const rect=this.renderer.domElement.getBoundingClientRect();let best=9,index=-1;
    this.objects?.forEach((object,i)=>{
      if(!this.visibleGroups.has(object.group)&&!(this.highlighted>-1&&this.launchIds[i]===this.highlighted))return;const state=this.state(i);if(!state)return;
      const world=new THREE.Vector3().fromArray(this.displayPosition(state)).multiplyScalar(1/SCALE),p=world.clone().project(this.camera);
      if(p.z< -1||p.z>1)return;
      const distance=Math.hypot((p.x+1)*rect.width/2+rect.left-clientX,(1-p.y)*rect.height/2+rect.top-clientY);
      if(distance<best&&!this.occluded(world)){best=distance;index=i;}
    });return index;
  }
  render(time,horizon,states) {
    this.time=time; this.moonState=this.moonEphemeris.stateAt(time); this.basis=moonBasis(this.moonState);
    const basis=this.frame==='rotating'?this.basis:IDENTITY;
    this.root.matrixAutoUpdate=false;this.root.matrix.set(basis[0],basis[1],basis[2],0,basis[3],basis[4],basis[5],0,basis[6],basis[7],basis[8],0,0,0,0,1);
    if(this.followMoon){
      const position=new THREE.Vector3().fromArray(this.displayPosition(this.moonState)).multiplyScalar(1/SCALE);
      if(this.followPosition&&!this.followPosition.equals(position)){const delta=position.clone().sub(this.followPosition);this.controls.translateFrame(delta);this.controls.copyFocus(this.focus);}
      this.followPosition=position;
    }
    this.moon.position.fromArray(this.moonState).multiplyScalar(1/SCALE);
    this.light.position.fromArray(this.displayPosition(this.sunEphemeris.stateAt(time))).normalize();
    const distance=Math.hypot(...this.moonState.slice(0,3));
    const inverse=[this.basis[0],this.basis[3],this.basis[6],this.basis[1],this.basis[4],this.basis[7],this.basis[2],this.basis[5],this.basis[8]];
    for(const {state,marker} of this.lagrange)marker.position.fromArray(multiply(inverse,[state[0]+EARTH_MOON.mu,state[1],state[2]])).multiplyScalar(distance/SCALE);
    this.root.updateMatrixWorld(true);
    const behind=marker=>{const b=this.occluded(marker.getWorldPosition(new THREE.Vector3()));marker.material.opacity=b?.3:1;marker.userData.behind=b;return b;};
    for(const {marker} of this.lagrange){marker.visible=this.lagrangeVisible!==false;behind(marker);}
    for(const pad of this.pads.values()){
      // The display Earth is a sphere of equatorial radius; lift WGS-84 pads 15 km
      // above it so high-latitude sites are not hidden inside the mesh.
      const p=padPosition(pad.lat,pad.lon,time),r=Math.hypot(...p),k=(6378.1363+15)/r/SCALE;
      pad.marker.position.set(p[0]*k,p[1]*k,p[2]*k);
      pad.marker.material.size=(pad.emphasis?8:5)+(pad.pulse??0)*(6+4*Math.sin(performance.now()/180));
      pad.marker.updateMatrixWorld();behind(pad.marker);
    }
    if(this.material){this.root.updateMatrixWorld(true);this.material.uniforms.cameraLocal.value.copy(this.root.worldToLocal(this.camera.position.clone()));this.material.uniforms.moonLocal.value.copy(this.moon.position);}
    if(this.pair)this.material.uniforms.fraction.value=Math.max(0,Math.min(1,(time-this.pair.a.time)/(this.pair.b.time-this.pair.a.time)));
    for(const [id,track] of this.tracks) {
      const state=states.get(id);track.line.visible=true;
      if(state){track.marker.position.fromArray(state).multiplyScalar(1/SCALE);track.marker.updateMatrixWorld();}
      track.marker.visible=!!state;if(state)behind(track.marker);
      // Second line: altitude above a spherical Earth and inertial (Earth-centred J2000) speed.
      if(track.altitude){const text=state?`${track.name}\n${Math.round(Math.hypot(state[0],state[1],state[2])-6378.137).toLocaleString()} km · ${Math.hypot(state[3],state[4],state[5]).toFixed(2)} km/s`:track.name;
        if(track.label.el.textContent!==text){track.label.el.textContent=text;track.label.el.classList.toggle('two-line',!!state);}}
      track.material.uniforms.now.value=(time-track.origin)/1000;track.material.uniforms.horizon.value=horizon/1000;
    }
    this.renderer.render(this.scene,this.camera);
    const rect=this.host.getBoundingClientRect(),used=[];
    for(const {el,object} of this.labels) {
      const world=object.getWorldPosition(new THREE.Vector3()),p=world.clone().project(this.camera);
      const hide=!object.visible||p.z>1||p.z< -1||Math.abs(p.x)>1||Math.abs(p.y)>1;
      el.hidden=hide;if(hide)continue;
      // Objects behind Earth or the Moon keep their label, styled as 'behind'.
      el.classList.toggle('behind',object!==this.earth&&object!==this.moon&&this.occluded(world));
      let x=(p.x+1)*rect.width/2+9,y=(1-p.y)*rect.height/2-10;
      // Labels can be one or two lines tall; reserve their measured height.
      const height=el.offsetHeight||14,clash=()=>used.some(q=>Math.abs(q[0]-x)<130&&y<q[1]+q[2]+3&&q[1]<y+height+3);
      for(let attempt=0;attempt<5&&clash();attempt++)y+=height+4;
      // A label with no free slot (e.g. a bunched satellite train) is hidden rather than overprinted.
      if(clash()){el.hidden=true;continue;}
      used.push([x,y,height]);el.style.transform=`translate(${Math.min(rect.width-el.offsetWidth-5,Math.max(5,x))}px,${Math.min(rect.height-20,Math.max(5,y))}px)`;
    }
  }
}

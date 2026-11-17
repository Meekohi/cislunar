import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Plane, Ray, Scene, Vector3 } from 'three';
import { pickPivot, PivotControls } from '../pivot-controls.js';

const close = (a, b) => assert.ok(a.distanceTo(b) < 1e-10, `${a.toArray()} != ${b.toArray()}`);
test('body picking selects the nearest center; empty space picks the orbital plane', () => {
  const camera = new PerspectiveCamera(); camera.position.set(0, 0, 5);
  const ray = new Ray(camera.position, new Vector3(0, 0, -1));
  const plane = new Plane(new Vector3(0, 0, 1), 0), focus = new Vector3();
  const bodies = [{ name: 'earth', center: focus, radius: 1 },
    { name: 'moon', center: new Vector3(0, 0, 2), radius: .2 }];
  const picked = pickPivot(ray, bodies, plane, camera, focus);
  assert.equal(picked.name, 'moon'); close(picked.point, bodies[1].center);
  ray.direction.set(.5, 0, -1).normalize();
  close(pickPivot(ray, bodies, plane, camera, focus).point, new Vector3(2.5, 0, 0));
});

test('edge-on, behind-eye and distant plane hits use a finite focus-depth fallback', () => {
  const camera = new PerspectiveCamera(); camera.position.set(0, 0, 5);
  const ray = new Ray(camera.position, new Vector3(.2, 0, -1).normalize());
  for (const plane of [new Plane(new Vector3(0, 1, 0), 0),
    new Plane(new Vector3(0, 0, 1), -6), new Plane(new Vector3(0, 0, 1), 1000)]) {
    close(pickPivot(ray, [], plane, camera, new Vector3()).point, new Vector3(1, 0, 0));
  }
});

test('off-axis rotation keeps the pivot at the same pixel and tracking translates the drag baseline', () => {
  const camera = new PerspectiveCamera(43, 1, .001, 100);
  camera.position.set(0, -2, 4);
  const scene = new Scene(), controls = new PivotControls(camera, null, scene);
  scene.updateMatrixWorld(true); camera.updateMatrixWorld();
  controls.updateMatrixState();
  controls.rotationPivot = new Vector3(.7, .2, 0);
  const projected = controls.rotationPivot.clone().project(camera);
  const axis = new Vector3(0, 1, 0), turn = () => controls.applyTransformMatrix(controls.rotate(axis, .6));
  turn(); camera.updateMatrixWorld();
  close(controls.rotationPivot.clone().project(camera), projected);
  const pose = camera.position.clone(), delta = new Vector3(.02, -.1, .01);
  controls.translateFrame(delta);
  turn(); camera.updateMatrixWorld(); // Next pointermove still uses the drag's starting pose.
  close(camera.position, pose.add(delta));
  close(controls.rotationPivot.clone().project(camera), projected);
});

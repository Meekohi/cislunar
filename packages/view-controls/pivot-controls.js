import { Matrix4, Plane, Raycaster, Sphere, Vector2, Vector3 } from 'three';
import { ArcballControls } from 'three/addons/controls/ArcballControls.js';

// Bodies win over the orbital plane; pick the nearest visible sphere, but use
// its center rather than the surface intersection as the rotation pivot.
export function pickPivot(ray, bodies, plane, camera, focus) {
  let nearest = Infinity, selected;
  for (const { name, center, radius } of bodies) {
    const hit = ray.intersectSphere(new Sphere(center, radius), new Vector3());
    const distance = hit ? hit.distanceTo(ray.origin) : Infinity;
    if (distance < nearest) { nearest = distance; selected = { name, point: center.clone() }; }
  }
  if (selected) return selected;
  const distance = camera.position.distanceTo(focus);
  const hit = ray.intersectPlane(plane, new Vector3());
  // An edge-on plane has no useful depth under the cursor. Also reject hits
  // behind the eye or many view-depths away, where tiny drags become huge orbits.
  if (Math.abs(ray.direction.dot(plane.normal)) > .05 && hit &&
      hit.distanceTo(ray.origin) > camera.near && hit.distanceTo(ray.origin) < 10 * distance) {
    return { name: 'custom', point: hit };
  }
  const fallback = new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), focus);
  return { name: 'custom', point: ray.intersectPlane(fallback, new Vector3()) ?? focus.clone() };
}

/**
 * Arcball with an independently picked rotation pivot and a translating frame.
 * The hidden gizmo remains on the optical axis for pan/zoom. Rotating camera AND
 * gizmo about the picked point preserves framing without a lookAt() snap.
 *
 * Three 0.187.0 integration: the underscored drag snapshots below are internal
 * Arcball state. Keep this adapter isolated and run its geometric/browser
 * regressions when upgrading Three. Rebasing via setCamera during a drag loses
 * the starting pose; translating both snapshots instead keeps the gesture live.
 */
export class PivotControls extends ArcballControls {
  onSinglePanStart(event, operation) {
    if (this.enabled && operation === 'ROTATE' && this.pickContext) {
      this.object.updateMatrixWorld();
      const rect = this.domElement.getBoundingClientRect(), ray = new Raycaster();
      ray.setFromCamera(new Vector2(2 * (event.clientX - rect.left) / rect.width - 1,
        1 - 2 * (event.clientY - rect.top) / rect.height), this.object);
      const { bodies, plane } = this.pickContext();
      const picked = pickPivot(ray.ray, bodies, plane, this.object, this._gizmos.position);
      this.rotationPivot = picked.point;
      this.onPivot?.(picked);
    }
    super.onSinglePanStart(event, operation);
  }

  rotate(axis, angle) {
    if (!this.rotationPivot) return super.rotate(axis, angle);
    const p = this.rotationPivot;
    const transform = new Matrix4().makeTranslation(p.x, p.y, p.z)
      .multiply(new Matrix4().makeRotationAxis(axis, -angle))
      .multiply(new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    return { camera: transform, gizmos: transform };
  }

  copyFocus(target) { return target.copy(this._gizmos.position); }

  translateFrame(delta) {
    this.object.position.add(delta);
    this._gizmos.position.add(delta);
    this.target.add(delta); this._currentTarget.add(delta);
    this.rotationPivot?.add(delta);
    const translation = new Matrix4().makeTranslation(delta.x, delta.y, delta.z);
    this._cameraMatrixState.premultiply(translation);
    this._gizmoMatrixState.premultiply(translation);
    this.object.updateMatrixWorld(); this._gizmos.updateMatrixWorld();
  }
}

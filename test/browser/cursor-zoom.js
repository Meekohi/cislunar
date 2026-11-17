import { expect } from '@playwright/test';
import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';

function cameraFrom(state) {
  const camera=new PerspectiveCamera(state.fov,state.aspect,state.near,state.far);
  camera.position.fromArray(state.position);camera.quaternion.fromArray(state.quaternion);camera.updateMatrixWorld();
  return camera;
}
export function screenPosition(point,state,box) {
  const projected=new Vector3().fromArray(point).project(cameraFrom(state));
  return [box.x+(projected.x+1)*box.width/2,box.y+(1-projected.y)*box.height/2];
}
export async function checkCursorZoom(page,canvas,readState) {
  const box=await canvas.boundingBox(),initial=await readState(),camera=cameraFrom(initial);
  const cursor=[Math.round(box.x+.71*box.width),Math.round(box.y+.36*box.height)];
  const ndc=new Vector2(2*(cursor[0]-box.x)/box.width-1,1-2*(cursor[1]-box.y)/box.height);
  const plane=new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()),new Vector3().fromArray(initial.focus));
  const ray=new Raycaster();ray.setFromCamera(ndc,camera);
  const anchor=ray.ray.intersectPlane(plane,new Vector3()).toArray();
  await page.mouse.move(...cursor);
  // Same world point must remain beneath the cursor over several direction
  // reversals, including a touchpad-style Ctrl-wheel pinch.
  for(const delta of [-240,-120,120,240,-180,180]) {
    const before=await readState();await page.mouse.wheel(0,delta);
    await expect.poll(async()=>JSON.stringify((await readState()).position)).not.toBe(JSON.stringify(before.position));
    const after=await readState(),actual=screenPosition(anchor,after,box);
    expect(Math.hypot(actual[0]-cursor[0],actual[1]-cursor[1])).toBeLessThan(.1);
  }
  await canvas.dispatchEvent('wheel',{clientX:cursor[0],clientY:cursor[1],deltaY:-125,ctrlKey:true,deltaMode:0});
  const pinched=await readState();expect(pinched.fov).toBe(initial.fov);
  expect(new Vector3().fromArray(pinched.position).distanceTo(new Vector3().fromArray(initial.position))).toBeGreaterThan(1e-7);
  const actual=screenPosition(anchor,pinched,box);expect(Math.hypot(actual[0]-cursor[0],actual[1]-cursor[1])).toBeLessThan(.1);
  await canvas.dispatchEvent('wheel',{clientX:cursor[0],clientY:cursor[1],deltaY:125,ctrlKey:true,deltaMode:0});
  // A paused frame must not snap back on the next animation frame.
  await page.waitForTimeout(150);
  const restored=await readState();
  expect(new Vector3().fromArray(restored.position).distanceTo(new Vector3().fromArray(initial.position))).toBeLessThan(1e-8);
  return {anchor,cursor,box};
}

import { expect } from '@playwright/test';
import { screenPosition } from './cursor-zoom.js';

function closePose(a, b, relative = false) {
  for (let i = 0; i < 3; i++) {
    expect(a.position[i] - (relative ? a.moon[i] : 0)).toBeCloseTo(b.position[i] - (relative ? b.moon[i] : 0), 9);
  }
  a.quaternion.forEach((v, i) => expect(v).toBeCloseTo(b.quaternion[i], 9));
}

export async function checkPickedRotation(page, canvas, read, body, panButton) {
  const box = await canvas.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  // Move the body off-axis first. Picking it must not recenter the camera.
  await page.mouse.move(x, y); await page.mouse.down({ button: panButton });
  await page.mouse.move(x + 60, y + 25, { steps: 5 }); await page.mouse.up({ button: panButton });
  const initial = await read(), center = body === 'moon' ? initial.moon : [0, 0, 0];
  const pixel = screenPosition(center, initial, box);
  await page.mouse.move(...pixel); await page.mouse.down();
  const pressed = await read(); closePose(pressed, initial);
  pressed.rotationPivot.forEach((v, i) => expect(v).toBeCloseTo(center[i], 9));
  await page.mouse.move(pixel[0] + 65, pixel[1] + 50, { steps: 8 });
  const dragged = await read(), projected = screenPosition(center, dragged, box);
  expect(Math.hypot(projected[0] - pixel[0], projected[1] - pixel[1])).toBeLessThan(.1);
  expect(dragged.position).not.toEqual(initial.position);
  await page.mouse.up(); await page.waitForTimeout(150);
  closePose(await read(), dragged);
}

export async function checkPlaneRotation(page, canvas, read) {
  const box = await canvas.boundingBox(), cursor = [Math.round(box.x + .73 * box.width), Math.round(box.y + .32 * box.height)];
  const initial = await read();
  await page.mouse.move(...cursor); await page.mouse.down();
  const pressed = await read(); closePose(pressed, initial);
  // Call this from the rotating XY view, whose Earth–Moon plane is z=0.
  expect(pressed.rotationPivot[2]).toBeCloseTo(0, 10);
  const pixel = screenPosition(pressed.rotationPivot, pressed, box);
  expect(Math.hypot(pixel[0] - cursor[0], pixel[1] - cursor[1])).toBeLessThan(.1);
  await page.mouse.move(cursor[0] - 80, cursor[1] + 60, { steps: 8 });
  const dragged = await read(), projected = screenPosition(pressed.rotationPivot, dragged, box);
  expect(Math.hypot(projected[0] - cursor[0], projected[1] - cursor[1])).toBeLessThan(.1);
  await page.mouse.up(); await page.waitForTimeout(150); closePose(await read(), dragged);
}

export async function checkMovingMoonDrag(page, canvas, read, play) {
  const box = await canvas.boundingBox(), pixel = screenPosition((await read()).moon, await read(), box);
  await page.mouse.move(...pixel); await page.mouse.down();
  await page.mouse.move(pixel[0] + 60, pixel[1] + 40, { steps: 8 });
  const dragged = await read();
  // Toggle playback without releasing the held pointer or moving it off canvas.
  await play.evaluate(el => el.click());
  await expect.poll(async () => {
    const state = await read(); return Math.hypot(...state.moon.map((v, i) => v - dragged.moon[i]));
  }).toBeGreaterThan(.001);
  closePose(await read(), dragged, true); // Tracking must work while pointer is held still.
  await page.mouse.move(pixel[0] + 70, pixel[1] + 50);
  await page.mouse.move(pixel[0] + 60, pixel[1] + 40);
  closePose(await read(), dragged, true); // Next move must also use the translated baseline.
  await play.evaluate(el => el.click());
  const held = await read(); await page.mouse.up(); await page.waitForTimeout(200);
  closePose(await read(), held); // Pausing first isolates the release discontinuity.
}

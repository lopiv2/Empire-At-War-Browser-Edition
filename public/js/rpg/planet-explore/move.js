// HITO 2 - planar movement math for the explore walker.
//
// Convention mirrors pilotStep() in public/js/game/shooter.js:
// forward is (cos yaw, sin yaw) and a positive strafe (D key) moves toward
// the screen right: dx = cy*f + sy*s, dy = sy*f - cy*s.
//
// Zero dependencies on purpose: unit-testable in Node.
export function stepPlane(x, y, yaw, fwd, strafe, speed, dt) {
  const l = Math.hypot(fwd, strafe);
  const f = l > 1 ? fwd / l : fwd;
  const s = l > 1 ? strafe / l : strafe;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  return { x: x + (cy * f + sy * s) * speed * dt, y: y + (sy * f - cy * s) * speed * dt };
}

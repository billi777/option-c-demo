// Back to Explore from a room photograph: where Walk mode starts (pure maths, no DOM, no Three.js: unit-tested in Node).
//
// The camera stays where the selected photograph was taken and keeps looking the same way. The saved camera is never
// changed: if the exact standing position is not walkable (outside the room outline, too close to a wall, no floor
// underneath, no headroom) the nearest walkable spot in the same room is used, the viewing direction is kept, and the
// adjustment is reported to the caller. Nothing here knows about any particular property.
import { vfovFromHfov } from './photoview.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Walk yaw / pitch (radians) that look along the saved camera's direction (walk forward = (-sin yaw, 0, -cos yaw)). */
export function entryPose(cam, aspect, [fovMin, fovMax], fovDefault = null) {
  const d = [cam.target[0] - cam.position[0], cam.target[1] - cam.position[1], cam.target[2] - cam.position[2]];
  const n = Math.hypot(...d) || 1;
  const u = d.map((v) => v / n);
  const vfov = vfovFromHfov(cam.hfov_deg, aspect);
  // Walk mode uses the property's default vertical FOV when it has one (Back to Explore never re-derives it from the photograph);
  // otherwise the photograph's own vertical FOV, held within the Walk range.
  const fov = fovDefault != null ? clamp(fovDefault, fovMin, fovMax) : clamp(vfov, fovMin, fovMax);
  return { dir: u, yaw: Math.atan2(-u[0], -u[2]), pitch: clamp(Math.asin(clamp(u[1], -1, 1)), -1.45, 1.45), vfov, fov, fovClamped: fovDefault == null && Math.abs(fov - vfov) > 1e-6 };
}

export function pointInPolys(x, z, polys) {
  let inside = false;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  }
  return inside;
}

export function edgeDistance(x, z, polys) {
  let best = Infinity;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, az] = poly[j], [bx, bz] = poly[i];
      const dx = bx - ax, dz = bz - az;
      const L = dx * dx + dz * dz;
      const t = L ? clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1) : 0;
      best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
    }
  }
  return best;
}

/**
 * The exact spot if it is walkable, else the nearest walkable one (rings of growing radius), else null.
 *   polys   the room outline rings in glTF x/z (null outdoors: only isFree is tested)
 *   isFree  (x, z) => bool: floor underneath at the right height, headroom, clear of walls (the caller's collision test)
 */
export function findWalkableSpot([x0, z0], { polys = null, isFree, exactMargin = 0.12, movedMargin = 0.3, maxRadius = 4, step = 0.1 }) {
  const okAt = (x, z, margin) => (!polys || (pointInPolys(x, z, polys) && edgeDistance(x, z, polys) >= margin)) && isFree(x, z);
  if (okAt(x0, z0, exactMargin)) return { x: x0, z: z0, moved: false, distance: 0 };
  for (let r = step; r <= maxRadius + 1e-9; r += step) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * r) / step));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const x = x0 + r * Math.cos(a), z = z0 + r * Math.sin(a);
      if (okAt(x, z, movedMargin)) return { x, z, moved: true, distance: r };
    }
  }
  return null;
}

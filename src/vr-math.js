// VR mode maths (ADR 0055). Pure (no DOM, no Three.js, no WebXR): where to put the visitor after a teleport or a snap turn.
const DEG = Math.PI / 180;
export const SNAP_DEG = 30;
export const MAX_TELEPORT_M = 12;

/** Quaternion [x, y, z, w] for a rotation about +Y. */
export const yawQuat = (yawRad) => [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)];
/** Rotate [x, y, z] about +Y (the same convention as Three.js rotation.y). */
export const rotY = (p, yawRad) => { const c = Math.cos(yawRad), s = Math.sin(yawRad); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };

/**
 * The offset to give XRReferenceSpace.getOffsetReferenceSpace so that a visitor standing at the middle of the play space is at `feet` in the model,
 * turned by `yawRad`: world = Rot(yaw) * xrPose + feet, so the offset transform is the inverse: rotation -yaw, position -Rot(-yaw) * feet.
 * `eyeLift` raises the origin when the device only has a seated ('local') reference space, so eyes are at standing height.
 */
export function offsetTransform(feet, yawRad, eyeLift = 0) {
  const pos = rotY([feet[0], feet[1] + eyeLift, feet[2]], -yawRad);
  return { position: [-pos[0], -pos[1], -pos[2]], orientation: yawQuat(-yawRad) };
}
/** Where a head-pose point in the play space ends up in the model (the inverse of offsetTransform; used to test it). */
export const worldOf = (xr, feet, yawRad, eyeLift = 0) => { const r = rotY(xr, yawRad); return [r[0] + feet[0], r[1] + feet[1] + eyeLift, r[2] + feet[2]]; };

/** A teleport target is valid when the ray's first hit is a floor-like surface (facing up), close enough, and flat enough. */
export function validTeleport(hit, origin, { maxDist = MAX_TELEPORT_M, minUp = 0.85 } = {}) {
  if (!hit?.point || !hit.normal) return { ok: false, reason: 'nothing there' };
  if (hit.normal[1] < minUp) return { ok: false, reason: 'not a floor' };
  const d = Math.hypot(hit.point[0] - origin[0], hit.point[1] - origin[1], hit.point[2] - origin[2]);
  if (d > maxDist) return { ok: false, reason: 'too far' };
  return { ok: true };
}
/** Yaw (radians) after a snap turn of the thumbstick: one step per push, in the direction pushed. */
export const snapYaw = (yawRad, axisX, step = SNAP_DEG) => yawRad - Math.sign(axisX) * step * DEG;
/** Is VR available from the browser's answer? Only when the session type is supported. */
export const vrAvailable = async (xr) => { try { return !!xr && typeof xr.isSessionSupported === 'function' && (await xr.isSessionSupported('immersive-vr')) === true; } catch { return false; } };

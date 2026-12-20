// The best place to stand and the best way to look in a room (ADR 0060). Pure plan geometry (metres, glTF x/z; no DOM, no Three.js), so it runs
// in Node. A photographer's rule of thumb: stand back against one side, look across the longest part of the room towards its windows and
// furniture, and never let a wall or a tall wardrobe fill one side of the picture.
import { pointInPolys } from './walkspot.js';

export const FAN = 0.87;           // half angle judged, radians (50 degrees: a wide screen's view plus some of the tour's slow pan)
const RAYS = 15, YAWS = 32, FAR = 6, NEAR = 1.25;
const key = (p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;

/** The outline of a room given as polygons that share edges (triangles): the edges that belong to one polygon only. */
export function outline(polys) {
  const seen = new Map();
  for (const poly of polys) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], k = [key(a), key(b)].sort().join('|');
    if (seen.has(k)) seen.set(k, null); else seen.set(k, [a, b]);
  }
  return [...seen.values()].filter(Boolean);
}

/** Distance along (dx, dz) from (x, z) to the nearest segment, or Infinity. */
export function rayDistance(x, z, dx, dz, segments) {
  let best = Infinity;
  for (const [[ax, az], [bx, bz]] of segments) {
    const ex = bx - ax, ez = bz - az, det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-12) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / det, u = ((ax - x) * dz - (az - z) * dx) / det;
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t;
  }
  return best;
}

const segDistance = (x, z, [[ax, az], [bx, bz]]) => {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
};
const edges = (ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]]);

/**
 * polys: the room's floor; things: [{ ring: [[x, z], ...], height }] furniture footprints; windows: [[x, z], ...] points on the room's glazing.
 * Returns candidates best first, the best few directions of every spot: [{ x, z, yaw, score, clear, near }]. yaw as in walk.js (0 looks down -z, forward = (-sin, -cos)).
 */
export const bestViews = (polys, opts) => finish(bestViewSteps(polys, opts));

/** Run a generator to its end and return its result. */
export function finish(gen) {
  let s = gen.next();
  while (!s.done) s = gen.next();
  return s.value;
}

/** The same search in small steps (one standing point each), so the viewer can do it in the browser's spare time without a stutter. */
export function* bestViewSteps(polys, { things = [], windows = [], step = 0.35, margin = 0.45, eye = 1.5, count = 48, perSpot = 3 } = {}) {
  const walls = outline(polys);
  if (!walls.length) return [];
  const tall = things.filter((t) => t.height > eye - 0.15).flatMap((t) => edges(t.ring));
  const low = things.filter((t) => t.height > 0.2);
  const sight = [...walls, ...tall];
  const xs = walls.flatMap((s) => [s[0][0], s[1][0]]), zs = walls.flatMap((s) => [s[0][1], s[1][1]]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const spots = (m, clear) => {
    const out = [];
    for (let x = x0 + m; x <= x1 - m + 1e-9; x += step) for (let z = z0 + m; z <= z1 - m + 1e-9; z += step) {
      if (!pointInPolys(x, z, polys) || walls.some((s) => segDistance(x, z, s) < m - 1e-9)) continue;
      if (low.some((t) => pointInPolys(x, z, [t.ring]) || edges(t.ring).some((s) => segDistance(x, z, s) < clear))) continue;
      out.push([x, z]);
    }
    return out;
  };
  let at = spots(margin, 0.3);
  if (!at.length) at = spots(Math.min(margin, 0.3), 0.1);              // a small, full room: stand closer to things
  yield;
  const mids = things.filter((t) => t.height > 0.3).map((t) => ({ x: t.ring.reduce((s, p) => s + p[0], 0) / t.ring.length, z: t.ring.reduce((s, p) => s + p[1], 0) / t.ring.length,
    w: Math.sqrt(Math.max(0.05, Math.abs(t.ring.reduce((s, p, i) => { const q = t.ring[(i + 1) % t.ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2))) }));
  const total = mids.reduce((s, t) => s + t.w, 0) || 1;
  const inView = (x, z, yaw, px, pz) => {
    const dx = px - x, dz = pz - z, d = Math.hypot(dx, dz);
    return d > 0.9 && (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / d > Math.cos(FAN * 0.85);
  };
  const out = [];
  for (const [x, z] of at) {
    const n = YAWS * 4, ring = Array.from({ length: n }, (_, k) => { const a = (2 * Math.PI * k) / n; return Math.min(FAR, rayDistance(x, z, -Math.sin(a), -Math.cos(a), sight)); });
    const dirs = [];
    for (let k = 0; k < YAWS; k++) {
      const yaw = (2 * Math.PI * k) / YAWS;
      let sum = 0, near = 0;
      for (let r = 0; r < RAYS; r++) {
        const a = yaw - FAN + (2 * FAN * r) / (RAYS - 1), d = ring[((Math.round((a / (2 * Math.PI)) * n) % n) + n) % n];
        sum += d; if (d < NEAR) near++;
      }
      const clear = sum / RAYS;
      const seen = mids.reduce((s, t) => s + (inView(x, z, yaw, t.x, t.z) ? t.w : 0), 0) / total;
      const glass = windows.length ? windows.filter(([wx, wz]) => inView(x, z, yaw, wx, wz)).length / windows.length : 0;
      const score = clear - 4 * (near / RAYS) + 1.2 * seen + 0.8 * glass;
      dirs.push({ x, z, yaw, score, clear, near: near / RAYS });
    }
    dirs.sort((a, b) => b.score - a.score || a.yaw - b.yaw);
    const keep = [];                                   // clearly different directions, so a small room can also look out through its doorway
    for (const d of dirs) if (keep.length < perSpot && keep.every((q) => Math.cos(q.yaw - d.yaw) < 0.75)) keep.push(d);
    out.push(...keep);
    yield;
  }
  return out.sort((a, b) => b.score - a.score || a.x - b.x || a.z - b.z || a.yaw - b.yaw).slice(0, count);
}

/** Plan rectangle of a furniture item (viewer manifest: position in glTF metres, rotation about +y, dims in mm, scale_x). */
export function itemRing(item, dims) {
  const a = ((item.rotation_deg || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), w = (dims[0] / 2000) * (item.scale_x || 1), d = dims[1] / 2000;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => [item.position[0] + x * c + z * s, item.position[2] - x * s + z * c]);
}

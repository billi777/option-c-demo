// Room sizes and tape measure maths (ADR 0047). Pure (no DOM, no Three.js) so it runs in Node tests. All lengths are metres in the
// viewer's glTF frame. Every figure shown from this is approximate, from the preliminary model, not for construction.

export const APPROX_NOTE = 'Approximate, from preliminary model, not for construction';

/** Convex hull (Andrew's monotone chain) of [x, z] points. */
export function convexHull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** Smallest-area rectangle round a set of [x, z] points: { w, l (w <= l), angle (rad of the long side) }. */
export function orientedBox(points) {
  const hull = convexHull(points);
  if (hull.length < 2) return { w: 0, l: 0, angle: 0 };
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(ang), s = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of hull) { const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const du = u1 - u0, dv = v1 - v0, area = du * dv;
    if (!best || area < best.area - 1e-9) best = { area, du, dv, ang };
  }
  const long = best.du >= best.dv;
  return { w: Math.min(best.du, best.dv), l: Math.max(best.du, best.dv), angle: long ? best.ang : best.ang + Math.PI / 2 };
}

/** Main width x length of a room from its plan polygons (the viewer manifest's minimap `polys`: lists of [x, z] points). */
export function roomDims(polys) {
  const pts = [];
  for (const poly of polys) for (const p of poly) pts.push([p[0], p[1]]);
  const b = orientedBox(pts);
  return { w: b.w, l: b.l };
}

export const fmtArea = (a) => `${a.toFixed(1)} m\u00b2`;
export const fmtDims = (d) => `${d.l.toFixed(2)} \u00d7 ${d.w.toFixed(2)} m`;
/** "3.42 m · 342 cm" */
export const formatDistance = (m) => `${m.toFixed(2)} m \u00b7 ${Math.round(m * 100)} cm`;

export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Closest point on segment a-b to p (3D). */
export function closestOnSegment(p, a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  let t = l2 > 0 ? ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
}

/** Is the segment along a world axis (within 1 degree)? Triangle diagonals are not, wall / floor / opening edges nearly always are. */
export function axisAligned(a, b) {
  const d = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2])];
  const l = Math.hypot(...d);
  return l > 1e-9 && Math.max(...d) / l >= 0.99985;
}

/**
 * Snap a hit point to the hit triangle: its nearest corner within `tol`, else the nearest point on one of its axis-aligned edges within
 * `tol` * 0.6, else the point itself. tri = [[x,y,z] x3] (world). Returns { point, kind: 'corner' | 'edge' | 'free' }.
 */
export function snapToTriangle(point, tri, tol) {
  let best = null;
  for (const v of tri) { const d = dist3(point, v); if (d <= tol && (!best || d < best.d)) best = { d, point: v }; }
  if (best) return { point: [...best.point], kind: 'corner' };
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3];
    if (!axisAligned(a, b)) continue;
    const c = closestOnSegment(point, a, b), d = dist3(point, c);
    if (d <= tol * 0.6 && (!best || d < best.d)) best = { d, point: c };
  }
  return best ? { point: best.point, kind: 'edge' } : { point: [...point], kind: 'free' };
}

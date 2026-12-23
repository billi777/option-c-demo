// "Sun in each room" maths (ADR 0094). Pure (no DOM, no Three.js): runs in Node. For the 15th of each month, every quarter of an hour, a line is drawn from points on each window's glass
// towards the sun; the step counts for the room when at least a quarter of one of its windows is in the sun and the sun is not almost edge-on to the glass.
import { insidePoly, sunSteps } from './sungarden-math.js';
export const STEP_MIN = 15, MIN_EL = 5, GRAZE = 0.1, PART = 0.25;

/** A box tree over triangles (Float32Array of corners, 9 numbers each): hit(o, d) -> is anything in the way of the ray from o along d? */
export function shadeTree(tris) {
  const n = Math.floor(tris.length / 9), order = Uint32Array.from({ length: n }, (_, i) => i), nodes = [], mid = (i, a) => tris[i * 9 + a] + tris[i * 9 + 3 + a] + tris[i * 9 + 6 + a];
  const build = (from, to) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let k = from; k < to; k++) for (let c = 0; c < 9; c++) { const v = tris[order[k] * 9 + c], a = c % 3; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
    const at = nodes.push({ lo, hi, from, to, left: -1, right: -1 }) - 1; if (to - from <= 6) return at;
    const a = [0, 1, 2].sort((x, y) => (hi[y] - lo[y]) - (hi[x] - lo[x]))[0], part = order.slice(from, to).sort((p, q) => mid(p, a) - mid(q, a)); order.set(part, from); const m = (from + to) >> 1; nodes[at].left = build(from, m); nodes[at].right = build(m, to); return at;
  };
  if (n) build(0, n);
  const ray = (i, o, d) => { const k = i * 9, e1x = tris[k + 3] - tris[k], e1y = tris[k + 4] - tris[k + 1], e1z = tris[k + 5] - tris[k + 2], e2x = tris[k + 6] - tris[k], e2y = tris[k + 7] - tris[k + 1], e2z = tris[k + 8] - tris[k + 2], px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) return false;
    const tx = o[0] - tris[k], ty = o[1] - tris[k + 1], tz = o[2] - tris[k + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) return false; const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; return v >= 0 && u + v <= 1 && (e2x * qx + e2y * qy + e2z * qz) / det > 1e-4; };
  const stack = new Int32Array(128);
  return { size: n, hit(o, d) { if (!n) return false; let s = 0; stack[s++] = 0; while (s) { const b = nodes[stack[--s]]; let t0 = 0, t1 = Infinity, ok = true; for (let a = 0; a < 3; a++) { if (Math.abs(d[a]) < 1e-12) { if (o[a] < b.lo[a] || o[a] > b.hi[a]) { ok = false; break; } continue; } let p = (b.lo[a] - o[a]) / d[a], q = (b.hi[a] - o[a]) / d[a]; if (p > q) [p, q] = [q, p]; if (p > t0) t0 = p; if (q < t1) t1 = q; if (t0 > t1) { ok = false; break; } } if (!ok) continue; if (b.left < 0) { for (let k = b.from; k < b.to; k++) if (ray(order[k], o, d)) return true; } else { stack[s++] = b.left; stack[s++] = b.right; } } return false; } };
}

/** The sheet of glass of one window: corners [[x, y, z] ...] of an upright or sloping rectangle -> { c, n, pts } with a 4 x 3 grid of points, or null. n points to neither side yet. */
export function pane(corners) {
  if (corners.length < 3) return null; const sub = (a, b) => a.map((v, i) => v - b[i]), len = (a) => Math.hypot(...a), c = [0, 1, 2].map((i) => corners.reduce((s, p) => s + p[i], 0) / corners.length);
  let n = [0, 0, 0]; const a = sub(corners[1], corners[0]); for (const p of corners.slice(2)) { const b = sub(p, corners[0]), x = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; if (len(x) > len(n)) n = x; } if (len(n) < 1e-9) return null; n = n.map((v) => v / len(n));
  const flat = Math.hypot(n[0], n[2]); if (flat < 0.05) return null; const u = [n[2] / flat, 0, -n[0] / flat], v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], us = corners.map((p) => dot(sub(p, c), u)), vs = corners.map((p) => dot(sub(p, c), v)), range = (x) => [Math.min(...x), Math.max(...x)], [u0, u1] = range(us), [v0, v1] = range(vs), pts = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const s = u0 + ((i + 0.5) / 4) * (u1 - u0), t = v0 + ((j + 0.5) / 3) * (v1 - v0); pts.push(c.map((x, k) => x + u[k] * s + v[k] * t)); } return { c, n, pts, area: (u1 - u0) * (v1 - v0) };
}
/** Which room a pane lights, with its normal turned outwards: rooms [{ id, polys }] of its floor. null: between two rooms, or in none. */
export function lights(p, rooms) {
  const f = Math.hypot(p.n[0], p.n[2]), at = (s, far) => { for (const d of far) { const x = p.c[0] + (s * d * p.n[0]) / f, z = p.c[2] + (s * d * p.n[2]) / f, r = rooms.find((q) => q.polys.some((g) => insidePoly(x, z, g))); if (r) return r.id; } return null; }, near = [0.25, 0.4, 0.6], over = [0.9, 1.2, 1.5]; let a = at(1, near), b = at(-1, near); if (!a && !b) { a = at(1, over); b = at(-1, over); }      // a window over the stairs lights the landing beside them
  return !!a === !!b ? null : a ? { room: a, n: p.n.map((v) => -v) } : { room: b, n: p.n };
}
/** Hours per room for one day. windows: [{ room, n, pts }]; steps: sunSteps(). -> { room: { hours, mid } }, mid = the middle of its sunny time (UK clock). */
export function roomHours(windows, tree, steps, stepMin = STEP_MIN) {
  const out = {}; for (const w of windows) out[w.room] ??= { hours: 0, sum: 0, n: 0 };
  for (const s of steps) { const lit = new Set(); for (const w of windows) { if (lit.has(w.room) || w.n[0] * s.dir[0] + w.n[1] * s.dir[1] + w.n[2] * s.dir[2] < GRAZE) continue; let k = 0; const need = Math.ceil(w.pts.length * PART); for (const p of w.pts) { if (!tree.hit([p[0] + w.n[0] * 0.02, p[1] + w.n[1] * 0.02, p[2] + w.n[2] * 0.02], s.dir)) k++; if (k >= need) { lit.add(w.room); break; } } } for (const r of lit) { out[r].hours += stepMin / 60; out[r].sum += s.hour; out[r].n++; } }
  return Object.fromEntries(Object.entries(out).map(([r, v]) => [r, { hours: Math.round(v.hours * 4) / 4, mid: v.n ? v.sum / v.n : null }]));
}
export const monthSteps = (y, m, northDeg, latDeg) => sunSteps({ y, m, d: 15, northDeg, latDeg, stepMin: STEP_MIN, minEl: MIN_EL });
export const partOfDay = (h) => (h == null ? null : h < 11 ? 'in the morning' : h < 14.5 ? 'around midday' : h < 17.5 ? 'in the afternoon' : 'in the evening');
const about = (h) => (h === 0 ? 'none' : h < 1 ? 'under 1 hour' : `about ${Math.round(h * 2) / 2} ${h > 0.75 && h < 1.25 ? 'hour' : 'hours'}`);
/** A short line. months: [{ hours, mid } x 12] or null (no outside window); m: 1..12 */
export function line(months, m, names) {
  if (!months) return 'No outside window.'; const now = months[m - 1], best = months.reduce((b, x, i) => (x.hours > months[b].hours ? i : b), 0); if (!months[best].hours) return 'No direct sun in any month.';
  return `${names[m - 1]}: ${about(now.hours)}${now.hours ? ` a day, mostly ${partOfDay(now.mid)}` : ''}. ${best === m - 1 ? 'This is its sunniest month.' : `Most in ${names[best]}: ${about(months[best].hours)}.`}`;
}

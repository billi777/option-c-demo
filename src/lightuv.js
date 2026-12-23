// Where every flat face of the building sits in the Realistic light map (ADR 0084). Pure arithmetic on triangles: the baker and the viewer both run it, so no
// layout has to be stored and the two always agree. Coplanar, connected triangles of an element form one patch; patches are packed in rows, tallest first.
const PAD = 2, EPS = 1e-4;

/** tris: Float32Array of world positions (9 a triangle) -> [{ tris:[index...], n, u, v, min:[u,v], size:[w,h] }] */
export function patches(pos) {
  const n = pos.length / 9, planes = new Map(), out = [];
  const key = (x, y, z) => `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
  for (let t = 0; t < n; t++) {
    const o = t * 9, ax = pos[o], ay = pos[o + 1], az = pos[o + 2], bx = pos[o + 3] - ax, by = pos[o + 4] - ay, bz = pos[o + 5] - az, cx = pos[o + 6] - ax, cy = pos[o + 7] - ay, cz = pos[o + 8] - az;
    let nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx; const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) continue;
    nx /= l; ny /= l; nz /= l;
    const k = `${Math.round(nx * 200)},${Math.round(ny * 200)},${Math.round(nz * 200)},${Math.round((nx * ax + ny * ay + nz * az) * 500)}`;
    if (!planes.has(k)) planes.set(k, { n: [nx, ny, nz], tris: [] });
    planes.get(k).tris.push(t);
  }
  for (const pl of planes.values()) {
    const parent = pl.tris.map((_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }, seen = new Map();
    pl.tris.forEach((t, i) => { for (let c = 0; c < 3; c++) { const o = t * 9 + c * 3, k = key(pos[o], pos[o + 1], pos[o + 2]); if (seen.has(k)) parent[find(i)] = find(seen.get(k)); else seen.set(k, i); } });
    const groups = new Map(); pl.tris.forEach((t, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); });
    const [nx, ny, nz] = pl.n; let u, v;
    if (Math.abs(ny) > 0.999) { u = [1, 0, 0]; v = [0, 0, 1]; } else { const l = Math.hypot(nx, nz); u = [nz / l, 0, -nx / l]; v = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]]; }
    for (const tris of groups.values()) {
      const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      for (const t of tris) for (let c = 0; c < 3; c++) { const o = t * 9 + c * 3, a = pos[o] * u[0] + pos[o + 1] * u[1] + pos[o + 2] * u[2], b = pos[o] * v[0] + pos[o + 1] * v[1] + pos[o + 2] * v[2]; lo[0] = Math.min(lo[0], a); lo[1] = Math.min(lo[1], b); hi[0] = Math.max(hi[0], a); hi[1] = Math.max(hi[1], b); }
      out.push({ tris, n: pl.n, u, v, min: lo, size: [hi[0] - lo[0], hi[1] - lo[1]] });
    }
  }
  return out;
}

/** meshes: [{ pos: Float32Array, two: bool (also lit on its back face), scale?: texel density factor }] -> { width, height, charts, uv: [Float32Array of vec4 per vertex] } */
export function unwrap(meshes, density = 50, width = 4096) {
  const charts = [];
  meshes.forEach((m, mi) => {
    for (const p of patches(m.pos)) for (let side = 0; side < (m.two ? 2 : 1); side++) {
      const d = density * (m.scale ?? 1), tw = Math.max(2, Math.min(width - PAD * 2, Math.ceil(p.size[0] * d - EPS) + 1)), th = Math.max(2, Math.ceil(p.size[1] * d - EPS) + 1), turn = th > tw;
      charts.push({ mesh: mi, side, p, tw, th, turn, w: (turn ? th : tw) + PAD * 2, h: (turn ? tw : th) + PAD * 2, i: charts.length });
    }
  });
  const order = [...charts].sort((a, b) => b.h - a.h || b.w - a.w || a.i - b.i), rows = []; let height = 0;
  for (const c of order) {                                                 // first row it fits in; rows are as tall as their first patch
    let row = rows.find((r) => r.h >= c.h && r.h <= c.h * 1.35 + 4 && r.x + c.w <= width) ?? null;
    if (!row) { row = { y: height, h: c.h, x: 0 }; height += c.h; rows.push(row); }
    c.x = row.x; c.y = row.y; row.x += c.w;
  }
  height = Math.ceil(height / 64) * 64;
  const uv = meshes.map((m) => new Float32Array(m.pos.length / 3 * 4));
  for (const c of charts) {
    const { p } = c, pos = meshes[c.mesh].pos, sx = p.size[0] > 1e-6 ? (c.tw - 1) / p.size[0] : 0, sy = p.size[1] > 1e-6 ? (c.th - 1) / p.size[1] : 0;
    c.sx = sx; c.sy = sy;
    for (const t of p.tris) for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3, a = (pos[o] * p.u[0] + pos[o + 1] * p.u[1] + pos[o + 2] * p.u[2] - p.min[0]) * sx + 0.5, b = (pos[o] * p.v[0] + pos[o + 1] * p.v[1] + pos[o + 2] * p.v[2] - p.min[1]) * sy + 0.5;
      const x = (c.x + PAD + (c.turn ? b : a)) / width, y = (c.y + PAD + (c.turn ? a : b)) / height, q = (t * 3 + k) * 4;
      if (c.side === 0) { uv[c.mesh][q] = x; uv[c.mesh][q + 1] = y; if (!meshes[c.mesh].two) { uv[c.mesh][q + 2] = x; uv[c.mesh][q + 3] = y; } } else { uv[c.mesh][q + 2] = x; uv[c.mesh][q + 3] = y; }
    }
  }
  return { width, height, charts, uv, pad: PAD };
}

/** World position of a texel centre (x, y inside the patch, padding excluded). */
export function texelWorld(c, x, y) {
  const { p } = c, a = c.turn ? y : x, b = c.turn ? x : y, s = c.sx ? a / c.sx + p.min[0] : p.min[0], t = c.sy ? b / c.sy + p.min[1] : p.min[1];
  const at = p.at ?? (p.at = [0, 0, 0]);                                    // set by the caller: any point of the plane gives its distance
  const d = at[0] * p.n[0] + at[1] * p.n[1] + at[2] * p.n[2];
  return [0, 1, 2].map((i) => p.u[i] * s + p.v[i] * t + p.n[i] * d);
}

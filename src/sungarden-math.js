// "Sun on the garden" maths (ADR 0077). Pure (no DOM, no Three.js): runs in Node.
// Hours of direct sun on a grid of points over the gardens, for one day: every `stepMin` minutes the sun's direction is found (sunpath.js), every
// shadow-casting triangle is projected along it onto the ground, and the grid points inside a projected triangle are in shade for that step.
import { sunPosition, sunDirection } from './sunpath.js';

export function insidePoly(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/**
 * A grid of points every `step` metres over `areas` ({ id, polys: [[[x, z]...]] }), leaving out `holes` (house, garden room).
 * Returns { x0, z0, step, nx, nz, index: Int32Array (cell -> point or -1), points: [{ x, z, area }] }.
 */
export function gardenGrid(areas, holes = [], step = 0.5) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const a of areas) for (const p of a.polys) for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  if (!Number.isFinite(x0)) return { x0: 0, z0: 0, step, nx: 0, nz: 0, index: new Int32Array(0), points: [] };
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step), index = new Int32Array(nx * nz).fill(-1), points = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * step, z = z0 + (j + 0.5) * step;
    if (holes.some((h) => insidePoly(x, z, h))) continue;
    const a = areas.find((ar) => ar.polys.some((p) => insidePoly(x, z, p)));
    if (!a) continue;
    index[j * nx + i] = points.length;
    points.push({ x, z, area: a.id });
  }
  return { x0, z0, step, nx, nz, index, points };
}

/** The sun's direction (glTF frame, towards the sun) every `stepMin` minutes of `date` while it is more than `minEl` degrees up. */
export function sunSteps({ y, m, d, northDeg, latDeg, stepMin = 15, minEl = 2 }) {
  const out = [];
  for (let t = stepMin / 120; t < 24; t += stepMin / 60) {
    const p = sunPosition({ latDeg, y, m, d, hour: t });
    if (p.elDeg > minEl) out.push({ hour: t, dir: sunDirection(p, northDeg), elDeg: p.elDeg });
  }
  return out;
}

/**
 * Hours of direct sun per grid point. `tris`: Float32Array of triangle corners (x, y, z) in world metres that cast shadows; `gy`: ground height.
 * One step at a time (`run` is a generator: call next() until done) so a page can spread the work over frames. Returns Float32Array hours.
 */
export function* sunHoursSteps(grid, tris, gy, steps, stepMin = 15) {
  const n = grid.points.length, hours = new Float32Array(n), shade = new Uint8Array(n), stepH = stepMin / 60;
  const { x0, z0, step, nx, nz, index } = grid;
  const P = new Float32Array(6);
  for (const s of steps) {
    shade.fill(0);
    const [sx, sy, sz] = s.dir, kx = sx / sy, kz = sz / sy;
    for (let t = 0; t < tris.length; t += 9) {
      const h0 = tris[t + 1] - gy, h1 = tris[t + 4] - gy, h2 = tris[t + 7] - gy;
      if (h0 < 0.05 && h1 < 0.05 && h2 < 0.05) continue;          // on the ground: casts nothing
      P[0] = tris[t] - kx * Math.max(0, h0); P[1] = tris[t + 2] - kz * Math.max(0, h0);
      P[2] = tris[t + 3] - kx * Math.max(0, h1); P[3] = tris[t + 5] - kz * Math.max(0, h1);
      P[4] = tris[t + 6] - kx * Math.max(0, h2); P[5] = tris[t + 8] - kz * Math.max(0, h2);
      const det = (P[3] - P[5]) * (P[0] - P[4]) + (P[4] - P[2]) * (P[1] - P[5]);
      if (Math.abs(det) < 1e-9) continue;
      const i0 = Math.max(0, Math.floor((Math.min(P[0], P[2], P[4]) - x0) / step - 0.5)), i1 = Math.min(nx - 1, Math.ceil((Math.max(P[0], P[2], P[4]) - x0) / step - 0.5));
      const j0 = Math.max(0, Math.floor((Math.min(P[1], P[3], P[5]) - z0) / step - 0.5)), j1 = Math.min(nz - 1, Math.ceil((Math.max(P[1], P[3], P[5]) - z0) / step - 0.5));
      for (let j = j0; j <= j1; j++) {
        const pz = z0 + (j + 0.5) * step;
        for (let i = i0; i <= i1; i++) {
          const k = index[j * nx + i];
          if (k < 0 || shade[k]) continue;
          const px = x0 + (i + 0.5) * step;
          const a = ((P[3] - P[5]) * (px - P[4]) + (P[4] - P[2]) * (pz - P[5])) / det, b = ((P[5] - P[1]) * (px - P[4]) + (P[0] - P[4]) * (pz - P[5])) / det;
          if (a >= 0 && b >= 0 && a + b <= 1) shade[k] = 1;
        }
      }
    }
    for (let k = 0; k < n; k++) if (!shade[k]) hours[k] += stepH;
    yield hours;
  }
  return hours;
}

/** The whole calculation at once (tests). */
export function sunHours(grid, tris, gy, steps, stepMin = 15) {
  const it = sunHoursSteps(grid, tris, gy, steps, stepMin);
  let r = it.next(), last = new Float32Array(grid.points.length);
  while (!r.done) { last = r.value; r = it.next(); }
  return r.value ?? last;
}

/** The sheet's corners over the grid at height y, with texture coordinates for a canvas whose row j / column i is cell (i, j), shown with the
 *  usual flipY (canvas row 0 at v = 1). Two triangles: positions [x, y, z] x 4, uvs [u, v] x 4, index. */
export function sheetQuad(grid, y) {
  const x1 = grid.x0 + grid.nx * grid.step, z1 = grid.z0 + grid.nz * grid.step;
  return { pos: [grid.x0, y, grid.z0, x1, y, grid.z0, x1, y, z1, grid.x0, y, z1], uv: [0, 1, 1, 1, 1, 0, 0, 0], index: [0, 2, 1, 0, 3, 2] };
}

export const BANDS = [[0, 2, '#33407a', 'under 2 h'], [2, 4, '#5f7fc0', '2 to 4 h'], [4, 6, '#9cc6dc', '4 to 6 h'], [6, 8, '#f4d774', '6 to 8 h'], [8, 99, '#f59a2c', '8 h or more']];
export const band = (h) => BANDS.find(([a, b]) => h >= a && h < b) ?? BANDS[BANDS.length - 1];

/** Per garden: average hours and the share of the garden with at least 6 hours (rounded). */
export function summary(grid, hours) {
  const by = {};
  grid.points.forEach((p, k) => { const s = (by[p.area] ??= { n: 0, sum: 0, six: 0 }); s.n++; s.sum += hours[k]; s.six += hours[k] >= 6 ? 1 : 0; });
  return Object.fromEntries(Object.entries(by).map(([id, s]) => [id, { avg: Math.round((s.sum / s.n) * 10) / 10, sixPct: Math.round((100 * s.six) / s.n), points: s.n }]));
}

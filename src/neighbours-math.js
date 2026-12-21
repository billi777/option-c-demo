// Neighbours' massing maths (ADR 0076): pure, no Three.js, so it runs in Node tests.

const FLAT_HOUSE_M = 6.0;           // a house whose outline is not near a rectangle gets a flat top at this height

/** Smallest rectangle round a footprint [[x, z]] (pure): { c: [x, z], u: [x, z] (long side), v, L, W, fill: footprint area / rectangle area }. */
export function minRect(fp) {
  let area = 0;
  for (let i = 0; i < fp.length; i++) { const a = fp[(i + fp.length - 1) % fp.length], b = fp[i]; area += a[0] * b[1] - b[0] * a[1]; }
  area = Math.abs(area) / 2;
  let best = null;
  for (let i = 0; i < fp.length; i++) {
    const a = fp[(i + fp.length - 1) % fp.length], b = fp[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], v = [-u[1], u[0]];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of fp) { const pu = p[0] * u[0] + p[1] * u[1], pv = p[0] * v[0] + p[1] * v[1]; u0 = Math.min(u0, pu); u1 = Math.max(u1, pu); v0 = Math.min(v0, pv); v1 = Math.max(v1, pv); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A - 1e-9) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, c = [u[0] * cu + v[0] * cv, u[1] * cu + v[1] * cv];
      best = (u1 - u0) >= (v1 - v0) ? { A, c, u, v, L: u1 - u0, W: v1 - v0 } : { A, c, u: v, v: [-u[0], -u[1]], L: v1 - v0, W: u1 - u0 };
    }
  }
  return { c: best.c, u: best.u, v: best.v, L: best.L, W: best.W, fill: best.A > 0 ? area / best.A : 0 };
}

/**
 * A building's massing (pure): { walls: [[x, z]] outline, top_m, roof: null | { eaves: [4 corners [x, z]], ridge: [[x, z], [x, z]], ridge_m } }.
 * Near-rectangular houses (fill >= 0.85) become a box with a hipped roof (ridge along the long side); others a flat-topped block.
 */
export function massing(b) {
  if (b.kind !== 'house') return { walls: b.footprint, top_m: b.eaves_m, roof: null };
  const r = minRect(b.footprint);
  if (r.fill < 0.85) return { walls: b.footprint, top_m: Math.min(FLAT_HOUSE_M, b.ridge_m), roof: null };
  const P = (su, sv) => [r.c[0] + r.u[0] * su + r.v[0] * sv, r.c[1] + r.u[1] * su + r.v[1] * sv];
  const hl = r.L / 2, hw = r.W / 2, k = Math.max(0, hl - hw);
  const eaves = [P(-hl, -hw), P(hl, -hw), P(hl, hw), P(-hl, hw)];
  return { walls: eaves, top_m: b.eaves_m, roof: { eaves, ridge: [P(-k, 0), P(k, 0)], ridge_m: b.ridge_m } };
}

/** Road strips (pure): one quad [[x, z] x 4] per segment, `width_m` wide. */
export function roadQuads(road) {
  const q = [], h = road.width_m / 2;
  for (let i = 1; i < road.line.length; i++) {
    const a = road.line[i - 1], b = road.line[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const n = [-(b[1] - a[1]) / len * h, (b[0] - a[0]) / len * h];
    q.push([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]]);
  }
  return q;
}

// Stamped-concrete and paving patterns drawn in code (ADR 0070): random stone, ashlar slabs, cobble fans and brushed concrete. Nothing is downloaded.
// Each pattern answers one question for a point in millimetres: which stone is it on, and how far is the nearest joint. All of them repeat seamlessly.
const mod = (a, n) => ((a % n) + n) % n;

/** Random stone: a jittered grid of stones, some joined into bigger ones; `at(x, y)` -> [stone id, distance to the joint in mm]. */
export function flagstones(size, stone, r) {
  const n = Math.max(3, Math.round(size / stone)), s = size / n, px = [], py = [], group = [];
  for (let i = 0; i < n * n; i++) { px.push((i % n + 0.14 + r() * 0.72) * s); py.push((Math.floor(i / n) + 0.14 + r() * 0.72) * s); group.push(i); }
  for (let i = 0; i < n * n; i++) if (group[i] === i && r() < 0.3) { const right = Math.floor(i / n) * n + (i % n + 1) % n, down = (i + n) % (n * n), k = r() < 0.5 ? right : down; if (group[k] === k) group[k] = i; }
  return (x, y) => {
    const gx = Math.floor(x / s), gy = Math.floor(y / s), near = [];
    let best = Infinity, bx = 0, by = 0, g = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const cx = mod(gx + dx, n), cy = mod(gy + dy, n), k = cy * n + cx, X = px[k] + (gx + dx - cx) * s, Y = py[k] + (gy + dy - cy) * s, d = (X - x) ** 2 + (Y - y) ** 2;
      near.push(X, Y, group[k]);
      if (d < best) { best = d; bx = X; by = Y; g = group[k]; }
    }
    let edge = Infinity;
    for (let k = 0; k < near.length; k += 3) {
      if (near[k + 2] === g) continue;
      const ux = near[k] - bx, uy = near[k + 1] - by;
      edge = Math.min(edge, (((bx + near[k]) / 2 - x) * ux + ((by + near[k + 1]) / 2 - y) * uy) / Math.hypot(ux, uy));
    }
    return [g, edge];
  };
}

/** Ashlar: rectangular slabs of mixed sizes on a `unit` mm grid, with no gap and no overlap. */
export function ashlar(size, unit, r) {
  const n = Math.round(size / unit), owner = new Array(n * n).fill(null), slabs = [];
  const sizes = [[3, 2], [2, 2], [4, 2], [2, 3], [3, 3], [2, 1], [1, 2], [1, 1]];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (owner[y * n + x]) continue;
    const free = ([w, h]) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (owner[mod(y + j, n) * n + mod(x + i, n)]) return false; return true; };
    const big = sizes.slice(0, 5).filter(free), [w, h] = big.length ? big[Math.floor(r() * big.length)] : sizes.slice(5).find(free);
    const slab = { id: slabs.length, x, y, w, h };
    slabs.push(slab);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) owner[mod(y + j, n) * n + mod(x + i, n)] = slab;
  }
  const at = (x, y) => {
    const s = owner[mod(Math.floor(y / unit), n) * n + mod(Math.floor(x / unit), n)], lx = mod(x - s.x * unit, size), ly = mod(y - s.y * unit, size);
    return [s.id, Math.min(lx, ly, s.w * unit - lx, s.h * unit - ly)];
  };
  return Object.assign(at, { slabs });
}

/** Cobble fans: overlapping scallops of radius `fan`, each laid in rings of `block` mm cobbles. `size` is a multiple of 2 x fan. */
export function cobbleFans(size, fan, block) {
  const cols = Math.round(size / (2 * fan)), rows = Math.round(size / fan), rings = Math.round(fan / block), w = fan / rings;
  return (x, y) => {
    const low = Math.floor(y / fan);
    let edge = Infinity;
    for (let j = low + 1; j >= low; j--) {
      const shift = mod(j, 2) * fan, i = Math.round((x - shift) / (2 * fan)), dx = x - shift - i * 2 * fan, dy = y - j * fan, d = Math.hypot(dx, dy);
      if (d >= fan && j > low) { edge = Math.min(edge, d - fan); continue; }
      const ring = Math.min(rings - 1, Math.floor(d / w)), mid = (ring + 0.5) * w, count = Math.max(1, Math.round((2 * Math.PI * mid) / w));
      const turn = (Math.atan2(dy, dx) / (2 * Math.PI) + 1.25 + (ring % 2) / (2 * count)) % 1 * count, k = Math.floor(turn), f = turn - k;
      const side = count > 1 ? Math.min(f, 1 - f) * ((2 * Math.PI * Math.max(d, 1)) / count) : Infinity;
      return [((mod(j, rows) * cols + mod(i, cols)) * rings + ring) * 64 + k, Math.max(0, Math.min(edge, side, d - ring * w || Infinity, (ring + 1) * w - d))];
    }
    return [0, 0];
  };
}

/** Draw one of the patterns above into an albedo and a height canvas (S px square). `tools` = the caller's seeded random source and noise. */
export function drawPaving(p, S, { A, Hc, r, fbm, base, joint, tones, vary }) {
  const size = p.scale_m[0] * 1000, mm = size / S, v = p.variation ?? 0.06, half = (p.joint_mm ?? 10) / 2;
  const a = A.getImageData(0, 0, S, S), h = Hc.getImageData(0, 0, S, S);
  const cloud = fbm(r, 4, 4), grit = fbm(r, 24, 3);
  const put = (o, c, k, height) => { for (let i = 0; i < 3; i++) { a.data[o + i] = Math.max(0, Math.min(255, c[i] * k)); h.data[o + i] = Math.max(0, Math.min(255, height)); } a.data[o + 3] = h.data[o + 3] = 255; };
  if (p.type === 'brushed') {                          // broom marks: fine lines that fade in and out along the slab
    const line = Float32Array.from({ length: S }, () => r() - 0.5), fade = fbm(r, 3, 3);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, t = y / S, m = line[y] * (0.4 + fade(u, t)), c = cloud(u, t) - 0.5;
      put((y * S + x) * 4, base, 1 + m * v + c * 0.16 + (grit(u, t) - 0.5) * 0.06, 200 + m * 70);
    }
  } else {
    const at = p.type === 'flagstone' ? flagstones(size, p.stone_mm, r) : p.type === 'ashlar' ? ashlar(size, p.unit_mm, r) : cobbleFans(size, p.fan_mm, p.block_mm);
    const wobX = fbm(r, 10, 2), wobY = fbm(r, 10, 2), wob = p.type === 'flagstone' ? 46 : 0, look = new Map();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, t = y / S, [id, edge] = at((x + 0.5) * mm + (wobX(u, t) - 0.5) * wob, (y + 0.5) * mm + (wobY(u, t) - 0.5) * wob);
      if (!look.has(id)) look.set(id, { c: vary(tones[Math.floor(r() * tones.length)], r, v), lift: r() * 26 });
      const s = look.get(id), k = Math.max(0, Math.min(1, (edge - half) / Math.max(mm, p.round_mm ?? 8))), e = k * k * (3 - 2 * k);
      const shade = 1 + (cloud(u, t) - 0.5) * 0.3 + (grit(u, t) - 0.5) * 0.22;
      put((y * S + x) * 4, [0, 1, 2].map((i) => joint[i] + (s.c[i] - joint[i]) * e), shade, 70 + e * (125 + s.lift) + (grit(u, t) - 0.5) * 60 * e);
    }
  }
  A.putImageData(a, 0, 0); Hc.putImageData(h, 0, 0);
}
export const PAVING = new Set(['flagstone', 'ashlar', 'cobble_fan', 'brushed']);

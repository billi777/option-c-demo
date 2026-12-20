// Soft and moulded furniture shapes (ADR 0061): the same algorithm as engine/dsg/v1/softmesh.py, which documents every
// parameter. lod 1 = High, 0 = Performance (fewer segments). Pure: no Three.js; units are the asset frame's millimetres.
const PI = Math.PI;
const N_CUSHION = [6, 10], N_BAND = [1, 2], N_RING = [20, 28], N_DRAPE_TOP = [8, 20], N_DRAPE_HANG = [3, 6], N_FOLD = [5, 8], N_DROP = [2, 6];
const CLOTH = 6.0;

export function skin(m, pts, faces) {
  const nrm = pts.map(() => [0, 0, 0]);
  for (const f of faces) {
    const p = pts[f[0]], q = pts[f[1]], r = pts[f[2]];
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of f) { nrm[i][0] += n[0]; nrm[i][1] += n[1]; nrm[i][2] += n[2]; }
  }
  const ids = pts.map((p, i) => m.v(p, nrm[i]));
  for (const [a, b, c] of faces) m.tris.push([ids[a], ids[b], ids[c]]);
}

function rotate(pts, rot, c) {
  if (!rot || !rot.some(Boolean)) return pts;
  const [ax, ay, az] = rot.map((v) => v * PI / 180);
  return pts.map((p) => {
    let x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
    [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
    [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
    [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
    return [x + c[0], y + c[1], z + c[2]];
  });
}

function cushion(part, m, lod) {
  const [w, d, h] = part.size, [cx, cy, cz] = part.at, axis = part.axis ?? 'z';
  const edge = part.edge ?? 0, ear = part.ear ?? 0, chop = part.chop ?? 0;
  const [a, b, t] = axis === 'z' ? [w / 2, d / 2, h / 2] : [w / 2, h / 2, d / 2];
  const n = N_CUSHION[lod], band = edge > 0 ? N_BAND[lod] : 1, s = [];
  for (let k = 0; k <= n; k++) s.push(Math.sin(PI / 2 * (2 * k / n - 1)));
  const plan = (u, v) => {
    let x, y;
    if (ear >= 0) { x = u * (1 - ear * (1 - v * v) * u * u); y = v * (1 - ear * (1 - u * u) * v * v); }
    else { x = u * (1 + ear * v * v * u * u); y = v * (1 + ear * u * u * v * v); }
    if (chop && v > 0) y -= chop * v * v * Math.exp(-u * u / 0.16);
    return [a * x, b * y];
  };
  const thick = (u, v) => t * (edge + (1 - edge) * Math.max(0, (1 - u * u) * (1 - v * v)) ** 0.36);
  const pts = [], faces = [], front = [], back = [];
  for (const [side, grid] of [[1, front], [-1, back]]) {
    for (let i = 0; i <= n; i++) {
      const row = [];
      for (let j = 0; j <= n; j++) {
        const rim = i === 0 || i === n || j === 0 || j === n;
        if (side < 0 && rim && edge <= 0) { row.push(front[i][j]); continue; }
        const [x, y] = plan(s[i], s[j]);
        pts.push([x, y, side * thick(s[i], s[j])]);
        row.push(pts.length - 1);
      }
      grid.push(row);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let [p, q, r, u] = [front[i][j], front[i + 1][j], front[i + 1][j + 1], front[i][j + 1]];
    faces.push([p, q, r], [p, r, u]);
    [p, q, r, u] = [back[i][j], back[i + 1][j], back[i + 1][j + 1], back[i][j + 1]];
    faces.push([p, r, q], [p, u, r]);
  }
  if (edge > 0) {
    const loop = [];
    for (let i = 0; i < n; i++) loop.push([i, 0]);
    for (let j = 0; j < n; j++) loop.push([n, j]);
    for (let i = n; i > 0; i--) loop.push([i, n]);
    for (let j = n; j > 0; j--) loop.push([0, j]);
    const rows = [loop.map(([i, j]) => front[i][j])];
    for (let k = 1; k < band; k++) {
      rows.push(loop.map(([i, j]) => { const [x, y] = plan(s[i], s[j]); pts.push([x, y, t * edge * (1 - 2 * k / band)]); return pts.length - 1; }));
    }
    rows.push(loop.map(([i, j]) => back[i][j]));
    const L = loop.length;
    for (let k = 0; k < band; k++) for (let i = 0; i < L; i++) {
      const [p, q, r, u] = [rows[k + 1][i], rows[k + 1][(i + 1) % L], rows[k][(i + 1) % L], rows[k][i]];
      faces.push([p, q, r], [p, r, u]);
    }
  }
  const out = axis === 'z' ? pts.map(([x, y, z]) => [cx + x, cy + y, cz + t + z]) : pts.map(([x, y, z]) => [cx + x, cy - z, cz + b + y]);
  skin(m, rotate(out, part.rot, part.at), faces);
}

const DEF = [0, 0, 2, 0];
const fullSection = (s) => (s.length < 7 ? [...s, ...DEF.slice(s.length - 3)] : s);
const spow = (v, e) => Math.sign(v) * Math.abs(v) ** e;

function ring(sec, n) {
  const [z, w, d, x0, y0, ex, egg] = sec, q = Math.floor(n / 4), r = ex > 5 ? Math.min(w, d) / ex : 0, out = [];
  const full = Math.cos(PI / n);
  for (let k = 0; k < n; k++) {
    let px, py;
    if (r) {
      const j = Math.floor(k / q), a = PI / 2 * (j + (k % q) / (q - 1));
      px = (j === 0 || j === 3 ? 1 : -1) * (w / 2 - r) + r * Math.cos(a); py = (j < 2 ? 1 : -1) * (d / 2 - r) + r * Math.sin(a);
    } else {
      const a = 2 * PI * (k + 0.5) / n;
      px = w / 2 * spow(Math.cos(a) / full, 2 / ex); py = d / 2 * spow(Math.sin(a) / full, 2 / ex);
    }
    out.push([x0 + px * (1 + egg * Math.min(0, 2 * py / d)), y0 + py, z]);
  }
  return out;
}

function quarterRing(z, inset, radius, [sx, sy], n) {
  const r = radius - inset, i = inset, e = Math.sqrt(Math.max(r * r - i * i, 1e-9)), a0 = Math.atan2(i, e), third = Math.floor(n / 4), arc = n - 2 * third;
  let pts = [];
  for (let k = 0; k < third; k++) pts.push([i + (e - i) * k / third, i]);
  for (let k = 0; k < arc; k++) { const a = a0 + (PI / 2 - 2 * a0) * k / arc; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
  for (let k = 0; k < third; k++) pts.push([i, e + (i - e) * k / third]);
  pts = pts.map(([x, y]) => [sx * x, sy * y, z]);
  return sx * sy > 0 ? pts : [pts[0], ...pts.slice(1).reverse()];
}

function curve(secs, steps) {
  if (steps < 2 || secs.length < 3) return secs;
  const out = [];
  for (let i = 0; i < secs.length - 1; i++) {
    const p0 = secs[Math.max(i - 1, 0)], p1 = secs[i], p2 = secs[i + 1], p3 = secs[Math.min(i + 2, secs.length - 1)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push(p1.map((b, j) => { const a = p0[j], c = p2[j], d = p3[j]; return Math.min(Math.max(b, c), Math.max(Math.min(b, c), 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t))); }));
    }
  }
  return [...out, secs[secs.length - 1]];
}

function loft(part, m, lod) {
  const c = part.at, n = N_RING[lod];
  let steps = part.smooth ?? 0;
  if (lod === 0 && steps) steps = Math.max(1, Math.floor((steps + 1) / 2));
  const rings = part.outline === 'quarter'
    ? curve(part.sections, steps).map(([z, i]) => quarterRing(z, i, part.size[0], part.quadrant ?? [1, -1], n))
    : curve(part.sections.map(fullSection), steps).map((s) => ring(s, n));
  const pts = rings.flat().map(([x, y, z]) => [c[0] + x, c[1] + y, c[2] + z]), faces = [];
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n, p = i * n + k, q = i * n + k2, r = (i + 1) * n + k2, u = (i + 1) * n + k;
    faces.push([p, q, r], [p, r, u]);
  }
  skin(m, rotate(pts, part.rot, c), faces);
  if (part.open) return;
  for (const [k0, up] of [[0, false], [rings.length - 1, true]]) {
    const rim = pts.slice(k0 * n, (k0 + 1) * n), mid = [0, 1, 2].map((i) => rim.reduce((s, p) => s + p[i], 0) / n), cap = [];
    for (let k = 0; k < n; k++) cap.push(up ? [0, 1 + k, 1 + (k + 1) % n] : [0, 1 + (k + 1) % n, 1 + k]);
    skin(m, rotate([mid, ...rim], part.rot, c), cap);
  }
}

const CREASES = [[0.0061, 0.0093, 0.3, 0.34], [-0.0113, 0.0047, 1.9, 0.27], [0.0031, -0.0157, 4.2, 0.22], [0.0189, 0.0129, 2.6, 0.17]];
const crease = (x, y, seed) => CREASES.reduce((s, [kx, ky, ph, amp]) => s + amp * Math.sin(kx * x + ky * y + ph + 1.7 * seed), 0);

function drape(part, m, lod) {
  const [w, d, h] = part.size, [cx, cy, cz] = part.at, [hs, hf, hb] = part.hang;
  const wave = part.wave ?? 14, wrinkle = part.wrinkle ?? 5, seed = part.seed ?? 0, r = part.round ?? 28;
  const edgeOut = (v) => (v > 0 ? r + wave : 0), hw = w / 2 - edgeOut(hs), y0 = -d / 2 + edgeOut(hf), y1 = d / 2 - edgeOut(hb);
  const top = h - wrinkle, nt = N_DRAPE_TOP[lod], nh = N_DRAPE_HANG[lod];
  const axis = (lo, hi, a, b) => {
    const row = [];
    if (a > 0) for (let k = 0; k < nh; k++) row.push([lo, -(1 - k / nh)]);
    for (let k = 0; k <= nt; k++) row.push([lo + (hi - lo) * k / nt, 0]);
    if (b > 0) for (let k = 0; k < nh; k++) row.push([hi, (k + 1) / nh]);
    return row;
  };
  const xs = axis(-hw, hw, hs, hs), ys = axis(y0, y1, hf, hb), pts = [], faces = [];
  for (const [px, fx] of xs) for (const [py, fy] of ys) {
    const t = Math.max(Math.abs(fx), Math.abs(fy));
    let x = px, y = py, z = top;
    if (t > 0) {
      const L = Math.hypot(fx, fy), dx = fx / L, dy = fy / L, e = t * (hs * dx * dx + (fy < 0 ? hf : hb) * dy * dy), quarter = r * PI / 2;
      let [o, dz] = e < quarter ? [r * Math.sin(e / r), r * (1 - Math.cos(e / r))] : [r, r + e - quarter];
      const side = px * dy * dy - py * dx * dx;
      o += wave * t ** 1.4 * (0.5 + 0.5 * Math.sin(side * 0.0192 + 2.3 * Math.atan2(dy, dx) + seed) * (0.75 + 0.25 * Math.sin(side * 0.0071 + 1.1 * seed)));
      x = px + dx * o; y = py + dy * o; z = top - Math.min(dz, h - wrinkle);
    }
    z += wrinkle * crease(px + 90 * fx, py + 90 * fy, seed) * (1 - 0.6 * t);
    pts.push([cx + x, cy + y, cz + Math.max(0, z)]);
  }
  const ny = ys.length;
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ny - 1; j++) {
    const p = i * ny + j, q = (i + 1) * ny + j;
    faces.push([p, q, q + 1], [p, q + 1, p + 1]);
  }
  skin(m, rotate(pts, part.rot, part.at), faces);
}

function curtain(part, m, lod) {
  const [w, depth, h] = part.size, [cx, cy, cz] = part.at, { folds } = part, rows = N_DROP[lod], n = folds * N_FOLD[lod];
  const amp = Math.max(depth / 2 - CLOTH / 2, 0) / 1.12;
  for (const side of [1, -1]) {
    const pts = [], faces = [];
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let k = 0; k <= n; k++) {
        const t = k / n, ph = 2 * PI * folds * t + 0.55 * Math.sin(2 * PI * 1.3 * t + 0.8) * (1 - 0.6 * v);
        const a = amp * (1 - 0.5 * v * v) * (1 + 0.12 * Math.sin(2 * PI * 2.3 * t + 2 * v));
        pts.push([cx - w / 2 + w * t, cy + a * Math.sin(ph) - side * CLOTH / 2, cz + h * v]);
      }
    }
    for (let j = 0; j < rows; j++) for (let k = 0; k < n; k++) {
      const p = j * (n + 1) + k, q = p + 1, u = (j + 1) * (n + 1) + k, r = u + 1;
      if (side > 0) faces.push([p, q, r], [p, r, u]); else faces.push([p, r, q], [p, u, r]);
    }
    skin(m, pts, faces);
  }
}

export const SOFT = { cushion, loft, drape, curtain };

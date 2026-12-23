// Furniture part meshes: the same primitives and algorithm as engine/dsg/v1/partmesh.py (ADR 0013), so the realtime
// view and the offline render scene draw identical furniture. Asset frame in millimetres: x across, y depth
// (front = -y), z up; `at` is the part's base centre. Output: glTF metres (x, z, -y), as a BufferGeometry.
import * as THREE from 'three';
import { SOFT } from './softmesh.js';

// High draws SEG_CYL = 24, SEG_ROUND = 4, SEG_QUARTER = 16, SEG_FOLD = 8 (the offline renders' values); the Performance tier about half of it (ADR 0061)
const HIGH = [24, 4, 16, 8], PERFORMANCE = [14, 2, 10, 5], CLOTH = 6.0;
let [SEG_CYL, SEG_ROUND, SEG_QUARTER, SEG_FOLD] = HIGH;

function norm(v) {
  const L = Math.hypot(v[0], v[1], v[2]);
  return L > 1e-12 ? [v[0] / L, v[1] / L, v[2] / L] : [0, 0, 1];
}

class Mesh {
  constructor() { this.verts = []; this.normals = []; this.tris = []; }
  v(p, n) { this.verts.push(p.map(Number)); this.normals.push(norm(n)); return this.verts.length - 1; }
  quad(a, b, c, d) { this.tris.push([a, b, c], [a, c, d]); }
}

function axisSamples(half, r) {
  const inner = half - r, out = [];
  for (let k = SEG_ROUND; k > 0; k--) out.push(-inner - r * Math.sin(Math.PI / 2 * k / SEG_ROUND));
  if (inner > 1e-9) out.push(-inner, inner); else out.push(0);
  for (let k = 1; k <= SEG_ROUND; k++) out.push(inner + r * Math.sin(Math.PI / 2 * k / SEG_ROUND));
  return out;
}

function roundedBox(c, half, r, m) {
  const inner = half.map((h) => h - r);
  const samples = half.map((h) => (r > 0 ? axisSamples(h, r) : [-h, h]));
  for (const [ax, sg, ua, va] of [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]]) {
    const us = samples[ua], vs = samples[va], grid = [];
    for (const u of us) {
      const row = [];
      for (const v of vs) {
        const p = [0, 0, 0];
        p[ax] = sg * half[ax]; p[ua] = u; p[va] = v;
        let pos, n;
        if (r > 0) {
          const q = p.map((x, k) => Math.max(-inner[k], Math.min(inner[k], x)));
          n = norm(p.map((x, k) => x - q[k]));
          pos = q.map((x, k) => x + r * n[k]);
        } else { n = [0, 0, 0]; n[ax] = sg; pos = p; }
        row.push(m.v(pos.map((x, k) => c[k] + x), n));
      }
      grid.push(row);
    }
    for (let i = 0; i < us.length - 1; i++) {
      for (let j = 0; j < vs.length - 1; j++) m.quad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
    }
  }
}

function cylinder(c, rx, ry, h, taper, m) {
  const top = [], bot = [];
  const slope = h > 0 ? (rx - rx * taper) / h : 0;
  for (let k = 0; k < SEG_CYL; k++) {
    const a = 2 * Math.PI * k / SEG_CYL, ca = Math.cos(a), sa = Math.sin(a), n = [ca, sa, slope];
    bot.push(m.v([c[0] + rx * ca, c[1] + ry * sa, c[2]], n));
    top.push(m.v([c[0] + rx * taper * ca, c[1] + ry * taper * sa, c[2] + h], n));
  }
  for (let k = 0; k < SEG_CYL; k++) { const k2 = (k + 1) % SEG_CYL; m.quad(bot[k], bot[k2], top[k2], top[k]); }
  for (const [z, ring, up] of [[c[2] + h, taper, 1], [c[2], 1, -1]]) {
    if (ring <= 1e-9) continue;
    const mid = m.v([c[0], c[1], z], [0, 0, up]);
    const rim = [];
    for (let k = 0; k < SEG_CYL; k++) {
      rim.push(m.v([c[0] + rx * ring * Math.cos(2 * Math.PI * k / SEG_CYL), c[1] + ry * ring * Math.sin(2 * Math.PI * k / SEG_CYL), z], [0, 0, up]));
    }
    for (let k = 0; k < SEG_CYL; k++) {
      const a = rim[k], b = rim[(k + 1) % SEG_CYL];
      m.tris.push(up > 0 ? [mid, a, b] : [mid, b, a]);
    }
  }
}

function quarterCylinder(c, rx, ry, h, [sx, sy], m) {
  const pts = [];
  for (let k = 0; k <= SEG_QUARTER; k++) {
    pts.push([c[0] + sx * rx * Math.cos(Math.PI / 2 * k / SEG_QUARTER), c[1] + sy * ry * Math.sin(Math.PI / 2 * k / SEG_QUARTER)]);
  }
  const flip = sx * sy < 0, arc = [];
  pts.forEach(([x, y], k) => {
    const a = Math.PI / 2 * k / SEG_QUARTER;
    const n = [sx * Math.cos(a) / Math.max(rx, 1e-9), sy * Math.sin(a) / Math.max(ry, 1e-9), 0];
    arc.push([m.v([x, y, c[2]], n), m.v([x, y, c[2] + h], n)]);
  });
  for (let k = 0; k < SEG_QUARTER; k++) {
    const [b0, t0] = arc[k], [b1, t1] = arc[k + 1];
    if (!flip) m.quad(b0, b1, t1, t0); else m.quad(b1, b0, t0, t1);
  }
  for (const [[x, y], n] of [[pts[0], [0, -sy, 0]], [pts[pts.length - 1], [-sx, 0, 0]]]) {
    const a = m.v([c[0], c[1], c[2]], n), b = m.v([x, y, c[2]], n), t = m.v([x, y, c[2] + h], n), d = m.v([c[0], c[1], c[2] + h], n);
    const first = n[1] !== 0;
    if (first === flip) m.quad(a, b, t, d); else m.quad(b, a, d, t);
  }
  for (const [z, up] of [[c[2] + h, 1], [c[2], -1]]) {
    const mid = m.v([c[0], c[1], z], [0, 0, up]);
    const rim = pts.map(([x, y]) => m.v([x, y, z], [0, 0, up]));
    for (let k = 0; k < SEG_QUARTER; k++) {
      const ccw = (up > 0) !== flip;
      m.tris.push(ccw ? [mid, rim[k], rim[k + 1]] : [mid, rim[k + 1], rim[k]]);
    }
  }
}

function pleated(c, w, depth, h, folds, m) {
  const n = folds * SEG_FOLD, amp = Math.max(depth / 2 - CLOTH / 2, 0);
  for (const side of [1, -1]) {
    const cols = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = c[0] - w / 2 + w * t, ph = 2 * Math.PI * folds * t;
      const y = c[1] + amp * Math.sin(ph) - side * CLOTH / 2;
      const dydx = amp * 2 * Math.PI * folds / w * Math.cos(ph);
      const nn = [side * dydx, -side, 0];
      cols.push([m.v([x, y, c[2]], nn), m.v([x, y, c[2] + h], nn)]);
    }
    for (let k = 0; k < n; k++) {
      const [b0, t0] = cols[k], [b1, t1] = cols[k + 1];
      if (side > 0) m.quad(b0, b1, t1, t0); else m.quad(b1, b0, t0, t1);
    }
  }
}

export function partMesh(part, m = new Mesh(), lod = 1) {
  [SEG_CYL, SEG_ROUND, SEG_QUARTER, SEG_FOLD] = lod ? HIGH : PERFORMANCE;
  const [w, d, h] = part.size, [x, y, z] = part.at;
  const sh = part.shape;
  if (sh === 'box' || sh === 'rounded_box') roundedBox([x, y, z + h / 2], [w / 2, d / 2, h / 2], sh === 'rounded_box' ? part.radius : 0, m);
  else if (sh === 'cylinder') {
    const axis = part.axis || 'z';
    if (axis === 'z') cylinder([x, y, z], w / 2, d / 2, h, part.taper ?? 1, m);
    else {
      const [L, ra, rb] = axis === 'y' ? [d, w / 2, h / 2] : [w, h / 2, d / 2];
      const sub = new Mesh();
      cylinder([0, 0, -L / 2], ra, rb, L, part.taper ?? 1, sub);
      const turn = axis === 'y' ? (q) => [q[0], -q[2], q[1]] : (q) => [q[2], q[1], -q[0]];
      const base = m.verts.length;
      sub.verts.forEach((v, i) => { const q = turn(v); m.v([x + q[0], y + q[1], z + h / 2 + q[2]], turn(sub.normals[i])); });
      for (const [a, b, c] of sub.tris) m.tris.push([a + base, b + base, c + base]);
    }
  } else if (sh === 'quarter_cylinder') quarterCylinder([x, y, z], w, d, h, part.quadrant || [1, -1], m);
  else if (sh === 'pleated') pleated([x, y, z], w, d, h, part.folds, m);
  else if (SOFT[sh]) SOFT[sh](part, m, lod);
  else throw new Error(`unknown part shape ${sh}`);
  return m;
}

const TIMBER = /timber|oak|walnut|wood/;
/** Turns the boards' directions with the piece they belong to (three.js only turns positions and normals). */
export function turnGrain(g, m) {
  const a = g.attributes.aGr; if (!a) return g; const v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) { v.set(a.getX(i), a.getY(i), a.getZ(i)).transformDirection(m); a.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

/** Three.js geometry (glTF metres, Y up) for a list of parts; lod 1 = High, 0 = Performance. */
export function partsGeometry(parts, lod = 1) {
  const m = new Mesh(), ends = [];
  for (const p of parts) { partMesh(p, m, lod); ends.push(m.verts.length); }
  const pos = new Float32Array(m.verts.length * 3), nrm = new Float32Array(m.verts.length * 3);
  m.verts.forEach(([x, y, z], i) => { pos.set([x / 1000, z / 1000, -y / 1000], i * 3); });
  m.normals.forEach(([x, y, z], i) => { nrm.set([x, z, -y], i * 3); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(m.tris.flat());
  if (parts.some((p) => TIMBER.test(p.material ?? ''))) {              // which way each board runs, and a number of its own: the grain follows the length of the board (ADR 0084)
    const gr = new Int8Array(m.verts.length * 4); let i = 0;
    parts.forEach((p, k) => { const [w, d, h] = p.size, a = h >= w && h >= d ? 1 : w >= d ? 0 : 2, r = Math.round((((k * 0.618034 + 0.31) % 1) * 2 - 1) * 127); for (; i < ends[k]; i++) { gr[i * 4 + a] = 127; gr[i * 4 + 3] = r; } });
    g.setAttribute('aGr', new THREE.BufferAttribute(gr, 4, true));
  }
  g.computeBoundingSphere();
  return g;
}

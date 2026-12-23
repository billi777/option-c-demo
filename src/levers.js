// Door furniture of the Realistic setting (ADR 0100): the model draws a lever handle as two square bars (assemblies.py: neck and lever, on both faces of a leaf).
// Here each pair becomes a round rose, a neck and a rounded lever that bends out of it, in exactly the same place and length. Pure, no three.js.
const sub = (a, b) => a.map((x, i) => x - b[i]), add = (a, b, k = 1) => a.map((x, i) => x + b[i] * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A round bar along a line of points, radius by radius, both ends closed. */
function bar(out, path, radii, seg = 20) {
  const rings = []; let ref = null;
  for (let i = 0; i < path.length; i++) {
    const t = unit(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)])); let s = cross(t, ref ?? (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); s = unit(s); const u = cross(s, t); ref = u;
    const j = Math.min(path.length - 1, i + 1), k = Math.max(0, i - 1), slope = (radii[k] - radii[j]) / (len(sub(path[j], path[k])) || 1), at = out.position.length / 3;
    for (let q = 0; q < seg; q++) { const a = 2 * Math.PI * q / seg, d = add(s.map((x) => x * Math.cos(a)), u, Math.sin(a)); out.position.push(...add(path[i], d, radii[i])); out.normal.push(...unit(add(d, t, slope))); }
    rings.push(at);
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let q = 0; q < seg; q++) { const r = (q + 1) % seg, [a, b, c, d] = [rings[i] + q, rings[i] + r, rings[i + 1] + r, rings[i + 1] + q]; out.index.push(a, c, b, a, d, c); }
  for (const e of [0, path.length - 1]) { const n = unit(e ? sub(path[e], path[e - 1]) : sub(path[0], path[1])), c = out.position.length / 3; out.position.push(...path[e]); out.normal.push(...n); for (let q = 0; q < seg; q++) { out.position.push(...out.position.slice((rings[e ? rings.length - 1 : 0] + q) * 3, (rings[e ? rings.length - 1 : 0] + q) * 3 + 3)); out.normal.push(...n); } for (let q = 0; q < seg; q++) { const a = c + 1 + q, b = c + 1 + (q + 1) % seg; if (e) out.index.push(c, b, a); else out.index.push(c, a, b); } }
}
/** Quarter-round steps of a disc's rim. */
const rose = (out, foot, dir, r, h, round) => { const p = [foot], q = [r], n = 5; for (let k = 0; k <= n; k++) { const a = Math.PI / 2 * k / n; p.push(add(foot, dir, h - round + round * Math.sin(a) + 1e-5 * k)); q.push(r - round + round * Math.cos(a)); } bar(out, p, q, 36); };

/** positions of a leaf's ironmongery (24 corners a bar, two bars a handle) -> { position, normal, index } or null when it is not made that way. */
export function levers(position) {
  const P = position, n = P.length / 3; if (!n || n % 48) return null; const out = { position: [], normal: [], index: [] };
  const box = (f) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = f; i < f + 24; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); } return { lo, hi, mid: lo.map((x, k) => (x + hi[k]) / 2), size: lo.map((x, k) => hi[k] - x) }; };
  for (let f = 0; f < n; f += 48) {
    const neck = box(f), lever = box(f + 24), long = (b) => b.size.indexOf(Math.max(...b.size)), a = long(neck), l = long(lever); if (a === l || a === 1 || l === 1 || neck.size[a] < 0.03 || lever.size[l] < 0.06) return null;
    const outward = Math.sign(lever.mid[a] - neck.mid[a]), along = Math.sign(lever.mid[l] - neck.mid[l]), O = [0, 0, 0], A = [0, 0, 0]; O[a] = outward; A[l] = along;
    const foot = [...neck.mid]; foot[a] -= outward * neck.size[a] / 2; const reach = Math.abs(lever.mid[a] - foot[a]), bend = 0.016, start = add(foot, O, reach - bend), end = [...lever.mid]; end[l] += along * lever.size[l] / 2;
    rose(out, foot, O, 0.026, 0.008, 0.0025); const path = [add(foot, O, 0.006), start], rad = [0.0095, 0.0095]; for (let k = 1; k <= 7; k++) { const t = Math.PI / 2 * k / 7; path.push(add(add(start, O, bend * Math.sin(t)), A, bend * (1 - Math.cos(t)))); rad.push(0.0095); }
    const tip = 0.0095; for (let k = 0; k <= 6; k++) { const t = Math.PI / 2 * k / 6; path.push(add(end, A, -tip + tip * Math.sin(t) * 0.999)); rad.push(Math.max(0.0006, tip * Math.cos(t))); } bar(out, path, rad);
  }
  return { position: new Float32Array(out.position), normal: new Float32Array(out.normal), index: new Uint32Array(out.index) };
}

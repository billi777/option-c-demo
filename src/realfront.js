// The front garden of the Realistic setting (ADR 0100): the same drive, wall and bins in the same places, sizes and colours as frontgarden.js, but made of what they are
// made of: single stones with their own height, tilt and shade in sandy joints, laid bricks with a coping, moulded bins on wheels. Nothing of it reaches into the house.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, tilingNoise } from './noise.js';
import { surfaceShape } from './frontgarden.js';

// ---- plane geometry (x, z in metres)
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return a / 2; };
const mid = (p) => { const s = [0, 0]; for (const q of p) { s[0] += q[0]; s[1] += q[1]; } return s.map((v) => v / p.length); };
export const within = (p, [x, z]) => { let odd = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd; return odd; };
/** The part of a convex shape on the side n.x <= c. */
export const cut = (p, n, c) => { const out = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], da = a[0] * n[0] + a[1] * n[1] - c, db = b[0] * n[0] + b[1] * n[1] - c; if (da <= 0) out.push(a); if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return out; };
/** Random stone: one convex cell round each point of a shaken grid. */
export function cells(box, size, seed) {
  const r = rng(seed), nx = Math.ceil((box[2] - box[0]) / size) + 2, nz = Math.ceil((box[3] - box[1]) / size) + 2, P = []; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) P.push([box[0] + (i - 0.5 + (r() - 0.5) * 0.82 + (j % 2) * 0.5) * size, box[1] + (j - 0.5 + (r() - 0.5) * 0.82) * size]);
  return P.map((p, k) => { const i = k % nx, j = (k / nx) | 0; let c = [[p[0] - size * 2, p[1] - size * 2], [p[0] + size * 2, p[1] - size * 2], [p[0] + size * 2, p[1] + size * 2], [p[0] - size * 2, p[1] + size * 2]]; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const x = i + a, z = j + b; if ((!a && !b) || x < 0 || z < 0 || x >= nx || z >= nz) continue; const q = P[z * nx + x], n = [q[0] - p[0], q[1] - p[1]]; c = cut(c, n, ((p[0] + q[0]) * n[0] + (p[1] + q[1]) * n[1]) / 2); if (c.length < 3) return null; } return c; }).filter(Boolean);
}
/** A cell kept inside an outline (its corners may be hollow) and outside the rooms: cut along the edges it crosses. */
export function trim(c, outline, rooms) {
  const cross = (poly, keepIn) => { const s = area(poly) > 0 ? 1 : -1; for (let i = 0; i < poly.length && c.length >= 3; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d); if (L < 1e-6) continue; const n = [d[1] / L * s * keepIn, -d[0] / L * s * keepIn], k = a[0] * n[0] + a[1] * n[1], on = (t) => t > 0.001 && t < L - 0.001; let hit = false;
    for (let q = 0; q < c.length; q++) { const u = c[q], v = c[(q + 1) % c.length], du = u[0] * n[0] + u[1] * n[1] - k, dv = v[0] * n[0] + v[1] * n[1] - k; if ((du < -1e-6 && dv > 1e-6) || (du > 1e-6 && dv < -1e-6)) { const t = du / (du - dv), x = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]; if (on(((x[0] - a[0]) * d[0] + (x[1] - a[1]) * d[1]) / L)) hit = true; } } if (hit) c = cut(c, n, k); } };
  cross(outline, 1); if (c.length < 3 || !within(outline, mid(c))) return null; for (const q of rooms) { cross(q, -1); if (c.length < 3 || within(q, mid(c))) return null; } return Math.abs(area(c)) > 0.0012 ? c : null;
}
/** Drawn in by `d` on every side, corners rounded off. */
function inset(c, d, round) {
  const s = area(c) > 0 ? 1 : -1; let p = c; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length], e = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...e); if (L < 1e-5) continue; const n = [e[1] / L * s, -e[0] / L * s]; p = cut(p, n, a[0] * n[0] + a[1] * n[1] - d); if (p.length < 3) return null; }
  const out = []; for (let i = 0; i < p.length; i++) { const o = p[(i + p.length - 1) % p.length], a = p[i], b = p[(i + 1) % p.length], l0 = Math.hypot(o[0] - a[0], o[1] - a[1]), l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), r0 = Math.min(round, l0 * 0.42), r1 = Math.min(round, l1 * 0.42), u = [a[0] + (o[0] - a[0]) / l0 * r0, a[1] + (o[1] - a[1]) / l0 * r0], v = [a[0] + (b[0] - a[0]) / l1 * r1, a[1] + (b[1] - a[1]) / l1 * r1]; for (const t of [0, 0.35, 0.65, 1]) out.push([0, 1].map((k) => u[k] * (1 - t) ** 2 + 2 * a[k] * t * (1 - t) + v[k] * t * t)); } return out;
}
class Bag {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  put(p, n, c) { this.p.push(...p); this.n.push(...n); this.c.push(...c); return this.p.length / 3 - 1; }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); return g; }
  /** A stone: a slightly tilted top, a worn edge, sides down into the bed. */
  stone(c, y, tilt, col, edge = 0.009, round = 0.018, joint = 0.0045, rough = null) {
    const foot = inset(c, joint, round); if (!foot) return; if (rough) for (const q of foot) { q[0] += (rough() - 0.5) * 0.007; q[1] += (rough() - 0.5) * 0.007; } const m = mid(foot), reach = foot.reduce((a, q) => a + Math.hypot(q[0] - m[0], q[1] - m[1]), 0) / foot.length, top = foot.map((q) => { const l = Math.hypot(q[0] - m[0], q[1] - m[1]) || 1, k = Math.max(0.3, 1 - edge / Math.max(l * 0.75 + reach * 0.25, 0.012)); return [m[0] + (q[0] - m[0]) * k, m[1] + (q[1] - m[1]) * k]; }), N = top.length, h = ([x, z]) => y + (x - m[0]) * tilt[0] + (z - m[1]) * tilt[1], up = new THREE.Vector3(-tilt[0], 1, -tilt[1]).normalize().toArray(), s = area(c) > 0 ? 1 : -1, dark = col.map((v) => v * 0.72);
    const T = top.map((q) => this.put([q[0], h(q), q[1]], up, col)), B = [], F = []; for (let k = 0; k < N; k++) { const a = foot[(k + N - 1) % N], b = foot[(k + 1) % N], e = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...e) || 1, o = [e[1] / L * s, -e[0] / L * s], q = foot[k]; B.push(this.put([q[0], h(q) - edge * 0.62, q[1]], [o[0] * 0.8, 0.6, o[1] * 0.8], col)); F.push(this.put([q[0], y - 0.03, q[1]], [o[0], 0, o[1]], dark)); }
    const tri = (a, b, d) => (s > 0 ? this.i.push(a, d, b) : this.i.push(a, b, d)); for (let k = 1; k < N - 1; k++) tri(T[0], T[k], T[k + 1]); for (let k = 0; k < N; k++) { const q = (k + 1) % N; tri(T[k], B[k], B[q]); tri(T[k], B[q], T[q]); tri(B[k], F[k], F[q]); tri(B[k], F[q], B[q]); }
  }
  /** A box with its front edges taken off, turned and placed by `M`. */
  block(w, h, d, bevel, col, M) {
    const v = new THREE.Vector3(), q = new THREE.Vector3(), R = new THREE.Matrix3().setFromMatrix4(M), H = [w / 2, h / 2, d / 2];
    for (let a = 0; a < 3; a++) for (const s of [1, -1]) { const u = (a + 1) % 3, t = (a + 2) % 3, face = (k, l, out, ins) => { const x = [0, 0, 0]; x[a] = s * (H[a] - out); x[u] = k * (H[u] - ins); x[t] = l * (H[t] - ins); return x; }, at = (x, n) => { v.set(...x).applyMatrix4(M); q.set(...n).applyMatrix3(R).normalize(); return this.put(v.toArray(), q.toArray(), col); }, n = [0, 0, 0]; n[a] = s; const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], I = C.map(([k, l]) => at(face(k, l, 0, bevel), n)), f = (A, B, D, E) => (s > 0 ? this.i.push(A, B, D, A, D, E) : this.i.push(A, D, B, A, E, D)); f(...I);
      const O = C.map(([k, l]) => { const m = [...n]; m[u] = k * 0.5; m[t] = l * 0.5; return at(face(k, l, bevel, 0), m); }); for (let k = 0; k < 4; k++) { const z = (k + 1) % 4; f(I[k], O[k], O[z], I[z]); } }
  }
}
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

/** Grit: a tone and a relief that repeat every `size` metres, laid on by position in the world. */
let grit = null;
function gritty(mat, { size, tone, bump, patch = 0, cracks = false }) {
  grit ??= (() => { const S = 512, a = tilingNoise(S, 48, 3, 61), b = tilingNoise(S, 6, 4, 62), px = new Uint8Array(S * S * 4), at = (x, y) => { const i = ((y + S) % S) * S + (x + S) % S; return a[i] * 0.75 + b[i] * 0.25; }; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4, i = y * S + x; px[o] = 127.5 - (at(x + 1, y) - at(x - 1, y)) * 400; px[o + 1] = 127.5 - (at(x, y + 1) - at(x, y - 1)) * 400; px[o + 2] = 255 * a[i]; px[o + 3] = 255 * b[i]; } const t = new THREE.DataTexture(px, S, S); Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 16, needsUpdate: true }); return t; })();
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGrit = { value: grit }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGw, vGn;').replace('#include <project_vertex>', '#include <project_vertex>\nvGw = (modelMatrix * vec4(transformed, 1.0)).xyz; vGn = mat3(modelMatrix) * objectNormal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGw, vGn; uniform sampler2D uGrit; float vPatch = 0.0;\nvec4 gritAt(float k) { vec3 n = abs(vGn); vec2 q = n.y > max(n.x, n.z) ? vGw.xz : n.x > n.z ? vGw.zy : vGw.xy; return texture2D(uGrit, q * k); }')
      .replace('#include <color_fragment>', `#include <color_fragment>\n { vec4 g = gritAt(${(1 / size).toFixed(3)}), w = gritAt(0.171); diffuseColor.rgb *= 1.0 + (g.b - 0.5) * ${tone.toFixed(3)} + (w.a - 0.5) * 0.30;${patch ? `
   vec4 pa = gritAt(0.083), pb = gritAt(0.29); float damp = smoothstep(0.50, 0.66, pa.a * 0.7 + pb.a * 0.3), spot = smoothstep(0.80, 0.90, gritAt(0.47).a); vPatch = damp; diffuseColor.rgb *= (1.0 + (pa.a - 0.5) * ${(patch * 1.1).toFixed(3)}) * mix(1.0, ${(1 - patch * 0.55).toFixed(3)}, damp) * (1.0 - ${(patch * 0.4).toFixed(3)} * spot);` : ''}${cracks ? '\n   { vec4 ca = gritAt(0.11), cb = gritAt(0.6); float ln = abs(ca.a + (cb.a - 0.5) * 0.10 - 0.44); diffuseColor.rgb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.0022, ln)) * smoothstep(0.5, 0.6, gritAt(0.037).a); }' : ''} }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n { vec3 n = abs(vGn); vec2 g = (gritAt(${(1 / size).toFixed(3)}).rg - 0.5) * ${bump.toFixed(3)} * clamp(1.4 - length(vViewPosition) * 0.06, 0.15, 1.0); vec3 b = n.y > max(n.x, n.z) ? vec3(g.x, 0.0, g.y) : n.x > n.z ? vec3(0.0, g.y, g.x) : vec3(g.x, g.y, 0.0); normal = normalize(normal + (viewMatrix * vec4(b, 0.0)).xyz); }`); };
  mat.customProgramCacheKey = () => `dsg-gritty-${size}-${tone}-${bump}-${patch}-${cracks}`; return mat;
}

function drive(fg, gy, rooms, look, group, keep) {
  const r = rng(907), tones = (look?.pattern?.tones ?? [look?.color ?? '#6f675a']).map(lin), stones = fg.surfaces.filter((s) => s.kind === 'stamped'), borders = fg.surfaces.filter((s) => s.kind === 'border'), bag = new Bag(), bed = new Bag(), sand = lin(look?.pattern?.joint ?? '#4a4338'), size = (look?.pattern?.stone_mm ?? 450) / 1000 * 0.80, EARTH = lin('#7d7467');
  // where the paving meets the house or the wall it is darker: damp, dirt, and less sky
  const walls = [...rooms.map((q) => q.map((p) => [p[0], p[1]])), ...fg.parts.filter((p) => p.material === 'brick').map((p) => { const a = THREE.MathUtils.degToRad(p.yaw_deg), c = Math.cos(a), s = Math.sin(a), [w, , d] = p.size; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [p.centre[0] + i * w / 2 * c + j * d / 2 * s, p.centre[2] - i * w / 2 * s + j * d / 2 * c]); })];
  const near = ([x, z]) => { let b = 9; for (const q of walls) for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const e = [q[i][0] - q[j][0], q[i][1] - q[j][1]], t = Math.max(0, Math.min(1, ((x - q[j][0]) * e[0] + (z - q[j][1]) * e[1]) / (e[0] ** 2 + e[1] ** 2 || 1))); b = Math.min(b, Math.hypot(x - q[j][0] - e[0] * t, z - q[j][1] - e[1] * t)); } return b; }, foot = (p) => { const t = Math.min(1, near(p) / 0.55); return 0.58 + 0.42 * t * t * (3 - 2 * t); };
  for (let k = 0; k < 3; k++) sand[k] = sand[k] * 0.45 + lin('#77705f')[k] * 0.62;
  const flat = (c, y) => { const s = area(c) > 0, I = c.map((q) => bed.put([q[0], y, q[1]], [0, 1, 0], ((k) => sand.map((v) => v * k))(foot(q)))); for (let k = 1; k < I.length - 1; k++) if (s) bed.i.push(I[0], I[k + 1], I[k]); else bed.i.push(I[0], I[k], I[k + 1]); };
  for (const s of stones) {
    const o = s.polygon.map((p) => [p[0], p[2]]), xs = o.map((p) => p[0]), zs = o.map((p) => p[1]), top = gy + s.top_m;
    for (const whole of cells([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], size * 0.86, 411)) { const c = trim(whole, o, rooms); if (!c) continue; flat(c, top - 0.007); const t = tones[Math.floor(r() * tones.length)], worn = (0.86 + r() * 0.5) * foot(mid(c)), warm = (r() - 0.35) * 0.16, tone = t.map((v, k) => v * 0.55 + EARTH[k] * 0.45); bag.stone(c, top - 0.0025 + (r() - 0.5) * 0.005, [(r() - 0.5) * 0.022, (r() - 0.5) * 0.022], tone.map((v, k) => v * worn * (1 + warm * (1 - k))), 0.010, 0.030, 0.0034, r); }
  }
  for (const s of borders) {                                                     // a border is a course of long setts, laid end to end between its two edges
    const [a, b, c, d] = s.polygon.map((p) => [p[0], p[2]]), L = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - c[0], d[1] - c[1])), n = Math.max(1, Math.round(L / 0.3)), at = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], base = lin(0x4a4947);
    for (let k = 0; k < n; k++) { const q = [at(a, b, k / n), at(a, b, (k + 1) / n), at(d, c, (k + 1) / n), at(d, c, k / n)], out = trim(q, q.map((p) => [...p]), rooms); if (!out) continue; flat(out, gy + s.top_m - 0.007); bag.stone(out, gy + s.top_m - 0.001 + (r() - 0.5) * 0.004, [(r() - 0.5) * 0.01, (r() - 0.5) * 0.01], ((k) => base.map((v) => v * k))(0.75 + r() * 0.6), 0.006, 0.007, 0.004); }
  }
  const kerbs = fg.surfaces.filter((s) => s.kind === 'kerb'), kerb = new Bag(); for (const s of kerbs) {                       // the kerb: single stones a yard long, their edges knocked round
    const q = s.polygon.map((p) => [p[0], p[2]]); if (q.length !== 4) continue; const L = [0, 1].map((i) => Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1])), o = L[0] >= L[1] ? q : [q[1], q[2], q[3], q[0]], [a, b, c, d] = o, n = Math.max(1, Math.round(Math.max(...L) / 0.915)), at = (p, u, t) => [p[0] + (u[0] - p[0]) * t, p[1] + (u[1] - p[1]) * t], base = lin(0x77736b);
    for (let k = 0; k < n; k++) kerb.stone([at(a, b, k / n), at(a, b, (k + 1) / n), at(d, c, (k + 1) / n), at(d, c, k / n)], gy + s.top_m + (r() - 0.5) * 0.006, [(r() - 0.5) * 0.01, 0], ((k2) => base.map((v) => v * k2))(0.62 + r() * 0.42), 0.016, 0.014, 0.006);
  }
  const put = (bag2, mat, name) => { if (!bag2.i.length) return; const m = new THREE.Mesh(keep(bag2.geometry()), keep(mat)); m.receiveShadow = true; m.userData.site = 'front-garden'; m.name = name; group.add(m); };
  put(bed, gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.7 }), { size: 0.35, tone: 0.9, bump: 1.4, patch: 0.5 }), 'real:joints'); put(bag, gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: look?.roughness ?? 0.85, envMapIntensity: 0.7 }), { size: 0.41, tone: 0.62, bump: 1.7, patch: 0.62 }), 'real:stones');
  put(kerb, gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.7 }), { size: 0.3, tone: 0.6, bump: 1.2, patch: 0.5 }), 'real:kerb');
}

function wall(fg, gy, group, keep) {
  const parts = fg.parts.filter((p) => p.material === 'brick'); if (!parts.length) return; const r = rng(551), bag = new Bag(), mortar = [], M = new THREE.Matrix4(), T = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
  const clay = ['#8f5845', '#7f4c3d', '#99634f', '#704539', '#a5735d', '#613d36', '#8a5e50', '#86503f'].map(lin), brick = () => { const c = clay[Math.floor(r() * clay.length)], k = 0.80 + r() * 0.36; return c.map((v) => v * k); }, J = 0.011, BL = 0.215, BH = 0.065, cap = BH * 1.0 + 0.037;
  for (const p of parts) {
    const [w, h, d] = p.size, pier = w < 0.6; M.compose(new THREE.Vector3(p.centre[0], p.centre[1] + gy, p.centre[2]), new THREE.Quaternion().setFromAxisAngle(up, THREE.MathUtils.degToRad(p.yaw_deg)), new THREE.Vector3(1, 1, 1));
    const body = h - cap - (pier ? 0 : 0), rows = Math.floor(body / (BH + J)), rh = body / rows, g = new THREE.BoxGeometry(w - 0.020, body, d - 0.020); g.translate(0, -h / 2 + body / 2, 0); g.applyMatrix4(M); mortar.push(g);
    const lay = (len, face, turn) => { for (let j = 0; j < rows; j++) { const y = -h / 2 + rh * (j + 0.5), n = Math.max(1, Math.round(len / (BL + J))), bl = len / n, off = j % 2 ? bl / 2 : 0; for (let i = -1; i <= n; i++) { const a = Math.max(-len / 2, -len / 2 + i * bl + off), b = Math.min(len / 2, -len / 2 + (i + 1) * bl + off); if (b - a < 0.035) continue; T.makeRotationY(turn).multiply(new THREE.Matrix4().makeTranslation((a + b) / 2, y, face - 0.02 + (r() - 0.5) * 0.0022)); T.premultiply(M); bag.block(b - a - J, rh - J, 0.04, 0.005, brick(), T); } } };
    lay(w, d / 2, 0); lay(w, d / 2, Math.PI); if (d > 0.1) { lay(d, w / 2, Math.PI / 2); lay(d, w / 2, -Math.PI / 2); }
    // the top: plain bricks on edge, along the wall and over each pier
    { const n = Math.round(w / (BH + J)), s = w / n; const g2 = new THREE.BoxGeometry(w - 0.034, cap - 0.012, d - 0.012); g2.translate(0, h / 2 - cap / 2 - 0.004, 0); g2.applyMatrix4(M); mortar.push(g2); for (let i = 0; i < n; i++) { T.makeTranslation(-w / 2 + s * (i + 0.5), h / 2 - cap / 2 + (r() - 0.5) * 0.002, 0).premultiply(M); bag.block(s - J, cap - 0.004, d + (pier ? 0.004 : 0.012), 0.006, brick(), T); } }
  }
  const mm = new THREE.Mesh(keep(mergeGeometries(mortar, false)), keep(gritty(new THREE.MeshStandardMaterial({ color: 0x9a9082, roughness: 1, envMapIntensity: 0.7 }), { size: 0.3, tone: 0.5, bump: 0.9 }))), bm = new THREE.Mesh(keep(bag.geometry()), keep(gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.7 }), { size: 0.31, tone: 0.75, bump: 1.3 })));
  mortar.forEach((g) => g.dispose()); for (const m of [mm, bm]) { m.castShadow = m.receiveShadow = true; m.userData.site = 'front-garden'; group.add(m); } bm.name = 'real:bricks';
}

function bins(fg, gy, group, keep, colours) {
  const by = new Map(); for (const p of fg.parts) if (/BIN/.test(p.of)) { if (!by.has(p.of)) by.set(p.of, []); by.get(p.of).push(p); } const solid = [], rubber = [];
  /** Rounded-square rings stacked up: [y, width, depth, corner radius, shift in z]. */
  const skin = (rings, col) => { const n = 9, g = new Bag(), R = rings.map(([y, w, d, c, z = 0]) => { const out = []; for (let q = 0; q < 4; q++) for (let k = 0; k < n; k++) { const a = Math.PI / 2 * (q + k / (n - 1)), sx = q === 0 || q === 3 ? 1 : -1, sz = q < 2 ? 1 : -1; out.push([sx * (w / 2 - c) + c * Math.cos(a), y, sz * (d / 2 - c) + c * Math.sin(a) + z]); } return out; }), N = R[0].length; R.forEach((ring) => ring.forEach((p) => g.put(p, [0, 1, 0], col))); for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < N; k++) { const q = (k + 1) % N; g.i.push(i * N + k, (i + 1) * N + k, (i + 1) * N + q, i * N + k, (i + 1) * N + q, i * N + q); } for (const [i, up] of [[0, 0], [R.length - 1, 1]]) for (let k = 1; k < N - 1; k++) { const o = i * N; if (up) g.i.push(o, o + k + 1, o + k); else g.i.push(o, o + k, o + k + 1); } const e = g.geometry(); e.computeVertexNormals(); return e; };
  for (const [, ps] of by) {
    const body = ps.reduce((a, b) => (b.size[1] > a.size[1] ? b : a)), lid = ps.filter((p) => p !== body).reduce((a, b) => (b.size[0] > a.size[0] ? b : a)), wheels = ps.filter((p) => p !== body && p !== lid), col = lin(colours[body.material] ?? colours.black), [w, h, d] = body.size, lo = -h / 2, back = wheels.length ? Math.sign(wheels[0].centre[2] - body.centre[2]) || -1 : -1;
    const M = new THREE.Matrix4().compose(new THREE.Vector3(body.centre[0], body.centre[1] + gy, body.centre[2]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(body.yaw_deg)), new THREE.Vector3(1, 1, 1)), put = (g, to = solid) => { g.applyMatrix4(M); to.push(g); };
    const foot = lo + 0.045, s = 0.80; put(skin([[foot, w * s - 0.03, d * s - 0.03, 0.05], [foot + 0.012, w * s, d * s, 0.055], [lo + h * 0.55, w * 0.92, d * 0.92, 0.05], [h / 2 - 0.07, w * 0.985, d * 0.985, 0.045], [h / 2 - 0.066, w + 0.022, d + 0.022, 0.05], [h / 2 - 0.03, w + 0.024, d + 0.024, 0.05], [h / 2 - 0.002, w + 0.018, d + 0.018, 0.048]], col));
    const [lw, lh, ld] = lid.size, ly = lid.centre[1] - body.centre[1] - lh / 2, lz = lid.centre[2] - body.centre[2]; put(skin([[ly - 0.022, lw - 0.012, ld - 0.012, 0.055, lz], [ly - 0.02, lw, ld, 0.06, lz], [ly + 0.012, lw, ld, 0.06, lz], [ly + 0.022, lw - 0.012, ld - 0.012, 0.055, lz], [ly + 0.04, lw - 0.05, ld - 0.05, 0.06, lz], [ly + lh * 0.72, lw * 0.80, ld * 0.80, 0.08, lz], [ly + lh * 0.93, lw * 0.62, ld * 0.62, 0.09, lz], [ly + lh, lw * 0.42, ld * 0.42, 0.08, lz]], col.map((v) => v * 1.04)));
    const bar = new THREE.CylinderGeometry(0.014, 0.014, lw * 0.78, 14); bar.rotateZ(Math.PI / 2); bar.translate(0, h / 2 - 0.02, back * (d / 2 + 0.055)); tinted(bar, col); put(bar); for (const x of [-0.36, 0, 0.36]) { const g = new THREE.BoxGeometry(0.02, 0.05, 0.075); g.translate(x * lw, h / 2 - 0.028, back * (d / 2 + 0.03)); tinted(g, col); put(g); }
    for (const q of wheels) { const g = new THREE.CylinderGeometry(0.1, 0.1, 0.045, 28); g.rotateZ(Math.PI / 2); g.translate(q.centre[0] - body.centre[0], lo + 0.1 - 0.08, back * (d / 2 - 0.04)); tinted(g, lin(0x121314)); put(g, rubber); const c = new THREE.CylinderGeometry(0.055, 0.055, 0.052, 20); c.rotateZ(Math.PI / 2); c.translate(q.centre[0] - body.centre[0], lo + 0.1 - 0.08, back * (d / 2 - 0.04)); tinted(c, lin(0x2a2c2e)); put(c, rubber); }
  }
  const other = new Bag(); for (const p of fg.parts) if (p.material !== 'brick' && !/BIN/.test(p.of)) other.block(...p.size, Math.min(0.012, Math.min(...p.size) * 0.3), lin(colours[p.material] ?? colours.black), new THREE.Matrix4().compose(new THREE.Vector3(p.centre[0], p.centre[1] + gy, p.centre[2]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(p.yaw_deg)), new THREE.Vector3(1, 1, 1))); if (other.i.length) solid.push(other.geometry());
  const strip = (g) => { g.deleteAttribute('uv'); return g; }; for (const [list, rough] of [[solid, 0.42], [rubber, 0.8]]) { if (!list.length) continue; const m = new THREE.Mesh(keep(mergeGeometries(list.map(strip), false)), keep(gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, envMapIntensity: 0.8 }), { size: 0.16, tone: 0.08, bump: 0.10 }))); m.castShadow = m.receiveShadow = true; m.userData.site = 'front-garden'; m.name = 'real:bins'; group.add(m); list.forEach((g) => g.dispose()); }
}
const tinted = (g, col) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };

/** The shade of a tree that stands across the street, out of every picture: its leaves are never drawn, only their shadow falls on the wall and the drive. */
function shade(at, group, keep, seed = 77) {
  const r = rng(seed), n = 15500, g = new THREE.PlaneGeometry(0.085, 0.06), m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false }), t = new THREE.InstancedMesh(keep(g), keep(m), n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const clumps = Array.from({ length: 52 }, () => { const a = r() * 6.283, u = r() * 2 - 1, k = 0.55 + r() * 0.45, s = Math.sqrt(1 - u * u); return [Math.cos(a) * s * 3.5 * k, u * 2.3 * k, Math.sin(a) * s * 3.5 * k, 0.38 + r() * 0.5]; });
  for (let i = 0; i < n; i++) { const c = clumps[i % clumps.length], a = r() * 6.283, u = r() * 2 - 1, k = Math.cbrt(r()) * c[3], s = Math.sqrt(1 - u * u); q.setFromEuler(e.set(r() * 6, r() * 6, r() * 6)); t.setMatrixAt(i, M.compose(new THREE.Vector3(at[0] + c[0] + Math.cos(a) * s * k, at[1] + c[1] + u * k * 0.8, at[2] + c[2] + Math.sin(a) * s * k), q, one)); }
  t.castShadow = true; t.frustumCulled = false; t.name = 'real:tree-shade'; t.userData.site = 'front-garden'; t.raycast = () => {}; t.onBeforeRender = (R, S, C, geo) => { geo.drawRange.count = 0; }; t.onBeforeShadow = (R, o, C, SC, geo) => { geo.drawRange.count = Infinity; }; group.add(t);
}

/** Fallen leaves: a few on the paving, more where the wind leaves them, at the foot of the wall, the house and the kerb, and on the grass beside. Pure but for the mesh. */
function fallen(fg, gy, rooms, group, keep) {
  const r = rng(313), P = fg.surfaces.filter((s) => s.polygon.length === 4), n = 620, g = new THREE.BufferGeometry(), v = [[-0.5, 0, 0], [-0.1, 0.10, 0.34], [0.5, 0.03, 0.02], [-0.05, 0.05, -0.33], [0, -0.02, 0]]; g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); g.setIndex([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]); g.computeVertexNormals();
  const m = new THREE.InstancedMesh(keep(g), keep(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.7 })), n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), tones = [0x6e4a22, 0x8a6428, 0x573c1e, 0x76682e, 0x613419, 0x4c4a22]; let k = 0;
  for (let t = 0; t < n * 6 && k < n && P.length; t++) {
    const s = P[Math.floor(r() * P.length)], [a, b, d, f] = s.polygon.map((p) => [p[0], p[2]]), u = r(), w = r() < 0.72 ? (r() < 0.5 ? r() * r() * 0.10 : 1 - r() * r() * 0.10) : r(), flip = r() < 0.5, x = flip ? u : w, y = flip ? w : u, at = [0, 1].map((i) => (a[i] * (1 - x) + b[i] * x) * (1 - y) + (f[i] * (1 - x) + d[i] * x) * y); if (rooms.some((o) => within(o, at))) continue;
    const size = 0.035 + r() * 0.035; m.setMatrixAt(k, M.compose(new THREE.Vector3(at[0], gy + s.top_m + 0.006, at[1]), q.setFromEuler(e.set((r() - 0.5) * 0.5, r() * 6.283, (r() - 0.5) * 0.5)), new THREE.Vector3(size, size, size))); m.setColorAt(k++, c.setHex(tones[Math.floor(r() * tones.length)]));
  }
  m.count = k; m.receiveShadow = true; m.frustumCulled = false; m.name = 'real:leaves'; m.userData.site = 'front-garden'; m.raycast = () => {}; if (k) group.add(m);
}

/** Builds the group. `rooms`: ground-floor room outlines [[x, z], ...]; `look`: the finish of the drive now chosen. `old(name)`: the ordinary meshes it stands for are hidden by the caller. */
export function realFront(fg, { gy, rooms, look, colours, rest, sun = null }) {
  const group = new THREE.Group(), kept = [], keep = (x) => { kept.push(x); return x; }; group.name = 'real-front';
  drive(fg, gy, rooms, look, group, keep); wall(fg, gy, group, keep); bins(fg, gy, group, keep, colours); fallen(fg, gy, rooms, group, keep);
  const at = fg.label_at; if (sun && at && sun[1] > 0.15) { const k = 7.5 / sun[1], out = at[2] + sun[2] * k * 0.8; if (out > at[2] + 3) shade([at[0] - 2 + sun[0] * k, gy + 7.4, at[2] - 2.2 + sun[2] * k], group, keep); }
  const nf = fg.front?.normal; if (sun && nf && sun[1] > 0.15) { const t = [nf[2], -nf[0]], s = Math.sign(sun[0] * t[0] + sun[2] * t[1]) || 1, all = rooms.flat(), side = Math.max(...all.map((p) => (p[0] * t[0] + p[1] * t[1]) * s)), front = Math.max(...all.map((p) => p[0] * nf[0] + p[1] * nf[2])), k = 6.5, w = [t[0] * side * s + nf[0] * (front - 3.4), t[1] * side * s + nf[2] * (front - 3.4)]; if (Math.abs(sun[0] * t[0] + sun[2] * t[1]) > 0.2) shade([w[0] + sun[0] * k, gy + 3.9 + sun[1] * k, w[1] + sun[2] * k], group, keep, 78); }
  const others = fg.surfaces.filter((s) => !['stamped', 'border', 'gravel'].includes(s.kind) && !(s.kind === 'kerb' && s.polygon.length === 4)).map((s) => surfaceShape(s, gy)); if (others.length) { const m = new THREE.Mesh(keep(mergeGeometries(others, false)), keep(gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, envMapIntensity: 0.75, map: rest.map, color: 0xf4efe6 }), { size: 0.12, tone: 0.8, bump: 2.6, patch: 0.24, cracks: true }))); m.receiveShadow = true; m.userData.site = 'front-garden'; group.add(m); others.forEach((g) => g.dispose()); }
  group.userData.dispose = () => { for (const k of kept) k.dispose(); group.removeFromParent(); }; return group;
}

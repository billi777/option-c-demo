// Round the plot in the Realistic setting (ADR 0101): a loose field hedge with trees in it, so the house does not stand alone in a meadow. Made up from a seed and the
// plot's own size, never from a map: nothing here says where the house is. The plants use the garden's own leaves and bark.
import * as THREE from 'three';
import { rng } from './noise.js';
import { keepOutOfAO, shrubGeometry, treeGeometry } from './foliage.js';

const toLine = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = d[0] ** 2 + d[1] ** 2 || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l)); return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t); };
/** Where the plants stand (x, z in metres). `rect`: [x0, z0, x1, z1] of the hedge line; `keep`: places seen from or walked on, each { p, r } a circle or { a, b, r } a strip that stays free; `off(x, z)`: true where nothing may grow. */
export function planting(rect, keep, off = () => false, seed = 303) {
  const r = rng(seed), [x0, z0, x1, z1] = rect, ring = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], bushes = [], trees = [];
  const free = (x, z, more) => !off(x, z) && keep.every((k) => (k.p ? Math.hypot(x - k.p[0], z - k.p[1]) : toLine([x, z], k.a, k.b)) > k.r + more);
  for (let e = 0; e < 4; e++) {
    const a = ring[e], b = ring[(e + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [t[1], -t[0]]; let next = 2 + r() * 4;
    for (let d = 0; d < L; d += 0.62 + r() * 0.3) {
      const o = (r() - 0.5) * 0.5, x = a[0] + t[0] * d + n[0] * o, z = a[1] + t[1] * d + n[1] * o, s = 0.82 + r() * 0.42, spin = r() * 6.283, tint = r(); if (free(x, z, 0)) bushes.push({ x, z, s, sy: 1.15 + r() * 0.45, rot: spin, tint });
      if (d < next) continue; next = d + 5 + r() * 6; const far = 0.6 + r() * 7, tx = a[0] + t[0] * d + n[0] * far, tz = a[1] + t[1] * d + n[1] * far, k = { x: tx, z: tz, s: 0.62 + r() * 0.6, sy: 0.9 + r() * 0.25, rot: r() * 6.283, tint: r() }; if (free(tx, tz, 3.2)) trees.push(k);
    }
  }
  return { bushes, trees };
}

/** The lawn's map (red: open grass) with small patches of grass that walls close off on every side taken out: the floor of a bay is no lawn. `per`: pixels in a square metre. Gives how many patches went. */
export function closeYards(px, w, h, per, most = 5) {
  const seen = new Uint8Array(w * h), open = (i) => px[i * 4] > 127; let gone = 0;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !open(s)) continue; const patch = [s]; let edge = false; seen[s] = 1;
    for (let k = 0; k < patch.length; k++) { const i = patch[k], x = i % w, y = (i - x) / w; if (!x || !y || x === w - 1 || y === h - 1) edge = true; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !seen[j] && open(j)) { seen[j] = 1; patch.push(j); } }
    if (!edge && patch.length < most * per) { gone++; for (const i of patch) px[i * 4] = 0; }
  }
  return gone;
}

const GREENS = [0xe6f0d2, 0xffffff, 0xd2e6c0, 0xfff6cf, 0xdcf0c4, 0xc8dcc0];
/** Builds the group: about five draw calls. `leaves`, `bark`: the garden's own materials. */
export function around({ rect, keep, off, gy, leaves, bark }) {
  const group = new THREE.Group(), made = [], P = planting(rect, keep, off), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color(); group.name = 'real-around';
  const plant = (geo, mat, list, tinted) => { made.push(geo); if (!list.length) return; const m = new THREE.InstancedMesh(geo, mat, list.length); made.push(m); list.forEach((p, i) => { m.setMatrixAt(i, m4.compose(at.set(p.x, gy - 0.05, p.z), q.setFromAxisAngle(up, p.rot), sc.set(p.s, p.s * p.sy, p.s))); if (tinted) m.setColorAt(i, c.setHex(GREENS[Math.floor(p.tint * GREENS.length)])); }); m.castShadow = m.receiveShadow = true; m.userData.site = 'planting'; m.raycast = () => {}; if (mat === leaves) keepOutOfAO(m); group.add(m); };
  plant(shrubGeometry(404, 1.7), leaves, P.bushes, true);
  for (let k = 0; k < 2; k++) { const t = treeGeometry(405 + k * 7, 1), here = P.trees.filter((_, i) => i % 2 === k); plant(t.leaves, leaves, here, true); plant(t.wood, bark, here, false); }
  group.userData.dispose = () => { for (const x of made) x.dispose(); group.removeFromParent(); }; return group;
}

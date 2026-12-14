// Dollhouse cutaway helpers (generic): clip a world-space mesh below a horizontal plane and build flat "cap" polygons where the
// plane cuts a closed solid (the walls). Only the batched DRAW copies are clipped (batch.js); the source meshes used for
// collision, picking and finishes are never altered. ADR 0037.
import * as THREE from 'three';

/**
 * Keep the part of an (already world-space) geometry with y <= `y`. Returns { geometry, segs } where `segs` are the cut edges
 * as [x1, z1, x2, z2] on the plane, `geometry` is non-indexed (null when nothing is left). Attributes are interpolated
 * (position, normal, uv1 ...); a triangle fully below is copied unchanged.
 */
export function clipBelow(geometry, y) {
  const pos = geometry.attributes.position;
  const names = Object.keys(geometry.attributes);
  const attrs = names.map((n) => geometry.attributes[n]);
  const index = geometry.index;
  const triCount = (index ? index.count : pos.count) / 3;
  const out = names.map(() => []);
  const segs = [];
  const vi = (t, k) => (index ? index.getX(t * 3 + k) : t * 3 + k);

  const push = (verts) => {                       // verts: array of arrays-of-attribute-values; fan triangulate
    for (let k = 1; k + 1 < verts.length; k++) {
      for (const v of [verts[0], verts[k], verts[k + 1]]) v.forEach((vals, a) => { for (const x of vals) out[a].push(x); });
    }
  };
  const read = (i) => attrs.map((at) => { const v = []; for (let c = 0; c < at.itemSize; c++) v.push(at.array[i * at.itemSize + c]); return v; });
  const lerp = (A, B, t) => A.map((va, a) => va.map((x, c) => x + (B[a][c] - x) * t));

  for (let t = 0; t < triCount; t++) {
    const V = [read(vi(t, 0)), read(vi(t, 1)), read(vi(t, 2))];
    const d = V.map((v) => y - v[0][1]);          // >= 0: below the plane (kept)
    const poly = [];
    const cutPts = [];
    for (let k = 0; k < 3; k++) {
      const A = V[k], B = V[(k + 1) % 3], da = d[k], db = d[(k + 1) % 3];
      if (da >= 0) poly.push(A);
      if ((da >= 0) !== (db >= 0)) {
        const s = da / (da - db);
        const P = lerp(A, B, s);
        P[0][1] = y;
        poly.push(P);
        cutPts.push(P);
      }
    }
    if (poly.length >= 3) push(poly);
    if (cutPts.length === 2 && poly.length >= 3) segs.push([cutPts[0][0][0], cutPts[0][0][2], cutPts[1][0][0], cutPts[1][0][2]]);
  }
  if (!out[0].length) return { geometry: null, segs };
  const g = new THREE.BufferGeometry();
  names.forEach((n, a) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(out[a]), attrs[a].itemSize)));
  return { geometry: g, segs };
}

/** Chain cut edges into closed loops (1 mm snapping) and triangulate each into a flat polygon at height `y`. */
export function capGeometry(segs, y) {
  const key = (x, z) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`;
  const adj = new Map();
  const add = (k, i, x, z) => { if (!adj.has(k)) adj.set(k, []); adj.get(k).push({ i, x, z }); };
  segs.forEach((s, i) => { add(key(s[0], s[1]), i, s[0], s[1]); add(key(s[2], s[3]), i, s[2], s[3]); });
  const used = new Uint8Array(segs.length);
  const verts = [];
  const idx = [];
  const stats = { segments: segs.length, loops: 0, open: 0, tooSmall: 0, noTriangles: 0 };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop = [[segs[i][0], segs[i][1]]];
    let end = [segs[i][2], segs[i][3]];
    const startK = key(segs[i][0], segs[i][1]);
    let closed = false;
    for (let guard = 0; guard < 5000; guard++) {
      loop.push(end);
      const k = key(end[0], end[1]);
      if (k === startK) { closed = true; loop.pop(); break; }
      const next = (adj.get(k) || []).find((e) => !used[e.i]);
      if (!next) break;
      used[next.i] = 1;
      const s = segs[next.i];
      end = key(s[0], s[1]) === k ? [s[2], s[3]] : [s[0], s[1]];
    }
    if (!closed) { stats.open++; continue; }
    if (loop.length < 3) { stats.tooSmall++; continue; }
    stats.loops++;
    const contour = loop.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    if (!tris.length) { stats.noTriangles++; stats.loops--; continue; }
    const base = verts.length / 3;
    for (const [x, z] of loop) verts.push(x, y, z);
    for (const t of tris) idx.push(base + t[0], base + t[1], base + t[2]);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.userData.stats = stats;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

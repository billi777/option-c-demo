// The treads of a stair as it is drawn: the Realistic setting gives each its own board.
import * as THREE from 'three';

/** Heights and outlines of a stair's treads, lowest first, from its drawn faces. */
export function treads(mesh) {
  const g = mesh.userData.raw ?? mesh.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, v = [0, 1, 2].map(() => new THREE.Vector3()), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), by = new Map();
  for (let i = 0; i < n; i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld)); e1.subVectors(v[1], v[0]); e2.subVectors(v[2], v[0]); e1.cross(e2); if (e1.y < 1e-6 || e1.y / e1.length() < 0.99) continue;
    const y = Math.round(v[0].y * 1000) / 1000, b = by.get(y) ?? by.set(y, new THREE.Box3()).get(y); v.forEach((q) => b.expandByPoint(q));
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([y, box]) => ({ y, box }));
}

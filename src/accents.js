// Small lights the Realistic setting adds beside the LEDs of the design (ADR 0100): the halo of a television on a lit wall, and step lights in a stair beside lit
// wall lines. High suggests both by where its stand-in lights happen to shine; Realistic has the true light of every fitting, so they need fittings of their own.
// Nothing here is in the design: they follow the LED group they stand beside, and only Realistic shows them.
import * as THREE from 'three';

const turn = (deg) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg || 0));
const mid = (e) => new THREE.Vector3(...e.p0).add(new THREE.Vector3(...e.p1)).multiplyScalar(0.5);

/** Heights and outlines of a stair's treads, lowest first, from its drawn faces. */
export function treads(mesh) {
  const g = mesh.userData.raw ?? mesh.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, v = [0, 1, 2].map(() => new THREE.Vector3()), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), by = new Map();
  for (let i = 0; i < n; i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld)); e1.subVectors(v[1], v[0]); e2.subVectors(v[2], v[0]); e1.cross(e2); if (e1.y < 1e-6 || e1.y / e1.length() < 0.99) continue;
    const y = Math.round(v[0].y * 1000) / 1000, b = by.get(y) ?? by.set(y, new THREE.Box3()).get(y); v.forEach((q) => b.expandByPoint(q));
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([y, box]) => ({ y, box }));
}

export function accents(manifest, meshes) {
  const L = manifest.lighting, F = manifest.visual?.furniture, out = []; if (!L?.elements?.length) return out;
  const wall = L.elements.filter((e) => e.plane === 'wall' && e.kind === 'strip');
  const put = (id, like, p0, p1, n, width, lumens) => out.push({ id, group: like.group, kind: 'strip', plane: 'wall', style: 'accent', level: like.level, p0: p0.toArray(), p1: p1.toArray(), n: n.toArray(), width_m: width, protrusion_m: 0, lumens, rgb: like.rgb, brightness: 1, emissive: 1, on: true, accent: true, hidden: /halo/.test(id) });
  for (const it of F?.items ?? []) {
    const parts = F.assets?.[it.asset]?.parts ?? [], scr = parts.find((p) => /^screen_/.test(p.material) && p.size[0] >= 900 && p.size[2] >= 500); if (!scr) continue;
    const q = turn(it.rotation_deg), at = new THREE.Vector3(...it.position), front = new THREE.Vector3(0, 0, 1).applyQuaternion(q), side = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const near = wall.map((e) => ({ e, d: mid(e).sub(at) })).filter(({ e, d }) => e.level === it.level && front.dot(new THREE.Vector3(...e.n)) > 0.9 && Math.abs(d.dot(front)) < 0.45 && Math.abs(d.dot(side)) < 2.2 && Math.abs(e.p1[1] - e.p0[1]) > 1).sort((a, b) => Math.abs(a.d.dot(side)) - Math.abs(b.d.dot(side)))[0]; if (!near) continue;
    const back = near.d.dot(front) + 0.05, w = scr.size[0] / 2000, y0 = scr.at[2] / 1000, h = scr.size[2] / 1000, P = (x, y) => at.clone().addScaledVector(side, x + scr.at[0] / 1000).addScaledVector(front, back).add(new THREE.Vector3(0, y0 + y, 0)), lean = (v) => v.addScaledVector(front, -0.7).normalize();
    put(`${it.id}:halo-top`, near.e, P(-w * 0.94, h + 0.014), P(w * 0.94, h + 0.014), lean(new THREE.Vector3(0, 1, 0)), 0.006, 640 * w); for (const s of [-1, 1]) put(`${it.id}:halo-${s < 0 ? 'l' : 'r'}`, near.e, P(s * (w + 0.014), h * 0.25), P(s * (w + 0.014), h * 0.97), lean(side.clone().multiplyScalar(s)), 0.006, 300 * h);
  }
  const box = new THREE.Box3(), c = new THREE.Vector3();
  for (const o of meshes.filter((x) => x.userData.surface === 'stair_tread' && !x.userData.dsg?.ghost)) {
    o.updateWorldMatrix(true, false); box.setFromObject(o); const near = wall.find((e) => e.level === o.userData.dsg?.level && box.distanceToPoint(mid(e)) < 1.2 && Math.abs(e.p1[1] - e.p0[1]) > 0.5); if (!near) continue;
    const st = (manifest.stairs ?? []).find((s) => s.id === o.name || s.id === o.userData.dsg?.id), dir = st ? new THREE.Vector3(...st.start_dir) : null, T = treads(o); if (!dir) continue;
    for (let i = 1; i < Math.min(T.length - 1, 8); i += 2) {        // in the riser above every second tread, under the next one
      const next = T[i + 1], b = next.box; b.getCenter(c); const face = dir.dot(c) - Math.abs(dir.dot(b.getSize(new THREE.Vector3()))) / 2, across = new THREE.Vector3(-dir.z, 0, dir.x), m = across.multiplyScalar(across.dot(c)).add(dir.clone().multiplyScalar(face - 0.002)); m.y = next.y - 0.055;
      const s = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.05); put(`${o.name}:step-${i + 1}`, near, m.clone().sub(s), m.clone().add(s), dir.clone().negate(), 0.012, 130);
    }
  }
  return out;
}

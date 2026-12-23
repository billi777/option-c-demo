// What gives light in a house, as the light baker (tools/realistic/baker.js) and the still picture (still.js) both reckon with it (ADR 0084, 0101).
import * as THREE from 'three';

/** The fittings: every LED element, every lit lamp and pendant, and the kitchen strips. Groups in a fixed order. */
export function fittings(V, extra = []) {
  const L = V.manifest.lighting ?? { elements: [], groups: {} }, groups = [...Object.keys(L.groups), 'lamps', 'kitchen', ...(V.outbuildings?.items.some((i) => i.ob.lights?.length) ? ['garden'] : [])], out = [];
  const put = (kind, a, b, g, n, power, radius, lift, bounceOnly) => out.push([...a, kind, ...b, groups.indexOf(g), ...n, power, radius, lift, bounceOnly ? 1 : 0, 0]);
  const wash = (n) => { const v = [n[0] * 0.25, n[1] * 0.25 - 1, n[2] * 0.25], l = Math.hypot(...v); return v.map((x) => x / l); }, off = (e, p) => (e.exterior ? p.map((x, i) => x + e.n[i] * 0.09) : p);      // a line of light along an outside wall washes down it
  for (const e of [...L.elements, ...extra]) put(e.kind === 'disc' ? 1 : 0, off(e, e.p0), off(e, e.p1), e.group, e.exterior && Math.abs(e.n[1]) < 0.5 ? wash(e.n) : e.n, e.lumens * (e.brightness ?? 1) * (e.on === false ? 0 : 1) / 1000, 0.02, e.accent ? 0.008 : e.exterior ? 0 : e.plane === 'wall' ? 0.06 : 0.015, false);
  V.furn.root.updateMatrixWorld(true); const box = new THREE.Box3(), b1 = new THREE.Box3(), m4 = new THREE.Matrix4(), c = new THREE.Vector3(), s = new THREE.Vector3(), shades = [];
  V.furn.root.traverse((o) => { if (!o.isMesh || !/lamp_shade/.test(o.material?.name ?? '')) return; o.geometry.computeBoundingBox(); const each = (M) => { b1.copy(o.geometry.boundingBox).applyMatrix4(M); shades.push(b1.clone()); }; if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); each(m4.premultiply(o.matrixWorld).clone()); } else if (o.userData.furniture?.members) for (const mb of o.userData.furniture.members) shades.push(mb.box.clone()); else each(o.matrixWorld); });
  for (const sh of shades) { sh.getCenter(c); sh.getSize(s); const flat = s.y < 0.13; put(flat ? 1 : 2, flat ? [c.x, sh.min.y - 0.01, c.z] : c.toArray(), flat ? [c.x, sh.min.y - 0.01, c.z] : c.toArray(), 'lamps', [0, -1, 0], flat ? 0.9 : 0.8, Math.max(0.05, Math.min(s.x, s.z) * 0.35), 0, false); }
  // a pendant shown as a model of its own (no cloth shade to find): its light hangs where the design has it
  const lampAt = (x, z) => shades.some((b) => Math.hypot(b.getCenter(c).x - x, c.z - z) < 0.5);
  for (const it of V.furn.items) if (/pendant/.test(it.asset) && !V.furn.isEmptied(it.id) && !lampAt(it.position[0], it.position[2])) put(1, [it.position[0], it.position[1] + 1.72, it.position[2]], [it.position[0], it.position[1] + 1.72, it.position[2]], 'lamps', [0, -1, 0], 3.4, 0.06, 0, false);
  for (const r of V.strips?.runs ?? []) put(0, r.a, r.b, 'kitchen', [0, -1, 0], 0.9 * Math.hypot(...r.a.map((x, i) => x - r.b[i])), 0.02, 0, true);
  if (groups.includes('garden')) for (const i of V.outbuildings.items) for (const l of i.ob.lights) put(1, l.position, l.position, 'garden', [0, -1, 0], 0.9, 0.04, 0.02, false);
  return { groups, data: new Float32Array(out.flat()), count: out.length, lamps: shades.length };
}

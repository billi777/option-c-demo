// Optional outbuildings (ADR 0023): data from manifest.site.outbuildings (compiled from the property's site.json).
// Each one is a group of merged box meshes (one mesh per finish), its own furniture (the normal procedural furniture
// builder, always fully shown) and soffit / ceiling downlights. It is a separate group so it can be switched ON/OFF
// without touching the house, and it is reusable for any outbuilding (garden room, shed, studio). Walls and slabs
// register as walk colliders / grounds only while the group is visible; passable glazed bays collide with nothing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildFurniture } from './furniture.js';

const KIND_TO_DSG = { wall: 'wall', glass: 'glazing', slab: 'slab', patio: 'slab' };

export async function buildOutbuildings(site, scene, mats, { mobile = false, base = location.href } = {}) {
  const items = [];
  const colliders = [];            // meshes the walk controls may collide with / stand on (while visible)
  for (const ob of site?.outbuildings ?? []) {
    const group = new THREE.Group();
    group.name = `outbuilding:${ob.id}`;
    group.userData.outbuilding = ob.id;
    // ---- shell: boxes merged per (finish, kind)
    const byKey = new Map();
    for (const p of ob.parts) {
      const key = `${p.finish}|${p.kind}`;
      if (!byKey.has(key)) byKey.set(key, []);
      const g = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]);
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p.centre),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(p.yaw_deg)),
        new THREE.Vector3(1, 1, 1)));
      byKey.get(key).push(g);
    }
    for (const [key, gs] of byKey) {
      const [finish, kind] = key.split('|');
      const geo = mergeGeometries(gs, false);
      gs.forEach((g) => g.dispose());
      const glass = kind === 'glass' || kind === 'glass_passable';
      const mesh = new THREE.Mesh(geo, mats.material(finish, glass ? THREE.DoubleSide : THREE.FrontSide));
      mesh.castShadow = !glass;
      mesh.receiveShadow = true;
      mesh.name = `${ob.id}:${kind}:${finish}`;
      mesh.userData.dsg = { id: `${ob.id}:${kind}`, kind: KIND_TO_DSG[kind] ?? 'outbuilding', level: ob.level, ghost: false };
      mesh.userData.site = ob.id;
      group.add(mesh);
      if (KIND_TO_DSG[kind]) colliders.push(mesh);
    }
    // ---- furniture (own scene graph so the house's furniture mode never hides it)
    const furn = await buildFurniture({ assets: ob.furniture.assets, items: ob.furniture.items }, mats,
      { mobile, base });
    await furn.setMode('essential');
    group.add(furn.root);
    // ---- downlights: emissive discs plus a few real lights
    const warm = new THREE.Color(0xffe2b0);
    const disc = new THREE.CylinderGeometry(0.05, 0.05, 0.006, 14);
    const dm = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: warm }), Math.max(1, ob.lights.length));
    const m4 = new THREE.Matrix4();
    ob.lights.forEach((l, i) => dm.setMatrixAt(i, m4.makeTranslation(...l.position)));
    dm.count = ob.lights.length;
    dm.userData.noPick = true;
    group.add(dm);
    const pls = [];
    const cx = ob.centre[0], cz = ob.centre[2], h = ob.height_mm / 1000;
    const spots = [[-0.28, 0.55], [0.28, 0.55], [0, -0.1]].map(([fx, fz]) => [cx + fx * ob.size_mm[0] / 1000, cz - fz * ob.size_mm[1] / 1000]);
    for (const [x, z] of spots) {
      const pl = new THREE.PointLight(0xffd9a0, mobile ? 0 : 5, 6.5, 1.6);
      pl.position.set(x, h - 0.45, z);
      pl.castShadow = false;
      pl.userData.outbuildingLight = true;
      group.add(pl);
      pls.push(pl);
    }
    scene.add(group);
    items.push({ ob, group, furn, colliders: colliders.filter((m) => m.userData.site === ob.id) });
  }
  const state = { on: new Map(items.map((i) => [i.ob.id, i.ob.default_on])) };
  const apply = () => {
    for (const i of items) {
      const on = state.on.get(i.ob.id);
      i.group.visible = on;
      for (const m of i.colliders) m.visible = on;
    }
  };
  apply();
  return {
    items, hasAny: items.length > 0,
    isOn: (id) => state.on.get(id) ?? false,
    setOn(id, v) { if (state.on.has(id)) { state.on.set(id, !!v); apply(); } },
    toggle(id) { this.setOn(id, !state.on.get(id)); return state.on.get(id); },
    // meshes the walk controls collide with / stand on, only while their outbuilding is ON
    walkMeshes: (kinds) => items.flatMap((i) => (state.on.get(i.ob.id) ? i.colliders : [])).filter((m) => kinds.has(m.userData.dsg.kind)),
    stats: () => items.map((i) => ({ id: i.ob.id, on: state.on.get(i.ob.id), meshes: i.group.children.length })),
  };
}

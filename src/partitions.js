// Optional glazed partitions (ADR 0029): data from manifest.visual.partitions (design.json "partitions"). Each partition is one
// group of merged box meshes (one mesh per finish and kind), switched ON/OFF as a whole. Frames and glass register as walk
// colliders only while ON; the glazed access door ("glass_passable" / "frame_passable") never collides, so it can be walked through.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const KIND_TO_DSG = { frame: 'wall', glass: 'glazing', glass_passable: 'passable_glazing', frame_passable: 'passable_frame' };

export function buildPartitions(list, scene, mats) {
  const items = [];
  for (const pa of list ?? []) {
    const group = new THREE.Group();
    group.name = `partition:${pa.id}`;
    group.userData.partition = pa.id;
    const byKey = new Map();
    for (const p of pa.parts) {
      const key = `${p.finish}|${p.kind}`;
      if (!byKey.has(key)) byKey.set(key, []);
      const g = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]);
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p.centre),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(p.yaw_deg)),
        new THREE.Vector3(1, 1, 1)));
      byKey.get(key).push(g);
    }
    const colliders = [];
    for (const [key, gs] of byKey) {
      const [finish, kind] = key.split('|');
      const geo = mergeGeometries(gs, false);
      gs.forEach((g) => g.dispose());
      const glass = kind.startsWith('glass');
      const mesh = new THREE.Mesh(geo, mats.material(finish, glass ? THREE.DoubleSide : THREE.FrontSide));
      mesh.castShadow = !glass;
      mesh.receiveShadow = true;
      mesh.name = `${pa.id}:${kind}:${finish}`;
      mesh.userData.dsg = { id: `${pa.id}:${kind}`, kind: KIND_TO_DSG[kind] ?? 'partition', level: pa.level, ghost: false };
      mesh.userData.partition = pa.id;
      mesh.userData.noPick = true;
      group.add(mesh);
      if (kind === 'frame' || kind === 'glass') colliders.push(mesh);
    }
    scene.add(group);
    items.push({ pa, group, colliders });
  }
  const state = new Map(items.map((i) => [i.pa.id, i.pa.default_on !== false]));
  const hiddenLevels = new Set();   // floors hidden by a level cut / the dollhouse: their partitions go with them
  const apply = () => { for (const i of items) { const on = state.get(i.pa.id); i.group.visible = on && !hiddenLevels.has(i.pa.level); for (const m of i.colliders) m.visible = on; } };
  apply();
  return {
    items, hasAny: items.length > 0,
    isOn: (id) => state.get(id) ?? false,
    showLevels(ids) { hiddenLevels.clear(); if (ids) for (const i of items) if (!ids.includes(i.pa.level)) hiddenLevels.add(i.pa.level); apply(); },
    setOn(id, v) { if (state.has(id)) { state.set(id, !!v); apply(); } },
    toggle(id) { this.setOn(id, !state.get(id)); return state.get(id); },
    reset() { for (const i of items) state.set(i.pa.id, i.pa.default_on !== false); apply(); },
    walkMeshes: (kinds) => items.flatMap((i) => (state.get(i.pa.id) ? i.colliders : [])).filter((m) => kinds.has(m.userData.dsg.kind)),
    stats: () => items.map((i) => ({ id: i.pa.id, on: state.get(i.pa.id), meshes: i.group.children.length })),
  };
}

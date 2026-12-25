// Optional outbuildings (ADR 0023): data from manifest.site.outbuildings (compiled from the property's site.json).
// Each one is a group of merged box meshes (one mesh per finish), its own furniture (the normal procedural furniture
// builder, always fully shown) and soffit / ceiling downlights. It is a separate group so it can be switched ON/OFF
// without touching the house, and it is reusable for any outbuilding (garden room, shed, studio). Walls and slabs
// register as walk colliders / grounds only while the group is visible; passable glazed bays collide with nothing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildFurniture } from './furniture.js';

const KIND_TO_DSG = { wall: 'wall', glass: 'glazing', slab: 'slab', patio: 'slab' };

/** Soft shadows on the floor of an outbuilding: a darker edge along the walls, and one under every piece that stands on the floor (ADR 0121). One picture, nothing to work out later. */
function floorShade(ob, assets, small) {
  const [w, d] = ob.size_mm.map((v) => v / 1000), px = (small ? 512 : 1024) / w, c = document.createElement('canvas'), k = c.getContext('2d'), far = 4000; c.width = Math.round(w * px); c.height = Math.round(d * px);
  k.fillStyle = '#fff'; k.fillRect(0, 0, c.width, c.height); const soft = (alpha, blur) => { k.shadowColor = `rgba(24,16,10,${alpha})`; k.shadowBlur = blur * px; k.shadowOffsetX = far; k.shadowOffsetY = 0; k.fillStyle = '#000'; };       // the shape itself is drawn outside the picture, only its soft shadow falls in
  soft(0.5, 0.5); const e = 0.16; for (const [x, y, a, b] of [[-1, -1, w + 2, 1 + e], [-1, d - e, w + 2, 1 + e], [-1, -1, 1 + e, d + 2], [w - e, -1, 1 + e, d + 2]]) k.fillRect(x * px - far, y * px, a * px, b * px);
  const t = -THREE.MathUtils.degToRad(ob.rotation_deg ?? 0), C = Math.cos(t), S = Math.sin(t);
  for (const it of ob.furniture.items) {
    const a = assets[it.asset]; if (!a?.dims || Math.abs(it.position[1] - ob.floor_top_m) > 0.05 || a.dims[2] < 60) continue; const dx = it.position[0] - ob.centre[0], dz = it.position[2] - ob.centre[2], x = dx * C + dz * S, z = -dx * S + dz * C;
    const low = Math.min(...a.parts.map((q) => q.at[2])), under = a.parts.filter((q) => q.at[2] < low + 160).reduce((v, q) => v + q.size[0] * q.size[1], 0) / (a.dims[0] * a.dims[1]), solid = Math.min(1, Math.max(0.35, under));       // a table on thin legs shades the floor less than a sofa
    for (const [alpha, blur, grow] of [[0.75 * solid, 0.10, 0.0], [0.45, 0.34, 0.02]]) { soft(alpha, blur); k.save(); k.translate((x + w / 2) * px - far, (z + d / 2) * px); k.rotate(-THREE.MathUtils.degToRad(it.rotation_deg ?? 0) - t); const W = (a.dims[0] / 1000 + grow) * px, D = (a.dims[1] / 1000 + grow) * px; k.fillRect(-W / 2, -D / 2, W, D); k.restore(); }
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.4, d - 0.4), new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const uv = m.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * (w - 0.4) / w, 0.5 + (uv.getY(i) - 0.5) * (d - 0.4) / d);       // the walls stand on the slab: only the floor between them
  m.rotation.set(-Math.PI / 2, 0, THREE.MathUtils.degToRad(ob.rotation_deg ?? 0)); m.position.set(ob.centre[0], ob.floor_top_m + 0.0025, ob.centre[2]); m.name = `${ob.id}:floor-shade`; m.renderOrder = 1; m.userData.noPick = m.userData.noCollide = true; return m;
}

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
    /** Beside detailed rooms (ADR 0121): calmer lamps that burn no spot into the ceiling, clear panes that are not whitened by them, and soft shadows on the floor. */
    settle(small = false) {
      for (const i of items) {
        if (i.settled) continue; i.settled = true; i.group.add(floorShade(i.ob, i.ob.furniture.assets, small));
        i.group.traverse((o) => {
          if (o.userData.outbuildingLight) { o.color.set(0xffeeda); o.intensity *= 0.52; o.position.y = i.ob.floor_top_m + 1.15; o.decay = 1.2; }
          else if (o.isMesh && o.material.roughness < 0.6 && !o.userData.dsg) { o.material = o.material.clone(); o.material.roughness = 0.75; }      // no star of a lamp that is not there on steel and black fronts
          else if (o.isMesh && o.name.includes(':glass')) { o.material = new THREE.MeshBasicMaterial({ color: 0x20282a, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }); }
        });
      }
    },
    toggle(id) { this.setOn(id, !state.on.get(id)); return state.on.get(id); },
    // meshes the walk controls collide with / stand on, only while their outbuilding is ON
    walkMeshes: (kinds) => items.flatMap((i) => (state.on.get(i.ob.id) ? i.colliders : [])).filter((m) => kinds.has(m.userData.dsg.kind)),
    stats: () => items.map((i) => ({ id: i.ob.id, on: state.on.get(i.ob.id), meshes: i.group.children.length })),
  };
}

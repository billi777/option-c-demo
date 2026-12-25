// Furniture layer (generic): draws the manifest's furniture scheme (viewer.json visual.furniture) from the
// library assets it ships (primitive parts with finish ids). Separate from the architectural GLB: switching
// Off / Essential / Furnished / Styled only changes visibility, never the building, its collision or spawns.
// The modes are a hierarchy (ADR 0013): each shows its own group and every group before it.
// Each (asset, finish, group, level) is ONE InstancedMesh, so a furnished house stays at a few dozen draw calls.
// Built-in (fixed) items without an external model - kitchen modules, sanitaryware - are merged into ONE static mesh
// per (finish, group, level) instead (ADR 0016): a modular kitchen of many small parts costs a handful of draws.
// Items may name an external CC0 model (ADR 0011): its processed GLB is loaded once and cloned per item, with
// the source materials mapped onto library finishes. If it cannot be loaded, the item is drawn with its
// procedural library asset instead, so every mode always works. External models of a group load the first time a
// mode shows that group (the default mode's groups load at start), so hidden styling costs no transfer.
// Floor isolation (ADR 0016): every item belongs to its room's level (manifest item.level, never its height); an
// item may list explicit levels (item.levels) when it spans floors. Each mode group holds one sub-group per level
// set, so a floor cut (setLevels) and a furniture mode combine: neither can reveal what the other hides.
import * as THREE from 'three';
import { asDrawn, SOURCE_LAYER } from './batch.js';
import { modelLoader } from './modelloader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { partsGeometry, turnGrain } from './partmesh.js';

export const GROUPS = ['essential', 'furnished', 'styled'];
const MODE_GROUPS = { off: [], essential: ['essential'], furnished: ['essential', 'furnished'],
  styled: ['essential', 'furnished', 'styled'] };
const groupOf = (it) => (GROUPS.includes(it.group) ? it.group : 'essential');
export const levelsOf = (it) => (Array.isArray(it.levels) && it.levels.length ? it.levels : [it.level ?? '']);
const levelKey = (it) => levelsOf(it).join('+');

function placeExternal(scene, it, mats, url) {
  const obj = scene.clone(true);
  obj.userData.url = url;
  const map = it.external.material_map || {};
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material?.name;
    if (map[name]) o.material = mats.material(map[name], THREE.FrontSide);
    o.castShadow = true;
    o.receiveShadow = true;
    o.userData.furniture = { asset: it.asset, external: it.external.role, group: groupOf(it), id: it.id,
      levels: levelsOf(it) };
  });
  obj.position.set(...(it.external.position || it.position));
  obj.rotation.y = THREE.MathUtils.degToRad(it.rotation_deg || 0);
  obj.userData.externalRole = it.external.role;
  obj.userData.itemId = it.id;
  return obj;
}

export async function buildFurniture(spec, mats, { mobile = false, base = location.href, preload = null, local = null, plan = null } = {}) {
  const root = new THREE.Group();
  root.name = 'furniture';
  const groups = Object.fromEntries(GROUPS.map((g) => [g, new THREE.Group()]));
  for (const g of GROUPS) { groups[g].name = `furniture:${g}`; root.add(groups[g]); }
  let visibleLevels = null;                     // null: every level (no floor cut)
  const levelGroups = new Map();                // `${group}|${levelKey}` -> Group
  const levelGroup = (g, it) => {
    const key = `${g}|${levelKey(it)}`;
    if (!levelGroups.has(key)) {
      const lg = new THREE.Group();
      lg.name = `furniture:${g}:${levelKey(it)}`;
      lg.userData.levels = levelsOf(it);
      lg.visible = visibleLevels === null || lg.userData.levels.some((l) => visibleLevels.has(l));
      groups[g].add(lg);
      levelGroups.set(key, lg);
    }
    return levelGroups.get(key);
  };
  const items = spec?.items ?? [];
  // Private local models (ADR 0018): each stands in for named furniture items (same group, same level, so the
  // furniture mode and the floor isolation apply to it unchanged). If a model cannot be loaded, the items it
  // replaces are drawn exactly as they would have been without it.
  const localItems = (local?.items ?? []).map((li) => {
    const anchor = items.find((i) => (li.replaces ?? []).includes(i.id));
    return anchor ? { ...li, group: groupOf(anchor), level: anchor.level, levels: levelsOf(anchor) } : null;
  }).filter(Boolean);
  const excluded = new Set(localItems.flatMap((li) => li.replaces ?? []));
  const localState = { placed: new Map(), failed: new Set(), loaded: new Set() };
  const missingAssets = new Set();
  const external = { placed: 0, failed: new Set(), roles: new Set(), pending: 0 };
  const scenes = new Map();       // url -> Promise<scene | null>
  // the loader (with the mesh / texture decoders a compressed package needs) is made once; with a load plan each file waits for its turn (ADR 0062)
  const getScene = (url, levels = []) => {
    if (!scenes.has(url)) {
      const run = async () => (await modelLoader(mats.renderer)).loadAsync(new URL(url, base).href);
      scenes.set(url, (plan ? plan.add({ name: url, weight: 3, levels: () => levels, run }) : run()).then((g) => g.scene, () => null));
    }
    return scenes.get(url);
  };
  const loaded = new Set();       // groups whose external models have been requested
  const byKey = new Map();
  const placed = new Set();       // items drawn by their external model (the manifest is never mutated)
  const placedObj = new Map();    // item -> its drawn model object (swapped when the quality tier changes)
  const urlOf = (it) => (mobile ? it.external.url_mobile : it.external.url);
  let instances = 0, triangles = 0;
  let onHidden = null;             // told whenever pieces are hidden or shown again
  const suppressed = new Set();   // item ids a layout option has moved, swapped or removed: not drawn here (ADR 0052); the manifest is never mutated
  const emptied = new Set();      // item ids hidden by Empty rooms (ADR 0072); together with the layout's, nothing else changes
  const replaced = new Set();     // drawn finer by a detailed room (roomset.js) while that is shown
  const hidden = (id) => suppressed.has(id) || emptied.has(id) || replaced.has(id);

  const addProcedural = (it) => {
    const a = spec.assets?.[it.asset];
    if (!a) { missingAssets.add(it.asset); return; }
    const byMat = new Map();
    for (const part of a.parts) {
      if (!byMat.has(part.material)) byMat.set(part.material, []);
      byMat.get(part.material).push(part);
    }
    for (const [finish, parts] of byMat) {
      if ((a.fixed || mobile) && !it.external) {          // the Performance tier draws ALL built-in furniture merged per finish (ADR 0057)
        const key = `fixed|${finish}|${groupOf(it)}|${levelKey(it)}`;
        if (!byKey.has(key)) byKey.set(key, { merged: true, finish, group: groupOf(it), levels: levelsOf(it), members: [] });
        byKey.get(key).members.push({ it, parts, asset: a.id });
        continue;
      }
      const key = `${it.asset}|${finish}|${groupOf(it)}|${levelKey(it)}`;
      if (!byKey.has(key)) byKey.set(key, { asset: a, finish, group: groupOf(it), levels: levelsOf(it), parts, items: [] });
      byKey.get(key).items.push(it);
    }
  };
  // external items whose model is not (yet) loaded are drawn procedurally until it arrives
  const fill = () => { byKey.clear(); for (const it of items) if (!excluded.has(it.id)) addProcedural(it); };
  fill();

  const instanced = new Map();    // key -> InstancedMesh
  let onBuilt = null;             // main.js hands the merged meshes to the render batcher whenever they are rebuilt (ADR 0057)
  const build = () => {
    for (const m of instanced.values()) { m.parent?.remove(m); m.geometry.dispose(); }
    instanced.clear();
    instances = 0; triangles = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const pose = (it) => {
      q.setFromAxisAngle(up, THREE.MathUtils.degToRad(it.rotation_deg || 0));
      s.set(it.scale_x || 1, 1, 1);
      return m4.compose(new THREE.Vector3(...it.position), q, s);
    };
    for (const [key, e] of byKey) {
      if (e.merged) {               // static built-ins: one merged mesh, per-item boxes kept for checks
        const geoms = [], members = [];
        for (const mb of e.members) {
          if (hidden(mb.it.id) || placed.has(mb.it)) continue;
          const g = turnGrain(partsGeometry(mb.parts, mobile ? 0 : 1), pose(mb.it)).applyMatrix4(m4);
          g.computeBoundingBox();
          geoms.push(g);
          members.push({ asset: mb.asset, id: mb.it.id, box: g.boundingBox.clone(), corners: g.index.count });
        }
        if (!geoms.length) continue;
        const geom = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
        geoms.forEach((g) => { if (g !== geom) g.dispose(); });
        const mesh = new THREE.Mesh(geom, mats.material(e.finish, THREE.FrontSide));
        mesh.castShadow = !['glass_clear', 'glass_internal'].includes(e.finish);
        mesh.receiveShadow = true;
        mesh.userData.furniture = { merged: true, finish: e.finish, group: e.group, levels: e.levels, members };
        levelGroup(e.group, e.members[0].it).add(mesh);
        instanced.set(key, mesh);
        instances += members.length;
        triangles += geom.index ? geom.index.count / 3 : geom.attributes.position.count / 3;
        continue;
      }
      const live = e.items.filter((it) => !placed.has(it) && !hidden(it.id));
      if (!live.length) continue;
      const geom = partsGeometry(e.parts, mobile ? 0 : 1);
      const mesh = new THREE.InstancedMesh(geom, mats.material(e.finish, THREE.FrontSide), live.length);
      live.forEach((it, i) => mesh.setMatrixAt(i, pose(it)));
      mesh.castShadow = !['glass_clear', 'glass_internal'].includes(e.finish);
      mesh.receiveShadow = true;
      mesh.userData.furniture = { asset: e.asset.id, finish: e.finish, group: e.group, count: live.length,
        levels: e.levels };
      levelGroup(e.group, e.items[0]).add(mesh);
      instanced.set(key, mesh);
      instances += live.length;
      triangles += (geom.index.count / 3) * live.length;
    }
    root.updateMatrixWorld(true);
    onBuilt?.();
  };

  const loadExternal = async (wanted) => {
    const todo = wanted.filter((g) => !loaded.has(g));
    if (!todo.length) return;
    todo.forEach((g) => loaded.add(g));
    const ext = items.filter((it) => it.external && !excluded.has(it.id) && todo.includes(groupOf(it)));
    external.pending += ext.length;
    const byUrl = new Map();
    for (const it of ext) byUrl.set(urlOf(it), [...(byUrl.get(urlOf(it)) ?? []), it]);
    await Promise.all([...byUrl].map(async ([first, its]) => {
      const levels = [...new Set(its.flatMap(levelsOf))];
      let url = first, scene = await getScene(url, levels), changed = false;
      while (urlOf(its[0]) !== url) { url = urlOf(its[0]); scene = await getScene(url, levels); }      // the quality tier changed while it was loading
      for (const it of its) {
        external.pending--;
        if (scene) {
          const obj = placeExternal(scene, it, mats, url);
          obj.visible = !hidden(it.id);
          placedObj.set(it, obj);
          levelGroup(groupOf(it), it).add(obj);
          placed.add(it);
          external.placed++;
          external.roles.add(it.external.role);
          changed = true;
        } else external.failed.add(it.external.role);   // keeps its procedural fallback
      }
      if (changed) build();
    }));
  };

  const localUrl = (li) => (mobile ? li.url_performance : li.url_high) || li.url_high || li.url_performance;
  const placeLocal = (li, scene, url) => {
    const objs = [];
    for (const inst of li.instances) {
      const obj = scene.clone(true);
      obj.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        o.userData.furniture = { asset: li.id, external: 'local', group: li.group, id: li.id, levels: li.levels };
        for (const t of ['map', 'normalMap', 'roughnessMap']) if (o.material?.[t]) o.material[t].anisotropy = mobile ? 2 : 16;
      });
      obj.position.set(...inst.position);
      obj.rotation.y = THREE.MathUtils.degToRad(inst.rotation_deg || 0);
      obj.userData.url = url;
      obj.userData.localId = li.id;
      obj.visible = !(li.replaces ?? []).some((id) => emptied.has(id));
      levelGroup(li.group, li).add(obj);
      objs.push(obj);
    }
    localState.placed.set(li.id, objs);
  };
  const restoreReplaced = async (li) => {   // fall back to the procedural / CC0 items this model stood in for
    localState.failed.add(li.id);
    for (const id of li.replaces ?? []) {
      const it = items.find((i) => i.id === id);
      if (!it || !excluded.has(id)) continue;
      excluded.delete(id);
      addProcedural(it);
      if (it.external) {
        const url = urlOf(it);
        const sc = await getScene(url);
        if (sc) { const obj = placeExternal(sc, it, mats, url); obj.visible = !hidden(it.id); placedObj.set(it, obj); levelGroup(groupOf(it), it).add(obj); placed.add(it); }
      }
    }
    build();
  };
  const loadLocal = async (wanted) => {
    for (const li of localItems.filter((x) => wanted.includes(x.group) && !localState.loaded.has(x.id))) {
      localState.loaded.add(li.id);
      const url = localUrl(li);
      const sc = await getScene(url);
      if (sc) placeLocal(li, sc, url); else await restoreReplaced(li);
    }
  };

  build();
  const firstLoad = loadExternal(MODE_GROUPS[preload] ?? []).then(() => loadLocal(MODE_GROUPS[preload] ?? []));
  if (!plan) await firstLoad;               // with a load plan the simple shapes stand in until each model arrives
  /** Quality tier (ADR 0017): swap every drawn external model to the other tier's file (optimised <-> detailed).
   *  A model that cannot be loaded keeps the one already shown; positions, visibility and levels are untouched. */
  const setMobile = async (next) => {
    if (next === mobile) return;
    mobile = next;
    fill(); build();                          // merged (Performance) or instanced (High) built-in furniture
    external.pending += placed.size;
    for (const li of localItems) {            // local models swap tier too (a failed swap keeps what is drawn)
      const objs = localState.placed.get(li.id);
      const url = localUrl(li);
      if (!objs || objs[0].userData.url === url) continue;
      const sc = await getScene(url);
      if (!sc) continue;
      const vis = objs.map((o) => o.visible);
      objs.forEach((o) => o.parent?.remove(o));
      placeLocal(li, sc, url);
      localState.placed.get(li.id).forEach((o, i) => { o.visible = vis[i] ?? true; });
    }
    for (const it of [...placed]) {
      const url = urlOf(it);
      const scene = await getScene(url, levelsOf(it));
      external.pending--;
      const old = placedObj.get(it);
      if (!scene || !old) { if (!scene) external.failed.add(it.external.role); continue; }
      const obj = placeExternal(scene, it, mats, url);
      obj.visible = old.visible;
      old.parent.add(obj);
      old.parent.remove(old);
      placedObj.set(it, obj);
    }
    root.updateMatrixWorld(true);
    onBuilt?.();
  };
  const setMode = async (mode) => {
    const show = MODE_GROUPS[mode] ?? [];
    for (const g of GROUPS) groups[g].visible = show.includes(g);
    root.userData.mode = mode;
    await loadExternal(show);
    await loadLocal(show);
  };
  await setMode('off');
  // floor isolation: show only furniture of these level ids (null = all levels); the mode is kept
  const setLevels = (ids) => {
    visibleLevels = ids === null || ids === undefined ? null : new Set(ids);
    for (const lg of levelGroups.values()) {
      lg.visible = visibleLevels === null || lg.userData.levels.some((l) => visibleLevels.has(l));
    }
    root.userData.levels = visibleLevels ? [...visibleLevels] : null;
  };
  /** Furniture objects actually drawn now (mode group AND level group visible), with their levels. */
  const shown = () => {
    const out = [];
    root.traverse((o) => {
      if (!o.isMesh || !o.userData.furniture) return;
      for (let p = o; p; p = p.parent) if (!p.visible) return;
      out.push(o);
    });
    return out;
  };
  const stats = {
    get drawCalls() {
      let n = 0;
      root.traverse((o) => { if (o.isMesh) n++; });
      return n;
    },
    items: items.length,
    get instances() { return instances; },
    get triangles() { return triangles; },
    get externalItems() { return external.placed; },
  };
  /** Layout options (ADR 0052): hide these approved items (a moved, swapped or removed one is drawn by the layout layer instead). */
  const setSuppressed = (ids) => {
    suppressed.clear();
    for (const id of ids) suppressed.add(id);
    build();
    for (const [it, obj] of placedObj) obj.visible = !hidden(it.id);
    root.updateMatrixWorld(true);
    onHidden?.();
  };
  /** Detailed rooms (ADR 0110): these items are drawn by the room's own package (null = none). The approved layout counts as unchanged. */
  const setReplaced = (ids) => {
    replaced.clear();
    for (const id of ids ?? []) replaced.add(id);
    build();
    for (const [it, obj] of placedObj) obj.visible = !hidden(it.id);
    root.updateMatrixWorld(true);
  };
  /** Do something with the furniture as the house was designed: pieces that detailed rooms draw are there for that moment. */
  const asDesigned = (fn) => { const ids = [...replaced]; if (!ids.length) return fn(); setReplaced(null); try { return fn(); } finally { setReplaced(ids); } };
  /** Empty rooms (ADR 0072): hide these items (null = none); a private local model hides with the items it stands in for. */
  const setEmpty = (ids) => {
    emptied.clear();
    for (const id of ids ?? []) emptied.add(id);
    root.userData.empty = emptied.size > 0;
    build();
    for (const [it, obj] of placedObj) obj.visible = !hidden(it.id);
    for (const li of localItems) for (const o of localState.placed.get(li.id) ?? []) o.visible = !(li.replaces ?? []).some((id) => emptied.has(id));
    root.updateMatrixWorld(true);
    onHidden?.();
  };
  /** A copy of the model drawn for an item (external models only), with where its origin sits relative to the item's position. */
  const drawnClone = (id) => {
    const it = items.find((i) => i.id === id), obj = it && placedObj.get(it);
    if (!obj) return null;
    const copy = obj.clone(true);
    copy.traverse((o) => { if (o.isMesh && o.layers.mask === 1 << SOURCE_LAYER) o.geometry = asDrawn(o.geometry); o.layers.set(0); });            // the original's meshes may be drawn by the batcher (layer 1); this copy is drawn normally, and looks the same
    return { obj: copy, offset: it.external?.position ? it.external.position.map((v, i) => v - it.position[i]) : [0, 0, 0] };
  };
  return {
    setOnBuilt: (fn) => { onBuilt = fn; }, setOnHidden: (fn) => { onHidden = fn; },
    // meshes the render batcher draws merged (ADR 0057): the merged built-ins plus every single-material mesh of the external models
    mergedMeshes: () => {
      const out = [...instanced.values()].filter((m) => m.userData.furniture?.merged);
      for (const obj of placedObj.values()) obj.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && o.geometry?.attributes?.position) out.push(o); });
      return out;
    },
    setSuppressed, setEmpty, setReplaced, asDesigned, isSuppressed: (id) => suppressed.has(id), isEmptied: (id) => emptied.has(id), drawnClone, items, assets: spec?.assets ?? {}, isReplaced: (id) => excluded.has(id), suppressedCount: () => suppressed.size,
    root, setMode, setMobile, localState, localItems, isMobile: () => mobile, urlsShown: () => [...placedObj.values()].map((o) => o.userData.url),
    localUrlsShown: () => [...localState.placed.values()].flat().map((o) => o.userData.url),
    setLevels, shown, missingAssets, external, stats, groups,
    getLevels: () => (visibleLevels ? [...visibleLevels] : null),
    count: (mode) => items.filter((it) => (MODE_GROUPS[mode] ?? []).includes(groupOf(it))).length,
    loadAll: () => loadExternal(GROUPS),
  };
}

// Furniture layout options (ADR 0052): move, rotate (15 degree steps), delete and swap free-standing furniture as a separate named "Option 2".
// The approved layout is never changed: Option 2 is a set of differences saved in this browser (and exported as JSON); the furniture module only
// hides the approved items that Option 2 replaces. Editing works in the Drone view and while walking (ADR 0108).
import { deviceStorage } from './store.js';
import { partsGeometry } from './partmesh.js';
import { keptWhenEmpty } from './emptyrooms.js';
import { corners, rotXZ, checkPlacement, doorRects, overlapDepth, pointInPoly, assetMovable, itemMovable, newLayout, parseLayout, layoutChanges, stepRot, storageKey,
  ownItem, ownList, ownBox, ownName, OWN_MAX, roomOn, mayGo } from './layout-math.js';

const $ = (id) => document.getElementById(id);
const MODE_GROUPS = { off: [], essential: ['essential'], furnished: ['essential', 'furnished'], styled: ['essential', 'furnished', 'styled'] };
const NAME = 'Option 2';

export function setupLayout({ THREE, scene, camera, canvas, orbit, manifest, furn, mats, getMode, setToolActive, requestRender, invalidate, storage = deviceStorage(),
  getCutLevel = () => null, walls = () => [], roomNow = () => null, stand = () => null, setCarrying = () => {}, bar = null, touch = false }) {
  const btn = $('layout-btn'), card = $('layout-card');
  if (!btn || !card || !furn || !furn.items?.length) { if (btn) btn.hidden = true; return null; }
  const items = furn.items, assets = furn.assets, byId = new Map(items.map((i) => [i.id, i]));
  const meta = { title: manifest.title ?? 'house', state: manifest.state ?? 'proposed' };
  const key = storageKey(meta);
  const movableIds = new Set();         // filled once the placement rules exist (below)
  const catalogue = Object.values(assets).filter(assetMovable).sort((a, b) => (a.category + a.label < b.category + b.label ? -1 : 1));

  let layout = newLayout(NAME, meta), view = 'approved', editing = false, selected = null, blocked = null, dirtyKey = '';
  try { const t = storage?.getItem(key); if (t) { const r = parseLayout(t, new Set(byId.keys()), new Set(Object.keys(assets))); if (r.layout) layout = r.layout; } } catch { /* storage blocked: Option 2 simply is not remembered */ }
  layout.own = ownList(layout.own);
  const save = () => { try { storage?.setItem(key, JSON.stringify(layout)); } catch { /* private mode */ } };

  // ---- geometry helpers: footprints from the library assets' own geometry (the approved placement is the source of truth)
  const bbCache = new Map(), partsByFinish = new Map();
  const bbOf = (assetId) => {
    if (!bbCache.has(assetId)) {
      const a = assets[assetId];
      if (!a) { bbCache.set(assetId, null); return null; }
      const g = partsGeometry(a.parts); g.computeBoundingBox();
      const b = g.boundingBox; g.dispose();
      bbCache.set(assetId, { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, h: b.max.y - b.min.y, y0: b.min.y });
    }
    return bbCache.get(assetId);
  };
  const isOwn = (id) => typeof id === 'string' && id.startsWith('own:');
  const ownAt = (id) => layout.own[Number(id.slice(4))] ?? null;
  const levelY = (lv) => manifest.levels.find((l) => l.id === lv)?.ffl_m ?? 0;
  const stateOf = (id) => {             // the item as it currently stands (approved, or changed by Option 2 when it is shown)
    if (isOwn(id)) { const o = ownAt(id); return o ? { id, own: o, level: o.level, x: o.x, z: o.z, rot: o.rot, y: levelY(o.level), sx: 1 } : null; }
    const it = byId.get(id), ch = view === 'option2' ? layout.items[id] : null;
    if (ch?.deleted) return null;
    return { id, level: it.level, asset: ch?.asset ?? it.asset, x: ch?.x ?? it.position[0], z: ch?.z ?? it.position[2], rot: ch?.rot ?? (it.rotation_deg || 0), y: it.position[1], sx: it.scale_x || 1, group: it.group };
  };
  const quadOf = (s) => { const bb = s.own ? ownBox(s.own) : bbOf(s.asset); return bb ? corners(bb, [s.x, s.z], s.rot, s.sx) : null; };
  const solid = (s) => { const bb = bbOf(s.asset), a = assets[s.asset]; return !!bb && bb.h > 0.05 && a.category !== 'lighting' && !a.mount && s.y - levelY(s.level) < 0.3; };      // height above its own floor: measured from the ground, nothing upstairs was ever solid (ADR 0095)
  const levelData = (levelId) => {
    const ml = manifest.minimap?.levels?.[levelId];
    return { rooms: (ml?.rooms ?? []).flatMap((r) => r.polys ?? []), walls: ml?.walls ?? [], stairs: (ml?.stairs ?? []).map((s) => s.rect), doors: doorRects(manifest.openings, levelId) };
  };
  const check = (s, ignoreId) => {
    const quad = quadOf(s);
    if (!quad) return { ok: false, reason: 'unknown piece' };
    const others = [], cur = ignoreId && stateOf(ignoreId) ? quadOf(stateOf(ignoreId)) : null;
    if (solid(s)) {                         // rugs and cushions sit on or under other pieces: only solid pieces collide with each other
      for (const it of items) {
        if (it.id === ignoreId || it.level !== s.level) continue;
        const o = stateOf(it.id);
        if (!o || !solid(o)) continue;
        const q = quadOf(o);
        if (!q || (cur && overlapDepth(cur, q) > 0.06)) continue;        // already part of a group where it stands (a modular sofa, a tucked-in chair)
        others.push({ id: it.id, quad: q });
      }
    }
    return checkPlacement(quad, levelData(s.level), others);
  };
  /** Where the approved furniture stands on a floor, whatever is switched on: { name, category, quad, y0, y1 } (metres above the floor). For the planners (ADR 0088). */
  const footprint = (s) => { const bb = bbOf(s.asset), a = assets[s.asset]; if (!bb || bb.h < 0.05) return null;
    const y = s.y - levelY(s.level) + bb.y0; return { id: s.id, asset: s.asset, name: String(a.label ?? s.asset).replace(/\s*[(,].*$/, '').replace(/\s+\d.*$/, ''), category: a.category, mount: a.mount ?? null, quad: quadOf(s), y0: y, y1: y + bb.h };
  };
  const footprints = (levelId) => items.filter((it) => it.level === levelId).map((it) => { const s = stateOf(it.id); return s && footprint(s); }).filter(Boolean);
  /** What stands on a floor, piece by piece (a corner sofa is two or three rectangles, not one): { id, name, category, room, quad, polys }. For the space check (ADR 0095). */
  const partBoxes = new Map(), boxesOf = (assetId) => {
    if (!partBoxes.has(assetId)) { const list = []; for (const p of assets[assetId]?.parts ?? []) { const g = partsGeometry([p]); g.computeBoundingBox(); const b = g.boundingBox; g.dispose(); if (b.max.y > 0.05 && b.min.y < 1.1) list.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z }); }
      const inIt = (a, b) => a.minX >= b.minX - 1e-3 && a.maxX <= b.maxX + 1e-3 && a.minZ >= b.minZ - 1e-3 && a.maxZ <= b.maxZ + 1e-3; partBoxes.set(assetId, list.filter((a, i) => !list.some((b, j) => i !== j && inIt(a, b) && (!inIt(b, a) || j < i)))); } return partBoxes.get(assetId); };
  const solids = (levelId) => [...items.filter((it) => it.level === levelId).map((it) => { const s = stateOf(it.id); if (!s || !solid(s)) return null; const f = footprint(s); return f && { ...f, room: it.room, polys: boxesOf(s.asset).map((b) => corners(b, [s.x, s.z], s.rot, s.sx)) }; }).filter((x) => x?.polys.length),
    ...layout.own.map((o, k) => (o.level === levelId ? { id: `own:${k}`, name: o.name, category: 'own', room: null, quad: corners(ownBox(o), [o.x, o.z], o.rot), polys: [corners(ownBox(o), [o.x, o.z], o.rot)] } : null)).filter(Boolean)];
  // ---- the visitor's own items (ADR 0079): never blocked; red, with the reason, where they would not fit
  const ownCheck = (o, idx) => {
    const quad = corners(ownBox(o), [o.x, o.z], o.rot);
    const mode = furn.root.userData.mode ?? 'off', groups = MODE_GROUPS[mode] ?? [], empty = !!furn.root.userData.empty, others = [];
    for (const it of items) {                                   // the furniture that is showing on that floor
      if (it.level !== o.level || !groups.includes(it.group)) continue;
      const st = stateOf(it.id);
      if (!st || !solid(st) || (empty && !keptWhenEmpty(assets[st.asset], st.asset))) continue;
      const q = quadOf(st); if (q) others.push({ id: it.id, quad: q });
    }
    layout.own.forEach((p, k) => { if (k !== idx && p.level === o.level) others.push({ id: `own:${k}`, quad: corners(ownBox(p), [p.x, p.z], p.rot) }); });
    const r = checkPlacement(quad, levelData(o.level), others, { slack: 0.01 });
    if (!r.ok && r.with && isOwn(r.with)) r.reason = `overlapping ${layout.own[Number(r.with.slice(4))]?.name ?? 'another item'}`;
    return r;
  };
  const set = (id, patch) => { layout.items[id] = { ...(layout.items[id] ?? { x: byId.get(id).position[0], z: byId.get(id).position[2], rot: byId.get(id).rotation_deg || 0 }), ...patch }; };

  // ---- the layer that draws Option 2's changed items
  const root = new THREE.Group(); root.name = 'layout-option'; root.userData.noCollide = true; scene.add(root);
  const objs = new Map();               // id -> Group
  const procedural = (assetId) => {
    const a = assets[assetId], g = new THREE.Group();
    const by = new Map();
    for (const p of a.parts) { if (!by.has(p.material)) by.set(p.material, []); by.get(p.material).push(p); }
    for (const [finish, parts] of by) {
      const m = new THREE.Mesh(partsGeometry(parts), mats.material(finish, THREE.FrontSide));
      m.castShadow = !['glass_clear', 'glass_internal'].includes(finish); m.receiveShadow = true;
      m.userData.furniture = { asset: assetId, layout: true };
      g.add(m);
    }
    return g;
  };
  const buildObj = (id) => {
    const s = stateOf(id), it = byId.get(id);
    const g = new THREE.Group(); g.userData.itemId = id; g.userData.group = it.group; g.userData.level = it.level;
    const ext = s.asset === it.asset ? furn.drawnClone(id) : null;
    if (ext) {
      const [dx, dz] = rotXZ(ext.offset[0], ext.offset[2], -(it.rotation_deg || 0));
      ext.obj.position.set(dx, ext.offset[1], dz); ext.obj.rotation.set(0, 0, 0); ext.obj.visible = true;
      ext.obj.traverse((o) => { if (o.isMesh) o.userData.furniture = { ...(o.userData.furniture ?? {}), layout: true }; });
      g.add(ext.obj);
    } else g.add(procedural(s.asset));
    return g;
  };
  const place = (id) => {
    const s = stateOf(id), o = objs.get(id);
    if (!s || !o) return;
    o.position.set(s.x, s.y, s.z); o.rotation.set(0, THREE.MathUtils.degToRad(s.rot), 0); o.scale.set(s.sx, 1, 1);
    o.updateMatrixWorld(true);
  };
  const syncLayer = () => {
    const want = view === 'option2' ? Object.keys(layout.items).filter((id) => byId.has(id) && !layout.items[id].deleted) : [];
    for (const [id, o] of objs) if (!want.includes(id) || o.userData.asset !== (layout.items[id]?.asset ?? null)) { root.remove(o); objs.delete(id); }
    for (const id of want) {
      if (!objs.has(id)) { const o = buildObj(id); o.userData.asset = layout.items[id].asset ?? null; objs.set(id, o); root.add(o); }
      place(id);
    }
    furn.setSuppressed(view === 'option2' ? Object.keys(layout.items).filter((id) => byId.has(id)) : []);
    root.visible = view === 'option2';
    visKey = '';
  };
  let visKey = '', ownDeps = '', ownVisKey = '', ownRev = 0;
  let lastMode = null;
  const updateVisibility = () => {
    const m = getMode();
    if (m !== lastMode) { lastMode = m; if (drag) endDrag(); refresh(); }         // the furniture mode and the floor cut apply to Option 2's items exactly as to the approved ones
    const mode = furn.root.userData.mode ?? 'off', lv = furn.getLevels(), empty = !!furn.root.userData.empty, k = `${mode}|${lv?.join()}|${view}|${objs.size}|${empty}`;
    const deps = `${mode}|${view}|${empty}`;
    if (deps !== ownDeps) { ownDeps = deps; syncOwn(); }          // own items: what they can hit changed (the furniture shown)
    const ok = `${lv?.join()}|${ownRev}`;
    if (ok !== ownVisKey) {                                       // own items show on the floors that are shown, even with the furniture off
      ownVisKey = ok;
      for (const e of ownState) { const o = layout.own[e.group.userData.ownIndex]; e.group.visible = !!o && (lv === null || lv.includes(o.level)); }
      requestRender(100);
    }
    if (k === visKey) return;
    visKey = k;
    const groups = MODE_GROUPS[mode] ?? [];
    // Empty rooms (ADR 0072) hides Option 2's loose pieces as it hides the approved ones
    for (const o of objs.values()) o.visible = groups.includes(o.userData.group) && (lv === null || lv.includes(o.userData.level)) && !(empty && !keptWhenEmpty(assets[o.userData.asset ?? byId.get(o.userData.itemId)?.asset], o.userData.asset ?? byId.get(o.userData.itemId)?.asset));
  };

  const ownRoot = new THREE.Group(); ownRoot.name = 'own-items'; ownRoot.userData.noCollide = true; scene.add(ownRoot);
  const OK_COL = 0xd9cfbd, BAD_COL = 0xe5484d;
  const ownLabel = (o) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(24, 30, 34, 0.82)'; g.beginPath(); g.roundRect?.(4, 4, 504, 120, 22); if (!g.roundRect) g.rect(4, 4, 504, 120); g.fill();
    g.fillStyle = '#ffffff'; g.font = '600 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(o.name, 256, 46, 480);
    g.fillStyle = '#f3c173'; g.font = '36px system-ui, sans-serif'; g.fillText(`${o.w} x ${o.d} x ${o.h} cm`, 256, 94, 480);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false, transparent: true }));
    sp.scale.set(1.4, 0.35, 1); sp.center.set(0.5, 0); sp.renderOrder = 7; sp.raycast = () => {};
    return sp;
  };
  const ownState = [];                                          // per item: { group, key, ok, reason }
  const syncOwn = () => {
    layout.own.forEach((o, k) => {
      const key = `${o.name}|${o.w}|${o.d}|${o.h}`;
      let e = ownState[k];
      if (!e || e.key !== key) {
        if (e) { ownRoot.remove(e.group); e.group.traverse((x) => { x.geometry?.dispose?.(); x.material?.map?.dispose?.(); x.material?.dispose?.(); }); }
        const b = ownBox(o), geo = new THREE.BoxGeometry(o.w / 100, o.h / 100, o.d / 100); geo.translate(0, o.h / 200, 0);
        const box = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: OK_COL, roughness: 0.8, transparent: true, opacity: 0.88 }));
        box.castShadow = true; box.receiveShadow = true; box.userData.own = k;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x3a3f44, toneMapped: false }));
        edges.raycast = () => {};
        const label = ownLabel(o); label.position.y = b.h + 0.12;
        const group = new THREE.Group(); group.add(box, edges, label); group.userData.ownIndex = k;
        ownRoot.add(group);
        e = ownState[k] = { group, key, box };
      }
      e.box.userData.own = k; e.group.userData.ownIndex = k;
      e.group.position.set(o.x, levelY(o.level), o.z); e.group.rotation.set(0, THREE.MathUtils.degToRad(o.rot), 0); e.group.updateMatrixWorld(true);
      const r = ownCheck(o, k); e.ok = r.ok; e.reason = r.ok ? null : r.reason;
      e.box.material.color.set(r.ok ? OK_COL : BAD_COL);
    });
    for (let k = ownState.length - 1; k >= layout.own.length; k--) { ownRoot.remove(ownState[k].group); ownState[k].group.traverse((x) => { x.geometry?.dispose?.(); x.material?.map?.dispose?.(); x.material?.dispose?.(); }); ownState.pop(); }
    ownRev++; requestRender(100);
  };

  // ---- selection outline
  const outMat = new THREE.LineBasicMaterial({ color: 0xf0a63a, depthTest: false, transparent: true, toneMapped: false, fog: false });
  const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 3].map(() => new THREE.Vector3())), outMat);
  outline.visible = false; outline.raycast = () => {}; outline.renderOrder = 6; outline.frustumCulled = false;
  outline.onBeforeRender = (r, s, c, geometry, material) => { geometry.drawRange.count = material === outMat ? Infinity : 0; };
  scene.add(outline);
  const drawOutline = () => {
    const s = selected && stateOf(selected), q = s && quadOf(s);
    outline.visible = !!q && editing;
    if (!q) return;
    const pos = outline.geometry.attributes.position;
    q.forEach((p, i) => pos.setXYZ(i, p[0], s.y + 0.03, p[1]));
    pos.needsUpdate = true; outline.geometry.computeBoundingSphere();
    outMat.color.set(blocked || (s.own && ownState[Number(selected.slice(4))]?.ok === false) ? 0xe5484d : 0xf0a63a);
  };

  // ---- UI
  const q$ = (s) => card.querySelector(s);
  const labelOf = (assetId) => String(assets[assetId]?.label ?? assetId).replace(/\s*\[[^\]]*\]/g, ''), roomName = (id) => manifest.rooms?.find((r) => r.id === id)?.name ?? null;      // notes in square brackets are for the library, not for visitors
  const sel = q$('#lo-swap');
  sel.innerHTML = '<option value="">Swap for\u2026</option>' + catalogue.map((a) => `<option value="${a.id}">${labelOf(a.id)}</option>`).join('');
  const refresh = () => {
    const n = layoutChanges(layout), s = selected && stateOf(selected);
    btn.classList.toggle('active', editing);
    card.hidden = !(editing || cardOpen);
    q$('#lo-view-a').classList.toggle('active', view === 'approved');
    q$('#lo-view-b').classList.toggle('active', view === 'option2');
    q$('#lo-state').textContent = `${NAME}: ${n} change${n === 1 ? '' : 's'}, saved in this browser. The approved layout is never changed.`;
    const own = s?.own ? ownState[Number(selected.slice(4))] : null;
    q$('#lo-sel').textContent = !editing ? (view === 'option2' ? 'Showing Option 2. Press Edit to change it.' : 'Showing the approved layout.')
      : s?.own ? `${s.own.name} (${s.own.w} x ${s.own.d} x ${s.own.h} cm): ${own?.ok ? 'fits here' : `doesn't fit: ${own?.reason ?? ''}`}`
      : s ? `${labelOf(s.asset)} (${roomName(byId.get(selected).room) ?? s.level})` : 'Drag a piece of furniture to move it.';
    q$('#lo-msg').textContent = blocked ? `Can't go there: ${blocked}.` : (editing && !s?.own && (furn.root.userData.mode ?? 'off') === 'off' ? 'Furniture is off: choose Furnished in Design to edit it.' : '');
    q$('#lo-sel').classList.toggle('lo-bad', !!(own && !own.ok));
    for (const b of ['#lo-left', '#lo-right', '#lo-del']) q$(b).disabled = !(editing && s);
    sel.disabled = !(editing && s && !s.own);
    q$('#lo-own-btn').disabled = !editing || layout.own.length >= OWN_MAX;
    if (!editing) q$('#lo-own').hidden = true;
    q$('#lo-reset').disabled = n === 0;
    q$('#lo-edit').textContent = editing ? 'Done editing' : 'Edit';
    drawOutline(); document.body.classList.toggle('walk-edit', editing && getMode() === 'walk');
    bar?.('layout', editing && getMode() === 'walk' ? { text: blocked ? `Can't go there: ${blocked}` : s?.own ? `${s.own.name}: ${own?.ok ? 'fits here' : `doesn't fit, ${own?.reason ?? ''}`}` : s ? `${labelOf(s.asset)}. Drag to move it${touch ? '' : ', Q and E turn it'}` : (furn.root.userData.mode ?? 'off') === 'off' ? 'Furniture is off: choose Furnished in Design' : `${touch ? 'Tap' : 'Click'} a piece of furniture, then drag it`, done: () => setEditing(false) } : null);
    requestRender(100);
  };
  let cardOpen = false;
  const commit = () => { save(); syncLayer(); syncOwn(); refresh(); invalidate(); };

  // ---- picking and dragging: above the open floor, or what the walker sees
  const ray = new THREE.Raycaster(); ray.layers.enableAll();
  const ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  const setRay = (e) => { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); };
  const pickItem = (e) => {
    setRay(e); const wall = getMode() === 'walk' ? ray.intersectObjects(walls(), false)[0]?.distance ?? Infinity : Infinity;      // what stands behind a wall is not in reach
    const oh = ray.intersectObjects(ownRoot.children.filter((g) => g.visible), true).find((h) => h.object.userData.own != null);
    if (oh && oh.distance < wall + 0.02) return `own:${oh.object.userData.own}`;
    const cands = [...furn.shown(), ...(view === 'option2' ? root.children.filter((c) => c.visible) : [])];
    const h = ray.intersectObjects(cands, true)[0];
    if (!h || h.distance > wall + 0.02) return null;
    let best = null, bestA = Infinity;
    for (const id of movableIds) {
      const s = stateOf(id); if (!s) continue;
      const q = quadOf(s), bb = bbOf(s.asset);
      if (!q || h.point.y < s.y - 0.05 || h.point.y > s.y + bb.h + bb.y0 + 0.15) continue;
      const grown = q.map((p) => { const c = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2], dx = p[0] - c[0], dz = p[1] - c[1], l = Math.hypot(dx, dz) || 1; return [p[0] + (dx / l) * 0.04, p[1] + (dz / l) * 0.04]; });
      if (!pointInPoly([h.point.x, h.point.z], grown)) continue;
      const area = Math.abs((q[1][0] - q[0][0]) * (q[3][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[3][0] - q[0][0]));
      const score = Math.abs(h.point.y - (s.y + bb.y0 + bb.h)) * 100 + area;      // the piece whose top is where the ray landed (a table over a tucked-in chair), then the smallest
      if (score < bestA) { bestA = score; best = id; }
    }
    return best;
  };
  let drag = null, tap = null;
  /** Walking, a piece is held by the middle of its foot on the floor, wherever it was taken: the pointer is on a wardrobe's door, level with the eye, where a ray never meets the floor. */
  const footOf = (s) => { const r = canvas.getBoundingClientRect(), p = new THREE.Vector3(s.x, s.y, s.z).project(camera); return p.z > 1 || p.z < -1 ? null : [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (!editing || e.button > 0) return; const walking = getMode() === 'walk';
    const id = pickItem(e);
    if (!id && walking) { tap = { x: e.clientX, y: e.clientY }; return; }      // a drag looks round and keeps the piece picked; a click on nothing lets go of it
    if (!id) { if (selected) { selected = null; blocked = null; refresh(); } return; }
    e.stopImmediatePropagation();
    if (view !== 'option2' && !isOwn(id)) return;
    const s = stateOf(id);
    selected = id; blocked = null;
    plane.constant = -s.y; const foot = walking ? footOf(s) : null; if (walking && !foot) { refresh(); return; }
    setRay(e);
    if (!walking && !ray.ray.intersectPlane(plane, hit)) return;
    drag = walking ? { id, dx: 0, dz: 0, moved: false, x: e.clientX, y: e.clientY, ox: foot[0] - e.clientX, oy: foot[1] - e.clientY } : { id, dx: s.x - hit.x, dz: s.z - hit.z, moved: false }; setCarrying(walking);
    orbit.enabled = false; try { canvas.setPointerCapture?.(e.pointerId); } catch { /* a synthetic pointer has nothing to capture */ }
    refresh();
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const walking = drag.ox !== undefined; if (walking && !drag.moved && !drag.going && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; drag.going = true;
    setRay(walking ? { clientX: e.clientX + drag.ox, clientY: e.clientY + drag.oy } : e);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    if (walking) { const s = stateOf(drag.id), all = manifest.minimap?.levels?.[s.level]?.rooms; if (!mayGo(all, [s.x, s.z], [hit.x, hit.z], roomNow())) { blocked = 'that is behind a wall'; refresh(); return; } blocked = null; }
    const s = stateOf(drag.id), nx = Math.round((hit.x + drag.dx) * 100) / 100, nz = Math.round((hit.z + drag.dz) * 100) / 100;
    if (s.own) {                                                // own items go anywhere on their floor; they turn red where they would not fit
      layout.own[Number(drag.id.slice(4))] = { ...s.own, x: nx, z: nz }; drag.moved = true; syncOwn(); refresh(); return;
    }
    let moved = false, why = null;
    for (const [x, z] of [[nx, nz], [nx, s.z], [s.x, nz]]) {            // straight there, else slide along what is in the way
      const r = check({ ...s, x, z }, drag.id);
      if (r.ok) { set(drag.id, { x, z, rot: s.rot }); moved = true; why = null; break; }
      why ??= r.reason;
    }
    blocked = moved ? null : why;
    if (moved) { drag.moved = true; syncLayerLight(); }
    refresh();
  });
  const endDrag = () => { if (!drag) return; const was = drag.moved; drag = null; setCarrying(false); orbit.enabled = getMode() === 'orbit'; if (was) commit(); else refresh(); };
  canvas.addEventListener('pointerup', (e) => { if (tap && editing && selected && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 6) { selected = null; blocked = null; refresh(); } tap = null; endDrag(); }); canvas.addEventListener('pointercancel', endDrag);
  const syncLayerLight = () => { syncLayer(); };       // while dragging: the layer follows (no save until the drop)

  const ensureOption = () => { if (view !== 'option2') { view = 'option2'; syncLayer(); } };
  const rotate = (dir) => {
    if (!selected) return;
    if (isOwn(selected)) { const k = Number(selected.slice(4)), o = layout.own[k]; if (o) { layout.own[k] = { ...o, rot: stepRot(o.rot, dir) }; commit(); } return; }
    const s = stateOf(selected), rot = stepRot(s.rot, dir), r = check({ ...s, rot }, selected);
    if (!r.ok) { blocked = `no room to turn here (${r.reason})`; refresh(); return; }
    blocked = null; set(selected, { x: s.x, z: s.z, rot }); commit();
  };
  const remove = () => {
    if (!selected) return;
    if (isOwn(selected)) { layout.own.splice(Number(selected.slice(4)), 1); selected = null; commit(); return; }
    layout.items[selected] = { deleted: true }; selected = null; blocked = null; commit(); };
  sel.onchange = () => {
    if (!selected || !sel.value) return;
    const s = stateOf(selected), r = check({ ...s, asset: sel.value }, selected);
    if (!r.ok) { blocked = `${labelOf(sel.value)} doesn't fit here (${r.reason})`; sel.value = ''; refresh(); return; }
    blocked = null; set(selected, { x: s.x, z: s.z, rot: s.rot, asset: sel.value }); sel.value = ''; commit();
  };
  q$('#lo-left').onclick = () => rotate(-1); q$('#lo-right').onclick = () => rotate(1); q$('#lo-del').onclick = remove;
  q$('#lo-view-a').onclick = () => { if (editing) setEditing(false); view = 'approved'; syncLayer(); refresh(); invalidate(); };
  q$('#lo-view-b').onclick = () => { ensureOption(); refresh(); invalidate(); };
  q$('#lo-reset').onclick = () => {
    if (!layoutChanges(layout) || !(globalThis.confirm?.('Reset to the approved layout? Option 2 will be emptied.') ?? true)) return;
    layout = newLayout(NAME, meta); selected = null; blocked = null; commit();
  };
  const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };
  q$('#lo-export').onclick = () => download(`${meta.title.replace(/[^\w]+/g, '-').toLowerCase()}-option-2.json`, JSON.stringify(layout, null, 1));
  const fileIn = q$('#lo-file');
  q$('#lo-import').onclick = () => fileIn.click();
  const importText = (text) => {
    const r = parseLayout(text, new Set(movableIds), new Set(Object.keys(assets).filter((a) => assetMovable(assets[a]))));
    if (r.error) { q$('#lo-msg').textContent = r.error; return r; }
    const prev = layout, prevView = view;
    layout = newLayout(NAME, meta); view = 'option2';
    let skipped = r.ignored.length;
    for (const [id, v] of Object.entries(r.layout.items)) {             // each placement is checked as if the visitor had made it
      if (v.deleted) { layout.items[id] = v; continue; }
      const it = byId.get(id), s = { ...stateOf(id), x: v.x, z: v.z, rot: v.rot, asset: v.asset ?? it.asset };
      if (check(s, id).ok) layout.items[id] = v; else skipped++;
    }
    layout.name = r.layout.name;
    selected = null; blocked = null; commit();
    q$('#lo-msg').textContent = `Imported ${layoutChanges(layout)} change${layoutChanges(layout) === 1 ? '' : 's'}${skipped ? `; ${skipped} ignored (unknown piece, or it would not fit)` : ''}.`;
    return { ...r, skipped, prev, prevView };
  };
  fileIn.onchange = async () => { const f = fileIn.files?.[0]; fileIn.value = ''; if (f) importText(await f.text()); };

  // "Add my own item": a name and its size in cm; it appears on the floor in view (the floor cut, else the ground floor), at the middle of the view
  const addOwn = ({ name, w, d, h, level, x, z, rot = 0 } = {}) => {
    if (layout.own.length >= OWN_MAX) return null;
    const at = x == null && level == null ? stand() : null, lv = level ?? at?.level ?? getCutLevel() ?? manifest.levels.find((l) => l.order === 0)?.id ?? manifest.levels[0]?.id;
    let px = x ?? at?.x ?? orbit.target.x, pz = z ?? at?.z ?? orbit.target.z;
    if (x == null) {        // the room under the middle of the view, then the others biggest first: the nearest spot to a room's middle where it fits
      const rooms = manifest.minimap?.levels?.[lv]?.rooms ?? [];
      const triA = (t) => Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
      const area = (r) => r.polys.reduce((t, p) => t + triA(p), 0);
      const under = rooms.find((r) => r.polys.some((p) => pointInPoly([px, pz], p)));
      const order = [...(under ? [under] : []), ...rooms.filter((r) => r !== under && r.label).sort((r1, r2) => area(r2) - area(r1))];
      const probe = ownItem({ name, w, d, h, level: lv, x: 0, z: 0, rot });
      let best = null;
      for (const room of order) {
        if (!probe || !room.label || best) continue;
        for (let r = 0; r <= 3.0 && !best; r += 0.1) {
          const n = Math.max(1, Math.min(48, Math.round(r * 40)));
          for (let k = 0; k < n && !best; k++) {
            const t = (k / n) * Math.PI * 2, from = at && room === under ? [px, pz] : room.label, cx = from[0] + r * Math.cos(t), cz = from[1] + r * Math.sin(t);      // walking: in front of the visitor
            if (!room.polys.some((p) => pointInPoly([cx, cz], p))) continue;
            for (const turn of [rot, rot + 90]) if (!best && ownCheck({ ...probe, x: cx, z: cz, rot: turn % 360 }, -1).ok) best = [cx, cz, turn % 360];
          }
        }
      }
      const first = order[0];
      if (best) { [px, pz] = best; rot = best[2]; } else if (first?.label) [px, pz] = first.label;   // nowhere: in the first room, red, so it can be moved
    }
    const o = ownItem({ name, w, d, h, level: lv, x: px, z: pz, rot });
    if (!o) return null;
    layout.own.push(o); selected = `own:${layout.own.length - 1}`; blocked = null; commit();
    return selected;
  };
  q$('#lo-own-btn').onclick = () => { const f = q$('#lo-own'); f.hidden = !f.hidden; if (!f.hidden) q$('#lo-own-name').focus(); };
  q$('#lo-own').onsubmit = (e) => {
    e.preventDefault();
    const v = (id) => q$(id).value, r = addOwn({ name: ownName(v('#lo-own-name')), w: v('#lo-own-w'), d: v('#lo-own-d'), h: v('#lo-own-h') });
    q$('#lo-own-msg').textContent = r ? '' : 'Sizes must be whole centimetres from 5 to 600.';
    if (r) q$('#lo-own').hidden = true;
  };
  const setEditing = (on) => {
    editing = on; setToolActive(on);
    if (on) { ensureOption(); cardOpen = true; } else { selected = null; blocked = null; tap = null; if (drag) { drag = null; setCarrying(false); } orbit.enabled = getMode() === 'orbit'; }
    refresh(); invalidate();
  };
  q$('#lo-edit').onclick = () => setEditing(!editing);
  btn.onclick = () => { if (cardOpen || editing) { if (editing) setEditing(false); cardOpen = false; } else cardOpen = true; refresh(); };
  q$('#lo-close').onclick = () => { if (editing) setEditing(false); cardOpen = false; refresh(); };
  addEventListener('keydown', (e) => {
    if (!editing || e.target?.closest?.('input,select,textarea')) return;
    if (e.key === 'q' || e.key === 'Q') rotate(-1); else if (e.key === 'e' || e.key === 'E') rotate(1);
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(); else if (e.key === 'Escape') setEditing(false);
  });
  // fitted pieces (curtains in a window reveal, items built into a wall) fail the room rules where they stand, so they are not offered for moving
  for (const it of items) {
    if (!itemMovable(it, assets) || furn.isReplaced(it.id)) continue;
    const r = check(stateOf(it.id), it.id);
    if (r.ok || r.reason === 'overlapping other furniture') movableIds.add(it.id);
  }
  syncLayer(); syncOwn(); refresh();
  return { footprints, solids,
    get editing() { return editing; }, get view() { return view; }, get layout() { return layout; }, get selected() { return selected; },
    movable: () => [...movableIds], catalogue: () => catalogue.map((a) => a.id),
    update: updateVisibility,
    pickAt: (clientX, clientY) => pickItem({ clientX, clientY }),
    leaveEdit: () => { if (editing) setEditing(false); },
    ownList: () => layout.own.map((o) => ({ ...o })),
    setOwn: (list) => { layout.own = ownList(list); selected = null; commit(); },
    ownStatus: () => ownState.map((e, k) => ({ ...layout.own[k], ok: e.ok, reason: e.reason, visible: e.group.visible })),
    // test / script hooks (the same code paths as the mouse): select, move, rotate, remove, swap
    api: {
      edit: setEditing, show: (v) => { if (v === 'option2') ensureOption(); else { view = 'approved'; syncLayer(); } refresh(); },
      select: (id) => { selected = id; blocked = null; refresh(); },
      move: (id, x, z) => { const s = stateOf(id), r = check({ ...s, x, z }, id); if (r.ok) { ensureOption(); set(id, { x, z, rot: s.rot }); commit(); } return r; },
      rotate: (id, dir) => { selected = id; rotate(dir); return layout.items[id]?.rot; },
      remove: (id) => { selected = id; remove(); },
      swap: (id, asset) => { selected = id; sel.value = asset; sel.onchange(); return { blocked }; },
      check: (id, x, z, rot, asset) => { const s = stateOf(id); return check({ ...s, x: x ?? s.x, z: z ?? s.z, rot: rot ?? s.rot, asset: asset ?? s.asset }, id); },
      state: (id) => stateOf(id), reset: () => { layout = newLayout(NAME, meta); commit(); }, importText, exportText: () => JSON.stringify(layout),
      suppressed: () => furn.suppressedCount(), key,
      addOwn, checkOwn: (k, x, z, rot) => { const o = layout.own[k]; return o ? ownCheck({ ...o, x: x ?? o.x, z: z ?? o.z, rot: rot ?? o.rot }, k) : null; }, moveOwn: (k, x, z) => { const o = layout.own[k]; if (o) { layout.own[k] = ownItem({ ...o, x, z }); commit(); } return ownState[k] ? { ok: ownState[k].ok, reason: ownState[k].reason } : null; },
    },
  };
}

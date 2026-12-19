// Furniture layout options (ADR 0052): move, rotate (15 degree steps), delete and swap free-standing furniture as a separate named "Option 2".
// The approved layout is never changed: Option 2 is a set of differences saved in this browser (and exported as JSON); the furniture module only
// hides the approved items that Option 2 replaces. Edit mode works in the Drone view; Option 2 can then be walked through like the approved layout.
import { partsGeometry } from './partmesh.js';
import { corners, rotXZ, checkPlacement, doorRects, overlapDepth, pointInPoly, assetMovable, itemMovable, newLayout, parseLayout, layoutChanges, stepRot, storageKey } from './layout-math.js';

const $ = (id) => document.getElementById(id);
const MODE_GROUPS = { off: [], essential: ['essential'], furnished: ['essential', 'furnished'], styled: ['essential', 'furnished', 'styled'] };
const NAME = 'Option 2';

export function setupLayout({ THREE, scene, camera, canvas, orbit, manifest, furn, mats, getMode, setToolActive, requestRender, invalidate, storage = globalThis.localStorage }) {
  const btn = $('layout-btn'), card = $('layout-card');
  if (!btn || !card || !furn || !furn.items?.length) { if (btn) btn.hidden = true; return null; }
  const items = furn.items, assets = furn.assets, byId = new Map(items.map((i) => [i.id, i]));
  const meta = { title: manifest.title ?? 'house', state: manifest.state ?? 'proposed' };
  const key = storageKey(meta);
  const movableIds = new Set();         // filled once the placement rules exist (below)
  const catalogue = Object.values(assets).filter(assetMovable).sort((a, b) => (a.category + a.label < b.category + b.label ? -1 : 1));

  let layout = newLayout(NAME, meta), view = 'approved', editing = false, selected = null, blocked = null, dirtyKey = '';
  try { const t = storage?.getItem(key); if (t) { const r = parseLayout(t, new Set(byId.keys()), new Set(Object.keys(assets))); if (r.layout) layout = r.layout; } } catch { /* storage blocked: Option 2 simply is not remembered */ }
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
  const stateOf = (id) => {             // the item as it currently stands (approved, or changed by Option 2 when it is shown)
    const it = byId.get(id), ch = view === 'option2' ? layout.items[id] : null;
    if (ch?.deleted) return null;
    return { id, level: it.level, asset: ch?.asset ?? it.asset, x: ch?.x ?? it.position[0], z: ch?.z ?? it.position[2], rot: ch?.rot ?? (it.rotation_deg || 0), y: it.position[1], sx: it.scale_x || 1, group: it.group };
  };
  const quadOf = (s) => { const bb = bbOf(s.asset); return bb ? corners(bb, [s.x, s.z], s.rot, s.sx) : null; };
  const solid = (s) => { const bb = bbOf(s.asset), a = assets[s.asset]; return !!bb && bb.h > 0.05 && a.category !== 'lighting' && !a.mount && s.y < 0.3; };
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
  let visKey = '';
  let lastMode = null;
  const updateVisibility = () => {
    const m = getMode();
    if (m !== lastMode) { lastMode = m; btn.disabled = m !== 'orbit'; btn.title = m === 'orbit' ? 'Move, rotate, swap or remove furniture as a separate Option 2' : 'Edit layout works in the Drone view'; if (m !== 'orbit' && editing) setEditing(false); }         // the furniture mode and the floor cut apply to Option 2's items exactly as to the approved ones
    const mode = furn.root.userData.mode ?? 'off', lv = furn.getLevels(), k = `${mode}|${lv?.join()}|${view}|${objs.size}`;
    if (k === visKey) return;
    visKey = k;
    const groups = MODE_GROUPS[mode] ?? [];
    for (const o of objs.values()) o.visible = groups.includes(o.userData.group) && (lv === null || lv.includes(o.userData.level));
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
    outMat.color.set(blocked ? 0xe5484d : 0xf0a63a);
  };

  // ---- UI
  const q$ = (s) => card.querySelector(s);
  const labelOf = (assetId) => assets[assetId]?.label ?? assetId;
  const sel = q$('#lo-swap');
  sel.innerHTML = '<option value="">Swap for\u2026</option>' + catalogue.map((a) => `<option value="${a.id}">${a.label}</option>`).join('');
  const refresh = () => {
    const n = layoutChanges(layout), s = selected && stateOf(selected);
    btn.classList.toggle('active', editing);
    card.hidden = !(editing || cardOpen);
    q$('#lo-view-a').classList.toggle('active', view === 'approved');
    q$('#lo-view-b').classList.toggle('active', view === 'option2');
    q$('#lo-state').textContent = `${NAME}: ${n} change${n === 1 ? '' : 's'}, saved in this browser. The approved layout is never changed.`;
    q$('#lo-sel').textContent = !editing ? (view === 'option2' ? 'Showing Option 2. Press Edit to change it.' : 'Showing the approved layout.')
      : s ? `${labelOf(s.asset)} (${byId.get(selected).room ?? s.level})` : 'Drag a piece of furniture to move it.';
    q$('#lo-msg').textContent = blocked ? `Can't go there: ${blocked}.` : (editing && (furn.root.userData.mode ?? 'off') === 'off' ? 'Furniture is off: choose Furnished in Design to edit it.' : '');
    for (const b of ['#lo-left', '#lo-right', '#lo-del']) q$(b).disabled = !(editing && s);
    sel.disabled = !(editing && s);
    q$('#lo-reset').disabled = n === 0;
    q$('#lo-edit').textContent = editing ? 'Done editing' : 'Edit';
    drawOutline();
    requestRender(100);
  };
  let cardOpen = false;
  const commit = () => { save(); syncLayer(); refresh(); invalidate(); };

  // ---- picking and dragging (Drone view)
  const ray = new THREE.Raycaster(); ray.layers.enableAll();
  const ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  const setRay = (e) => { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); };
  const pickItem = (e) => {
    setRay(e);
    const cands = [...furn.shown(), ...(view === 'option2' ? root.children.filter((c) => c.visible) : [])];
    const h = ray.intersectObjects(cands, true)[0];
    if (!h) return null;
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
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!editing || e.button > 0 || getMode() !== 'orbit') return;
    const id = pickItem(e);
    if (!id) { if (selected) { selected = null; blocked = null; refresh(); } return; }
    e.stopImmediatePropagation();
    if (view !== 'option2') return;
    const s = stateOf(id);
    selected = id; blocked = null;
    plane.constant = -s.y;
    setRay(e);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    drag = { id, dx: s.x - hit.x, dz: s.z - hit.z, moved: false };
    orbit.enabled = false; try { canvas.setPointerCapture?.(e.pointerId); } catch { /* a synthetic pointer has nothing to capture */ }
    refresh();
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    setRay(e);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    const s = stateOf(drag.id), nx = Math.round((hit.x + drag.dx) * 100) / 100, nz = Math.round((hit.z + drag.dz) * 100) / 100;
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
  const endDrag = () => { if (!drag) return; const was = drag.moved; drag = null; orbit.enabled = getMode() === 'orbit'; if (was) commit(); else refresh(); };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
  const syncLayerLight = () => { syncLayer(); };       // while dragging: the layer follows (no save until the drop)

  const ensureOption = () => { if (view !== 'option2') { view = 'option2'; syncLayer(); } };
  const rotate = (dir) => {
    if (!selected) return;
    const s = stateOf(selected), rot = stepRot(s.rot, dir), r = check({ ...s, rot }, selected);
    if (!r.ok) { blocked = `no room to turn here (${r.reason})`; refresh(); return; }
    blocked = null; set(selected, { x: s.x, z: s.z, rot }); commit();
  };
  const remove = () => { if (!selected) return; layout.items[selected] = { deleted: true }; selected = null; blocked = null; commit(); };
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

  const setEditing = (on) => {
    if (on && getMode() !== 'orbit') return;
    editing = on; setToolActive(on);
    if (on) { ensureOption(); cardOpen = true; } else { selected = null; blocked = null; drag = null; orbit.enabled = getMode() === 'orbit'; }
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
  syncLayer(); refresh();
  return {
    get editing() { return editing; }, get view() { return view; }, get layout() { return layout; }, get selected() { return selected; },
    movable: () => [...movableIds], catalogue: () => catalogue.map((a) => a.id),
    update: updateVisibility,
    leaveEdit: () => { if (editing) setEditing(false); },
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
    },
  };
}

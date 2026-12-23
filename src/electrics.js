// Socket and lighting planner (ADR 0088, 0104), under More > Electrics. Sockets, switches, lights, data points and radiators that snap to the walls and ceilings of the model; placed and
// moved while walking, or in the Drone view with a floor cut open. The visitor's own plan: kept in this browser and in the share link, never in plan.json. A planning aid only.
import { deviceStorage } from './store.js';
import { TYPES, LABEL, SOURCE, MAX_ITEMS, floorContext, snap, nextWall, warnings, suggest, encodePlan, decodePlan, cleanItem, counts, howMany, unswitched, designLights, itemRoom, isSwitch, isLight, normalOf, storageKey } from './electrics-math.js';
import { buildElectricsPdf } from './electricsplan.js';

const $ = (id) => document.getElementById(id), DOT = { power: 0xe8743b, switch: 0x3b8de8, light: 0xf5c542, data: 0x3cb371, heat: 0xc76bb0 };

/** deps: THREE, scene, camera, canvas, orbit, manifest, windows(), furniture(level), surfaces(), getMode, getCutLevel, openFloor(level), setToolActive, setCarrying(v), letGo(), roomNow(), touch, requestRender, toast, nowIso, storage */
export function setupElectrics(deps) {
  const { THREE, scene, camera, canvas, orbit, manifest, storage = deviceStorage() } = deps, btn = $('el-btn'), card = $('el-card');
  if (!btn || !card || !manifest.minimap) return null;
  btn.hidden = false;
  const levels = manifest.levels.map((l) => l.id), ffl = Object.fromEntries(manifest.levels.map((l) => [l.id, l.ffl_m ?? 0])), order = Object.fromEntries(manifest.levels.map((l) => [l.id, l.order])), key = storageKey({ title: manifest.title ?? manifest.property?.id, state: manifest.state });
  let items = [], selected = null, adding = false, undo = [], contexts = null, heights = {}, seq = 0, drag = null;
  // ---- what is where: worked out when the planner is first needed
  const ctx = (level) => {
    contexts ??= {};
    if (!contexts[level]) contexts[level] = floorContext({ id: level, level: manifest.minimap.levels[level], rooms: manifest.rooms, openings: manifest.openings ?? [], furniture: deps.furniture(level), lights: designLights(manifest.lighting, ffl).filter((l) => l.level === level), windows: deps.windows().filter((w) => w.level === level).map((w) => ({ ...w, y0: w.y0 - ffl[level], y1: w.y1 - ffl[level] })) });
    return contexts[level];
  };
  const contextAll = () => Object.fromEntries(levels.map((l) => [l, ctx(l)])), renumber = (list) => { seq = list.reduce((a, i) => Math.max(a, i.id), seq); return list; };
  const save = () => { try { if (items.length) storage?.setItem(key, encodePlan(items, levels)); else storage?.removeItem(key); } catch { /* storage blocked: the plan lives in the page and the link */ } };
  try { items = renumber(decodePlan(storage?.getItem(key), levels)); heights = JSON.parse(storage?.getItem(`${key}:heights`) ?? '{}') ?? {}; } catch { heights = {}; }
  for (const [k, v] of Object.entries(heights)) if (!TYPES[k]?.mm || !Number.isFinite(v)) delete heights[k];
  const remember = () => { undo.push(encodePlan(items, levels)); if (undo.length > 60) undo.shift(); };

  // ---- drawing: one mesh per floor for the items, one set of dots per floor while the planner is open
  const root = new THREE.Group(); root.name = 'electrics'; root.userData.noCollide = true; scene.add(root);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), byLevel = new Map(), ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0), tops = new Map(); ray.layers.enableAll();
  const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(20,20,20,.9)'; g.lineWidth = 4; g.beginPath(); g.arc(16, 16, 12, 0, 7); g.fill(); g.stroke(); return new THREE.CanvasTexture(c); })();
  const dotMat = new THREE.PointsMaterial({ size: 15, sizeAttenuation: false, vertexColors: true, map: dotTex, alphaTest: 0.4, depthTest: false, transparent: true, toneMapped: false, fog: false });
  const ceilingAt = (it) => {
    const k = `${it.level}|${it.x}|${it.z}`; if (tops.has(k)) return tops.get(k);
    ray.set(new THREE.Vector3(it.x, ffl[it.level] + 1.3, it.z), up); const h = ray.intersectObjects(deps.surfaces(), false)[0]; const y = h && h.distance < 4 ? h.point.y : ffl[it.level] + 2.35; tops.set(k, y); return y;
  };
  const place = (it) => { const t = TYPES[it.type]; return t.on === 'ceiling' ? [it.x, ceilingAt(it) - t.h / 2, it.z] : [it.x, ffl[it.level] + it.h / 1000 + (it.type === 'radiator' ? t.h / 2 : 0), it.z]; };
  const dotAt = (it) => { const p = place(it); return [p[0], Math.min(p[1], ffl[it.level] + deps.cutHeight() - 0.02), p[2]]; };      // an open floor is cut at waist height: what is higher shows its dot at the cut
  const shape = (it, put) => {                                                     // put(width, height, depth, right, up, out, colour)
    const t = TYPES[it.type], white = [0.93, 0.93, 0.92], dark = [0.09, 0.09, 0.1], warm = [1, 0.92, 0.74];
    if (it.type === 'ceiling') { put(t.w, t.h, t.w, 0, 0, 0, warm); put(0.14, 0.03, 0.14, 0, t.h / 2, 0, white); } else if (it.type === 'spot') { put(t.w, t.h, t.w, 0, 0, 0, white); put(0.055, 0.01, 0.055, 0, -t.h / 2, 0, warm); }
    else if (t.fixed) put(t.w, t.h, 0.006, 0, 0, 0.004, warm);
    else if (it.type === 'wall_light') { put(t.w, t.h, 0.09, 0, 0, 0.055, warm); put(0.07, 0.1, 0.02, 0, 0, 0.01, white); }
    else if (it.type === 'radiator') { put(t.w, t.h, 0.05, 0, 0, 0.065, white); for (let i = -7; i <= 7; i++) put(0.045, t.h - 0.06, 0.012, i * 0.063, 0, 0.095, [0.86, 0.86, 0.85]); }
    else {
      put(t.w, t.h, 0.012, 0, 0, 0.006, white);
      if (t.group === 'power') for (const s of it.type === 'single' ? [0] : [-0.036, 0.036]) { put(0.008, 0.012, 0.002, s, 0.012, 0.0125, dark); put(0.011, 0.006, 0.002, s - 0.011, -0.008, 0.0125, dark); put(0.011, 0.006, 0.002, s + 0.011, -0.008, 0.0125, dark); put(0.012, 0.007, 0.004, s, 0.032, 0.013, white); }
      if (it.type === 'usb') put(0.013, 0.006, 0.002, 0, -0.026, 0.0125, dark);
      if (t.group === 'switch') put(it.type === 'dimmer' ? 0.032 : 0.024, it.type === 'dimmer' ? 0.032 : 0.04, 0.008, 0, 0, 0.015, [0.98, 0.98, 0.97]);
      if (t.group === 'data') put(0.018, 0.018, 0.002, 0, 0, 0.0125, dark);
    }
  };
  /** Fills pos / nor / col with the shape of one item. */
  const build = (it, pos, nor, col) => {
    const [x, y, z] = place(it), ceil = TYPES[it.type].on === 'ceiling', n = ceil ? [0, 1] : normalOf(it.rot), r = [n[1], -n[0]], b = (ceil ? new THREE.CylinderGeometry(0.5, 0.5, 1, 20) : new THREE.BoxGeometry(1, 1, 1)).toNonIndexed(), bp = b.attributes.position, bn = b.attributes.normal;
    shape(it, (w, h, d, ox, oy, oz, rgb) => { for (let i = 0; i < bp.count; i++) { const a = bp.getX(i) * w + ox, u = bp.getY(i) * h + oy, o = bp.getZ(i) * d + oz, na = bn.getX(i), no = bn.getZ(i); pos.push(x + r[0] * a + n[0] * o, y + u, z + r[1] * a + n[1] * o); nor.push(r[0] * na + n[0] * no, bn.getY(i), r[1] * na + n[1] * no); col.push(...rgb); } }); b.dispose();
    return { x, z, ceil, n };
  };
  const attr = (g, a) => { for (const [k, v] of Object.entries(a)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, 3)); return g; };
  const redraw = () => {
    for (const g of byLevel.values()) { g.mesh?.geometry.dispose(); g.dots?.geometry.dispose(); root.remove(g.group); } byLevel.clear();
    for (const level of levels) {
      const mine = items.filter((i) => i.level === level); if (!mine.length) continue;
      const pos = [], nor = [], col = [], dp = [], dc = [], c = new THREE.Color();
      for (const it of mine) {
        const { x, z, ceil, n } = build(it, pos, nor, col);
        dp.push(x + (ceil ? 0 : n[0] * 0.05), dotAt(it)[1], z + (ceil ? 0 : n[1] * 0.05)); c.setHex(it.id === selected ? 0xffffff : DOT[TYPES[it.type].group]); dc.push(c.r, c.g, c.b);
      }
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(attr(new THREE.BufferGeometry(), { position: pos, normal: nor, color: col }), mat), dots = new THREE.Points(attr(new THREE.BufferGeometry(), { position: dp, color: dc }), dotMat); mesh.receiveShadow = true; dots.renderOrder = 20; mesh.raycast = dots.raycast = () => {};
      group.add(mesh, dots); root.add(group); byLevel.set(level, { group, mesh, dots });
    }
    shown = ''; update(); deps.requestRender(200);
  };
  let shown = '';
  let mode = deps.getMode(), asked = 0, picked = false;
  const update = () => {                                                           // which floors show: as the rest of the house; every dot only while planning
    const m = deps.getMode(), walking = m === 'walk';
    if (m !== mode) { mode = m; dotMat.depthTest = walking; ghostAt(null); if (adding && !walking && deps.getCutLevel() === null) openRight(); if (adding) hint(); }
    else if (adding && !walking && deps.getCutLevel() === null) { setAdding(false); say('Open a floor to add more.'); }      // the visitor closed the floor: the tool ends with it, and says so
    if (!card.hidden && walking && !picked && performance.now() - asked > 400) { asked = performance.now(); const r = deps.roomNow(); if (r && r !== $('el-room').value) { $('el-room').value = r; refresh(); } }
    if (!byLevel.size) return; const cut = deps.getCutLevel(), open = !card.hidden, k = `${cut}|${open}|${deps.cutHeight()}|${mode}`; if (k === shown) return; if (shown && open && !shown.endsWith(`|${deps.cutHeight()}|${mode}`)) { shown = k; redraw(); return; } shown = k;
    for (const [l, g] of byLevel) { g.group.visible = cut === null || order[l] <= order[cut]; g.dots.visible = open && (walking || l === cut); } deps.requestRender(100);
  };

  // ---- the panel
  $('el-label').textContent = LABEL; $('el-source').textContent = SOURCE;
  const typeSel = $('el-type'), names = { power: 'Sockets', switch: 'Switches', light: 'Lights', data: 'TV and network', heat: 'Heating' };
  for (const [g, label] of Object.entries(names)) { const og = document.createElement('optgroup'); og.label = label; for (const [id, t] of Object.entries(TYPES)) if (t.group === g) og.append(new Option(t.label, id)); typeSel.append(og); }
  typeSel.value = 'double';
  for (const l of [...manifest.levels].sort((a, b) => a.order - b.order)) { const og = document.createElement('optgroup'); og.label = l.name; for (const r of manifest.rooms.filter((q) => q.level === l.id)) og.append(new Option(r.name, r.id)); $('el-room').append(og); }
  for (const [id, t] of Object.entries(TYPES)) if (t.mm) { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'number'; i.min = 50; i.max = 3000; i.step = 10; i.value = heights[id] ?? t.mm; i.onchange = () => { const v = Math.min(3000, Math.max(50, Math.round(Number(i.value) || t.mm))); i.value = v; if (v === t.mm) delete heights[id]; else heights[id] = v; try { storage?.setItem(`${key}:heights`, JSON.stringify(heights)); } catch { /* private mode */ } }; l.append(t.label, i); $('el-heights').append(l); }
  const mmOf = (type) => heights[type] ?? TYPES[type].mm ?? 0, get = (id) => items.find((i) => i.id === id), roomItems = (rid) => items.filter((it) => ctx(it.level) && itemRoom(ctx(it.level), it)?.id === rid), say = (t) => { $('el-msg').textContent = t; };
  const refresh = () => {
    const it = get(selected); btn.textContent = items.length ? `Electrics (${items.length})` : 'Electrics'; btn.classList.toggle('active', !card.hidden);
    $('el-add').textContent = adding ? 'Stop adding' : 'Add'; $('el-add').classList.toggle('active', adding); $('el-add').setAttribute('aria-pressed', String(adding)); $('el-undo').disabled = !undo.length; $('el-clear').disabled = !items.length;
    $('el-sel').hidden = !it; card.classList.toggle('busy', adding || !!it);
    if (it) {
      const t = TYPES[it.type], w = warnings(ctx(it.level), it), room = itemRoom(ctx(it.level), it); $('el-name').textContent = t.label; $('el-where').textContent = room?.name ?? ''; $('el-warn').hidden = !w.length; $('el-warn').textContent = w.join('\n');
      $('el-h-wrap').hidden = t.on === 'ceiling'; if (document.activeElement !== $('el-h')) $('el-h').value = it.h; $('el-turn').title = t.on === 'wall' ? 'Turn it to the next wall of this room' : 'Turn it'; $('el-links').hidden = !isSwitch(it);
      if (isSwitch(it)) $('el-lights').replaceChildren(...items.filter((l) => isLight(l) && l.level === it.level).map((l) => { const lab = document.createElement('label'), box = document.createElement('input'); box.type = 'checkbox'; box.checked = it.to.includes(l.id); box.onchange = () => { remember(); it.to = box.checked ? [...it.to, l.id] : it.to.filter((x) => x !== l.id); done(); }; lab.append(`${TYPES[l.type].label} ${items.indexOf(l) + 1}, ${itemRoom(ctx(l.level), l)?.name ?? ''}`, box); return lab; }), ...(items.some((l) => isLight(l) && l.level === it.level) ? [] : ['No lights on this floor yet.']));
    }
    const rid = $('el-room').value; $('el-suggest').textContent = !card.hidden && rid && roomItems(rid).length ? 'Replace with a suggested layout' : 'Add a suggested layout';
    const n = counts(items), odd = unswitched(items).length; $('el-count').textContent = items.length ? `${Object.entries(n).map(([t, c]) => howMany(t, c)).join(', ')}.${odd ? ` ${odd} light${odd > 1 ? 's have' : ' has'} no switch yet.` : ''}` : 'Nothing placed yet.';
  };
  const done = () => { save(); redraw(); refresh(); };
  const bar = $('el-bar'), what = () => TYPES[typeSel.value].label.replace(/^./, (c) => c.toLowerCase()).replace(/usb/i, 'USB').replace(/^tv/, 'TV');
  /** The message over the view while adding. */
  const hint = (text = null) => { bar.hidden = !adding; if (adding) $('el-bar-text').textContent = text ?? `${deps.touch ? 'Tap' : 'Click'} ${TYPES[typeSel.value].on === 'ceiling' ? 'the ceiling' : 'a wall'} to add a ${what()}${deps.touch ? '. Drag to look round.' : ''}`; };
  const openRight = () => deps.openFloor(manifest.rooms.find((r) => r.id === $('el-room').value)?.level ?? levels.find((l) => order[l] === 0) ?? levels[0]);
  const setAdding = (on) => {
    adding = on; deps.setToolActive(on); if (on && deps.getMode() === 'orbit' && deps.getCutLevel() === null) openRight();
    if (on && document.activeElement === typeSel) typeSel.blur();                 // the walking keys must walk, not change the list
    say(''); hint(); ghostAt(null); refresh();
  };
  const setOpen = (on) => {
    if (on === !card.hidden) return; card.hidden = !on;
    if (on) { picked = false; deps.letGo(); const here = deps.roomNow(); if (here) $('el-room').value = here; if (deps.getMode() === 'orbit' && deps.getCutLevel() === null) deps.openFloor(levels.find((l) => order[l] === 0) ?? levels[0]); const lv = deps.getCutLevel(), r = manifest.rooms.find((q) => q.level === lv); if (r && manifest.rooms.find((q) => q.id === $('el-room').value)?.level !== lv && !here) $('el-room').value = r.id; } else { setAdding(false); selected = null; }
    redraw(); refresh();
  };
  const add = (type, level, p) => {
    if (items.length >= MAX_ITEMS) { say(`That is the most this planner holds (${MAX_ITEMS}).`); return null; }
    const pos = snap(ctx(level), type, p); if (!pos) { hint('That is not in a room. Try again.'); say('That is not in a room. Try again.'); return null; }
    remember(); const it = cleanItem({ id: ++seq, type, level, ...pos, h: mmOf(type), to: [] }, levels); items.push(it); selected = it.id;
    if (isLight(it) || isSwitch(it)) { const rid = itemRoom(ctx(level), it)?.id, mine = items.filter((o) => o !== it && o.level === level && itemRoom(ctx(level), o)?.id === rid); if (isSwitch(it) && !mine.some(isSwitch)) it.to = mine.filter(isLight).map((o) => o.id); else if (isLight(it)) for (const s of mine.filter(isSwitch)) s.to = [...s.to, it.id]; }      // one switch in a room controls its lights until told otherwise
    const lv = manifest.rooms.find((r) => r.id === itemRoom(ctx(level), it)?.id); if (lv) $('el-room').value = lv.id; done(); if (adding) { const w = warnings(ctx(level), it); hint(w.length ? `Added. ${w[0]}` : `Added${it.h ? ` ${it.h} mm above the floor` : ''}. ${deps.touch ? 'Tap' : 'Click'} to add another ${what()}`); } return it;
  };
  const remove = (id) => { remember(); items = items.filter((i) => i.id !== id); for (const i of items) i.to = i.to.filter((x) => x !== id); selected = null; done(); };
  const suggestRoom = (rid) => {
    const level = manifest.rooms.find((r) => r.id === rid)?.level; if (!level) return 0; const list = suggest(ctx(level), rid, heights); if (!list.length) { say('There is no room for anything useful here.'); return 0; }
    remember(); const gone = new Set(roomItems(rid).map((i) => i.id)); for (const s of items) if (isSwitch(s) && s.to.length && s.to.every((id) => gone.has(id))) gone.add(s.id);
    items = items.filter((i) => !gone.has(i.id)); for (const i of items) i.to = i.to.filter((x) => !gone.has(x)); const fresh = list.slice(0, MAX_ITEMS - items.length).map((o) => ({ ...o, id: ++seq })); for (const o of fresh) o.to = o.to.map((k) => fresh[k]?.id).filter(Boolean);
    items.push(...fresh); selected = null; if (deps.getMode() === 'orbit' && deps.getCutLevel() !== level) deps.openFloor(level); done(); say(`${fresh.length} items added: move, change or delete any of them.`); return fresh.length;
  };
  btn.onclick = () => setOpen(card.hidden); $('el-close').onclick = () => setOpen(false); $('el-add').onclick = () => setAdding(!adding); typeSel.onchange = () => { if (adding) setAdding(true); }; $('el-room').onchange = () => { picked = true; refresh(); }; $('el-bar-done').onclick = () => setAdding(false); $('el-suggest').onclick = () => suggestRoom($('el-room').value);
  $('el-undo').onclick = () => { const s = undo.pop(); if (s === undefined) return; items = renumber(decodePlan(s, levels)); selected = null; done(); };
  $('el-del').onclick = () => { if (selected) remove(selected); }; $('el-turn').onclick = () => { const it = get(selected), n = it && nextWall(ctx(it.level), it); if (n) { remember(); Object.assign(it, n); done(); } };
  $('el-h').onchange = () => { const it = get(selected), v = Math.round(Number($('el-h').value)); if (it && Number.isFinite(v)) { remember(); it.h = Math.min(3000, Math.max(50, v)); done(); $('el-h').value = it.h; } };
  $('el-clear').onclick = () => { remember(); items = []; selected = null; done(); say('Cleared. Undo brings it back.'); };
  const pdf = () => buildElectricsPdf({ manifest, windows: deps.windows(), items, contexts: contextAll(), date: deps.nowIso().slice(0, 10) });
  $('el-pdf').onclick = () => { const url = URL.createObjectURL(new Blob([pdf().bytes], { type: 'application/pdf' })), a = document.createElement('a'); a.href = url; a.download = `${manifest.property.id ?? 'property'}-sockets-and-lighting-planning-aid.pdf`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); };

  // ---- placing and moving on the open floor (Drone)
  const ndc = new THREE.Vector2(), v = new THREE.Vector3(), plane = new THREE.Plane(up.clone(), 0);
  const floorPoint = (e, level) => {
    const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    for (const h of ray.intersectObjects(deps.pickables(), false)) { if (h.point.y > ffl[level] + deps.cutHeight() + 0.01 || h.point.y < ffl[level] - 0.3) continue; const n = h.face?.normal.clone().transformDirection(h.object.matrixWorld); return [h.point.x + (n && Math.abs(n.y) < 0.5 ? n.x * 0.06 : 0), h.point.z + (n && Math.abs(n.y) < 0.5 ? n.z * 0.06 : 0)]; }
    plane.constant = -ffl[level]; return ray.ray.intersectPlane(plane, v) ? [v.x, v.z] : null;
  };
  const nearest = (e, level) => { const r = canvas.getBoundingClientRect(); let best = null, d = e.pointerType === 'mouse' ? 14 : 24; for (const it of items) { if (level !== null && it.level !== level) continue; v.set(...dotAt(it)).project(camera); if (v.z > 1) continue; const q = Math.hypot(r.left + ((v.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - v.y) / 2) * r.height - e.clientY); if (q < d && (level !== null || !hidden(it, e))) { d = q; best = it; } } return best; };
  const hidden = (it) => { const p = new THREE.Vector3(...dotAt(it)), far = p.distanceTo(camera.position); ray.set(camera.position, p.sub(camera.position).normalize()); const h = ray.intersectObjects(deps.pickables(), false)[0]; return !!h && h.distance < far - 0.12; };      // behind a wall is not in reach
  /** What the pointer is on: { level, p } in the open floor (Drone) or on whatever the walker sees (Walk). */
  const aim = (e) => {
    if (deps.getMode() === 'orbit') { const level = deps.getCutLevel(), p = level && floorPoint(e, level); return p ? { level, p } : null; }
    const h = eye(e); if (!h) return null; const n = h.face?.normal.clone().transformDirection(h.object.matrixWorld), wall = n && Math.abs(n.y) < 0.5, out = wall ? 0.06 : 0; if (wall && n.dot(ray.ray.direction) > 0) n.negate();
    let level = null; for (const l of levels) if (ffl[l] <= h.point.y + 0.05 && (level === null || ffl[l] > ffl[level])) level = l;
    return level ? { level, p: [h.point.x + (wall ? n.x * out : 0), h.point.z + (wall ? n.z * out : 0)], y: wall ? h.point.y : null } : null;
  };
  const eye = (e) => { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.intersectObjects(deps.pickables(), false)[0] ?? null; };
  // ---- the faint preview under the mouse
  const ghostMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, transparent: true, opacity: 0.6, depthWrite: false }), ghostDot = new THREE.PointsMaterial({ size: 15, sizeAttenuation: false, color: 0xffffff, map: dotTex, alphaTest: 0.1, transparent: true, opacity: 0.55, depthTest: false, toneMapped: false, fog: false });
  const ghostLine = new THREE.MeshBasicMaterial({ color: 0xf0a63a, transparent: true, opacity: 0.7, depthTest: false, toneMapped: false, fog: false }), ghost = { it: null, from: null, group: new THREE.Group() }; ghost.group.name = 'electrics:preview'; ghost.group.visible = false; root.add(ghost.group);
  function ghostAt(it, from = null) {                                                // from: the height the pointer is at; a faint line leads from there to a socket low on the wall
    const same = it && ghost.it && ['type', 'level', 'x', 'z', 'rot', 'h'].every((k) => it[k] === ghost.it[k]) && Math.abs((from ?? 0) - (ghost.from ?? 0)) < 0.03; ghost.from = from; if (same || (!it && !ghost.it)) return; ghost.it = it; ghost.group.visible = !!it; deps.requestRender(120); if (!it) return;
    for (const o of ghost.group.children) o.geometry.dispose(); ghost.group.clear(); const pos = [], nor = [], col = []; const { x, z, ceil, n } = build(it, pos, nor, col);
    const mesh = new THREE.Mesh(attr(new THREE.BufferGeometry(), { position: pos, normal: nor, color: col }), ghostMat), dot = new THREE.Points(attr(new THREE.BufferGeometry(), { position: [x + (ceil ? 0 : n[0] * 0.05), dotAt(it)[1], z + (ceil ? 0 : n[1] * 0.05)] }), ghostDot); mesh.raycast = dot.raycast = () => {}; dot.renderOrder = 21; ghost.group.add(mesh, dot);
    const y0 = place(it)[1]; if (from !== null && !ceil && Math.abs(from - y0) > 0.12) { const line = new THREE.Mesh(new THREE.BoxGeometry(0.008, Math.abs(from - y0), 0.008), ghostLine); line.position.set(x + n[0] * 0.02, (from + y0) / 2, z + n[1] * 0.02); line.raycast = () => {}; line.renderOrder = 20; ghost.group.add(line); }
  }
  let hover = null;
  const DOOR = 'This is in a doorway.', doorway = (type, a, h) => { if (!a || deps.getMode() !== 'walk') return false; const pos = snap(ctx(a.level), type, a.p); return !!pos && warnings(ctx(a.level), { type, level: a.level, ...pos, h }).includes(DOOR); };      // a walker sees the opening: nothing is hung in the air there
  const usual = (type) => (TYPES[type].on === 'ceiling' ? 0 : mmOf(type));
  const preview = () => { const e = hover; hover = null; if (!e || !adding || drag) return; const a = aim(e), h = usual(typeSel.value), pos = a && !doorway(typeSel.value, a, h) && snap(ctx(a.level), typeSel.value, a.p); ghostAt(pos ? { type: typeSel.value, level: a.level, ...pos, h } : null, a?.y ?? null); };
  canvas.addEventListener('pointermove', (e) => { if (!adding || drag || e.pointerType !== 'mouse' || document.pointerLockElement) return; if (!hover) requestAnimationFrame(preview); hover = { clientX: e.clientX, clientY: e.clientY }; });
  canvas.addEventListener('pointerleave', () => ghostAt(null));

  let tap = null; const live = () => !card.hidden && (deps.getMode() === 'walk' || deps.getCutLevel() !== null);
  canvas.addEventListener('pointerdown', (e) => {
    if (!live() || e.button > 0) return; const walking = deps.getMode() === 'walk', level = walking ? null : deps.getCutLevel(), it = nearest(e, level);
    if (it) { e.stopImmediatePropagation(); selected = it.id; drag = { it, moved: false, x: e.clientX, y: e.clientY }; orbit.enabled = false; deps.setCarrying(true); ghostAt(null); try { canvas.setPointerCapture?.(e.pointerId); } catch { /* a synthetic pointer */ } redraw(); refresh(); return; }
    tap = { x: e.clientX, y: e.clientY, t: performance.now() }; if (!adding && !walking && selected) { selected = null; redraw(); refresh(); }
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5)) return; const a = aim(e), pos = a && a.level === drag.it.level && !doorway(drag.it.type, a, drag.it.h) && snap(ctx(a.level), drag.it.type, a.p); if (!pos) return;
    if (!drag.moved) { remember(); drag.moved = true; } Object.assign(drag.it, pos, TYPES[drag.it.type].on === 'ceiling' ? { rot: drag.it.rot } : {}); redraw(); refresh();
  });
  const end = (e) => {
    if (drag) { const m = drag.moved; drag = null; orbit.enabled = deps.getMode() === 'orbit'; deps.setCarrying(false); if (m) done(); return; }
    if (tap && live() && e.type === 'pointerup' && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 7 && performance.now() - tap.t < 700) {
      if (adding) { const a = aim(e); if (doorway(typeSel.value, a, usual(typeSel.value))) hint(`That is a doorway. ${deps.touch ? 'Tap' : 'Click'} the wall beside it`); else if (a) add(typeSel.value, a.level, a.p); else hint(`Nothing there. ${deps.touch ? 'Tap' : 'Click'} a wall inside a room`); ghostAt(null); }
      else if (selected) { selected = null; redraw(); refresh(); }
    } tap = null;
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && adding) { e.preventDefault(); e.stopImmediatePropagation(); setAdding(false); } }, true);      // Escape ends the adding, the panel stays
  window.addEventListener('keydown', (e) => { if (card.hidden || !selected || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? '')) return; if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); } });
  redraw(); refresh();
  return { update, get adding() { return adding; }, get preview() { return ghost.it; }, get items() { return items; }, encoded: () => (items.length ? encodePlan(items, levels) : ''), load: (s) => { items = renumber(decodePlan(s, levels)); undo = []; selected = null; redraw(); refresh(); }, add, remove, suggestRoom, setOpen, select: (id) => { selected = id; redraw(); refresh(); }, pdf, warnings: (it) => warnings(ctx(it.level), it), place, get open() { return !card.hidden; }, screen: (it) => { const r = canvas.getBoundingClientRect(); v.set(...dotAt(it)).project(camera); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]; } };
}

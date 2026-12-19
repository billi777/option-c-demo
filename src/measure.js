// Room sizes overlay and tape measure (ADR 0047). Both are drawn only while in use: DOM labels projected from 3D points, and a few
// small markers / lines in the scene. Nothing here touches collision, picking or the saved views. Every figure is approximate, from
// the preliminary model, not for construction.
import { APPROX_NOTE, roomDims, fmtArea, fmtDims, formatDistance, snapToTriangle, dist3 } from './measure-math.js';

const $ = (id) => document.getElementById(id);

/**
 * deps: THREE, scene, camera, canvas, manifest, getMode, getCut, levelOrderIds (order -> level id), isDollhouse, clipY() (null | y above which
 *       the cut view hides things), pickables() (visible meshes to measure on), setToolActive(bool), requestRender(ms)
 */
export function setupMeasure(deps) {
  const { THREE, scene, camera, canvas, manifest } = deps;
  const layer = document.createElement('div');
  layer.id = 'measure-layer'; layer.hidden = true;
  document.body.appendChild(layer);

  // ---- room sizes: name, area (from the model's room data) and main width x length (oriented bounding box of the room's plan polygons)
  const rooms = [];
  for (const [levelId, lv] of Object.entries(manifest.minimap?.levels ?? {})) {
    const ffl = manifest.levels.find((l) => l.id === levelId)?.ffl_m ?? 0;
    for (const r of lv.rooms) {
      const info = manifest.rooms?.find((x) => x.id === r.id);
      if (!info || !(info.area_m2 > 0)) continue;
      rooms.push({ id: r.id, level: levelId, name: info.name, area: info.area_m2, dims: roomDims(r.polys), anchor: new THREE.Vector3(r.label[0], ffl + 0.25, r.label[1]), el: null });
    }
  }
  let roomsOn = false;
  const roomEl = (r) => {
    const e = document.createElement('div');
    e.className = 'rs-label';
    e.innerHTML = `<b></b><span></span><span></span>`;
    e.children[0].textContent = r.name; e.children[1].textContent = fmtArea(r.area); e.children[2].textContent = fmtDims(r.dims);
    layer.appendChild(e);
    return e;
  };

  // ---- tape measure
  const root = new THREE.Group();
  root.name = 'measure'; root.userData.noCollide = true;
  scene.add(root);
  const marks = [];                                   // { a, b, kinds, line, dots:[Mesh], el }
  let active = false, pending = null;                 // pending = { point, kind, dot }
  const dotGeo = new THREE.SphereGeometry(0.5, 12, 8);
  const mk = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false });
  const dotMat = { corner: mk(0x39d98a), edge: mk(0x39d98a), free: mk(0xf0a63a) };
  const lineMat = mk(0xf0a63a);
  const barGeo = new THREE.BoxGeometry(1, 1, 1);
  const inert = (o) => {                              // never picked, never in the ambient-occlusion depth pass
    o.raycast = () => {}; o.renderOrder = 999; o.frustumCulled = false;
    o.onBeforeRender = (r, s, c, geometry, material) => { if (geometry.drawRange) geometry.drawRange.count = material === o.material ? Infinity : 0; };
    return o;
  };
  const dot = (p, kind) => { const d = inert(new THREE.Mesh(dotGeo, dotMat[kind])); d.position.set(...p); root.add(d); return d; };
  const distLabel = (text) => { const e = document.createElement('div'); e.className = 'ms-label'; e.textContent = text; layer.appendChild(e); return e; };

  const ray = new THREE.Raycaster();
  ray.layers.enableAll();
  const ndc = new THREE.Vector2(), v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), m4 = new THREE.Matrix4();
  /** Hit under a screen point -> { point:[x,y,z], kind } (snapped to the hit triangle's corner / axis-aligned edge) or null. */
  const hitAt = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const cap = deps.clipY();
    for (const h of ray.intersectObjects(deps.pickables(), false)) {
      if (cap !== null && h.point.y > cap + 0.002) continue;          // the cut-away part of a wall is not there to measure
      const g = h.object.geometry, f = h.face;
      if (!f) return { point: h.point.toArray(), kind: 'free' };
      const pos = g.attributes.position;
      m4.copy(h.object.matrixWorld);
      if (h.object.isInstancedMesh && h.instanceId !== undefined) { const im = new THREE.Matrix4(); h.object.getMatrixAt(h.instanceId, im); m4.multiply(im); }
      const tri = [f.a, f.b, f.c].map((i, k) => [v0, v1, v2][k].fromBufferAttribute(pos, i).applyMatrix4(m4).toArray());
      const tol = Math.min(0.25, Math.max(0.05, 0.02 * h.distance));  // a larger reach the further away the point is, like a finger
      return snapToTriangle(h.point.toArray(), tri, tol);
    }
    return null;
  };

  const clearPending = () => { if (pending) { root.remove(pending.dot); pending = null; } };
  const add = (a, b) => {
    const line = inert(new THREE.Mesh(barGeo, lineMat));            // a thin bar, kept a constant width on screen in update()
    line.position.set(...a.point).add(new THREE.Vector3(...b.point)).multiplyScalar(0.5);
    line.lookAt(new THREE.Vector3(...b.point));
    line.userData.length = dist3(a.point, b.point);
    root.add(line);
    const d = dist3(a.point, b.point);
    marks.push({ a, b, line, dots: [pending.dot, dot(b.point, b.kind)], el: distLabel(formatDistance(d)), meters: d });
    pending = null;
    syncUi();
  };
  const onTap = (clientX, clientY) => {
    const h = hitAt(clientX, clientY);
    if (!h) return;
    if (!pending) pending = { point: h.point, kind: h.kind, dot: dot(h.point, h.kind) };
    else add(pending, h);
    syncUi();
    deps.requestRender(100);
  };
  let down = null;
  const onDown = (e) => { if (active && e.button !== 2) down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  const onUp = (e) => {
    if (!active || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const held = performance.now() - down.t;
    down = null;
    if (moved <= 6 && held < 600) onTap(e.clientX, e.clientY);       // a drag or a long press still orbits, it does not drop a point
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);

  // ---- UI
  const card = $('measure-card'), btnMeasure = $('measure-btn'), btnRooms = $('roomsize-btn'), note = $('rs-note');
  function syncUi() {
    if (!card) return;
    card.hidden = !active;
    $('measure-hint').textContent = !active ? '' : pending ? 'Tap the second point.' : marks.length ? `${marks.length} measurement${marks.length > 1 ? 's' : ''}. Tap two points for another.` : 'Tap two points: a floor, wall or piece of furniture. Corners and edges snap.';
    $('measure-clear').disabled = !marks.length && !pending;
    btnMeasure.classList.toggle('active', active);
    btnRooms.classList.toggle('active', roomsOn);
    layer.hidden = !(roomsOn || marks.length || pending);
    note.hidden = !(roomsOn || active);
    note.textContent = APPROX_NOTE;
  }
  const setActive = (on) => {
    active = !!on && deps.getMode() === 'orbit';
    deps.setToolActive(active);
    if (!active) clearPending();
    syncUi();
    deps.requestRender(100);
  };
  const clear = () => {
    clearPending();
    for (const m of marks) { m.dots.forEach((d) => root.remove(d)); root.remove(m.line); m.el.remove(); }
    marks.length = 0;
    syncUi();
    deps.requestRender(100);
  };
  const setRooms = (on) => { roomsOn = !!on; if (!roomsOn) for (const r of rooms) if (r.el) r.el.style.display = 'none'; syncUi(); deps.requestRender(100); };
  if (btnMeasure) {
    btnMeasure.onclick = () => setActive(!active);
    $('measure-done').onclick = () => setActive(false);
    $('measure-clear').onclick = clear;
    btnRooms.onclick = () => setRooms(!roomsOn);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && active) { if (pending) { clearPending(); syncUi(); deps.requestRender(100); } else setActive(false); } });
  }

  // ---- per-frame: project labels, keep markers a constant size on screen. Returns at once when nothing is shown.
  const p = new THREE.Vector3();
  const place = (el, world, w, h) => {
    p.copy(world).project(camera);
    if (p.z > 1 || p.z < -1 || Math.abs(p.x) > 1.2 || Math.abs(p.y) > 1.2) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.style.transform = `translate(${((p.x + 1) / 2 * w).toFixed(1)}px, ${((1 - p.y) / 2 * h).toFixed(1)}px) translate(-50%, -50%)`;
  };
  // Room labels never sit on top of each other, the toolbar, the minimap, an open card or the "approximate" note (ADR 0047): biggest rooms first, a
  // crowded label shrinks to name + area, and one that still does not fit is hidden until the camera moves (zoom in to see it).
  const AVOID = ['toolbar', 'rs-note', 'measure-card', 'hud-br', 'design', 'panel', 'lt-card', 'sun-card', 'cost-card', 'layout-card', 'comment-card', 'tour-bar'];
  let avoid = [], avoidAt = 0;
  const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const declutter = (w, h) => {
    const now = performance.now();
    if (now - avoidAt > 250) {
      avoidAt = now; avoid = [];
      for (const id of AVOID) { const el = $(id); if (!el || el.hidden || !el.offsetParent && getComputedStyle(el).position !== 'fixed') continue; const b = el.getBoundingClientRect(); if (b.width > 0 && b.height > 0) avoid.push({ l: b.left - 4, r: b.right + 4, t: b.top - 4, b: b.bottom + 4 }); }
    }
    const taken = marks.filter((m) => m.el.style.display !== 'none').map((m) => { const b = m.el.getBoundingClientRect(); return { l: b.left - 2, r: b.right + 2, t: b.top - 2, b: b.bottom + 2 }; });
    const vis = rooms.filter((r) => r.el && r.el.style.display !== 'none').sort((a, b) => b.area - a.area);
    for (const r of vis) {
      const el = r.el, pos = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform);
      if (!pos) continue;
      const cx = +pos[1], cy = +pos[2];
      const fit = (compact) => {
        el.classList.toggle('compact', compact);
        const bw = el.offsetWidth, bh = el.offsetHeight;
        const box = { l: cx - bw / 2 - 2, r: cx + bw / 2 + 2, t: cy - bh / 2 - 2, b: cy + bh / 2 + 2 };
        const inside = box.l >= 0 && box.r <= w && box.t >= 0 && box.b <= h;
        return inside && !taken.some((o) => hit(box, o)) && !avoid.some((o) => hit(box, o)) ? box : null;
      };
      const box = fit(false) ?? fit(true);
      if (box) taken.push(box); else el.style.display = 'none';
    }
  };
  const mid = new THREE.Vector3();
  let lastMode = null;
  const update = () => {
    const md = deps.getMode();
    if (md !== lastMode) {                              // both tools are Drone / dollhouse tools: off (and greyed) while walking
      lastMode = md;
      if (btnMeasure) { btnMeasure.disabled = md !== 'orbit'; btnRooms.disabled = md !== 'orbit'; }
      if (md !== 'orbit' && active) setActive(false);
    }
    if (layer.hidden) return;
    const w = window.innerWidth, h = window.innerHeight;
    if (roomsOn) {
      const mode = deps.getMode(), lvl = deps.getCut() === null ? null : deps.levelOrderIds[deps.getCut()];
      for (const r of rooms) {
        const show = mode === 'orbit' && lvl !== null && r.level === lvl;
        if (!show) { if (r.el) r.el.style.display = 'none'; continue; }
        r.el ??= roomEl(r);
        place(r.el, r.anchor, w, h);
      }
      declutter(w, h);
    }
    const scale = (pt, k) => Math.max(0.01, camera.position.distanceTo(pt) * k);
    for (const d of root.children) {
      if (d.geometry === dotGeo) d.scale.setScalar(scale(d.position, 0.018));
      else if (d.geometry === barGeo) { const t = scale(d.position, 0.004); d.scale.set(t, t, d.userData.length); }
    }
    for (const m of marks) { mid.set(...m.a.point).add(p.set(...m.b.point)).multiplyScalar(0.5); place(m.el, mid, w, h); }
  };

  return {
    setActive, clear, setRooms, update, hitAt, onTap, marks, rooms,
    get active() { return active; }, get roomsOn() { return roomsOn; }, get pending() { return pending; },
    /** Plain data of what is on screen (tests): measurements in metres. */
    snapshot: () => ({ roomsOn, active, marks: marks.map((m) => ({ a: m.a.point, b: m.b.point, kinds: [m.a.kind, m.b.kind], metres: m.meters, text: m.el.textContent })) }),
  };
}

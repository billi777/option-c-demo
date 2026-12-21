// Empty rooms (ADR 0072, "defurnish"): one tap hides the loose furniture and writes each room's name, area and main width x length on its floor.
// Fixed items stay: kitchens, bathroom fittings, built-in joinery, the washer stack, radiators, sockets and switches, ceiling and wall lights (the
// stairs are part of the building). Works in Drone and Walk. The labels are one canvas texture for every room and one mesh per floor, so they cost at
// most one draw call per floor, while the hidden furniture saves many.
import { orientedBox, fmtArea, fmtDims, APPROX_NOTE } from './measure-math.js';

/** Does this furniture asset stay when the rooms are emptied? (pure; tested in Node) */
export function keptWhenEmpty(asset, id = asset?.id ?? '') {
  if (!asset) return false;
  if (asset.fixed) return true;                                            // kitchens, sanitaryware, joinery, washer stack (engine-marked built-ins)
  if (['heating', 'electrical'].includes(asset.category)) return true;     // radiators, sockets, switches
  if (asset.category === 'lighting') return asset.mount === 'ceiling' || /^wall_light/.test(id);   // fittings stay, lamps go
  return false;
}

/** The items to hide: every item whose asset does not stay. */
export function itemsToHide(items, assets) {
  return items.filter((it) => !keptWhenEmpty(assets[it.asset], it.asset)).map((it) => it.id);
}

/**
 * Where a room's floor label lies and which way it reads (pure; tested in Node). The text runs along one of the room's own walls (its oriented box,
 * long side at `box.angle` in the x-z plane), turned in quarter-turns so that the top of the text points the way the camera looks (`fwd` = [x, z]):
 * seen from where you stand or fly, it reads the right way up. Returns {d: text direction, u: text up, W, H, k} in metres; the label fits the room.
 */
export function labelPose(box, fwd, aspect = 2) {
  let best = null;
  for (let k = 0; k < 4; k++) {
    const t = box.angle + (k * Math.PI) / 2, u = [Math.sin(t), -Math.cos(t)], score = u[0] * fwd[0] + u[1] * fwd[1];
    if (!best || score > best.score + 1e-9) best = { k, t, u, score };
  }
  const along = best.k % 2 === 0 ? box.l : box.w, across = best.k % 2 === 0 ? box.w : box.l;
  let W = Math.min(0.8 * along, 2.4), H = W / aspect;
  if (H > 0.7 * across) { H = 0.7 * across; W = H * aspect; }
  return { d: [Math.cos(best.t), Math.sin(best.t)], u: best.u, W, H, k: best.k };
}

const CELL_W = 512, CELL_H = 256, COLS = 4;

/** deps: THREE, scene, manifest, furn, levelOf(levelId -> ffl), onChange(on), requestRender(ms) */
export function setupEmptyRooms(deps) {
  const { THREE, scene, manifest, furn } = deps;
  const btn = document.getElementById('empty-btn'), note = document.getElementById('empty-note');
  if (!btn || !furn?.items?.length) return null;
  btn.hidden = false;
  const hideIds = itemsToHide(furn.items, furn.assets);

  // ---- the labels: one atlas, one mesh per floor
  const rooms = [];
  for (const [levelId, lv] of Object.entries(manifest.minimap?.levels ?? {})) {
    const ffl = manifest.levels.find((l) => l.id === levelId)?.ffl_m ?? 0;
    for (const r of lv.rooms) {
      const info = manifest.rooms?.find((x) => x.id === r.id);
      if (!info || !(info.area_m2 >= 1.5)) continue;                       // a cupboard or a stair head gets no label
      const pts = r.polys.flat().map((p) => [p[0], p[1]]);
      const box = orientedBox(pts);
      rooms.push({ id: r.id, level: levelId, ffl, name: String(info.name).replace(/\s*\([^)]*\)/g, ''), area: info.area_m2, box, at: r.label });
    }
  }
  const rows = Math.max(1, Math.ceil(rooms.length / COLS));
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS; canvas.height = CELL_H * rows;
  const g = canvas.getContext('2d');
  const fit = (text, weight, size, max) => { let s = size; do { g.font = `${weight} ${s}px "Segoe UI", system-ui, sans-serif`; s -= 2; } while (g.measureText(text).width > max && s > 18); };
  rooms.forEach((r, i) => {
    const x = (i % COLS) * CELL_W, y = Math.floor(i / COLS) * CELL_H;
    g.fillStyle = 'rgba(255,255,255,0.82)';
    g.beginPath(); g.roundRect(x + 10, y + 14, CELL_W - 20, CELL_H - 28, 26); g.fill();
    g.fillStyle = '#1f2328'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fit(r.name, 700, 50, CELL_W - 60); g.fillText(r.name, x + CELL_W / 2, y + 70);
    g.fillStyle = '#3b4148';
    fit('x', 600, 42, 999); g.fillText(fmtArea(r.area), x + CELL_W / 2, y + 128);
    fit(fmtDims({ l: r.box.l, w: r.box.w }), 500, 40, CELL_W - 60); g.fillText(fmtDims({ l: r.box.l, w: r.box.w }), x + CELL_W / 2, y + 182);
    r.cell = i;
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const group = new THREE.Group(); group.name = 'empty-room-labels'; group.visible = false; group.userData.noCollide = true;
  const meshes = new Map();
  const corners = (r, fwd) => {                     // the 4 corners of a room's label for this viewing direction
    const q = labelPose(r.box, fwd, CELL_W / CELL_H), y = r.ffl + 0.012;
    r.k = q.k;
    const c = (sd, su) => [r.at[0] + q.d[0] * sd * q.W / 2 + q.u[0] * su * q.H / 2, y, r.at[1] + q.d[1] * sd * q.W / 2 + q.u[1] * su * q.H / 2];
    return [...c(-1, -1), ...c(1, -1), ...c(1, 1), ...c(-1, 1)];
  };
  const FRONT = [0, -1];                            // looking from the front of the house
  for (const levelId of new Set(rooms.map((r) => r.level))) {
    const mine = rooms.filter((r) => r.level === levelId), pos = [], uv = [], idx = [];
    for (const r of mine) {
      const k = pos.length / 3;
      pos.push(...corners(r, FRONT));
      const u0 = (r.cell % COLS) / COLS, u1 = u0 + 1 / COLS, v1 = 1 - Math.floor(r.cell / COLS) / rows, v0 = v1 - 1 / rows;
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `empty-labels:${levelId}`; mesh.renderOrder = 4; mesh.raycast = () => {}; mesh.userData.level = levelId; mesh.userData.rooms = mine;
    group.add(mesh); meshes.set(levelId, mesh);
  }
  scene.add(group);

  let on = false, levels = null;
  const showLevels = (ids) => { levels = ids; for (const [lv, m] of meshes) m.visible = levels === null || levels.includes(lv); };
  const set = async (v) => {
    on = !!v;
    await furn.setEmpty(on ? hideIds : null);
    group.visible = on;
    btn.classList.toggle('active', on); btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Empty rooms: on (click to show the furniture again)' : 'Empty rooms: hide the furniture and show each room\u2019s size on its floor';
    if (note) note.hidden = !on;
    deps.onChange?.(on);
    deps.requestRender(400);
  };
  btn.onclick = () => set(!on);
  note?.querySelector('button')?.addEventListener('click', () => set(false));
  if (note) note.querySelector('span').textContent = `Empty rooms \u00b7 sizes ${APPROX_NOTE.charAt(0).toLowerCase()}${APPROX_NOTE.slice(1)}`;
  // each frame while shown: if the way the camera looks turns a label by a quarter, its corners are written again (a few numbers, no new geometry)
  const dir = new THREE.Vector3();
  const update = (camera) => {
    if (!on) return false;
    camera.getWorldDirection(dir);
    const n = Math.hypot(dir.x, dir.z);
    if (n < 0.15) return false;                       // straight down: keep the last turn
    const fwd = [dir.x / n, dir.z / n];
    let changed = false;
    for (const mesh of meshes.values()) {
      const pa = mesh.geometry.attributes.position;
      mesh.userData.rooms.forEach((r, i) => {
        const was = r.k, c = corners(r, fwd);
        if (r.k === was) return;
        for (let j = 0; j < 12; j++) pa.array[i * 12 + j] = c[j];
        pa.needsUpdate = true; changed = true;
      });
      if (changed) mesh.geometry.computeBoundingSphere();
    }
    return changed;
  };
  return { set, update, get on() { return on; }, showLevels, rooms, hideIds, group };
}

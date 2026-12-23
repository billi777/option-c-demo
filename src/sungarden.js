// "Sun on the garden" (ADR 0077): in the Sun card, a month choice and a coloured sheet over the back and front gardens showing the hours of direct
// sun on the 15th of that month (the house, garden room, fences, walls and, where known, the neighbouring houses cast the shade). The time slider
// above it still moves the real shadows. An estimate: trees are not included. Only for a house whose north is confirmed.
import * as THREE from 'three';
import { UK_LAT_DEG } from './sunpath.js';
import { gardenGrid, sunSteps, sunHoursSteps, summary, band, sheetQuad, BANDS } from './sungarden-math.js';

const $ = (id) => document.getElementById(id);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHADE_KINDS = new Set(['wall', 'roof', 'gable', 'roof_edge', 'dormer_roof', 'dormer_cheek', 'chimney', 'block', 'fascia', 'parapet', 'soffit']);

/** deps: scene, manifest, groundY, meshes (element meshes), siteRoots() -> [Object3D] (fences, garden room, front wall), neighbourTris() -> Float32Array|null,
 *  isExteriorShown(), setSunDay('YYYY-MM-DD'), requestRender(), touch */
export function setupSunGarden(deps) {
  const m = deps.manifest, row = $('sg-row');
  const boundary = m.site?.boundary?.polygon, north = m.north;
  if (!row || !boundary || !north?.known) return null;
  row.hidden = false;
  const btn = $('sg-toggle'), sel = $('sg-month'), legend = $('sg-legend'), note = $('sg-note'), info = $('sg-info');
  sel.innerHTML = MONTHS.map((n, i) => `<option value="${i + 1}"${i === 5 ? ' selected' : ''}>${n}</option>`).join('');
  legend.innerHTML = BANDS.map(([, , c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('');
  let on = false, sheet = null, job = 0, cache = new Map();

  // the gardens: the plot behind / beside the house (its boundary) and the house's own front garden; the house and the garden room are holes
  const xz = (poly) => poly.map((p) => [p[0], p[2]]);
  const areas = [{ id: 'back', polys: [xz(boundary)] }];
  const own = (m.site.front_garden?.surfaces ?? []).filter((s) => !['grey', 'pavement', 'kerb', 'road'].includes(s.kind));
  if (own.length) areas.unshift({ id: 'front', polys: own.map((s) => xz(s.polygon)) });      // first: a plot drawn right round the house counts its front once, as front
  const holes = [];
  for (const r of m.minimap?.levels?.[m.levels.find((l) => l.order === 0)?.id]?.rooms ?? []) for (const p of r.polys) holes.push(p);
  for (const w of m.minimap?.levels?.[m.levels.find((l) => l.order === 0)?.id]?.walls ?? []) holes.push(w);
  for (const ob of m.site.outbuildings ?? []) {                  // the garden room's rectangle (centre, size, turn)
    const [w, d] = (ob.size_mm ?? [0, 0]).map((v) => v / 2000), a = ((ob.rotation_deg ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    holes.push([[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => [ob.centre[0] + u * c + v * s, ob.centre[2] - u * s + v * c]));
  }
  const grid = gardenGrid(areas, holes, deps.touch ? 0.6 : 0.5);

  const triangles = () => {
    const out = [], v = new THREE.Vector3();
    const addMesh = (o) => {
      const g = o.geometry, pos = g?.attributes?.position;
      if (!pos) return;
      o.updateWorldMatrix(true, false);
      const idx = g.index, n = idx ? idx.count : pos.count;
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld); out.push(v.x, v.y, v.z); }
    };
    for (const o of deps.meshes) if (o.isMesh && SHADE_KINDS.has(o.userData.dsg?.kind) && !o.userData.dsg.ghost) addMesh(o);
    // fences, walls, bins, the garden room; trees and shrubs (instanced) are left out, as the label says
    for (const root of deps.siteRoots()) root?.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.castShadow && o.visible !== false) addMesh(o); });
    const nb = deps.neighbourTris?.();
    const all = new Float32Array(out.length + (nb?.length ?? 0));
    all.set(out); if (nb) all.set(nb, out.length);
    return all;
  };

  const draw = (hours) => {
    const c = document.createElement('canvas'); c.width = grid.nx; c.height = grid.nz;
    const g = c.getContext('2d'), img = g.createImageData(grid.nx, grid.nz);
    for (let j = 0; j < grid.nz; j++) for (let i = 0; i < grid.nx; i++) {
      const k = grid.index[j * grid.nx + i], o = (j * grid.nx + i) * 4;
      if (k < 0) { img.data[o + 3] = 0; continue; }
      const hex = band(hours[k])[2];
      img.data[o] = parseInt(hex.slice(1, 3), 16); img.data[o + 1] = parseInt(hex.slice(3, 5), 16); img.data[o + 2] = parseInt(hex.slice(5, 7), 16); img.data[o + 3] = 205;
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    if (!sheet) {
      const q = sheetQuad(grid, deps.groundY + 0.21), geo = new THREE.BufferGeometry();     // over the lawn, the drive and the patio
      geo.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));   // the ambient-occlusion pass reads normals
      geo.setIndex(q.index);
      sheet = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false }));
      sheet.name = 'sun-on-the-garden'; sheet.renderOrder = 3; sheet.raycast = () => {};
      deps.scene.add(sheet);
    }
    sheet.material.map?.dispose();
    sheet.material.map = tex; sheet.material.needsUpdate = true;
    sheet.visible = on;
  };

  const say = (month, hours) => {
    const s = summary(grid, hours), part = (id, name) => (s[id] ? `${name}: about ${s[id].avg} h of sun on average, ${s[id].sixPct}% of it gets 6 h or more` : null);
    info.textContent = `${MONTHS[month - 1]} (15th). ` + [part('back', 'Back garden'), part('front', 'Front garden')].filter(Boolean).join('. ') + '.';
    if (reveal) { reveal = false; row.scrollIntoView({ block: 'end', behavior: 'instant' }); }   // the key, summary and note in view when the card has to scroll
  };
  let reveal = false;
  const compute = async (month) => {
    const mine = ++job;
    if (cache.has(month)) { draw(cache.get(month)); say(month, cache.get(month)); deps.requestRender(); return cache.get(month); }
    info.textContent = 'Working out the sun for each part of the garden\u2026';
    const tris = triangles(), y = new Date().getFullYear();
    const steps = sunSteps({ y, m: month, d: 15, northDeg: north.deg, latDeg: UK_LAT_DEG });
    const it = sunHoursSteps(grid, tris, deps.groundY, steps);
    let r = it.next(), hours = null;
    while (!r.done) {
      const t0 = performance.now();
      while (!r.done && performance.now() - t0 < 12) { hours = r.value; r = it.next(); }
      await new Promise((res) => requestAnimationFrame(res));      // a few steps per frame: the page keeps moving
      if (mine !== job) return null;
    }
    hours = r.value ?? hours;
    cache.set(month, hours);
    if (on) { draw(hours); say(month, hours); update(); deps.requestRender(); }
    return hours;
  };
  const set = (v) => {
    on = !!v;
    btn.textContent = on ? 'Sun on the garden: on' : 'Sun on the garden: off';
    btn.classList.toggle('active', on); btn.setAttribute('aria-pressed', String(on));
    legend.hidden = !on; note.hidden = !on; sel.disabled = !on; info.hidden = !on;
    if (sheet) sheet.visible = on;
    deps.requestRender();
    return on ? compute(Number(sel.value)) : Promise.resolve(null);
  };
  // the time slider above moves the real shadows on the same day: the Sun path follows the chosen month
  const follow = () => deps.setSunDay?.(`${new Date().getFullYear()}-${String(sel.value).padStart(2, '0')}-15`);
  btn.onclick = () => {
    if (!on) follow();
    reveal = !on; set(!on);
  };
  sel.onchange = () => { if (on) { follow(); compute(Number(sel.value)); } };
  sel.disabled = true;
  const update = () => { if (sheet) { const v = on && deps.isExteriorShown(); if (sheet.visible !== v) { sheet.visible = v; deps.requestRender(); } } };
  return { set, compute, update, triangles, get on() { return on; }, grid, get sheet() { return sheet; }, month: () => Number(sel.value), setMonth: (n) => { sel.value = String(n); return on ? compute(n) : null; } };
}

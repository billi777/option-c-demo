// Generic Digital Showhome viewer. Everything property-specific comes from the manifest
// (viewer.json) written by `dsg build`; pass another one with ?manifest=<url>.
// Modes: Drone (exterior / property inspection; internal name 'orbit') and Walk (first person).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WalkControls } from './walk.js';
import { renderStatus, showOverlay } from './ui.js';
import { MaterialSystem } from './materials.js';
import { setupLighting, tierOf, LEGACY_ID } from './lighting.js';
import { buildFurniture } from './furniture.js';
import { renderDesignPanel } from './design.js';
import { setupPhotoView } from './photoview-ui.js';
import { RenderBatcher } from './batch.js';
import { buildExterior } from './environment.js';
import { buildOutbuildings } from './outbuildings.js';
import { loadLocalModels } from './localmodels.js';
import { loadRoomPhotos, setupRoomPhotos } from './roomphotos.js';
import { Minimap, levelAt } from './minimap.js';
import { FpsCounter } from './fps.js';
import { buildLeds } from './leds.js';

const MANIFEST_FORMAT = 'dsg-viewer-manifest/1';
const $ = (id) => document.getElementById(id);

// Surface category per element kind, used only when a GLB predates named surface slots.
const KIND_SURFACE = {
  wall: 'interior_wall', floor: 'floor', slab: 'structure', ceiling: 'ceiling', roof: 'roof_tile',
  dormer_roof: 'roof_tile', stair: 'stair_tread', stair_structure: 'stair_structure', void_lining: 'interior_wall',
  gable: 'exterior_wall', dormer_cheek: 'exterior_wall', block: 'interior_wall', glazing: 'glass',
  window_frame: 'window_frame', door_leaf: 'internal_door', trim: 'trim', balustrade: 'glass',
};
// Walking uses the STRUCTURAL slab (continuous across thresholds) and stairs, never room finishes.
const COLLIDE_KINDS = new Set(['wall', 'gable', 'dormer_cheek', 'block', 'glazing']);
const GROUND_KINDS = new Set(['slab', 'stair']);
const HIGH_COLLIDE_KINDS = new Set(['stair', 'stair_structure']);
const CUT_HIDDEN_KINDS = new Set(['ceiling', 'roof', 'dormer_roof', 'gable', 'dormer_cheek']);
// Used only when an older manifest has no "camera" block; the engine writes the real defaults.
const DEFAULT_CAMERA = {
  walk_fov_deg: 75, walk_fov_mobile_deg: 80, orbit_fov_deg: 50, eye_height_m: 1.5,
  walk_fov_min_deg: 55, walk_fov_max_deg: 90, walk_fov_step_deg: 2, fly_min_s: 1.5, fly_max_s: 2.5,
};
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

async function loadManifest() {
  const params = new URLSearchParams(location.search);
  const url = new URL(params.get('manifest') || 'model/viewer.json', location.href);
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not load the model manifest (${res.status}) from ${url}`);
  const m = await res.json();
  if (m.format !== MANIFEST_FORMAT) throw new Error(`Unsupported manifest format: ${m.format}`);
  return { m, url };
}

function elementIndex(manifest) {
  const byName = new Map();
  for (const id of Object.keys(manifest.elements)) {
    byName.set(id, id);
    byName.set(THREE.PropertyBinding.sanitizeNodeName(id), id);
  }
  return (obj) => {
    for (let o = obj; o; o = o.parent) {
      const id = byName.get(o.userData?.name) ?? byName.get(o.name);
      if (id) return id;
    }
    return null;
  };
}

async function main() {
  const { m, url } = await loadManifest();
  renderStatus(m);
  const q = new URLSearchParams(location.search);
  if (q.get('ui') === '0') document.body.classList.add('capture');   // review captures: controls hidden

  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();

  // Camera settings: walk FOV (wider on touch), adjustable in walk mode within min..max; Drone FOV fixed.
  const camCfg = { ...DEFAULT_CAMERA, ...(m.camera || {}) };
  const defs = m.defaults ?? {};   // this property's owner-preferred presentation defaults (viewer-config.json); none = engine defaults
  const touch = q.get('touch') === '1' || matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, touch ? 1.5 : 2));   // mobile: cap the fill cost
  const fovParam = Number(q.get('fov'));
  const clampFov = (v) => THREE.MathUtils.clamp(v, camCfg.walk_fov_min_deg, camCfg.walk_fov_max_deg);
  const walkFovDefault = clampFov(fovParam >= 30 && fovParam <= 120 ? fovParam
    : (touch ? camCfg.walk_fov_mobile_deg : camCfg.walk_fov_deg));
  let walkFov = walkFovDefault;
  const camera = new THREE.PerspectiveCamera(camCfg.orbit_fov_deg, 1, 0.05, 1000);

  showOverlay('Loading model… 0 %');
  const gltf = await new GLTFLoader().loadAsync(new URL(m.model.file, url).href, (e) => {
    if (e.total) showOverlay(`Loading model… ${Math.round((100 * e.loaded) / e.total)} %`);
  });
  const root = gltf.scene;
  scene.add(root);

  const idOf = elementIndex(m);
  const levelOrder = Object.fromEntries(m.levels.map((l) => [l.id, l.order]));
  const meshes = [];
  // ---- visual layer: semantic surface slot (GLB material "dsg:<category>") -> finish -> material.
  // A mesh's finish = its designed finish (per room floor, per exterior zone, per category), unless a live
  // option targets it (floor family, surface category, whole exterior). Geometry never changes.
  // quality tiers (ADR 0017): Performance (legacy id 'mobile') / High Quality ('desktop'); ?quality= takes either spelling
  const qualityParam = q.get('quality') ? LEGACY_ID[tierOf(q.get('quality'))] : null;
  const deviceQuality = touch ? 'mobile' : 'desktop';
  const startQuality = qualityParam ?? defs.quality ?? deviceQuality;
  const mats = new MaterialSystem(m.visual, { mobile: startQuality === 'mobile', base: new URL('.', url).href });
  const ghostMat = new THREE.MeshStandardMaterial({ color: 0xd04040, transparent: true, opacity: 0.3,
    side: THREE.DoubleSide, depthWrite: false });
  const floorMeshes = [];
  const choices = {};
  const options = m.visual?.options ?? [];
  const chosen = (cat, base) => {
    for (const opt of options) {
      const v = choices[opt.id];
      if (!v) continue;
      const t = opt.target || { floor_family: opt.applies_to_family };
      if (t.floor_family && cat === 'floor' && mats.finish(base).family === t.floor_family) return v;
      if (t.surface && t.surface === cat) return v;
      if (t.exterior && cat === 'exterior_wall') return v;
    }
    return base;
  };
  const applyFinish = (o) => {
    const d = o.userData.dsg;
    const cat = o.userData.surface;
    const under = m.visual?.underside?.[cat];
    const finish = chosen(cat, o.userData.baseFinish);
    o.userData.finish = finish;
    // tiled floors: the engine's per-room joint origin centres the layout in the room (no slivers at walls)
    const lay = d?.kind === 'floor' ? m.visual?.floor_layout?.[o.userData.room] : null;
    const origin = lay?.tiles?.[finish]?.origin ?? null;
    o.material = mats.material(finish, under ? THREE.FrontSide : THREE.DoubleSide,
      { offset: d?.kind === 'floor', origin, axis: lay?.axis ?? null, bake: o.userData.bake ?? null });
    if (under) {   // one-sided roof/gable/cheek surfaces: inside finish on the back face
      if (!o.userData.back) {
        const back = new THREE.Mesh(o.geometry, ghostMat);
        back.userData.dsg = d;
        back.userData.surface = under;
        back.receiveShadow = true;
        o.add(back);
        o.userData.back = back;
      }
      const bf = chosen(under, mats.surfaceFinish(under));
      o.userData.back.userData.finish = bf;
      o.userData.back.material = mats.material(bf, THREE.BackSide);
    }
  };
  const gltfMeshes = [];
  root.traverse((o) => { if (o.isMesh) gltfMeshes.push(o); });   // collect first: back faces are added below
  gltfMeshes.forEach((o) => {
    const id = idOf(o);
    const info = id ? m.elements[id] : null;
    o.userData.dsg = info ? { id, ...info } : null;
    const slot = (o.material?.name || '').startsWith('dsg:') ? o.material.name.slice(4) : null;
    const cat = slot ?? KIND_SURFACE[info?.kind] ?? 'fallback';
    o.userData.surface = cat;
    if (info?.ghost) o.material = ghostMat;
    else {
      if (cat === 'floor' && info?.kind === 'floor') {
        o.userData.room = id.replace(/\.floor$/, '');
        o.userData.baseFinish = mats.floorFinish(o.userData.room);
        floorMeshes.push(o);
      } else if (cat === 'exterior_wall' && info?.zone) {
        o.userData.baseFinish = m.visual?.exterior_zones?.[info.zone] ?? mats.surfaceFinish(cat);
      } else o.userData.baseFinish = mats.surfaceFinish(cat);
      applyFinish(o);
    }
    if (info?.kind === 'skirting' && m.visual?.skirting === false) o.visible = false;
    o.castShadow = !['glass', 'internal_glass', 'structure'].includes(cat) && !info?.ghost;
    o.receiveShadow = true;
    meshes.push(o);
  });
  let light = null;                              // set below; finishes can be refreshed before the lighting exists
  const refreshFinishes = () => { meshes.forEach((o) => { if (!o.userData.dsg?.ghost) applyFinish(o); }); light?.invalidate(); };

  // ---- baked lighting experiment (ADR 0013): opt-in ?bake=1; falls back to realtime only if anything is missing
  let bake = null;
  if (q.get('bake') === '1') {
    const { loadBake } = await import('./bake.js');
    bake = await loadBake(new URL('bake/index.json', url).href);
    bake.apply(meshes, applyFinish);
  }

  // Ground plane (visual aid at the datum; the real external ground level is not modelled).
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900),
    mats.material(m.visual?.site?.ground ?? 'ground_lawn', THREE.FrontSide));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = box.min.y - 0.01;
  ground.receiveShadow = true;
  ground.userData.dsg = { id: '@ground', kind: 'ground' };
  scene.add(ground);
  ground.updateMatrixWorld(true);   // raycasts (walk, self-test) may run before the first frame
  // Site surfaces from design data (lawn / patio / driveway / ground), drawn just above the ground (not walkable).
  for (const s of m.visual?.site?.surfaces ?? []) {
    const shape = new THREE.Shape(s.polygon.map((p) => new THREE.Vector2(p[0], -p[2])));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mats.material(s.finish, THREE.DoubleSide, { offset: true }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = ground.position.y + 0.004;
    mesh.receiveShadow = true;
    mesh.userData.site = s.type;
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
  }
  light = setupLighting(renderer, scene, camera, box, { shadows: q.get('shadows') !== '0' });
  await light.setQuality(startQuality);
  // render-resolution scale (ADR 0024): Native 100 % / Balanced 75 % / Performance 50 % of the 3D pixel ratio. Only the
  // render resolution changes (not FOV, geometry, collision, UI or the minimap). Default by device, manual override kept.
  const SCALES = { native: 1, balanced: 0.75, performance: 0.5 };
  const scaleKey = (v) => (SCALES[v] ? v : ({ 100: 'native', 75: 'balanced', 50: 'performance' })[v] ?? null);
  const stored = (() => { try { return localStorage.getItem('dsg.renderScale'); } catch { return null; } })();
  const deviceDefault = touch || Math.min(screen.width, screen.height) < 700 ? 'balanced' : 'native';
  let scaleChoice = scaleKey(q.get('scale')) ?? scaleKey(stored) ?? scaleKey(defs.render_scale) ?? deviceDefault;
  light.setRenderScale(SCALES[scaleChoice]);
  const scaleBody = $('scale-body');
  scaleBody.innerHTML = '<h3>Render resolution</h3><div class="design-row"><span>3D scale</span><select id="render-scale" title="Changes only the 3D render resolution: not the field of view, collision, interface or minimap"></select></div>';
  const scaleSel = scaleBody.querySelector('select');
  for (const [k, v] of Object.entries(SCALES)) scaleSel.add(new Option(`${k[0].toUpperCase()}${k.slice(1)} (${Math.round(v * 100)}%)`, k));
  scaleSel.value = scaleChoice;
  const setScale = (k) => {
    scaleChoice = k; scaleSel.value = k; light.setRenderScale(SCALES[k]); light.invalidate?.();
    try { localStorage.setItem('dsg.renderScale', k); } catch { /* private mode */ }
  };
  scaleSel.onchange = () => setScale(scaleSel.value);
  // provisional exterior (lawn, fence, planting, patio): quality-dependent, rebuilt when the tier changes
  let exterior = buildExterior({ scene, ground, box, manifest: m, tier: light.tier });
  const rebuildExterior = () => {
    if (exterior.tier === light.tier) return;
    exterior.dispose();
    exterior = buildExterior({ scene, ground, box, manifest: m, tier: light.tier });
    light.invalidate();
  };

  // ---- furniture (presentation layer, separate from the building; visual only, not collidable)
  const furnSpec = m.visual?.furniture;
  const modeParam = ['off', 'essential', 'furnished', 'styled'].includes(q.get('furniture')) ? q.get('furniture') : null;
  const furnitureMode = modeParam ?? defs.furniture ?? (touch ? furnSpec?.mobile_default : furnSpec?.default_mode) ?? 'off';
  // the self-test checks the public contract (budgets, counts), so it never loads private local models
  const localModels = (q.get('local') === '0' || q.get('selftest') === '1') ? null : await loadLocalModels((q.get('local') || '').split(',').filter((x) => x.startsWith('-')).map((x) => x.slice(1)));
  if (localModels) {
    const badge = $('private-badge');
    badge.hidden = false;
    badge.textContent = 'PRIVATE PREVIEW — licensed models, local only, not for publication';
  }
  const furn = await buildFurniture(furnSpec, mats, { local: localModels, mobile: startQuality === 'mobile', base: new URL('.', url).href, preload: furnitureMode });
  scene.add(furn.root);
  await furn.setMode(furnitureMode);
  choices.furniture = furnitureMode;
  choices.quality = light.quality;

  // ---- optional outbuildings (garden room): data from site.json; ON/OFF in the toolbar, ?garden=0|1 overrides
  let obSync = () => {};
  const obs = m.site?.outbuildings?.length ? await buildOutbuildings(m.site, scene, mats, { mobile: startQuality === 'mobile', base: new URL('.', url).href }) : null;
  if (obs) {
    if (q.has('garden')) for (const i of obs.items) obs.setOn(i.ob.id, q.get('garden') !== '0');
    const btn = $('ob-toggle');
    btn.hidden = false;
    const label = obs.items[0].ob.label;
    const sync = () => { const on = obs.items.some((i) => obs.isOn(i.ob.id)); btn.classList.toggle('active', on); btn.textContent = label; btn.title = `${label}: ${on ? 'ON (click to hide)' : 'OFF (click to show)'}`; btn.setAttribute('aria-pressed', String(on)); };
    sync();
    obSync = sync;
    btn.onclick = () => { for (const i of obs.items) obs.toggle(i.ob.id); sync(); light?.invalidate(); };
  }

  // ---- architectural LED lighting (data: manifest.lighting from the property's lighting.json); absent = nothing is built
  let leds = null;
  let ledLevelOf = () => null;
  if (m.lighting && q.get('leds') !== '0') {
    leds = buildLeds(m.lighting, scene, {
      tier: light.tier, levelOf: (p) => ledLevelOf(p),
      onDaylight: (f) => light.setDaylight(f),
      onBloom: (v) => light.setBloom(v),
    });
    const sceneName = m.lighting.scenes[q.get('lighting')] ? q.get('lighting') : (m.lighting.scenes[defs.lighting_scene] ? defs.lighting_scene : m.lighting.default_scene);
    const syncBake = (n) => { if (bake?.hasScenes?.()) { bake.setScene(meshes, n); leds.setBaked(true); } };
    leds.setScene(sceneName);
    syncBake(sceneName);
    const body = $('lighting-body');
    body.hidden = false;
    body.innerHTML = '<h3>Lighting</h3><div class="design-row"><span>Scene</span><select id="lighting-scene"></select></div>';
    const sel = body.querySelector('select');
    for (const [id, sc] of Object.entries(m.lighting.scenes)) sel.add(new Option(sc.label, id));
    sel.value = sceneName;
    sel.onchange = () => { leds.setScene(sel.value); syncBake(sel.value); light.invalidate(); };
  }

  // ---- floor (level) visibility: "All" or a cutaway at one level
  let cut = null;
  const applyVisibility = () => {
    for (const o of meshes) {
      const d = o.userData.dsg;
      if (!d || cut === null) { o.visible = true; continue; }
      const ord = levelOrder[d.level] ?? 0;
      o.visible = ord < cut || (ord === cut && !CUT_HIDDEN_KINDS.has(d.kind));
    }
    // furniture and every decorative / imported asset follow their level id (never their height): an isolated
    // floor shows its own furniture only, so nothing from a hidden floor floats above it (ADR 0016)
    furn.setLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id));
    light?.invalidate();
    leds?.showLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id), cut === null ? null : m.levels.find((l) => l.order === cut)?.id);
  };
  const levelsEl = $('levels');
  const levelButtons = [];
  const addLevelButton = (label, value, title) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    b.onclick = () => { setCut(value); };
    levelsEl.appendChild(b);
    levelButtons.push([b, value]);
  };
  const setCut = (value) => {
    cut = value;
    levelButtons.forEach(([b, v]) => b.classList.toggle('active', v === value));
    applyVisibility();
  };
  addLevelButton('All', null, 'Show every floor and the roof');
  for (const l of m.levels) addLevelButton(l.id, l.order, `Inspect ${l.name} (cut away above)`);
  setCut(null);

  // ---- controls
  const orbit = new OrbitControls(camera, canvas);   // Drone mode
  orbit.enableDamping = true;
  orbit.maxPolarAngle = Math.PI * 0.495;
  const diag = size.length();
  orbit.maxDistance = diag * 4;
  orbit.minDistance = 0.5;
  const resetDrone = () => {
    orbit.target.copy(centre);
    camera.position.set(centre.x + diag * 0.55, centre.y + diag * 0.45, centre.z + diag * 0.75);
    camera.up.set(0, 1, 0);
    orbit.update();
  };

  const visibleOf = (kinds) => () => meshes.filter((o) => o.visible && o.userData.dsg && kinds.has(o.userData.dsg.kind)
    && !o.userData.dsg.ghost).concat(obs ? obs.walkMeshes(kinds) : []);
  const walk = new WalkControls(camera, canvas, {
    colliders: visibleOf(COLLIDE_KINDS),
    grounds: () => [...visibleOf(GROUND_KINDS)(), ground],
    highColliders: visibleOf(HIGH_COLLIDE_KINDS),
    eyeHeight: camCfg.eye_height_m,
  });

  let mode = 'orbit';
  let fly = null;

  // ---- walk field of view (wheel on desktop, two-finger pinch on touch) with a brief indicator
  const fovEl = $('fov-indicator');
  let fovTimer = null;
  const setWalkFov = (v, show = true) => {
    walkFov = clampFov(v);
    if (mode === 'walk') { camera.fov = walkFov; camera.updateProjectionMatrix(); }
    if (show) {
      fovEl.textContent = `FOV ${Math.round(walkFov)}°`;
      fovEl.hidden = false;
      clearTimeout(fovTimer);
      fovTimer = setTimeout(() => { fovEl.hidden = true; }, 1200);
    }
  };
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'walk' || fly) return;           // Drone keeps the normal zoom (camera distance)
    e.preventDefault();
    setWalkFov(walkFov + Math.sign(e.deltaY) * camCfg.walk_fov_step_deg);  // forward = narrower
  }, { passive: false });
  walk.onPinch = (ratio) => setWalkFov(walkFov / ratio);     // spreading fingers zooms in

  // ---- rooms and spawn points (validated by the engine: on the slab, clear of walls, stairs and voids)
  const roomSel = $('room');
  const levelName = Object.fromEntries(m.levels.map((l) => [l.id, l.name]));
  const spawnRooms = m.rooms.filter((r) => r.spawn);   // stairwells etc. have no floor to stand on
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Go to room…';
  roomSel.appendChild(placeholder);
  for (const r of spawnRooms) {
    const o = document.createElement('option');
    o.value = r.id;
    o.textContent = `${r.level} · ${r.name}`;
    o.title = levelName[r.level] ?? r.level;
    roomSel.appendChild(o);
  }
  const yawOf = (d) => Math.atan2(-d[0], -d[2]);   // walk.js: forward = (-sin yaw, 0, -cos yaw)
  const probe = new THREE.Raycaster();
  probe.layers.enableAll();   // element meshes live on the batcher's source layer
  const groundKindAt = (p) => {
    probe.set(new THREE.Vector3(p.x, p.y + 0.45, p.z), new THREE.Vector3(0, -1, 0));
    probe.far = 1;
    const hit = probe.intersectObjects(walk.grounds(), false)[0];
    return hit && Math.abs(hit.point.y - p.y) < 0.05 ? hit.object.userData.dsg?.kind : null;
  };
  // Engine spawns are validated in plan; this re-checks against the rendered model and, only if
  // needed, searches nearby for a clear spot on the slab.
  const clearSpot = (p) => {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    for (let rad = 0; rad <= 2.01; rad += 0.25) {
      const n = rad ? Math.max(8, Math.round(rad * 12)) : 1;
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * k) / n;
        const c = new THREE.Vector3(p.x + rad * Math.cos(a), p.y, p.z + rad * Math.sin(a));
        if (groundKindAt(c) !== 'slab') continue;
        walk.feet.copy(c);
        if (!walk.headBlocked() && dirs.every((d) => !walk._blocked(d, 0.3))) return c;
      }
    }
    return p;
  };
  const roomPose = (r) => {
    const p = clearSpot(new THREE.Vector3(...r.spawn));
    const yaw = r.spawn_dir ? yawOf(r.spawn_dir) : Math.atan2(-(centre.x - p.x), -(centre.z - p.z));
    return { p, yaw };
  };
  const goToRoom = (id) => {
    const r = spawnRooms.find((x) => x.id === id);
    if (!r) return;
    const { p, yaw } = roomPose(r);
    walk.setPose(p, yaw);
  };
  // Walk start: outside, in front of the entrance, facing it (from the manifest); else the largest
  // room on the lowest level.
  const goToStart = () => {
    if (m.walk_start) {
      walk.setPose(new THREE.Vector3(...m.walk_start.position), yawOf(m.walk_start.dir));
      return;
    }
    const lowest = Math.min(...m.levels.map((l) => l.order));
    const r = spawnRooms.filter((x) => levelOrder[x.level] === lowest)
      .sort((a, b) => (b.area_m2 ?? 0) - (a.area_m2 ?? 0))[0] ?? spawnRooms[0];
    if (r) goToRoom(r.id);
  };

  // ---- Drone -> room fly-in: lift over the building, glide above the room, descend into it with the
  // floors above cut away (so the camera never passes through a wall), then settle into Walk.
  const highlight = new THREE.MeshStandardMaterial({ color: 0xf0a63a, emissive: 0xf0a63a, emissiveIntensity: 0.45,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const flyToRoom = (id) => {
    const r = spawnRooms.find((x) => x.id === id);
    if (!r) return null;
    setCut(levelOrder[r.level]);
    const { p, yaw } = roomPose(r);
    const eye = p.clone().add(new THREE.Vector3(0, camCfg.eye_height_m, 0));
    const vis = new THREE.Box3();
    meshes.forEach((o) => { if (o.visible) vis.expandByObject(o); });
    const hoverY = Math.max(vis.max.y + 1.5, eye.y + 3);
    const p0 = camera.position.clone();
    const c1 = new THREE.Vector3(p0.x, Math.max(p0.y, hoverY), p0.z);
    const c2 = new THREE.Vector3(eye.x, hoverY, eye.z);
    const dist = p0.distanceTo(c1) + c1.distanceTo(c2) + c2.distanceTo(eye);
    const duration = THREE.MathUtils.clamp(camCfg.fly_min_s + dist / 40, camCfg.fly_min_s, camCfg.fly_max_s);
    const curve = new THREE.CubicBezierCurve3(p0, c1, c2, eye);
    const qEnd = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    const floorMesh = meshes.find((o) => o.userData.dsg?.id === `${r.id}.floor`);
    const prevMat = floorMesh?.material;
    if (floorMesh) floorMesh.material = highlight;
    orbit.enabled = false;
    roomSel.value = r.id;
    const look = new THREE.Object3D();
    const flip = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));
    fly = {
      room: r.id, t: 0, duration, path: [p0.clone()], target: p.clone(), cutLevel: r.level, done: false,
      update(dt) {
        this.t = Math.min(this.duration, this.t + dt);
        const k = easeInOut(this.t / this.duration);
        camera.position.copy(curve.getPoint(k));
        this.path.push(camera.position.clone());
        look.position.copy(camera.position);
        look.lookAt(eye.x, Math.min(eye.y, camera.position.y - 0.5), eye.z);
        const qLook = look.quaternion.clone().multiply(flip);   // Object3D.lookAt points +z; cameras look down -z
        camera.quaternion.copy(qLook.slerp(qEnd, THREE.MathUtils.smoothstep(k, 0.55, 1)));
        if (this.t >= this.duration) {
          if (floorMesh) floorMesh.material = prevMat;
          fly = null;
          setMode('walk', { skipStart: true });
          walk.setPose(p, yaw);
          this.done = true;
        }
      },
    };
    return fly;
  };

  const help = $('help');
  const setMode = (next, { skipStart = false } = {}) => {
    mode = next;
    camera.fov = mode === 'walk' ? walkFov : camCfg.orbit_fov_deg;
    camera.updateProjectionMatrix();
    $('mode-orbit').classList.toggle('active', mode === 'orbit');
    $('mode-walk').classList.toggle('active', mode === 'walk');
    orbit.enabled = mode === 'orbit';
    walk.enabled = mode === 'walk';
    roomSel.disabled = !spawnRooms.length;
    if (mode === 'walk') {
      setCut(null);
      if (!skipStart) goToStart();
      help.textContent = touch
        ? 'Left thumb: move · Right thumb: look · two fingers: pinch to change view angle'
        : 'Click to look (Esc releases) · W A S D / arrows to move · Shift to run · wheel: view angle · pick a room';
    } else {
      if (document.pointerLockElement) document.exitPointerLock();
      resetDrone();
      help.textContent = touch ? 'Drone: drag to fly round · pinch to zoom · tap a floor, then a room to fly in'
        : 'Drone: drag to fly round · scroll to zoom · click a floor, then a room to fly in';
    }
  };
  $('mode-orbit').onclick = () => setMode('orbit');
  $('mode-walk').onclick = () => setMode('walk');
  $('reset').onclick = () => {
    if (mode === 'walk') { setWalkFov(walkFovDefault, false); goToStart(); } else { setCut(null); resetDrone(); }
  };
  roomSel.onchange = () => {
    if (!roomSel.value) return;
    if (mode === 'walk') goToRoom(roomSel.value); else flyToRoom(roomSel.value);
  };

  // ---- Drone picking: click a floor to inspect it; click a room on the inspected floor to fly in.
  const pick = new THREE.Raycaster();
  pick.layers.enableAll();
  const droneClick = (obj) => {
    const d = obj?.userData.dsg;
    if (mode !== 'orbit' || fly || !d || levelOrder[d.level] === undefined) return 'none';
    const ord = levelOrder[d.level];
    if (cut !== ord) { setCut(ord); return 'floor'; }
    const room = d.kind === 'floor' ? d.id.replace(/\.floor$/, '') : null;
    if (room && spawnRooms.some((r) => r.id === room)) { flyToRoom(room); return 'room'; }
    return 'none';
  };
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || mode !== 'orbit' || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const rect = canvas.getBoundingClientRect();
    pick.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hit = pick.intersectObjects(meshes.filter((o) => o.visible && o.userData.dsg?.kind !== 'glazing'), false)[0];
    droneClick(hit?.object);
  });

  // ---- design controls (visual preview options from the design data)
  const setChoice = async (opt, value) => {
    const kind = Object.keys(opt.target || {})[0];
    choices[opt.id] = value;
    if (kind === 'furniture') { await furn.setMode(value || 'off'); light.invalidate(); }
    else if (kind === 'quality') {   // lighting and texture variants switch in place; selections are kept
      await light.setQuality(value || 'mobile');
      leds?.setTier(light.tier);
      mats.setMobile(light.quality === 'mobile');
      rebuildExterior();
      await furn.setMobile(light.quality === 'mobile');
    }
    else refreshFinishes();
  };
  const designBody = $('design-body');
  const designPanel = $('design');
  if (options.length) {
    renderDesignPanel(designBody, options, mats, choices, setChoice);
    $('design-toggle').onclick = () => { designPanel.hidden = !designPanel.hidden; };
    // the property's owner-preferred finishes (data), then review deep links: ?finish=<floor choice> (compat) and ?design=<option>:<choice>,...
    for (const [id, v] of Object.entries(defs.choices ?? {})) {
      const opt = options.find((o) => o.id === id);
      if (opt && v && opt.choices.includes(v)) await setChoice(opt, v);
    }
    const pre = (q.get('design') || '').split(',').filter(Boolean).map((s) => s.split(':'));
    if (q.get('finish')) pre.push(['floor_finish', q.get('finish')]);
    for (const [id, v] of pre) {
      const opt = options.find((o) => o.id === id);
      if (opt && opt.choices.includes(v)) await setChoice(opt, v);
    }
    renderDesignPanel(designBody, options, mats, choices, setChoice);
    if (q.get('panel') === '1') designPanel.hidden = false;
  } else $('design-toggle').hidden = true;
  // Reset Design: back to THIS property's defaults (finishes, furniture, quality, lighting scene, render scale); never the
  // camera. Options the defaults do not mention return to "as designed" / the engine default.
  const resetDesign = async () => {
    for (const opt of options) {
      const kind = Object.keys(opt.target || {})[0];
      const want = kind === 'furniture' ? (defs.furniture ?? (touch ? furnSpec?.mobile_default : furnSpec?.default_mode) ?? 'off')
        : kind === 'quality' ? (defs.quality ?? deviceQuality) : (defs.choices?.[opt.id] ?? null);
      if ((choices[opt.id] ?? null) !== want) await setChoice(opt, want);
    }
    const ls = $('lighting-scene');
    const sceneWant = m.lighting?.scenes?.[defs.lighting_scene] ? defs.lighting_scene : m.lighting?.default_scene;
    if (ls && sceneWant && ls.value !== sceneWant) { ls.value = sceneWant; ls.onchange(); }
    setScale(scaleKey(defs.render_scale) ?? deviceDefault);
    renderDesignPanel(designBody, options, mats, choices, setChoice);
    light.invalidate?.();
  };
  const resetBtn = $('design-reset');
  if (resetBtn) resetBtn.onclick = () => { resetDesign(); };

  const fsBtn = $('fullscreen');
  const fsEl = document.documentElement;
  const canFs = fsEl.requestFullscreen || fsEl.webkitRequestFullscreen;
  if (!canFs) fsBtn.hidden = true;
  fsBtn.onclick = () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      (fsEl.requestFullscreen || fsEl.webkitRequestFullscreen).call(fsEl);
    }
  };

  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    light.resize();
  };
  window.addEventListener('resize', resize);
  resize();
  setMode('orbit');
  showOverlay(null);
  // render batching: element meshes stay for collision/picking/finishes, merged copies are drawn
  const batchSources = [];
  for (const o of meshes) { batchSources.push(o); if (o.userData.back) batchSources.push(o.userData.back); }
  const batcher = new RenderBatcher(scene, batchSources);
  batcher.update();
  const readyMs = Math.round(performance.now());   // navigation start -> first interactive frame
  await mats.ready();
  const startTextureBytes = mats.textureBytes;
  renderer.render(scene, camera);                  // default whole-house view: the draw-call budget reference
  const startDrawCalls = renderer.info.render.calls;

  // ---- saved presentation cameras (design data): ?camera=<id> holds that exact view for review / comparison.
  // Any Drone / Walk input releases it; free exploration is never replaced.
  let held = null;
  const applyCamera = (id) => {
    const c = m.visual?.cameras?.[id];
    if (!c) return false;
    if (mode !== 'orbit') setMode('orbit');
    setCut(null);
    orbit.enabled = false;
    camera.position.set(...c.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(new THREE.Vector3(...c.target));
    const hf = THREE.MathUtils.degToRad(c.hfov_deg);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hf / 2) / camera.aspect));
    camera.updateProjectionMatrix();
    held = id;
    return true;
  };
  const release = () => { if (held) { held = null; orbit.enabled = mode === 'orbit'; } };
  canvas.addEventListener('pointerdown', release);
  canvas.addEventListener('wheel', release, { passive: true });
  ['mode-orbit', 'mode-walk', 'reset'].forEach((id) => $(id).addEventListener('click', release));

  // ---- room photos (saved Cycles photographs): only when the local server offers them; ?pv=0 switches off
  const pvData = q.get('pv') === '0' ? null : await loadRoomPhotos(m);
  const pv = pvData ? setupRoomPhotos({
    THREE, camera, orbit, walk, canvas, getMode: () => mode, setMode, setCut,
    manifest: m, setWalkFov, walkFovRange: [camCfg.walk_fov_min_deg, camCfg.walk_fov_max_deg], walkFovDefault,
    goToRoom: (id) => goToRoom(id), goToStart: () => goToStart(),
    levelOrder, getRoomId: () => roomSel.value, getChoices: () => ({ ...choices }),
    hold: (id) => { held = id; orbit.enabled = false; }, release,
    roomName: (id) => m.rooms.find((r) => r.id === id)?.name ?? id,
    levelName: (id) => (id === 'Exterior' ? 'Exterior and garden' : (m.levels.find((l) => l.id === id)?.name ?? id)),
    showOutbuildings: (v) => { if (obs && v.garden_room) { for (const i of obs.items) obs.setOn(i.ob.id, true); obSync(); } },
  }, pvData) : null;

  // ---- Save Photo View (ADR 0025): exact camera + design configuration + screenshot as a reusable preset
  const photoView = setupPhotoView({
    manifest: m, camera, orbit, canvas, light,
    getMode: () => mode, setMode, setCut, getCut: () => cut, levelOrder,
    getChoices: () => Object.fromEntries(options.map((o) => [o.id, choices[o.id] ?? null])),   // null = "as designed"
    restoreChoices: async (saved) => {
      for (const opt of options) {
        const v = saved[opt.id] ?? null;
        if (v !== (choices[opt.id] ?? null) && (v === null || opt.choices.includes(v))) await setChoice(opt, v);
      }
      renderDesignPanel(designBody, options, mats, choices, setChoice);
    },
    getLightingScene: () => leds?.sceneName ?? null,
    setLightingScene: (n) => { const s = $('lighting-scene'); if (leds && s && m.lighting.scenes[n]) { s.value = n; s.onchange(); } },
    getFurnitureMode: () => choices.furniture ?? null,
    getQuality: () => light.quality,
    getScale: () => scaleChoice,
    outbuildingOn: (id) => (obs ? obs.isOn(id) : false),
    showOutbuilding: (id) => { if (obs) { obs.setOn(id, true); obSync(); } },
    hold: (id) => { held = id; orbit.enabled = false; },
    nowIso: () => new Date().toISOString(),
  });

  // ---- bottom-right HUD: minimap (2D canvas from manifest.minimap; reuses the room fly-in) and FPS counter
  const hud = $('hud-br');
  const fps = new FpsCounter({ host: hud, button: $('fps-toggle') });
  const levelById = Object.fromEntries(m.levels.map((l) => [l.order, l.id]));
  ledLevelOf = (p) => (cut !== null ? levelById[cut] : levelAt(m.levels, p.y - 1.0).id);
  const fwd = new THREE.Vector3();
  const mapState = () => {
    // the real camera: walker feet in Walk (so the level follows stairs), else the Drone / fly camera
    let x, z, y;
    if (mode === 'walk' && !fly) { x = walk.feet.x; z = walk.feet.z; y = walk.feet.y; }
    else { x = camera.position.x; z = camera.position.z; y = null; }
    camera.getWorldDirection(fwd);
    const flat = Math.hypot(fwd.x, fwd.z);
    const fx = flat > 0.2 ? fwd.x / flat : 0, fz = flat > 0.2 ? fwd.z / flat : 0;
    let levelId = null;
    if (y !== null && cut === null) levelId = levelAt(m.levels, y).id;
    else if (cut !== null) levelId = levelById[cut];
    else if (fly) levelId = fly.cutLevel;
    return { x, z, y, fx, fz, levelId };
  };
  const minimap = m.minimap && q.get('minimap') !== '0' ? new Minimap({
    manifest: m, getState: mapState, host: hud, touch,
    canGo: (id) => spawnRooms.some((r) => r.id === id),
    onPick: (id) => {
      if (fly) return;
      release();
      if (mode === 'walk') { walk.enabled = false; if (document.pointerLockElement) document.exitPointerLock(); }
      flyToRoom(id);            // the existing smooth fly-in; it settles into Walk at the room's validated spawn
    },
  }) : null;
  const syncHud = () => document.documentElement.style.setProperty('--hud-gap', `${$('toolbar').offsetHeight + 18}px`);
  window.addEventListener('resize', syncHud);
  new ResizeObserver(syncHud).observe($('toolbar'));      // the toolbar wraps / grows (mobile, Photos): keep the HUD clear of it
  syncHud();

  const clock = new THREE.Clock();
  renderer.setAnimationLoop((now) => {
    const dt = clock.getDelta();
    fps.tick(now ?? performance.now());
    pv?.update(dt);
    if (held) { /* a saved camera is held still */ }
    else if (fly) fly.update(dt);
    else if (mode === 'walk') walk.update(dt);
    else orbit.update();
    light.setInside(!!held || (mode === 'walk' && !fly), camera.position);
    batcher.update();
    light.render();
    minimap?.update();
    leds?.update(camera.position);
  });
  window.__dsgViewer = {
    manifest: m, camera, walk, setMode, setCut, goToRoom, goToStart, flyToRoom, droneClick, meshes, ground,
    walkFovDefault, getWalkFov: () => walkFov, setWalkFov, getMode: () => mode, getCut: () => cut,
    getFly: () => fly, camCfg, canvas, reset: () => $('reset').onclick(),
    mats, floorMeshes, renderer, scene, setChoice, getExterior: () => exterior, localModels, getChoices: () => ({ ...choices }), furn, light,
    readyMs, startTextureBytes, startDrawCalls, batcher, applyCamera, getHeld: () => held, resetDesign, defaults: defs, getLightingScene: () => leds?.sceneName ?? null, bake, roomPhotos: pv, photoView,
    minimap, fps, mapState, leds, outbuildings: obs, setScale, getScale: () => scaleChoice, deviceDefaultScale: deviceDefault,
  };

  // Deep links: ?mode=walk&room=<id>&level=<id>&yaw=<deg>, ?touch=1, and ?selftest=1.
  if (q.get('mode') === 'walk') {
    setMode('walk');
    if (q.get('room') && spawnRooms.some((r) => r.id === q.get('room'))) goToRoom(q.get('room'));
    // ?at=x,y,z (glTF metres, feet position) places the walker exactly, e.g. for review screenshots.
    const at = (q.get('at') || '').split(',').map(Number);
    if (at.length === 3 && at.every(Number.isFinite)) walk.setPose(new THREE.Vector3(...at), walk.yaw);
    if (q.get('yaw') !== null) walk.yaw = THREE.MathUtils.degToRad(Number(q.get('yaw')));
    if (q.get('pitch') !== null) walk.pitch = THREE.MathUtils.degToRad(Number(q.get('pitch')));
    walk._apply();
  }
  // ?cam=x,y,z[&target=x,y,z] (glTF metres) sets the Drone camera, e.g. for review screenshots.
  const vec = (s) => { const v = (s || '').split(',').map(Number); return v.length === 3 && v.every(Number.isFinite) ? v : null; };
  if (mode === 'orbit' && vec(q.get('cam'))) {
    camera.position.set(...vec(q.get('cam')));
    if (vec(q.get('target'))) orbit.target.set(...vec(q.get('target')));
    orbit.update();
  }
  const lv = m.levels.find((l) => l.id === q.get('level'));
  if (lv) setCut(lv.order);
  if (q.get('fly') && mode === 'orbit') {      // ?fly=<room>&flyt=<0..1>: freeze a fly-in for review
    const f = flyToRoom(q.get('fly'));
    const ft = Number(q.get('flyt'));
    if (f && ft > 0 && ft < 1) { f.update(f.duration * ft); fly = null; }
  }
  if (q.get('camera')) applyCamera(q.get('camera'));
  if (q.get('selftest') === '1') {
    const { runSelfTest } = await import('./selftest.js');
    await runSelfTest({ viewer: window.__dsgViewer, manifest: m, walk, meshes, camera,
      walkFov: walkFovDefault, eyeHeight: camCfg.eye_height_m });
  }
}

main().catch((err) => {
  console.error(err);
  const where = (err.stack || '').split('\n').slice(1, 6).join('\n');
  showOverlay(`The viewer could not start.\n\n${err.message}\n${where}\n\n(It needs internet access once to load Three.js ` +
    'from the CDN, and a build with viewer.json.)', true);
});

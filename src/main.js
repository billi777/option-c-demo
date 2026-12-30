// Generic Digital Showhome viewer. Everything property-specific comes from the manifest
// (viewer.json) written by `dsg build`; pass another one with ?manifest=<url>.
// Modes: Drone (exterior / property inspection; internal name 'orbit') and Walk (first person).
import * as THREE from 'three';
import { LoadPlan } from './loadplan.js';
import { modelLoader, setCompression } from './modelloader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WalkControls } from './walk.js';
import { setupGamepad } from './gamepad.js';
import { renderStatus, showOverlay, showProgress, showDetailProgress } from './ui.js';
import { MaterialSystem } from './materials.js';
import { setupLighting, sheetShadow, tierOf, LEGACY_ID } from './lighting.js';
import { buildFurniture } from './furniture.js';
import { MODE_LABEL, renderDesignPanel, styleOf, styleChoices, styled } from './design.js';
import { setupPhotoView } from './photoview-ui.js';
import { RenderBatcher } from './batch.js';
import { encodeView, decodeView, decodeDesign } from './sharelink.js';
import { createWallPaint } from './wallpaint.js';
import { createKitchenPaint } from './kitchenpaint.js';
import { cupboardsSeen, kitchenPlan, OLD as OLD_FRONTS, placeFor } from './kitchen-math.js';
import { setupMeasure } from './measure.js';
import { buildFloorPlanPdf } from './floorplan.js';
import { setupStateToggle, setupNewWork } from './states.js';
import { setupSunPanel } from './sunpanel.js';
import { setupTour } from './tour.js';
import { setupLayout } from './layout.js';
import { setupElectrics } from './electrics.js';
import { setupSend } from './send.js';
import { setupDecide } from './decide.js';
import { setupNews } from './news.js';
import { setupRoomSun } from './roomsun.js';
import { setupSpaceCheck } from './spacecheck.js';
import { setupStages, LAST as LAST_STAGE } from './stages.js';
import { setupCosts } from './costs.js';
import { setupAbout } from './about.js';
import { setupComments } from './comments.js';
import { setupVR } from './vr.js';
import { buildExterior } from './environment.js';
import { captureFaces } from './lawn.js';
import { createUnderCabinet } from './undercabinet.js';
import { setupFrontGardenLabel } from './frontgarden.js';
import { buildOutbuildings } from './outbuildings.js';
import { buildPartitions } from './partitions.js';
import { loadLocalModels } from './localmodels.js';
import { loadRoomPhotos, setupRoomPhotos } from './roomphotos.js';
import { Minimap, levelAt, roomAt } from './minimap.js';
import { FpsCounter } from './fps.js';
import { buildLeds } from './leds.js';
import { setupToolbar } from './toolbar.js';
import { setupPanelDismiss } from './panels.js';
import { segment, setupMoreMenu } from './moremenu.js';
import { AutoPerf } from './autoperf.js';
import { setupShortcuts } from './shortcuts.js';
import { setupHelp } from './help.js';
import { setupA11y, setupMotion, calm } from './a11y.js';
import { bestViewSteps, finish, itemRing, FAN } from './bestview.js';
import { createNightScenery } from './night.js';
import { setupHotspots } from './hotspots.js';
import { setupEmptyRooms } from './emptyrooms.js';
import { setupSnapshot, renderStill } from './snapshot.js';
import { setupHandoff, setupKiosk } from './kiosk.js';
import { setupAr } from './ar.js';
import { setupBrochure } from './brochure.js';
import { setupNeighbours, neighbourTriangles } from './neighbours.js';
import { setupSunGarden } from './sungarden.js';
import { setupSolar } from './solar.js';
import { choiceLabel as solarLabel } from './solar-math.js';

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
// Hidden on the isolated floor itself: ceilings and the whole roof assembly (surface, edge/fascia, ridge, gables, gutters,
// downpipes). Roof parts are owned by the storey they cover (`cut_level`, from geometry, ADR 0033), not their plan level.
const CUT_HIDDEN_KINDS = new Set(['ceiling', 'roof', 'dormer_roof', 'gable', 'dormer_cheek', 'roof_edge', 'rainwater', 'ridge']);
// Used only when an older manifest has no "camera" block; the engine writes the real defaults.
const DEFAULT_CAMERA = {
  walk_fov_deg: 75, walk_fov_mobile_deg: 80, orbit_fov_deg: 50, eye_height_m: 1.5,
  walk_fov_min_deg: 55, walk_fov_max_deg: 90, walk_fov_step_deg: 2, fly_min_s: 1.5, fly_max_s: 2.5,
};
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

async function loadManifest() {
  const params = new URLSearchParams(location.search);
  const url = new URL(params.get('manifest') || 'model/viewer.json', location.href);
  // a local server's build may change at any moment; a published package is cached like its other files (and preloaded by index.html)
  const res = await fetch(url, document.querySelector('meta[name="dsg-public"]') ? {} : { cache: 'no-store' });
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

// opening stage of loading, as a share of the bar: the page and Three.js are here once this runs, then the manifest, the building, the opening view's textures
const STEP = { page: 0.15, manifest: 0.2, model: 0.6, built: 0.68 };
const paint = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 120); });      // let the bar be drawn before a long step (a hidden tab has no frames)

const mark = (name) => performance.mark(`dsg:${name}`);      // start-up timing, read by tools/load_time.mjs

async function main() {
  mark('script');
  showProgress(STEP.page);
  const { m, url } = await loadManifest();
  showProgress(STEP.manifest);
  setCompression(m.load);
  mark('manifest');
  renderStatus(m);
  const q = new URLSearchParams(location.search);
  if (q.get('ui') === '0') document.body.classList.add('capture');   // review captures: controls hidden

  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();

  // Camera settings: walk FOV (wider on touch), adjustable in walk mode within min..max; Drone FOV fixed.
  const camCfg = { ...DEFAULT_CAMERA, ...(m.camera || {}) };
  const defs0 = m.defaults ?? {};   // this property's owner-preferred presentation defaults (viewer-config.json); none = engine defaults
  const touch = q.get('touch') === '1' || matchMedia('(pointer: coarse)').matches;
  const defs = touch && defs0.touch ? { ...defs0, ...defs0.touch } : defs0;   // defaults.touch overrides quality/render_scale on phones and tablets
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, touch ? 1.5 : 2));   // the quality tier sets the real ratio (High: up to 1.5x on every device, ADR 0059)
  const fovParam = Number(q.get('fov'));
  const clampFov = (v) => THREE.MathUtils.clamp(v, camCfg.walk_fov_min_deg, camCfg.walk_fov_max_deg);
  const walkFovDefault = clampFov(fovParam >= 30 && fovParam <= 120 ? fovParam
    : (touch ? camCfg.walk_fov_mobile_deg : camCfg.walk_fov_deg));
  let walkFov = walkFovDefault;
  const camera = new THREE.PerspectiveCamera(camCfg.orbit_fov_deg, 1, 0.05, 1000);

  // ---- staged loading (ADR 0062): the building first, then what the opening view needs, then the floor being looked at, then the rest
  const wantBake = q.get('bake') === '1' || (defs.bake === true && q.get('bake') !== '0');      // defaults.bake: the property ships its baked light (ADR 0038)
  const bakeUrl = new URL('bake/index.json', url).href, bakeModule = wantBake ? import('./bake.js') : null;
  const bakeIndex = wantBake ? bakeModule.then((b) => b.readIndex(bakeUrl)) : null;
  bakeIndex?.catch(() => {});                                    // handled by loadBake
  const photosIndex = q.get('pv') === '0' ? null : loadRoomPhotos(m);
  const plan = new LoadPlan({ slots: 4, onChange: (p) => loadProgress(p) });
  const gltf = await (await modelLoader(renderer)).loadAsync(new URL(m.model.file, url).href, (e) => {
    const total = m.load?.bytes?.[m.model.file] ?? e.total;      // a gzipped file arrives unpacked: its real size comes from the package
    if (total) showProgress(STEP.manifest + (STEP.model - STEP.manifest) * Math.min(1, e.loaded / total));
  });
  showProgress(STEP.model);
  mark('model');
  await paint();
  const root = gltf.scene;
  scene.add(root);

  const idOf = elementIndex(m);
  const levelOrder = Object.fromEntries(m.levels.map((l) => [l.id, l.order]));
  plan.setOrder(levelOrder);
  const meshes = [];
  // ---- visual layer: semantic surface slot (GLB material "dsg:<category>") -> finish -> material.
  // A mesh's finish = its designed finish (per room floor, per exterior zone, per category), unless a live
  // option targets it (floor family, surface category, whole exterior). Geometry never changes.
  // quality tiers (ADR 0017): Performance (legacy id 'mobile') / High Quality ('desktop'); ?quality= takes either spelling
  const qualityParam = q.get('quality') ? LEGACY_ID[tierOf(q.get('quality'))] : null;
  const deviceQuality = 'desktop';        // High Quality on every device, phones and tablets included (ADR 0059); the frame-rate safety net can drop to Performance
  const wantReal = q.get('quality') === 'realistic' && !!defs.realistic && !touch;      // Realistic (ADR 0084) starts as High and is switched on once the house stands
  const startQuality = qualityParam ?? defs.quality ?? deviceQuality;
  const mats = new MaterialSystem(m.visual, { mobile: startQuality === 'mobile', base: new URL('.', url).href, smoothPaint: !!defs.look?.smooth_paint, plan, renderer });
  const strips = createUnderCabinet(m.visual.furniture); const wallPaint = createWallPaint({ manifest: m, requestRender: (ms) => light?.requestRender(ms) }); const kitchenPaint = createKitchenPaint({ manifest: m, requestRender: (ms) => light?.requestRender(ms) }); mats.patch = (x) => { strips?.attach(x); wallPaint?.attach(x); kitchenPaint?.attach(x); };      // light under cabinets; walls with a colour of their own (ADR 0123)
  const ghostMat = new THREE.MeshStandardMaterial({ color: 0xd04040, transparent: true, opacity: 0.3,
    side: THREE.DoubleSide, depthWrite: false });
  const floorMeshes = [];
  const choices = {};
  const options = m.visual?.options ?? [];
  // the property's own finish choices count from the start, so no texture is fetched for a finish that is replaced a moment later
  for (const o of options) if (defs.choices?.[o.id] && o.choices.includes(defs.choices[o.id]) && !o.target?.furniture && !o.target?.quality) choices[o.id] = defs.choices[o.id];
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
  let light = null;
  let bakeOrigin = () => {};                     // bake.js setSharedOrigin once the baked light is used
  // a flat roof lies on exactly the same plane as the tops of the walls under it: without an offset the two flicker through each other
  const isFlatRoof = (o) => {
    if (!['roof', 'dormer_roof'].includes(o.userData.dsg?.kind)) return false;
    o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
    return o.geometry.boundingBox.max.y - o.geometry.boundingBox.min.y < 1e-3;
  };
  // the material a surface has now, or would have with this baked light
  const finishMaterial = (o, baked = light?.real?.on ? null : o.userData.bake ?? null) => {
    const d = o.userData.dsg, finish = chosen(o.userData.surface, o.userData.baseFinish);
    // tiled floors: the engine's per-room joint origin centres the layout in the room (no slivers at walls)
    const lay = d?.kind === 'floor' ? m.visual?.floor_layout?.[o.userData.room] : null;
    const origin = lay?.tiles?.[finish]?.origin ?? null;
    return { finish, origin, material: mats.material(finish, m.visual?.underside?.[o.userData.surface] ? THREE.FrontSide : THREE.DoubleSide,
      { offset: d?.kind === 'floor' || isFlatRoof(o), origin, axis: lay?.axis ?? null, bake: baked }) };
  };
  const applyFinish = (o) => {
    const d = o.userData.dsg;
    const cat = o.userData.surface;
    const under = m.visual?.underside?.[cat];
    const { finish, origin, material } = finishMaterial(o);
    o.userData.finish = finish;
    o.material = material;
    o.customDepthMaterial = under ? sheetShadow() : undefined;
    if (under) { material.userData.sheet = true; material.shadowSide = THREE.DoubleSide; }      // one sheet, not a solid: it keeps the sun out from both sides (ADR 0105)
    if (o.userData.bake?.shared && !light?.real?.on) bakeOrigin(o.geometry, origin);
    // ceilings read white: the room probe sees mostly the warm floor, so a down-facing ceiling would pick up its colour. A property can
    // damp the probe on ceilings and add a neutral lift (look.ceiling_env / look.ceiling_lift, ADR 0040); absent = unchanged
    const liftCeiling = (cm) => {
      if (defs.look?.ceiling_lift == null || cm.userData.ceilingLift) return;
      cm.userData.ceilingLift = true;
      cm.envMapIntensity *= defs.look.ceiling_env ?? 1;
      cm.emissive = cm.color.clone().multiplyScalar(defs.look.ceiling_lift);
      cm.emissiveIntensity = 1;
    };
    if (cat === 'ceiling') liftCeiling(o.material);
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
      if (under === 'ceiling') liftCeiling(o.userData.back.material);
    }
  };
  const gltfMeshes = [];
  root.traverse((o) => { if (o.isMesh) gltfMeshes.push(o); });   // collect first: back faces are added below
  const dress = (o, id, info) => {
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
  };
  gltfMeshes.forEach((o) => { const id = idOf(o); dress(o, id, id ? m.elements[id] : null); meshes.push(o); });
  // which photographic maps the opening view needs, and which floors show the others
  const openWalk = q.get('mode') === 'walk', openRoom = openWalk ? (m.rooms.find((r) => r.id === q.get('room')) ?? null) : null;
  const OUTSIDE = new Set(['exterior_wall', 'roof_tile', 'roof_ridge', 'roof_trim', 'window_frame', 'external_door', 'rainwater', 'sill']);
  const noteUse = () => {
    mats.useOf.clear();
    for (const o of meshes) for (const [fid, cat] of [[o.userData.finish, o.userData.surface], [o.userData.back?.userData.finish, o.userData.back?.userData.surface]]) {
      for (const key of [fid, m.visual?.finishes?.[fid]?.external?.role]) {
        if (!key) continue;
        if (!mats.useOf.has(key)) mats.useOf.set(key, { first: false, levels: new Set() });
        const u = mats.useOf.get(key), lv = o.userData.dsg?.level;
        if (openRoom ? lv === openRoom.level : OUTSIDE.has(cat)) u.first = true;
        if (lv) u.levels.add(lv);
      }
    }
    for (const x of m.visual?.site?.surfaces ?? []) { const role = m.visual?.finishes?.[x.finish]?.external?.role; if (role) mats.useOf.set(role, { first: true, levels: new Set() }); }
    for (const o of options) if (o.target?.site) mats.useOf.set(choices[o.id] ?? o.choices[0], { first: !openRoom, levels: new Set() });
  };
  noteUse();
  plan.setFocus(openRoom?.level ?? null);
  showProgress(STEP.built);
  let opened = false, nowOpen = null;
  const openedOnce = new Promise((r) => { nowOpen = r; });
  const startMenu = await window.__dsgStart ?? null;                 // the page over the viewer (ADR 0087): there before anything here has loaded
  const loading = { done: false, plan, get progress() { return plan.progress; } };
  const loadProgress = (p) => {
    if (opened) { if (!loading.done) showDetailProgress(p.progress); } else {
      const first = p.left(0);
      loadProgress.most = Math.max(loadProgress.most ?? 1, first);
      showProgress(STEP.built + (1 - STEP.built) * (1 - first / loadProgress.most));
    }
  };
  loadProgress.most = Math.max(1, plan.left(0));
  plan.start();
                                                 // light: set below; finishes can be refreshed before the lighting exists
  let spaceCtl = null;                             // space check (ADR 0095)
  let stagesCtl = null;                            // build stages (ADR 0093)
  const refreshFinishes = () => { meshes.forEach((o) => { if (!o.userData.dsg?.ghost) applyFinish(o); }); noteUse(); stagesCtl?.paint(); light?.invalidate(); };

  // ---- baked lighting (ADR 0013, 0038, 0062): rooms arrive floor by floor; a room without its baked light is lit in real time
  let bake = null;
  if (wantBake) {
    if (defs.realistic && !touch) for (const o of meshes) o.userData.raw = o.geometry;           // the Realistic light is laid on the house's own faces (ADR 0084)
    const { loadBake, setSharedOrigin } = await bakeModule;
    bakeOrigin = setSharedOrigin;
    bake = await loadBake(bakeUrl, { plan, renderer, index: bakeIndex, small: Math.min(screen.width, screen.height) < 600,
      onArrive: async () => {
        await openedOnce;                                        // first the opening view, then the rooms' light
        await light.prepare(bake.samples(meshes, (o, b) => finishMaterial(o, b).material));                 // their shaders, in the background
        bake.apply(meshes, applyFinish); light.invalidate(); light.requestRender(400);
      } });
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
  light = setupLighting(renderer, scene, camera, box, { shadows: q.get('shadows') !== '0', look: defs.look ?? null, touch });
  await light.setQuality(startQuality);
  // render-resolution scale (ADR 0024): Native 100 % / Balanced 75 % / Performance 50 % of the 3D pixel ratio. Only the
  // render resolution changes (not FOV, geometry, collision, UI or the minimap). Default by device, manual override kept.
  const SCALES = { native: 1, balanced: 0.75, performance: 0.5 };
  const scaleKey = (v) => (SCALES[v] ? v : ({ 100: 'native', 75: 'balanced', 50: 'performance' })[v] ?? null);
  const stored = (() => { try { return localStorage.getItem('dsg.renderScale'); } catch { return null; } })();
  const deviceDefault = 'native';        // full resolution on every device (ADR 0059)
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
  // a site surface the Design panel can change (ADR 0070): the choice, or the option's first style
  const siteMaterial = (target) => {
    const opt = options.find((o) => o.target?.site === target);
    if (!opt) return null;
    const finish = choices[opt.id] ?? opt.choices[0];
    return { finish, material: mats.material(finish, THREE.FrontSide) };
  };
  // provisional exterior (lawn, fence, planting, patio): quality-dependent, rebuilt when the tier changes
  const outside = () => buildExterior({ scene, ground, box, manifest: m, tier: light.tier, siteMaterial, base: new URL('.', url).href, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), changed: () => { light.invalidate(); light.requestRender(400); light.real?.changed?.(); } });
  let exterior = outside();
  const frontLabel = setupFrontGardenLabel({ fg: m.site?.front_garden, camera, canvas: renderer.domElement, THREE, groundY: ground.position.y, isShown: () => exterior.root.visible });
  const rebuildExterior = () => {
    if (exterior.tier === light.tier) return;
    exterior.dispose();
    exterior = outside();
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
  const furn = await buildFurniture(furnSpec, mats, { local: localModels, mobile: startQuality === 'mobile', base: new URL('.', url).href, preload: furnitureMode, plan });
  scene.add(furn.root);
  await furn.setMode(furnitureMode); strips?.setShown(furn.groups.furnished.visible);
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

  // ---- optional glazed partitions (design.json "partitions"): ON/OFF in the toolbar, ?partition=0|1 overrides; none = nothing is built
  let partSync = () => {};
  const parts = m.visual?.partitions?.length ? buildPartitions(m.visual.partitions, scene, mats) : null;
  if (parts) {
    if (q.has('partition')) for (const i of parts.items) parts.setOn(i.pa.id, q.get('partition') !== '0');
    const btn = $('partition-toggle');
    btn.hidden = false;
    const label = parts.items[0].pa.label;
    const sync = () => { const on = parts.items.some((i) => parts.isOn(i.pa.id)); btn.classList.toggle('active', on); btn.textContent = label; btn.title = `${label} (proposed design option, not on the drawings): ${on ? 'ON (click to hide)' : 'OFF (click to show)'}`; btn.setAttribute('aria-pressed', String(on)); };
    sync();
    partSync = sync;
    btn.onclick = () => { for (const i of parts.items) parts.toggle(i.pa.id); sync(); light?.invalidate(); };
  }

  // ---- architectural LED lighting (data: manifest.lighting from the property's lighting.json); absent = nothing is built
  const indoorsAt = (p) => Object.values(m.minimap?.levels ?? {}).some((lv) => lv.rooms.some((r) => r.polys.some((poly) => {
        const lvl = m.levels.find((l) => r.id.startsWith(`${l.id}-`));
        if (!lvl || p.y < lvl.ffl_m || p.y > lvl.ffl_m + 2.45) return false;
        let hit = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, zi] = poly[i], [xj, zj] = poly[j];
          if ((zi > p.z) !== (zj > p.z) && p.x < ((xj - xi) * (p.z - zi)) / (zj - zi) + xi) hit = !hit;
        }
        return hit;
      })));
  let nightOn = false;
  let scenery = null;
  let onSceneChanged = () => {};
  let leds = null;
  let ledLevelOf = () => null;
  if (m.lighting && q.get('leds') !== '0') {
    leds = buildLeds(m.lighting, scene, {
      tier: light.tier, levelOf: (p) => ledLevelOf(p),
      indoors: (p) => indoorsAt(p), steady: q.get('rooms') !== '0' && !!(q.get('rooms') || defs.rooms),
      onNight: (on) => {
        nightOn = on;
        light.setNight(on);
        bake?.setNight?.(meshes, on);
        // the white-ceiling lift (ADR 0040) is a daytime aid: at night it would show as white patches through any gap
        for (const o of meshes) for (const cm of [o.material, o.userData.back?.material]) if (cm?.userData?.ceilingLift) cm.emissiveIntensity = on ? 0.25 : 1;
      },
      onDaylight: (f) => { light.setGolden(!!m.lighting.scenes[leds?.sceneName]?.golden); light.setDaylight(f); },
      onBloom: (v) => light.setBloom(v),
    });
    const sceneName = m.lighting.scenes[q.get('lighting')] ? q.get('lighting') : (m.lighting.scenes[defs.lighting_scene] ? defs.lighting_scene : m.lighting.default_scene);
    const syncBake = (n) => { if (bake?.hasScenes?.()) { bake.setScene(meshes, n); leds.setBaked(true); } };
    // lit fittings (ceiling lights, lamp shades) follow the lighting scene when the property asks for it (look.lamp_glow)
    // The preset's own glow (what the shades did before the sliders existed), the full glow, and the Room lights slider on top (ADR 0045).
    const glowFull = defs.look?.lamp_glow ?? 0.9;
    const glowBase = (n) => {
      const sc = m.lighting.scenes[n];
      if (sc?.night) return glowFull;
      if (defs.look?.lamp_glow == null) return 0;
      return Math.max(0, ...Object.values(sc?.levels ?? {})) > 0.05 ? defs.look.lamp_glow : 0;
    };
    // shades that glow in the preset follow the slider from its start; shades that do not start to glow only above the start value
    const applyGlow = (v) => {
      const g0 = glowBase(leds.sceneName), v0 = leds.starts.room;
      const g = g0 > 0 ? g0 * Math.min(1, v / Math.max(v0, 0.001)) : glowFull * Math.max(0, (v - v0) / Math.max(1 - v0, 0.001));
      mats.setGlow('lamp_shade_warm', '#ffd9a0', g);
    };
    // the strips under the kitchen wall cabinets dim with the LEDs, and light the worktop and the wall as much as they glow (ADR 0083)
    const applyStrips = () => { if (strips) mats.setGlow('led_strip_warm', '#ffd9a0', 0.05 + 2.45 * strips.setLevel(leds.master.led)); };
    const lampGlow = () => { applyGlow(leds.master.room); applyStrips(); };
    scenery = createNightScenery(scene, meshes, m.lighting.elements, m.walk_start);
    const pickScene = (n) => { leds.setScene(n, { roomStart: glowBase(n) > 0 ? 1 : null }); lampGlow(); syncBake(n); };
    pickScene(sceneName);
    const body = $('lighting-body');
    body.hidden = false;
    // the lighting card floats over the model (not inside the Design panel) so the effect of a slider stays in view, also on a phone
    const card = $('lt-card'), lightsBtn = $('lights-btn');
    lightsBtn.hidden = false;
    lightsBtn.onclick = () => { card.hidden = !card.hidden; lightsBtn.classList.toggle('active', !card.hidden); };
    $('lt-close').onclick = () => { card.hidden = true; lightsBtn.classList.remove('active'); };
    if (q.get('panel') === 'lights') lightsBtn.onclick();
    body.innerHTML = '<h3>Lighting</h3><div class="design-row"><span>Scene</span><select id="lighting-scene" aria-label="Lighting scene"></select></div>'
      + '<div class="lt-row"><button id="lights-toggle" aria-pressed="true" title="All lights on / off (remembers the brightness you had)">Lights: on</button></div>'
      + '<div class="lt-row"><label for="lt-led"><span>LED lights</span><output id="lt-led-v"></output></label><input id="lt-led" type="range" min="0" max="100" step="1" aria-label="LED lights brightness"></div>'
      + '<div class="lt-row"><label for="lt-room"><span>Room lights</span><output id="lt-room-v"></output></label><input id="lt-room" type="range" min="0" max="100" step="1" aria-label="Room lights brightness"></div>';
    const sel = body.querySelector('select');
    for (const [id, sc] of Object.entries(m.lighting.scenes)) sel.add(new Option(sc.label, id));
    sel.value = sceneName;
    // ---- brightness sliders: LED lights (strips, coves, washes, exterior) and Room lights (ceiling lights, pendants, lamps and their shades)
    const sLed = $('lt-led'), sRoom = $('lt-room'), toggle = $('lights-toggle');
    let lastOn = null;                                            // the slider values before "Lights: off"
    // the baked light is mostly daylight in the day presets, so only the share that is LED light follows the LED slider
    const syncGain = () => {
      const st = leds.starts, k = st.led > 0.001 ? leds.master.led / st.led : leds.master.led;
      const share = 1 - (m.lighting.scenes[leds.sceneName]?.daylight ?? 1);
      bake?.setGain?.(meshes, 1 + (k - 1) * share);
    };
    const showSliders = () => {
      const mm = leds.master;
      sLed.value = Math.round(mm.led * 100); sRoom.value = Math.round(mm.room * 100);
      $('lt-led-v').textContent = `${sLed.value}%`; $('lt-room-v').textContent = `${sRoom.value}%`;
      const on = mm.led > 0.0005 || mm.room > 0.0005;
      toggle.textContent = on ? 'Lights: on' : 'Lights: off'; toggle.setAttribute('aria-pressed', String(on)); toggle.classList.toggle('active', on);
    };
    const setLights = (v) => {                                    // v = { led?, room? } as 0..1; any change is a manual override of the preset
      leds.setMaster(v);
      applyGlow(leds.master.room); applyStrips();
      syncGain();
      showSliders();
      light.redrawOnly();                                         // intensities only: no shadow or probe refresh while dragging
    };
    sLed.addEventListener('input', () => setLights({ led: sLed.value / 100 }));
    sRoom.addEventListener('input', () => setLights({ room: sRoom.value / 100 }));
    for (const s of [sLed, sRoom]) s.addEventListener('change', () => light.invalidate());   // released: the High room probe catches up once
    toggle.onclick = () => {
      const mm = leds.master;
      if (mm.led > 0.0005 || mm.room > 0.0005) { lastOn = mm; setLights({ led: 0, room: 0 }); }
      else { const st = leds.starts; setLights(lastOn ?? { led: st.led || 1, room: st.room || 1 }); }
      light.invalidate();
    };
    showSliders();
    onSceneChanged = ((prev) => () => { prev(); showSliders(); syncGain(); })(onSceneChanged);
    sel.onchange = (ev) => {
      pickScene(sel.value); light.invalidate();
      lastOn = null;
      onSceneChanged();
      // picking Night in the menu frames the front of the house; Reset Design and saved photo views keep their camera
      if (ev && nightOn && mode === 'orbit' && cut === null && !dollhouse && !fly) { release(); resetDrone(); }
    };
  }

  // ---- ordinary internal door LEAVES (ADR 0030): a per-property presentation setting (viewer-config defaults.internal_doors).
  // Frames, trim and the wall openings stay; external doors never; the plan's door schedule is untouched. Hidden leaves neither
  // draw nor collide (visibility drives both). ?internal_doors=0|1 overrides; the toolbar button restores them.
  const leafIds = new Set((defs.internal_door_leaves ?? []).map((id) => `${id}.leaf`));
  const leafMeshes = meshes.filter((o) => leafIds.has(o.userData.dsg?.id));
  const doorsDefaultHidden = defs.internal_doors === 'hidden';
  let leavesHidden = q.has('internal_doors') ? q.get('internal_doors') === '0' : doorsDefaultHidden;
  let leafSync = () => {};
  const setInternalDoorsHidden = (hide) => { leavesHidden = !!hide; for (const o of leafMeshes) { o.userData.leafHidden = leavesHidden; o.visible = !leavesHidden && o.visible; } applyVisibility(); leafSync(); };
  if (leafIds.size) {
    const btn = $('doors-toggle');
    btn.hidden = false;
    leafSync = () => { btn.classList.toggle('active', !leavesHidden); btn.textContent = 'Internal doors'; btn.title = `Internal door leaves: ${leavesHidden ? 'hidden (click to show)' : 'shown (click to hide)'}`; btn.setAttribute('aria-pressed', String(!leavesHidden)); };
    btn.onclick = () => { setInternalDoorsHidden(!leavesHidden); light?.invalidate(); };
  }

  // ---- floor (level) visibility: "All" or a cutaway at one level
  let cut = null;
  let emptyCtl = null;                             // Empty rooms (ADR 0072): its floor labels follow the cut like the furniture
  const cutShows = (d) => { if (cut === null) return true; const ord = levelOrder[d.cut_level ?? d.level] ?? 0; return (ord < cut && !dollView) || (ord === cut && !CUT_HIDDEN_KINDS.has(d.kind)); };
  const applyVisibility = () => {
    for (const o of meshes) {
      const d = o.userData.dsg;
      if (!d || cut === null) { o.visible = !o.userData.leafHidden && !stagesCtl?.hides(o); continue; }
      // dollhouse: an external door leaf stands open and full height above the cut walls, so it is hidden there (the frame is cut with the wall)
      const dollOpenLeaf = dollView && d.kind === 'door_leaf' && !(doorsDefaultHidden && leafIds.has(d.id));      // a house that opens with its doors shown: no inner leaf stands up there either
      o.visible = !o.userData.leafHidden && !dollOpenLeaf && cutShows(d) && !stagesCtl?.hides(o);
    }
    // furniture and every decorative / imported asset follow their level id (never their height): an isolated
    // floor shows its own furniture only, so nothing from a hidden floor floats above it (ADR 0016)
    furn.setLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id));
    emptyCtl?.showLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id));
    parts?.showLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id));
    light?.invalidate();
    leds?.showLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id), cut === null ? null : m.levels.find((l) => l.order === cut)?.id);
    stagesCtl?.after();
  };
  const levelsEl = $('levels');
  const levelButtons = [];
  const addLevelButton = (label, value, title, aria) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title; b.dataset.name = aria;
    b.setAttribute('aria-label', aria);
    b.onclick = () => { setCut(value, { dollhouse: true }); };
    levelsEl.appendChild(b);
    levelButtons.push([b, value]);
  };
  // ---- dollhouse (ADR 0037): picking a floor in Drone cuts that floor's walls at DOLL_CUT_M above its floor level with
  // charcoal caps, hides the floors above and the roof (already done by the cutaway), swaps the sky for a plain light-grey
  // backdrop and eases the camera to a high three-quarter view with a limited tilt. "All" / Reset restore everything.
  // Fly-ins, Walk and saved views call setCut without the option and keep the full-height walls.
  const DOLL = { cutM: 1.15, elevDeg: 42, minElevDeg: 35, maxElevDeg: 60, ease: 1.1 };
  const DOLL_CLIP_KINDS = new Set(['wall', 'window_frame', 'glazing', 'trim', 'door_leaf', 'sill', 'void_lining', 'stair', 'stair_structure', 'balustrade',
    'roof', 'roof_edge', 'rainwater', 'ridge', 'dormer_roof', 'gable', 'dormer_cheek']);   // roofs of lower floors rising past the cut are cut too
  const dollCapMat = new THREE.MeshBasicMaterial({ color: 0x2b2d31, side: THREE.DoubleSide });
  const dollBg = new THREE.Color(defs.look?.backdrop_color ?? '#dedfe0').multiplyScalar(defs.look?.backdrop ?? 1);   // multiplier compensates a low exposure
  let dollView = false;       // the floor view in force: lower storeys are hidden so the picked floor reads on its own
  let dollhouse = false;
  let dollSaved = null;       // what to restore on exit
  let camTween = null;
  const tweenCamera = (toPos, toTarget, seconds, onDone) => {
    camTween = { t: 0, dur: calm() ? 1e-3 : seconds, p0: camera.position.clone(), t0: orbit.target.clone(), p1: toPos, t1: toTarget, onDone };
  };
  const updateTween = (dt) => {
    if (!camTween) return false;
    camTween.t = Math.min(camTween.dur, camTween.t + dt);
    const k = easeInOut(camTween.t / camTween.dur);
    camera.position.lerpVectors(camTween.p0, camTween.p1, k);
    orbit.target.lerpVectors(camTween.t0, camTween.t1, k);
    orbit.update();
    if (camTween.t >= camTween.dur) { const d = camTween.onDone; camTween = null; d?.(); }
    return true;
  };
  const siteMeshes = scene.children.filter((o) => o.userData.site);
  const dollFraming = (ord) => {
    const lv = m.levels.find((l) => l.order === ord);
    const box = new THREE.Box3();
    for (const o of meshes) { const d = o.userData.dsg; if (d && d.level === lv.id && (d.kind === 'wall' || d.kind === 'floor')) box.expandByObject(o); }
    if (box.isEmpty()) box.copy(new THREE.Box3().setFromObject(root));
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const target = new THREE.Vector3(c.x, lv.ffl_m + 0.3, c.z);
    const vf = THREE.MathUtils.degToRad(camCfg.orbit_fov_deg);
    const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    let dist = Math.max(6, (r / Math.tan(Math.min(vf, hf) / 2)) * 0.82);   // starting guess (bounding sphere)
    const el = THREE.MathUtils.degToRad(DOLL.elevDeg);
    const dir = new THREE.Vector3(0.3, 0, 1).normalize();                // from the street side, slightly right
    const at = (d) => target.clone().add(new THREE.Vector3(dir.x * Math.cos(el), Math.sin(el), dir.z * Math.cos(el)).multiplyScalar(d));
    // tight fit: the closest distance at which the cut floor's footprint (down to its floor, up to the cut height) still sits inside
    // FILL of the screen, so the picked floor fills most of the view (ADR 0040)
    const FILL = 0.93;
    const top = lv.ffl_m + DOLL.cutM;
    // the real wall/floor vertices (not the bounding box, which wastes the empty corners of an L-shaped plan), clamped to the cut height
    const pts = [];
    const v3 = new THREE.Vector3();
    for (const o of meshes) {
      const d = o.userData.dsg;
      if (!(d && d.level === lv.id && (d.kind === 'wall' || d.kind === 'floor')) || !o.geometry?.attributes?.position) continue;
      o.updateWorldMatrix(true, false);
      const pa = o.geometry.attributes.position;
      const stride = Math.max(1, Math.floor(pa.count / 400));
      for (let i = 0; i < pa.count; i += stride) { v3.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); pts.push(new THREE.Vector3(v3.x, Math.min(v3.y, top), v3.z)); }
    }
    if (!pts.length) pts.push(c.clone());
    const cam = new THREE.PerspectiveCamera(camCfg.orbit_fov_deg, camera.aspect, 0.1, 500);
    const proj = (d) => { cam.position.copy(at(d)); cam.lookAt(target); cam.updateMatrixWorld(true); cam.updateProjectionMatrix(); return pts.map((p) => p.clone().project(cam)); };
    const fits = (d) => proj(d).every((q) => Math.abs(q.x) <= FILL && Math.abs(q.y) <= FILL && q.z < 1);
    for (let pass = 0; pass < 3; pass++) {
      let lo = 2, hi = Math.max(dist * 2, 40);
      if (!fits(hi)) break;
      for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      dist = hi;
      // re-centre the footprint on the screen: shift the target sideways/up by the offset of the projected bounds' centre
      const q = proj(dist);
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of q) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const th = Math.tan(vf / 2) * dist;
      target.addScaledVector(right, ((x0 + x1) / 2) * th * camera.aspect).addScaledVector(up, ((y0 + y1) / 2) * th);
    }
    return { target, pos: at(dist) };
  };
  // furniture, curtains, stair rails and lamps are not part of the batcher's cut: one global clip plane trims everything else at the same
  // height, and furniture is drawn double-sided so a trimmed wardrobe reads as an open box (ADR 0038)
  const dollPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  const furnSides = (open) => furn.root.traverse((o) => {
    if (!o.isMesh || !o.userData.furniture || Array.isArray(o.material)) return;
    const side = open ? THREE.DoubleSide : THREE.FrontSide;
    if (o.material.side !== side) { o.material.side = side; o.material.needsUpdate = true; }
  });
  // a preset chosen while the dollhouse is up: keep its backdrop, and remember the new sky for when it closes
  onSceneChanged = ((prev) => () => { prev(); if (dollhouse && dollSaved) { dollSaved.bg = light.skyTexture; scene.background = dollBg; } })(onSceneChanged);
  let floorOpened = () => {};        // set once the Realistic setting exists: it steps aside while a floor is open
  const setDollhouse = (on, ord) => {
    if (on) {
      const first = !dollhouse; dollhouse = true; if (first) floorOpened();       // before the walls are cut
      const lv = m.levels.find((l) => l.order === ord);
      dollPlane.constant = lv.ffl_m + DOLL.cutM + 0.004;
      renderer.clippingPlanes = [dollPlane];
      furnSides(true);
      batcher.setClip({ y: lv.ffl_m + DOLL.cutM, kinds: DOLL_CLIP_KINDS, capKinds: new Set(['wall', 'stair', 'stair_structure']), capMaterial: dollCapMat });
      if (first) {
        dollSaved = { pos: camera.position.clone(), target: orbit.target.clone(), bg: scene.background, fog: scene.fog,
          minPolar: orbit.minPolarAngle, maxPolar: orbit.maxPolarAngle, minDist: orbit.minDistance,
          vis: [ground, ...siteMeshes, exterior?.root].filter(Boolean).map((o) => [o, o.visible]) };
        scene.background = dollBg; scene.fog = null;
        dollSaved.vis.forEach(([o]) => { o.visible = false; });
        orbit.minPolarAngle = THREE.MathUtils.degToRad(90 - DOLL.maxElevDeg);
        orbit.maxPolarAngle = THREE.MathUtils.degToRad(90 - DOLL.minElevDeg);
        orbit.minDistance = 3;
      }
      const f = dollFraming(ord);
      tweenCamera(f.pos, f.target, DOLL.ease);
    } else if (dollhouse) {
      dollhouse = false;
      batcher.setClip(null);
      renderer.clippingPlanes = [];
      furnSides(false);
      const s = dollSaved; dollSaved = null;
      scene.background = s.bg; scene.fog = s.fog;
      s.vis.forEach(([o, v]) => { o.visible = v; });
      orbit.minPolarAngle = s.minPolar; orbit.maxPolarAngle = s.maxPolar; orbit.minDistance = s.minDist;
      if (mode === 'orbit' && !fly) tweenCamera(s.pos, s.target, DOLL.ease);
      floorOpened();                                             // the walls are whole again
    }
    light?.invalidate();
  };
  const setCut = (value, { dollhouse: doll = false } = {}) => {
    cut = value;
    plan.setFocus(m.levels.find((l) => l.order === value)?.id ?? null);      // still loading: this floor's light, textures and furniture come next
    levelButtons.forEach(([b, v]) => b.classList.toggle('active', v === value));
    dollView = doll && value !== null && mode === 'orbit';
    applyVisibility();
    setDollhouse(dollView, value); spaceCtl?.floorChanged(dollView ? m.levels.find((l) => l.order === value).id : null);
  };
  addLevelButton('All', null, 'Show every floor and the roof (key 0)', 'Whole house');
  const floorsUp = [...m.levels].sort((a, b) => a.order - b.order);      // the keys 1, 2, 3 go up the house (ADR 0063)
  for (const l of m.levels) addLevelButton(l.id, l.order, `Inspect ${l.name} (cut away above, key ${floorsUp.indexOf(l) + 1})`, l.name);
  setCut(null);
  if (leafIds.size) setInternalDoorsHidden(leavesHidden);

  // ---- controls
  const orbit = new OrbitControls(camera, canvas);   // Drone mode
  orbit.enableDamping = !calm();      // reduced motion: the view stops when the hand does
  orbit.maxPolarAngle = Math.PI * 0.495;
  const diag = size.length();
  orbit.maxDistance = diag * 4;
  orbit.minDistance = 0.5;
  // Night (ADR 0043): the front of the house (plan front = +z), a little to the right and above, filling two thirds of the screen
  const nightFraming = () => {
    const pts = [], v = new THREE.Vector3(), box = new THREE.Box3();
    for (const o of meshes) {
      if (!['wall', 'gable', 'roof', 'dormer_roof'].includes(o.userData.dsg?.kind) || o.userData.dsg.ghost || !o.geometry?.attributes?.position) continue;
      o.updateWorldMatrix(true, false);
      const pa = o.geometry.attributes.position, stride = Math.max(1, Math.floor(pa.count / 200));
      for (let i = 0; i < pa.count; i += stride) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); pts.push(v.clone()); box.expandByPoint(v); }
    }
    if (!pts.length) return null;
    const target = box.getCenter(new THREE.Vector3());
    const el = THREE.MathUtils.degToRad(7), az = THREE.MathUtils.degToRad(8);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const cam = new THREE.PerspectiveCamera(camCfg.orbit_fov_deg, camera.aspect, 0.1, 500), q = new THREE.Vector3();
    const bounds = (d) => {
      cam.position.copy(target).addScaledVector(dir, d); cam.lookAt(target); cam.updateMatrixWorld(true);
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of pts) { q.copy(p).project(cam); if (q.z >= 1) return null; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      return { x0, x1, y0, y1 };
    };
    let dist = 200;
    for (let pass = 0; pass < 3; pass++) {
      // closest distance at which the house spans two thirds of the screen (NDC is 2 wide), then centre it
      let lo = 2, hi = 200;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2, b = bounds(mid); if (b && b.x1 - b.x0 <= 1.34 && b.y1 - b.y0 <= 1.34) hi = mid; else lo = mid; }
      dist = hi;
      const b = bounds(dist), th = Math.tan(THREE.MathUtils.degToRad(camCfg.orbit_fov_deg) / 2) * dist;
      target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), ((b.x0 + b.x1) / 2) * th * camera.aspect)
        .addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), ((b.y0 + b.y1) / 2) * th);
    }
    return { target, pos: target.clone().addScaledVector(dir, dist) };
  };
  const resetDrone = () => {
    camTween = null;
    const night = nightOn ? nightFraming() : null;
    orbit.target.copy(night?.target ?? centre);
    if (night) camera.position.copy(night.pos);
    else camera.position.set(centre.x + diag * 0.55, centre.y + diag * 0.45, centre.z + diag * 0.75);
    camera.up.set(0, 1, 0);
    orbit.update();
  };

  const visibleOf = (kinds) => () => meshes.filter((o) => o.visible && o.userData.dsg && kinds.has(o.userData.dsg.kind)
    && !o.userData.dsg.ghost).concat(obs ? obs.walkMeshes(kinds) : [], parts ? parts.walkMeshes(kinds) : []);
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
  // Tour stops (ADR 0059, 0060): the best standing point and direction in the room. The plan search (bestview.js) stands back and looks across the
  // room towards its windows and furniture; each candidate is then checked against the model (floor, headroom, roof slopes, partitions, open doors).
  // A stop never faces a wall: straight ahead it always sees at least as far as the engine's own spawn direction did.
  const TOUR_SOLIDS = new Set(['wall', 'glazing', 'roof', 'gable', 'dormer_cheek', 'dormer_roof', 'void_lining', 'door_leaf', 'stair']);      // what a sight line can end on (loft rooms end on the roof)
  const tourPoses = new Map();
  const wallRay = new THREE.Raycaster();
  wallRay.layers.enableAll();
  const tourPose = (r) => tourPoses.get(r.id) ?? finish(tourPoseSteps(r));
  // The search in small steps. Between steps (``yield``) everything it borrowed is back as it was, so frames may be drawn in between.
  function* tourPoseSteps(r) {
    const borrow = (fn) => { const feet = walk.feet.clone(); try { return fn(); } finally { walk.feet.copy(feet); } };
    const base = borrow(() => roomPose(r));
    let out = { p: base.p, yaw: base.yaw };
    const polys = m.minimap?.levels?.[r.level]?.rooms.find((x) => x.id === r.id)?.polys;
    if (polys?.length) {
      const things = (furnSpec?.items ?? []).filter((i) => i.room === r.id && furnSpec.assets?.[i.asset]?.dims && furnSpec.assets[i.asset].mount !== 'ceiling')
        .filter((i) => i.position[1] - base.p.y < 0.6).map((i) => { const a = furnSpec.assets[i.asset]; return { ring: itemRing(i, a.dims), height: i.position[1] - base.p.y + a.dims[2] / 1000 }; });
      const floorY = base.p.y, glass = new THREE.Box3(), windows = [], near = new THREE.Box3();
      for (const p of polys.flat()) near.expandByPoint(new THREE.Vector3(p[0], floorY + 1, p[1]));
      near.expandByVector(new THREE.Vector3(0.6, 1.4, 0.6));
      for (const o of meshes) {
        if (o.userData.dsg?.kind !== 'glazing' || !glass.setFromObject(o).intersectsBox(near)) continue;
        const c = glass.getCenter(new THREE.Vector3()); windows.push([c.x, c.z]);
      }
      const solids = [...meshes.filter((o) => TOUR_SOLIDS.has(o.userData.dsg?.kind) && !o.userData.leafHidden && !(o.userData.dsg.kind === 'glazing') && glass.setFromObject(o).intersectsBox(near)),
        ...(parts?.items ?? []).filter((i) => parts.isOn(i.pa.id)).flatMap((i) => i.group.children.filter((c) => !c.userData.dsg.kind.includes('glazing')))];
      const reach = near.clone().expandByVector(new THREE.Vector3(5, 0, 5));      // through a doorway the view ends on the next room's wall
      const solidsAhead = meshes.filter((o) => TOUR_SOLIDS.has(o.userData.dsg?.kind) && !['stair', 'door_leaf'].includes(o.userData.dsg.kind) && glass.setFromObject(o).intersectsBox(reach));      // a window pane close in front is no view either
      const mats2 = [...new Set([...solids, ...solidsAhead].flatMap((o) => (Array.isArray(o.material) ? o.material : [o.material])))];
      const sides = mats2.map((x) => x.side);
      const inside = (fn) => borrow(() => { mats2.forEach((x) => { x.side = THREE.DoubleSide; }); try { return fn(); } finally { mats2.forEach((x, i) => { x.side = sides[i]; }); } });      // sight lines meet roofs and walls from the inside too
      const eye = new THREE.Vector3(), dir = new THREE.Vector3(), at = new THREE.Vector3();
      const sight = (x, z, a, list = solids) => {
        eye.set(x, floorY + camCfg.eye_height_m, z); dir.set(-Math.sin(a), 0, -Math.cos(a));
        wallRay.set(eye, dir); wallRay.far = 6;
        return wallRay.intersectObjects(list, false)[0]?.distance ?? 6;
      };
      const ahead = (x, z, yaw) => [-0.52, -0.26, 0, 0.26, 0.52].reduce((sum, o) => sum + Math.min(5, sight(x, z, yaw + o, solidsAhead)), 0) / 5;      // the 60 degrees straight ahead
      yield;
      const least = inside(() => Math.max(1.55, ahead(base.p.x, base.p.z, base.yaw), ahead(r.spawn[0], r.spawn[2], base.yaw)));
      let best = null;
      const judge = (v) => {
        at.set(v.x, floorY, v.z);
        walk.feet.copy(at);
        if (groundKindAt(at) !== 'slab' || walk.headBlocked()) return;
        let sum = 0, close = 0;
        for (let k = 0; k < 9; k++) { const d = sight(v.x, v.z, v.yaw - FAN + (2 * FAN * k) / 8); sum += d / 9; if (d < 1.1) close++; }
        const short = Math.max(0, least - ahead(v.x, v.z, v.yaw));
        // what the plan does not show: roof slopes, partitions and open doors take sight away; an open doorway adds a little
        const score = v.score + (sum < v.clear ? sum - v.clear : 0.4 * Math.min(2, sum - v.clear)) - 3 * (close / 9) - 5 * short;
        if (!best || score > best.score + 1e-9) best = { score, short, p: at.clone(), yaw: v.yaw };
      };
      for (const v of yield* bestViewSteps(polys, { things, windows, eye: camCfg.eye_height_m, count: 24 })) {
        if (best && v.score + 0.8 < best.score) break;               // sorted: nothing below can still win
        yield;
        inside(() => judge(v));
      }
      if (!best || best.short > 0.02) {                               // a tiny or awkward room (WC, landing): simply the longest view ahead from a few standing points
        const cen = near.getCenter(new THREE.Vector3()), mid = borrow(() => clearSpot(new THREE.Vector3(cen.x, floorY, cen.z)).clone());
        for (const p of [base.p, mid, ...(best ? [best.p] : [])]) for (let k = 0; k < 32; k++) {
          if (k % 4 === 0) yield;
          const yaw = (2 * Math.PI * k) / 32, short = Math.max(0, least - inside(() => ahead(p.x, p.z, yaw)));
          if (!best || short < best.short - 0.02) best = { score: 0, short, p: p.clone(), yaw };
        }
      }
      if (best) out = { p: best.p, yaw: best.yaw };
    }
    tourPoses.set(r.id, out);
    return out;
  }
  const goToRoom = (id) => {
    const r = spawnRooms.find((x) => x.id === id);
    if (!r) return;
    const { p, yaw } = roomPose(r);
    plan.setFocus(r.level);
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
    camTween = null;                    // the fly-in owns the camera from here
    const { p, yaw } = roomPose(r);
    const eye = p.clone().add(new THREE.Vector3(0, camCfg.eye_height_m, 0));
    const vis = new THREE.Box3();
    meshes.forEach((o) => { if (o.visible) vis.expandByObject(o); });
    const hoverY = Math.max(vis.max.y + 1.5, eye.y + 3);
    const p0 = camera.position.clone();
    const c1 = new THREE.Vector3(p0.x, Math.max(p0.y, hoverY), p0.z);
    const c2 = new THREE.Vector3(eye.x, hoverY, eye.z);
    const dist = p0.distanceTo(c1) + c1.distanceTo(c2) + c2.distanceTo(eye);
    const duration = calm() ? 1e-3 : THREE.MathUtils.clamp(camCfg.fly_min_s + dist / 40, camCfg.fly_min_s, camCfg.fly_max_s);      // reduced motion: straight there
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
  let helpTimer = 0;
  const setMode = (next, { skipStart = false } = {}) => {
    mode = next; if (next === 'walk') { stagesCtl?.close(); spaceCtl?.toggle(false); }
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
      help.textContent = document.body.classList.contains('touring') || toolActive ? '' : touch      // no key / thumb hints while the tour plays
        ? 'Left thumb: move · Right thumb: look · two fingers: pinch to change view angle'
        : 'Click to look (Esc releases) · W A S D / arrows to move · Shift to run · wheel: view angle · pick a room';
      clearTimeout(helpTimer); helpTimer = setTimeout(() => { if (mode === 'walk') help.textContent = ''; }, 5000);      // shown once, 5 seconds, when Walk starts
    } else {
      if (document.pointerLockElement) document.exitPointerLock();
      resetDrone();
      clearTimeout(helpTimer);
      help.textContent = touch ? 'Drone: drag to fly round · pinch to zoom · tap a floor, then a room to fly in'
        : 'Drone: drag to fly round · scroll to zoom · click a floor, then a room to fly in';
    }
  };
  $('mode-orbit').onclick = () => setMode('orbit');
  $('mode-walk').onclick = () => setMode('walk');
  $('reset').onclick = () => {
    newWorkOff();
    if (mode === 'walk') { setWalkFov(walkFovDefault, false); goToStart(); } else { setCut(null); resetDrone(); }
  };
  roomSel.onchange = () => {
    if (!roomSel.value) return;
    if (mode === 'walk') goToRoom(roomSel.value); else flyToRoom(roomSel.value);
  };

  // ---- Drone picking: click a floor to inspect it; click a room on the inspected floor to fly in.
  const pick = new THREE.Raycaster();
  pick.layers.enableAll();
  let vrCtl = null;
  let commentsCtl = null;
  let hotspotsCtl = null;                          // info points (ADR 0071)
  let neighboursCtl = null, sunGarden = null;                        // grey neighbours from OpenStreetMap (ADR 0076)
  let elCtl = null;                                // socket and lighting planner (ADR 0088)
  let newWorkOff = () => {};                       // the yellow over the new parts (states.js): every Reset turns it off
  let layoutCtl = null, choicesCtl = null;         // furniture layout options (ADR 0052) and the pieces a visitor may choose (ADR 0122)
  let toolActive = false;                          // the tape measure owns taps on the model (no floor pick / fly-in)
  // One tool at a time (ADR 0108): starting one ends the others, and the pointer stays with the tools until the last one is put down.
  const inUse = new Set(), putDown = { measure: () => measureCtl?.setActive(false), layout: () => layoutCtl?.leaveEdit(), electrics: () => elCtl?.stop(), comments: () => commentsCtl?.stop() }; let measureCtl = null;
  const toolFor = (name) => (v) => { if (v) { inUse.add(name); for (const o of [...inUse]) if (o !== name) putDown[o](); help.textContent = ''; if (document.pointerLockElement) document.exitPointerLock(); } else inUse.delete(name); toolActive = inUse.size > 0; };
  const toolBar = (() => { const bar = $('tool-bar'), text = $('tool-bar-text'), done = $('tool-bar-done'), also = $('tool-bar-also'); let owner = null;      // what to do now, over the view, while a tool is used on foot
    return (name, o) => { if (!o) { if (owner === name) { owner = null; bar.hidden = true; } return; } owner = name; bar.hidden = false; if (text.textContent !== o.text) text.textContent = o.text; done.onclick = o.done; also.hidden = !o.also; if (o.also) { also.textContent = o.also[0]; also.onclick = o.also[1]; } }; })();
  walk.mouseFree = () => toolActive || !!elCtl?.open;      // while a tool is in use a click belongs to it (ADR 0104)
  const droneClick = (obj) => {
    const d = obj?.userData.dsg;
    if (mode !== 'orbit' || fly || !d || levelOrder[d.level] === undefined) return 'none';
    const ord = levelOrder[d.level];
    if (cut !== ord) { setCut(ord, { dollhouse: true }); return 'floor'; }
    const room = d.kind === 'floor' ? d.id.replace(/\.floor$/, '') : null;
    if (room && spawnRooms.some((r) => r.id === room)) { flyToRoom(room); return 'room'; }
    return 'none';
  };
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; camTween = null; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || mode !== 'orbit' || toolActive || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const rect = canvas.getBoundingClientRect();
    pick.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hit = pick.intersectObjects(meshes.filter((o) => o.visible && o.userData.dsg?.kind !== 'glazing'), false)[0];
    droneClick(hit?.object);
  });

  // ---- solar panels preview (ADR 0078): a Design choice; the engine's layout drawn on the roof, hidden whenever the roof is (floor cut)
  const solarCtl = setupSolar({ scene, manifest: m, isHouseShown: () => cut === null, requestRender: () => { light.invalidate(); light.requestRender(200); } });
  for (const o of options) if (Object.keys(o.target || {})[0] === 'solar') o.labels = Object.fromEntries(o.choices.map((c) => [c, solarLabel(c, m.solar)]));
  // ---- the Realistic setting (ADR 0084): above High, on computers, for houses whose light has been baked; High is what is drawn whenever it cannot be right
  let real = null, realWanted = false, realBusy = null, realSeen = 0;
  const realNote = (text, back = false) => { const n = $('perf-note'); if (!n) return; n.querySelector('span').textContent = text; $('perf-back').hidden = !back; n.hidden = !text; clearTimeout(realNote.t); if (text) realNote.t = setTimeout(() => { n.hidden = true; }, 12000); };
  const loadReal = () => (realBusy ??= (async () => {
    if (!defs.realistic || touch) return false; realNote('Preparing the Realistic light...'); await bake?.ready; await new Promise((r) => setTimeout(r, 30));
    try { const { createRealistic } = await import('./realistic.js'); real = await createRealistic({ url: new URL('realistic/index.json', url), renderer, scene, meshes, outbuildings: obs, manifest: m, light, leds, strips, mats, furn, outside: () => [scene.getObjectByName('exterior'), scene.getObjectByName('neighbours'), ground], roots: () => [furn.root, layoutCtl?.root, ...(obs?.items ?? []).map((i) => i.group)] }); light.real = real; window.__dsgViewer.real = real; if (q.get('still') !== '0') real.startStill(camera); realNote(''); return true; } catch (e) { console.warn('Realistic:', e.message); return false; }
  })());
  const setReal = (on) => { real.set(on); refreshFinishes(); real.attachAll(); batcher.setSources(batcher.sources); light.invalidate(); light.requestRender(400); };
  /** The baked light belongs to the house as designed, with its roof on: a floor opened from above is drawn in High, whose light suits an open box. With pieces moved, rooms emptied, less furniture or a headset on, High takes over until that is undone. */
  const realFits = () => realWanted && !!real && !dollhouse && !stagesCtl?.on && !vrCtl?.active && furn.suppressedCount() === 0 && !furn.root.userData.empty && (!real.index.furniture || (choices.furniture ?? null) === real.index.furniture);
  const realSync = (now = false) => { const t = performance.now(); if (!real || (!now && t - realSeen < 300)) return; realSeen = t; const on = realFits(); if (on !== real.on) { setReal(on); if (!on && realWanted && !dollhouse) realNote('High Quality is shown while the furniture is changed'); } };
  floorOpened = () => realSync(true);
  // ---- design controls (visual preview options from the design data)
  if (defs.realistic && !touch) for (const o of options) if (Object.keys(o.target || {})[0] === 'quality' && !o.choices.includes('realistic')) o.choices = [...o.choices, 'realistic'];
  /** The colour of the kitchen fronts in the style of the whole house, by its name in the kitchen's own list (ADR 0130). */
  const kitchenOpt = options.find((o) => o.target?.recolour === 'kitchen') ?? null, kitchenStyle = () => (kitchenPaint && kitchenOpt ? OLD_FRONTS[choices[kitchenOpt.id]] ?? null : null);
  const setChoice = async (opt, value) => {
    const kind = Object.keys(opt.target || {})[0];
    choices[opt.id] = value;
    if (kind === 'furniture') { await furn.setMode(value || 'off'); strips?.setShown(furn.groups.furnished.visible); light.invalidate(); }
    else if (kind === 'quality') {   // lighting and texture variants switch in place; selections are kept
      const wantsReal = value === 'realistic'; if (wantsReal && !(await loadReal())) { choices[opt.id] = value = 'desktop'; realNote('Realistic is not available here, so High Quality is on'); }
      realWanted = value === 'realistic'; if (!realWanted && real?.on) setReal(false);
      if (realWanted && light.quality === 'desktop') { realSync(true); light.requestRender(400); return; }
      await light.setQuality(realWanted ? 'desktop' : value || 'mobile');
      leds?.setTier(light.tier);
      mats.setMobile(light.quality === 'mobile');
      rebuildExterior();
      await furn.setMobile(light.quality === 'mobile'); realSync(true);
    }
    else if (kind === 'solar') solarCtl?.set(value || 'none');
    else if (kind === 'site') {
      const s = siteMaterial(opt.target.site);
      let was = null;
      exterior.root.traverse((o) => { if (o.userData.siteTarget === opt.target.site) { was = o.userData.finish; o.material = s.material; o.userData.finish = s.finish; } });
      if (mats.mobile && was && was !== s.finish && !meshes.some((o) => o.userData.finish === was)) mats.release(was);      // trying every style must not fill a phone's memory
      light.invalidate();
    } else if (kind === 'recolour' && opt.target.recolour === 'kitchen' && kitchenPaint) { layoutCtl ? layoutCtl.showKitchen() : kitchenPaint.show({ wall: kitchenStyle(), base: kitchenStyle() }); light.invalidate(); }      // shown by the kitchen's own colours (ADR 0130)
    else if (kind === 'recolour') { mats.setRecolour(Object.assign({}, ...options.filter((o) => o.colors && choices[o.id] && !(kitchenPaint && o.target.recolour === 'kitchen')).map((o) => o.colors[choices[o.id]]))); light.invalidate(); }
    else refreshFinishes();
    if (real?.on) real.attachAll();                                    // a finish that was not on the house before is a new material: it needs the Realistic light too
    light.requestRender(400);
  };
  const designBody = $('design-body');
  // ---- style packs (ADR 0086): a named set of the choices below, picked in one tap; furniture amount and quality stay as they are
  const styles = m.visual?.styles ?? [];
  let decideCtl = null;                            // decisions checklist (ADR 0091)
  const packs = { styles, now: () => styleOf(options, styles, choices, defs.choices), apply: async (id) => {
    const want = styleChoices(options, styles, id, defs.choices); layoutCtl?.clearKitchen?.();      // a style is a whole look, the kitchen included
    for (const opt of options) if (opt.id in want && (choices[opt.id] ?? null) !== want[opt.id]) await setChoice(opt, want[opt.id]);
    showDesign(); decideCtl?.chose(); for (const f of packs.listeners) f(id);
  }, listeners: [], ...(kitchenPaint && kitchenOpt && q.get('swap') !== '0' && (q.get('swap') || defs.swap) ? { kitchen: () => { const row = document.createElement('div'), b = document.createElement('button'), t = document.createElement('span'); row.className = 'design-row'; t.textContent = 'Kitchen'; b.type = 'button'; b.dataset.option = kitchenOpt.id; b.value = choices[kitchenOpt.id] ?? ''; b.textContent = 'Change the kitchen'; b.onclick = () => startKitchen(); row.append(t, b); return row; } } : {}) };
  let startKitchen = () => { $('design').hidden = true; toast('The kitchen colours are still being fetched: try again in a moment'); };
  const showDesign = () => { const at = document.activeElement?.dataset, s = at?.style ? `[data-style="${at.style}"]` : at?.option ? `[data-option="${at.option}"]` : null; renderDesignPanel(designBody, options, mats, choices, async (o, v) => { await setChoice(o, v); showDesign(); decideCtl?.chose(); }, packs); if (s) designBody.querySelector(s)?.focus(); };
  const designPanel = $('design');
  if (options.length) {
    showDesign();
    $('design-toggle').onclick = () => { designPanel.hidden = !designPanel.hidden; };
    // the property's owner-preferred finishes (data), then review deep links: ?finish=<floor choice> (compat) and ?design=<option>:<choice>,...
    for (const [id, v] of Object.entries(defs.choices ?? {})) {
      const opt = options.find((o) => o.id === id);
      if (opt && v && opt.choices.includes(v)) await setChoice(opt, v);
    }
    const pre = Object.entries(decodeDesign(q.get('design')));          // also what a share link / phone handoff carries (ADR 0074); '-' = as designed
    if (q.get('finish')) pre.push(['floor_finish', q.get('finish')]);
    for (const [id, v] of pre) {
      const opt = options.find((o) => o.id === id);
      const kind = Object.keys(opt?.target || {})[0];
      if (opt && v !== 'realistic' && (v === null ? !['furniture', 'quality', 'site', 'solar'].includes(kind) : opt.choices.includes(v))) await setChoice(opt, v);
    }
    showDesign();
    if (q.get('panel') === '1') designPanel.hidden = false;
  } else $('design-toggle').hidden = true;
  // Reset Design: back to THIS property's defaults (finishes, furniture, quality, lighting scene, render scale); never the
  // camera. Options the defaults do not mention return to "as designed" / the engine default.
  const resetDesign = async () => {
    newWorkOff(); layoutCtl?.clearWalls?.(); layoutCtl?.clearKitchen?.();      // first: the rest takes a moment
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
    if (parts) { parts.reset(); partSync(); }
    if (leafIds.size) setInternalDoorsHidden(doorsDefaultHidden);
    showDesign(); decideCtl?.refresh();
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

  let recSize = null, recPr = null;                  // a fixed drawing size while the tour records a vertical video (ADR 0080)
  const resize = () => {
    if (renderer.xr.isPresenting) return;            // the headset owns the drawing size while a VR session is open (ADR 0055)
    if (recSize) {
      renderer.setPixelRatio(1); renderer.setSize(recSize[0], recSize[1], false);
      camera.aspect = recSize[0] / recSize[1]; camera.updateProjectionMatrix(); light.resize(); return;
    }
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    light.resize();
  };
  window.addEventListener('resize', resize);
  const setRecordSize = (w, h) => {
    if (w && !recSize) recPr = renderer.getPixelRatio();
    recSize = w ? [w, h] : null;
    if (!recSize && recPr) { renderer.setPixelRatio(recPr); recPr = null; }
    document.body.classList.toggle('rec-portrait', !!recSize);
    resize(); light.invalidate(); light.requestRender(200);
  };
  resize();
  setMode('orbit');
  mark('built');
  // the opening view's own textures (never a long wait for them), and its shaders, compiled while the bar still moves instead of freezing the first frame
  leds?.update(camera.position);
  await Promise.all([Promise.race([plan.whenDone(0), new Promise((r) => setTimeout(r, 2500))]), Promise.race([light.prepare(), new Promise((r) => setTimeout(r, 6000))])]);
  light.render(true); light.render(false);       // one frame of each kind under the loading screen: what is shown next is already there
  opened = true; nowOpen();
  mark('open');
  showOverlay(null);
  showDetailProgress(plan.progress);
  // render batching: element meshes stay for collision/picking/finishes, merged copies are drawn
  const batchSources = [];
  for (const o of meshes) { batchSources.push(o); if (o.userData.back) batchSources.push(o.userData.back); }
  const batcher = new RenderBatcher(scene, batchSources);
  // merged furniture and the garden room's shell and furniture are drawn as batches too (ADR 0057): rebuilt whenever a furniture layer rebuilds
  const extraSources = () => [...(stagesCtl?.sources() ?? []), ...furn.mergedMeshes(), ...(leds?.trimMeshes ?? []), ...(obs?.items ?? []).flatMap((i) => [...i.group.children.filter((c) => c.isMesh && !c.isInstancedMesh && c.userData.site), ...i.furn.mergedMeshes()])];
  const refreshSources = () => batcher.setSources([...batchSources, ...extraSources()]);
  furn.setOnBuilt(refreshSources);
  for (const i of obs?.items ?? []) i.furn.setOnBuilt(refreshSources);
  refreshSources();
  batcher.update();
  const readyMs = Math.round(performance.now());   // navigation start -> first interactive frame
  // everything has arrived: the numbers the budgets are measured on, and one fresh look at the finished house
  let startTextureBytes = 0, startDrawCalls = 0;
  // ---- detailed rooms (ADR 0110): made beforehand, fetched when the house stands; ?rooms=1 asks for them, ?rooms=0 keeps the ordinary room
  let roomset = null;
  /** Furniture that is not where the approved layout has it (Option 2, empty rooms): the detailed rooms show that themselves (ADR 0120). */
  const furnitureNow = () => { if (!roomset) return; const put = layoutCtl?.changes() ?? {}, out = {}; for (const { id } of furn.items) if (furn.isEmptied(id)) out[id] = { gone: true }; else if (furn.isSuppressed(id)) out[id] = put[id] ?? { gone: true }; roomset.change(out); };
  furn?.setOnHidden?.(furnitureNow);
  const mirrors = (cam) => { real?.mirror(cam); roomset?.draw(cam); };       // the polished floors, before a picture is drawn
  const loadRooms = async () => {
    const ask = q.get('rooms'); if (ask === '0' || !(ask || defs.rooms) || !leds) return;
    try {
      const base = new URL('rooms/index.json', url), index = await (await fetch(base)).json(); if (index.format !== 'dsg-rooms/1' || !index.rooms.length) return;
      const { createRoomHouse } = await import('./roomhouse.js'), { flightsOf, roomOnStairs } = await import('./roomplan.js'), flights = flightsOf(m), { createFloorChoice } = await import('./floorreflect.js');
      const under = (p) => { const lv = m.minimap && indoorsAt(p) ? levelAt(m.levels, p.y - 0.4) : null; return lv && p.y > lv.ffl_m && p.y < lv.ffl_m + 2.9 ? lv : null; }, onStairs = (p) => (under(p) ? null : roomOnStairs(flights, p)), where = () => { const p = camera.position, lv = under(p); return lv ? roomAt(m.minimap, lv.id, p.x, p.z) ?? null : onStairs(p)?.room ?? null; };
      // the first room is the one a visitor meets first: the furnished one nearest to where a walk begins
      const nearDoor = () => { const w = m.walk_start?.position; if (!w) return null; const has = new Set((furnSpec?.items ?? []).map((i) => i.room)), far = (r) => Math.hypot(r.spawn[0] - w[0], (r.spawn[1] - w[1]) * 4, r.spawn[2] - w[2]); return m.rooms.filter((r) => r.spawn && has.has(r.id) && index.rooms.includes(r.id)).sort((a, b) => far(a) - far(b))[0]?.id ?? null; };
      roomset = await createRoomHouse({ url: base, index, renderer, scene, light, leds, mats, manifest: m, furn, meshes, groundY: ground.position.y, small: touch || light.tier !== 'high', leavesHidden: () => leavesHidden, choiceOf: (id) => choicesCtl?.get(id) ?? null, paint: wallPaint, kitchen: kitchenPaint, where, inside: (p) => !!under(p) || !!onStairs(p), onStairs, first: where() ?? index.first ?? nearDoor(),
        outside: () => exterior.root.visible && !neighboursCtl?.on,                                    // the real neighbours are never mixed with a street that exists nowhere
        fits: (house, r) => cut === null && !dollhouse && !stagesCtl?.on && !vrCtl?.active && choices.furniture === 'styled' && (!r || r.takes(r.doc.items.filter((id) => furn.isSuppressed(id) || furn.isEmptied(id)))) });
      furnitureNow();
      window.__dsgViewer.roomset = roomset; obs?.settle(touch || light.tier !== 'high'); light.requestRender(500); const btn = $('detail-btn'), where2 = index.rooms.length > 1 ? `${index.rooms.length} rooms` : m.rooms.find((r) => r.id === roomset.room)?.name ?? 'one room';
      const show = () => { btn.classList.toggle('active', roomset.wanted); btn.setAttribute('aria-pressed', String(roomset.wanted)); btn.title = `Detailed rooms (${where2}): ${roomset.wanted ? 'ON (click for the ordinary room)' : 'OFF (click to show)'}`; };
      if (roomset.street) { const p = document.createElement('p'); p.className = 'credit'; p.id = 'street-note'; p.textContent = `The street outside the front windows is made up: it is not the real street.`; $('about-credits').append(p); }
      // More > Floor reflection (ADR 0117)
      const box = $('floor-reflect'), pick = [...box.querySelectorAll('[data-reflect]')], floorIs = (v) => { roomset.reflect = v; for (const b of pick) { b.classList.toggle('active', b.dataset.reflect === v); b.setAttribute('aria-pressed', String(b.dataset.reflect === v)); } };
      const floorChoice = createFloorChoice({ ask: q.get('floor'), onChange: floorIs }); window.__dsgViewer.floorChoice = floorChoice; for (const b of pick) b.onclick = () => floorChoice.set(b.dataset.reflect); floorIs(floorChoice.level); floorChoice.start(); box.hidden = false;
      canvas.addEventListener('webglcontextlost', () => floorChoice.lost());
      btn.hidden = false; btn.onclick = () => { roomset.wanted = !roomset.wanted; box.hidden = !roomset.wanted; show(); light.requestRender(300); }; show();
    } catch (e) { console.warn('Detailed room:', e.message); }
  };
  const finishLoading = async () => {
    let left;
    do { left = plan.seq; await plan.whenDone(); await bake?.ready; await mats.ready(); } while (plan.seq !== left);
    batcher.update();
    startTextureBytes = mats.textureBytes;
    mats.settled = true;
    loading.done = true;
    showDetailProgress(null);
    light.invalidate(); light.requestRender(600);
  };
  const startCalls = () => {                       // default whole-house view: the draw-call budget reference
    if (!startDrawCalls) { renderer.render(scene, camera); startDrawCalls = renderer.info.render.calls; light.requestRender(); }
    return startDrawCalls;
  };
  finishLoading().then(loadRooms);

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
  const pvData = await photosIndex;
  const pv = pvData ? setupRoomPhotos({
    THREE, camera, orbit, walk, canvas, getMode: () => mode, setMode, setCut,
    manifest: m, setWalkFov, walkFovRange: [camCfg.walk_fov_min_deg, camCfg.walk_fov_max_deg], walkFovDefault,
    goToRoom: (id) => goToRoom(id), goToStart: () => goToStart(),
    levelOrder, getRoomId: () => roomSel.value, getChoices: () => ({ ...choices }),
    hold: (id) => { held = id; orbit.enabled = false; }, release,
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
      showDesign();
    },
    getLightingScene: () => leds?.sceneName ?? null,
    setLightingScene: (n) => { const s = $('lighting-scene'); if (leds && s && m.lighting.scenes[n] && s.value !== n) { s.value = n; s.onchange(); } },   // the same preset keeps the sliders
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
  // ---- floor plan PDF (ADR 0048): generated here from the manifest and the window panes; nothing is uploaded
  const planWindows = () => {
    const box = new THREE.Box3(), windows = [];
    for (const o of meshes) {
      const d = o.userData.dsg;
      if (d?.kind !== 'glazing' || d.ghost || !d.level) continue;
      box.setFromObject(o);
      windows.push({ level: d.level, x0: box.min.x, z0: box.min.z, x1: box.max.x, z1: box.max.z, y0: box.min.y, y1: box.max.y });
    }
    return windows;
  };
  const floorPlanPdf = () => buildFloorPlanPdf({ manifest: m, windows: planWindows(), date: new Date().toISOString().slice(0, 10) });
  $('plans-btn').onclick = () => {
    const { bytes } = floorPlanPdf();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${m.property.id ?? 'property'}-floor-plans-prelim.pdf`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  // ---- room sizes and tape measure (ADR 0047)
  const visibleChain = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const inSight = () => meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && o.userData.dsg.kind !== 'glazing' && visibleChain(o)), roomNow = () => (mode === 'walk' && m.minimap ? roomAt(m.minimap, levelAt(m.levels, walk.feet.y).id, walk.feet.x, walk.feet.z) ?? null : null), setCarrying = (v) => { walk.carrying = v; };
  const measure = measureCtl = setupMeasure({
    THREE, scene, camera, canvas, manifest: m,
    getMode: () => mode, getCut: () => cut, levelOrderIds: Object.fromEntries(m.levels.map((l) => [l.order, l.id])),
    clipY: () => (cut !== null && dollhouse ? m.levels.find((l) => l.order === cut).ffl_m + DOLL.cutM : null),
    pickables: () => [...(mode === 'walk' ? meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && visibleChain(o)) : inSight()), ...furn.shown()],      // on foot a window can be measured too: its glass is in the way of the garden
    setToolActive: toolFor('measure'), bar: toolBar, touch,
    requestRender: (ms) => light.requestRender(ms),
  });
  // ---- furniture layout options (ADR 0052): Edit layout -> a separate Option 2; the approved layout is never changed
  layoutCtl = setupLayout({
    THREE, scene, camera, canvas, orbit, manifest: m, furn, mats, getMode: () => mode, setToolActive: toolFor('layout'), bar: toolBar, touch, walls: inSight, drawn: (id) => !!roomset?.draws(id), drawnStamp: () => roomset?.stamp ?? '', pickDrawn: (ray, known) => roomset?.pick(ray, known) ?? null, builtIn: (id) => !!roomset?.built?.(id), roomNow, setCarrying,
    stand: () => (mode === 'walk' ? { level: levelAt(m.levels, walk.feet.y).id, x: walk.feet.x - Math.sin(walk.yaw) * 1.8, z: walk.feet.z - Math.cos(walk.yaw) * 1.8 } : null),
    requestRender: (ms) => light.requestRender(ms), invalidate: () => light.invalidate(), getCutLevel: () => (cut !== null ? levelById[cut] : null), paint: wallPaint, kitchen: kitchenPaint, kitchenStyle, clipY: () => (cut !== null && dollhouse ? m.levels.find((l) => l.order === cut).ffl_m + DOLL.cutM : null), onDrawn: () => { if (real?.on) queueMicrotask(() => real.attachAll()); },
  });
  // ---- walls with a colour of their own (ADR 0123): tapped in the furniture mode
  let wallsOpen = []; if (wallPaint) { light.asApproved = (yes) => wallPaint.asApproved(yes); wallsOpen = [...(m.openings ?? []), ...planWindows().map((w) => ({ level: w.level, type: 'window', center: [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, (w.z0 + w.z1) / 2] }))]; wallPaint.openings = () => wallsOpen; wallPaint.listeners.add(() => { light.invalidate(); roomset?.relook(); }); }
  if (kitchenPaint) { const walls = light.asApproved; light.asApproved = (yes) => { const a = walls?.(yes), b = kitchenPaint.asApproved(yes); return !!a || b; }; kitchenPaint.listeners.add(() => { light.invalidate(); roomset?.relook(); decideCtl?.refresh(); }); }
  const wallTall = (side, at) => { const up = new THREE.Raycaster(), t = (side.deg * Math.PI) / 180; up.layers.enableAll(); up.set(new THREE.Vector3(at[0] + Math.cos(t) * 0.15, at[1], at[2] + Math.sin(t) * 0.15), new THREE.Vector3(0, 1, 0)); up.far = 4; const y0 = m.levels.find((l) => l.id === side.level).ffl_m, top = up.intersectObjects(meshes.filter((o) => ['ceiling', 'roof', 'dormer_roof', 'slab'].includes(o.userData.dsg?.kind) && !o.userData.dsg.ghost), true)[0]?.point.y ?? y0 + 2.4; return [y0, cut !== null && dollhouse ? Math.min(top, y0 + DOLL.cutM) : top]; };
  // ---- tap a piece, choose another (ADR 0122): the list is fetched when the house stands, a piece only when it is chosen; ?swap=1|0
  const loadSwap = async () => {
    const ask = q.get('swap'); if (!layoutCtl || ask === '0' || !(ask || defs.swap)) return;
    const { loadChoices, thumbOf } = await import('./choices.js'), { setupPick } = await import('./pick.js'); choicesCtl = await loadChoices({ base: new URL('choices/index.json', url), small: touch || light.tier !== 'high', renderer }); if (!choicesCtl) return;
    await layoutCtl.setChoices(choicesCtl); const thumbs = new Map(), kinds = { kitchen: kitchenPaint ? ['floor_family'] : ['recolour', 'floor_family'], bathroom: ['floor_family', 'surface'], sanitary: ['floor_family', 'surface'] };
    const optionsFor = (it) => { const cat = layoutCtl.assets[it.asset].category; return options.filter((o) => { const k = Object.keys(o.target ?? {})[0], v = o.target?.[k]; return kinds[cat]?.includes(k) && (k !== 'recolour' || v === 'kitchen') && (k !== 'surface' || v === 'interior_wall') && (k !== 'floor_family' || (v === 'tile') === (cat !== 'kitchen')); }).sort((a, b) => !!b.target?.recolour - !!a.target?.recolour).map((o) => ({ label: o.label, value: choices[o.id] ?? null, choices: o.choices.map((c) => ({ id: c, label: choiceLabel(o, c), color: o.colors?.[c] ? Object.values(o.colors[c])[0] : mats.finish(c).color, picture: null })), set: async (c) => { await setChoice(o, choices[o.id] === c ? defs.choices?.[o.id] ?? null : c); showDesign(); } })); };
    const pick = setupPick({ THREE, scene, layout: layoutCtl, choices: choicesCtl, touch, walls: wallPaint && { openings: () => wallsOpen, height: wallTall, approved: () => mats.finish(chosen('interior_wall', mats.surfaceFinish('interior_wall'))).color }, kitchen: kitchenPaint && { room: kitchenPaint.kit.room, approved: (p) => kitchenPaint.hexOf(p), has: (p) => (p === 'wall' ? kitchenPaint.kit.walls.length > 0 : kitchenPaint.kit.use[p].size > 0) }, requestRender: (ms) => light.requestRender(ms), options: optionsFor, warm: async (id, model) => { await roomset?.warm(id, model); }, prepare: () => { if (roomset?.pieces?.size) roomset.ready().catch(() => {}); },
      tight: spaceCtl ? (level, approved) => { const was = layoutCtl.view; if (!approved) return spaceCtl.check(level).findings; layoutCtl.quietly('approved'); try { return spaceCtl.check(level).findings; } finally { layoutCtl.quietly(was); } } : null,
      thumb: async (id) => { const k = layoutCtl.approvedOf(id).asset; if (!thumbs.has(k)) thumbs.set(k, thumbOf(renderer, layoutCtl.approvedObject(id)).catch(() => null)); return thumbs.get(k); } });
    window.__dsgViewer.choices = choicesCtl; window.__dsgViewer.pick = pick; window.__dsgViewer.wallPaint = wallPaint;
    if (pick && kitchenPaint) {
      const b = $('kitchen-btn'), room = kitchenPaint.kit.room, r = m.rooms.find((x) => x.id === room), plan = kitchenPlan(m.visual.furniture, m.minimap, r?.level, room), side = () => Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * Math.min(camera.aspect, 1.6)) * 0.85;
      /** Is a good part of the kitchen in view already? Then the visitor stays where they are. */
      const sees = () => roomNow() === room && cupboardsSeen([walk.feet.x, walk.feet.z], [-Math.sin(walk.yaw), -Math.cos(walk.yaw)], side(), plan.fronts, plan.walls).length >= Math.min(3, plan.fronts.length);
      /** Where most of the cupboards are in view; the strip covers the lower part of the screen, so the look is a little down. */
      const goToKitchen = () => { if (!r?.spawn) return; if (mode !== 'walk') setMode('walk'); const p = placeFor(plan, side()), its = kitchenPaint.kit.items, mid = (k) => its.reduce((s, i) => s + i.position[k], 0) / its.length, at = p ? [p.at[0], r.spawn[1], p.at[1]] : r.spawn; walk.setPose(new THREE.Vector3(...at), p ? yawOf([p.dir[0], 0, p.dir[1]]) : yawOf([mid(0) - at[0], 0, mid(2) - at[2]])); walk.pitch = camera.aspect < 1 ? -0.32 : -0.2; walk._apply(); roomSel.value = room; light.invalidate(); };
      startKitchen = () => { $('design').hidden = true; if (mode === 'walk' ? !sees() : cut === null) goToKitchen(); pick.startKitchen(); }; b.hidden = false; b.onclick = () => startKitchen(); }
    if (pick && wallPaint) { const b = $('walls-btn'); b.hidden = false; b.onclick = () => pick.startWalls(mode === 'orbit' && cut === null ? 'Walk in, or open a floor with Floors: then a wall can be tapped.' : ''); }
  };
  // ---- socket and lighting planner (ADR 0088)
  elCtl = setupElectrics({
    THREE, scene, camera, canvas, orbit, manifest: m, windows: () => planWindows(), furniture: (l) => layoutCtl?.footprints(l) ?? [], getMode: () => mode, getCutLevel: () => (cut !== null ? m.levels.find((l) => l.order === cut).id : null),
    openFloor: (id) => setCut(m.levels.find((l) => l.id === id).order, { dollhouse: true }), cutHeight: () => (dollhouse ? DOLL.cutM : 9), setToolActive: toolFor('electrics'), busy: () => [...inUse].some((n) => n !== 'electrics'), setCarrying, letGo: () => { if (document.pointerLockElement) document.exitPointerLock(); }, touch,
    roomNow, requestRender: (ms) => { light.invalidate(); light.requestRender(ms); }, nowIso: () => new Date().toISOString(),
    surfaces: () => meshes.filter((o) => ['ceiling', 'roof', 'dormer_roof', 'slab', 'floor'].includes(o.userData.dsg?.kind) && !o.userData.dsg.ghost),
    pickables: () => meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && o.userData.dsg.kind !== 'glazing' && visibleChain(o)),
  });
  // ---- Empty rooms (ADR 0072): one tap hides the loose furniture and writes each room's size on its floor; fixed fittings stay
  emptyCtl = setupEmptyRooms({ THREE, scene, manifest: m, furn, requestRender: (ms) => { light.invalidate(); light.requestRender(ms); } });
  if (emptyCtl) { emptyCtl.showLevels(cut === null ? null : m.levels.filter((l) => l.order === cut).map((l) => l.id)); if (q.get('empty') === '1') emptyCtl.set(true); }
  // ---- Space check (ADR 0095): walking gaps, doors and the 1.5 m circle, floor by floor in the open floor view
  spaceCtl = setupSpaceCheck({ scene, manifest: m, meshes, solids: (l) => layoutCtl?.solids(l) ?? [], openFloor: (id) => { if (mode !== 'orbit') setMode('orbit'); setCut(m.levels.find((l) => l.id === id).order, { dollhouse: true }); }, leave: () => { if (mode === 'orbit' && dollhouse) setCut(null); },
    look: (p) => { const to = new THREE.Vector3(...p), d = camera.position.clone().sub(orbit.target).normalize().multiplyScalar(camera.aspect < 1 ? 7 : 5.5); tweenCamera(to.clone().add(d), to, 0.9); }, closePanels: () => panelsCtl?.closeAll(), requestRender: (ms) => { light.invalidate(); light.requestRender(ms); } });
  // ---- Build stages (ADR 0093): offered when the house has its existing model too; furniture, lights and panels wait for the finishes
  let stageSolar = null, stageScene = null;
  const lightNow = (id) => { const ls = $('lighting-scene'); if (ls && id && ls.value !== id) { ls.value = id; ls.onchange(); } };
  stagesCtl = setupStages({ THREE, scene, manifest: m, base: url, meshes, index: elementIndex, dress, finish: applyFinish, cutShows, toast: (t) => toast(t), closePanels: () => panelsCtl?.closeAll(), loadModel: async (u) => (await (await modelLoader(renderer)).loadAsync(u)).scene,
    requestRender: (ms) => { light.invalidate(); light.requestRender(ms); },
    look: (side) => { setCut(null); const [x, z] = side ?? [1, 1], far = diag * (camera.aspect < 1 ? 1.45 : 1); tweenCamera(new THREE.Vector3(centre.x + x * far * 0.5, centre.y + far * 0.42, centre.z + z * far * 0.68), centre.clone(), 1.4); },      // from the side with most of the new work
    onChange: (on, stage) => {
      const sc = m.lighting?.scenes ?? {}, day = Object.keys(sc).sort((a, b) => (sc[b].daylight ?? 1) - (sc[a].daylight ?? 1))[0];      // work is looked at in daylight; the visitor's own light comes back afterwards
      if (on && stageScene === null) { stageScene = $('lighting-scene')?.value ?? ''; if ((sc[stageScene]?.daylight ?? 1) < 0.9) lightNow(day); } else if (!on && stageScene !== null) { lightNow(stageScene); stageScene = null; } const opt = options.find((o) => o.target?.solar), done = stage === LAST_STAGE; if (on && mode !== 'orbit') setMode('orbit'); if (opt) { if (!done && stageSolar === null) { stageSolar = choices[opt.id] ?? 'none'; solarCtl?.set('none'); } else if (done && stageSolar !== null) { solarCtl?.set(choices[opt.id] ?? 'none'); stageSolar = null; } } },
    refresh: () => { realSync(true); refreshFinishes(); applyVisibility(); refreshSources(); } });
  if (stagesCtl) { let had = false; stagesCtl.after = () => { if (!stagesCtl.on && !had) return; had = stagesCtl.on; const work = stagesCtl.on && stagesCtl.stage !== LAST_STAGE; furn.root.visible = !work; strips?.setShown(!work && furn.groups.furnished.visible); if (work) leds?.showLevels([]); if (stagesCtl.on) stagesCtl.paint(); }; }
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
  let panelsCtl = null;
  // "More" menu (ADR 0119): five tiles with a page each; one Floors button where the toolbar is narrow
  const more = setupMoreMenu({ canvas, onOpen: () => showQuality() });
  panelsCtl = setupPanelDismiss({ closeMore: () => more.setMore(false) });      // a touch on the 3D view closes open panels with a quick fade, and still moves / looks (ADR 0059)
  $('more-help').onclick = () => $('help-btn').click();
  const qualityChoice = options.find((o) => Object.keys(o.target || {})[0] === 'quality');
  const quality = segment($('more-quality'), 'Picture quality', (qualityChoice?.choices ?? []).map((c) => [c, MODE_LABEL[c] ?? c]), async (c) => { await setChoice(qualityChoice, c); showDesign(); });
  const showQuality = () => quality(choices[qualityChoice?.id] ?? null);
  const syncHud = () => document.documentElement.style.setProperty('--hud-gap', `${Math.max($('toolbar').offsetHeight, 40) + 18}px`);      // collapsed: the round restore button keeps the space
  window.addEventListener('resize', syncHud);
  new ResizeObserver(syncHud).observe($('toolbar'));      // the toolbar wraps / grows (mobile, Photos): keep the HUD clear of it
  syncHud();

  // ---- render on demand (ADR 0036): draw when the camera moved, content changed or loaded, or the user did something
  THREE.DefaultLoadingManager.onProgress = () => light.requestRender(600);
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'touchmove', 'keydown', 'click']) window.addEventListener(type, () => light.wake(), { capture: true, passive: true });      // clouds and leaves move while someone is here
  for (const type of ['click', 'change', 'input', 'keydown', 'pointerup']) {
    // a brightness slider changes intensities only: drawing again is enough (no shadow refresh on every move)
    window.addEventListener(type, (e) => { if (e.target?.closest?.('#lighting-body input[type=range]') && type !== 'change') light.redrawOnly(); else light.requestRender(250); }, true);
  }
  document.addEventListener('visibilitychange', () => light.requestRender(250));
  canvas.addEventListener('webglcontextrestored', () => light.requestRender(1000));
  const drawn = new Float64Array(32);
  const cameraMoved = () => {
    camera.updateMatrixWorld();
    let moved = false;
    for (let i = 0; i < 16; i++) {
      const a = camera.matrixWorld.elements[i], b = camera.projectionMatrix.elements[i];
      if (Math.abs(a - drawn[i]) > 1e-6 || Math.abs(b - drawn[16 + i]) > 1e-6) { drawn[i] = a; drawn[16 + i] = b; moved = true; }
    }
    return moved;
  };
  let renders = 0;
  // damp paving at night (ADR 0082): the lit house is photographed once from the front and the rear, and the paving mirrors that picture; again when its lights change
  let faceFor = '';
  const dampGround = (inRoom) => {
    const u = exterior.site, on = nightOn && light.tier === 'high' && exterior.root.visible && cut === null;
    if (!on) { if (u.uWet.value) { u.uWet.value = 0; light.redrawOnly(); } return; }
    const mm = leds?.master, key = [exterior.tier, mm?.led.toFixed(2), mm?.room.toFixed(2), choices.exterior, choices.frames, loading.done].join('|');
    if (u.uWet.value && key === faceFor || inRoom) return;
    faceFor = key; u.uWet.value = 1;
    captureFaces(renderer, scene, u, box, exterior.front, [exterior.root, ground, light.sky.dome, ...(obs?.items ?? []).map((i) => i.group)]);
    light.redrawOnly();
  };

  // ---- safety net (ADR 0059): High Quality everywhere; under 40 FPS for 5 s drops to Performance, with a note and a way back
  const autoPerf = new AutoPerf();
  const autoReal = new AutoPerf({ limitFps: 45 });      // Realistic has its own guard: under 45 FPS it steps down to High, never further by itself
  const perfNote = $('perf-note');
  const autoPerfOn = q.get('autoperf') !== '0' && !q.get('selftest') && !qualityParam && q.get('ui') !== '0';
  let perfLast = 0, perfNoteTimer = 0, perfBack = 'desktop';
  const switchQuality = async (id) => {
    const opt = options.find((x) => Object.keys(x.target || {})[0] === 'quality');
    if (opt) { await setChoice(opt, id); showDesign(); } else await light.setQuality(id);
    autoPerf.restart(performance.now()); autoReal.restart(performance.now()); light.requestRender(400);
  };
  const perfTick = (now) => {
    const dt = perfLast ? now - perfLast : 0; perfLast = now;
    if (!autoPerfOn || document.hidden || vrCtl?.active || light.quality !== 'desktop') return;
    if (real?.on) { if (autoReal.push(now, dt)) { perfBack = 'realistic'; switchQuality('desktop').then(() => realNote('Switched to High Quality for smoother movement', true)); } return; }
    if (autoPerf.push(now, dt)) {
      switchQuality('mobile').then(() => {
        if (!perfNote) return;
        perfBack = 'desktop'; perfNote.querySelector('span').textContent = 'Switched to Performance for smoother movement'; $('perf-back').hidden = false; perfNote.hidden = false; clearTimeout(perfNoteTimer); perfNoteTimer = setTimeout(() => { perfNote.hidden = true; }, 20000);
      });
    }
  };
  if (perfNote) $('perf-back').onclick = async () => { perfNote.hidden = true; (perfBack === 'realistic' ? autoReal : autoPerf).disarm(); await switchQuality(perfBack); };

  let tour = null;                               // the guided tour owns the camera while it runs (ADR 0051)
  let stateTick = null;                         // the New work tint follows the floor cut (ADR 0049)
  const padCtl = setupGamepad({ walk, walking: () => mode === 'walk' && walk.enabled, free: () => !held && !fly && !tour?.active && !vrCtl?.active, rooms: () => spawnRooms.map((r) => r.id), room: () => { const r = spawnRooms.find((x) => x.id === roomSel.value); return r && mode === 'walk' && roomPose(r).p.distanceTo(walk.feet) < 1 ? r.id : roomNow() ?? roomSel.value; },      // still where the list put them: that room, also when another room's outline goes round it
    go: (id) => { roomSel.value = id; roomSel.onchange(); }, note: (text) => toast(text), wake: () => light.wake() });
  const clock = new THREE.Clock();
  renderer.setAnimationLoop((now) => {
    const dt = clock.getDelta();
    fps.tick(now ?? performance.now());
    perfTick(now ?? performance.now());
    pv?.update(dt);
    if (padCtl.live) padCtl.update(dt);            // a game controller (ADR 0160): asked only once one is there
    if (held) { /* a saved camera is held still */ }
    else if (vrCtl?.update()) { /* the headset drives the camera (ADR 0055) */ }
    else if (tour?.update(dt)) { /* the guided tour drives the camera */ }
    else if (fly) fly.update(dt);
    else if (mode === 'walk') walk.update(dt);
    else if (!updateTween(dt)) orbit.update();
    const within = indoorsAt(camera.position), inRoom = nightOn && within;
    light.outsideInView = !within && !dollhouse && exterior.root.visible;
    if (nightOn) light.setInside(dollhouse || inRoom, camera.position);       // ADR 0043: lit rooms vs the garden, both tiers
    else if (tour?.active) light.setInside(tour.inside, camera.position);     // the tour is inside only while it dwells in a room (ADR 0051)
    else light.setInside(!!held || (mode === 'walk' && !fly), camera.position);
    if (scenery?.update(nightOn, inRoom, cut !== null, !!light.real?.on || !!roomset?.street?.on)) light.requestRender();
    dampGround(inRoom);
    if (batcher.update()) light.requestRender(100);
    if (leds?.update(camera.position)) light.requestRender();
    if (real) realSync();
    wallPaint?.filmed(roomset?.on ? null : light.filmExposure()); kitchenPaint?.filmed(roomset?.on ? null : light.filmExposure()); if (real?.update()) light.invalidate();
    if (real?.expose(camera, dt, dollhouse || cut !== null, roomset?.allow ?? 1)) light.redrawOnly();
    roomset?.update(camera, dt);
    light.covered = !!startMenu?.open && loading.done;               // nothing is drawn behind the start menu
    const frame = light.wantsFrame(cameraMoved());
    if (frame) mirrors(camera);
    if (frame) { light.render(frame.moving); renders++; }
    else if (vrCtl?.active) { light.render(true); renders++; }       // a headset needs a frame every refresh (ADR 0055)
    if (real?.still?.tick(camera, !!frame && !frame.ambient, tour?.active || dollhouse || cut !== null ? null : real.state.inside && !roomset?.state.inside ? 'in' : 'out')) { light.render(false); renders++; }      // standing still: the picture turns into a photograph (ADR 0101)
    minimap?.update();
    tour?.afterRender();
    if (inUse.size && tour?.active) for (const n of [...inUse]) putDown[n]();      // the tour walks by itself: nothing is in hand
    measure.update();
    stateTick?.();
    layoutCtl?.update();
    elCtl?.update();
    commentsCtl?.update();
    hotspotsCtl?.update();
    neighboursCtl?.update(); sunGarden?.update(); solarCtl?.update();
    if (emptyCtl?.update(camera)) light.requestRender();
    frontLabel?.update();
  });
  window.__dsgViewer = { more, pad: padCtl,
    get stages() { return stagesCtl; }, get space() { return spaceCtl; },
    packs,    getRenders: () => renders, autoPerf, switchQuality, tourPose, perfTick,
    manifest: m, dollFraming, camera, walk, setMode, setCut, goToRoom, goToStart, flyToRoom, droneClick, meshes, ground,
    walkFovDefault, getWalkFov: () => walkFov, setWalkFov, getMode: () => mode, getCut: () => cut,
    getFly: () => fly, isDollhouse: () => dollhouse, orbit, camCfg, canvas, reset: () => $('reset').onclick(),
    mats, floorMeshes, renderer, scene, setChoice, getExterior: () => exterior, localModels, getChoices: () => ({ ...choices }), furn, light,
    measure, floorPlanPdf, readyMs, loading, get startTextureBytes() { return startTextureBytes; }, get startDrawCalls() { return startCalls(); }, batcher, applyCamera, getHeld: () => held, resetDesign, defaults: defs, getLightingScene: () => leds?.sceneName ?? null, bake, roomPhotos: pv, photoView,
    emptyRooms: emptyCtl, strips, minimap, fps, mapState, leds, outbuildings: obs, partitions: parts, setInternalDoorsHidden, getInternalDoorsHidden: () => leavesHidden, setScale, getScale: () => scaleChoice, deviceDefaultScale: deviceDefault,
  };

  if (wantReal) await switchQuality('realistic');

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
  const dh = m.levels.find((l) => l.id === q.get('dollhouse'));        // ?dollhouse=FF: open straight into that floor's dollhouse (review / tests)
  if (dh && mode === 'orbit') { setCut(dh.order, { dollhouse: true }); camTween = null; const f = dollFraming(dh.order); camera.position.copy(f.pos); orbit.target.copy(f.target); orbit.update(); }
  if (q.get('fly') && mode === 'orbit') {      // ?fly=<room>&flyt=<0..1>: freeze a fly-in for review
    const f = flyToRoom(q.get('fly'));
    const ft = Number(q.get('flyt'));
    if (f && ft > 0 && ft < 1) { f.update(f.duration * ft); fly = null; }
  }
  if (q.get('camera')) applyCamera(q.get('camera'));

  // ---- share link to an exact view (ADR 0046): "Copy link" writes the state into short URL parameters; opening one restores it
  const slider = (id, v) => { const e = $(id); if (e && v != null) { e.value = Math.round(v * 100); e.dispatchEvent(new Event('input', { bubbles: true })); } };
  const viewState = () => {
    const st = { mode, scene: leds?.sceneName ?? null, led: leds?.master.led, room: leds?.master.room };
    if (cut !== null) { st.level = levelById[cut]; st.dollhouse = dollhouse; }
    if (mode === 'walk') {
      st.pos = walk.feet.toArray(); st.yaw = THREE.MathUtils.radToDeg(walk.yaw); st.pitch = THREE.MathUtils.radToDeg(walk.pitch); st.fov = walkFov;
    } else { st.pos = camera.position.toArray(); st.target = orbit.target.toArray(); }
    st.design = {};                                     // finishes and other design choices that differ from this house's defaults; never quality or furniture amount
    for (const o of options) {
      const kind = Object.keys(o.target || {})[0];
      if (kind === 'quality' || kind === 'furniture') continue;
      const v = choices[o.id] ?? null, want = defs.choices?.[o.id] && o.choices.includes(defs.choices[o.id]) ? defs.choices[o.id] : null;
      if (v !== want) st.design[o.id] = v;
    }
    const own = layoutCtl?.ownList() ?? [];                 // the visitor's own items (ADR 0079)
    if (own.length) st.own = own;
    if (layoutCtl?.view === 'option2' && Object.keys(layoutCtl.edits()).length) st.fur = layoutCtl.edits();
    if (layoutCtl?.view === 'option2' && Object.keys(layoutCtl.walls()).length) st.wal = layoutCtl.walls();
    if (layoutCtl?.view === 'option2' && Object.keys(layoutCtl.kitchen()).length) st.kit = layoutCtl.kitchen();
    if (elCtl?.items.length) st.el = elCtl.encoded();
    return st;
  };
  const shareUrl = () => `${location.origin}${location.pathname}?${encodeView(viewState(), location.search)}`;
  const applyShare = (sv) => {
    if (sv.own && layoutCtl) layoutCtl.setOwn(sv.own);
    if (sv.fur && layoutCtl) layoutCtl.setEdits(sv.fur);
    if (sv.wal && layoutCtl) layoutCtl.setWalls(sv.wal);
    if (sv.kit && layoutCtl) layoutCtl.setKitchen(sv.kit);
    if (sv.el && elCtl) elCtl.load(sv.el);
    if (sv.scene && leds && m.lighting.scenes[sv.scene]) { const s = $('lighting-scene'); if (s && s.value !== sv.scene) { s.value = sv.scene; s.onchange(); } }
    if (leds) { slider('lt-led', sv.led); slider('lt-room', sv.room); }
    const lvl = m.levels.find((l) => l.id === sv.level);
    if (sv.mode === 'walk') {
      if (mode !== 'walk') setMode('walk');
      if (sv.fov != null) setWalkFov(sv.fov, false);
      if (sv.pos) walk.setPose(new THREE.Vector3(...sv.pos), THREE.MathUtils.degToRad(sv.yaw ?? 0));
      if (sv.pitch != null) walk.pitch = THREE.MathUtils.degToRad(sv.pitch);
      walk._apply();
    } else {
      if (mode !== 'orbit') setMode('orbit');
      if (lvl) setCut(lvl.order, { dollhouse: !!sv.dollhouse });
      camTween = null;
      if (sv.pos) camera.position.set(...sv.pos);
      if (sv.target) orbit.target.set(...sv.target);
      orbit.update();
    }
    light.invalidate();
  };
  const toast = (text) => { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2200); };
  $('share-btn').onclick = async () => {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); toast('Link copied: opens this exact view'); }
    catch {
      const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
      if (ok) toast('Link copied: opens this exact view'); else window.prompt('Copy this link:', url);
    }
  };
  window.__dsgViewer.kitchenPaint = kitchenPaint;
  window.__dsgViewer.share = { url: shareUrl, state: viewState, apply: applyShare };
  // ---- Send my choices (ADR 0089): the design in plain words, for the visitor's own app
  const choiceLabel = (o, v) => (v == null ? 'As designed' : o.labels?.[v] ?? (Object.keys(o.target)[0] === 'solar' ? (v === 'none' ? 'None' : `${v} panels`) : mats.finish(v).label));
  const kitchenSays = () => layoutCtl?.sayKitchen() ?? [], designRows = () => options.filter((o) => styled(o) || o.target?.solar).map((o) => {
    if (kitchenPaint && o === kitchenOpt) return { id: o.id, label: 'Kitchen', value: kitchenSays().join('; ').replace(/^Kitchen cupboards: /, '') || 'As designed', designed: 'As designed' };
    const first = o.target?.site || o.target?.solar ? o.choices[0] : null, d = defs.choices?.[o.id], own = d && o.choices.includes(d) ? d : first; return { id: o.id, label: o.label, value: choiceLabel(o, choices[o.id] ?? first), designed: choiceLabel(o, own) };
  });
  const sendCtl = setupSend({ house: m.start?.title ?? m.property.name, shareUrl, toast, closePanels: () => panelsCtl?.closeAll(), summary: () => {
    const n = layoutCtl?.ownList().length ?? 0, k = elCtl?.items.length ?? 0, extras = [...(k ? [`Sockets and lighting plan: ${k} item${k > 1 ? 's' : ''}`] : []), ...(n ? [`My own furniture: ${n} item${n > 1 ? 's' : ''}`] : []), ...kitchenSays(), (layoutCtl?.view === 'option2' ? layoutCtl.summary() : [])].flat();
    const id = packs.now(); return { style: id === 'designed' ? 'As designed' : packs.styles.find((s) => s.id === id)?.label ?? null, rows: designRows().filter((r) => !(kitchenPaint && r.id === kitchenOpt?.id)), extras };
  } });
  if (sendCtl) window.__dsgViewer.send = sendCtl;
  // ---- decisions checklist (ADR 0091): tapping one flies there with that choice open
  decideCtl = setupDecide({ options, manifest: m, rows: designRows, choices: () => choices, keep: q.get('kiosk') !== '1' && q.get('selftest') !== '1' && q.get('ui') !== '0', closePanels: () => panelsCtl?.closeAll(), send: () => sendCtl?.toggle(true), visit: (place, room, id) => {
    if (kitchenPaint && id === kitchenOpt?.id && window.__dsgViewer.pick) { startKitchen(); return; }
    if (room) { if (mode === 'walk') goToRoom(room); else flyToRoom(room); roomSel.value = room; } else { if (mode !== 'orbit') setMode('orbit'); setCut(null); resetDrone(); }
    $('design').hidden = false; const sel = $('design-body').querySelector(`[data-option="${id}"]`), row = sel?.closest('.design-row'); row?.scrollIntoView({ block: 'center' }); sel?.focus({ preventScroll: true }); row?.classList.add('asked'); setTimeout(() => row?.classList.remove('asked'), 4000);
  } });
  if (decideCtl) {
    window.__dsgViewer.decide = decideCtl; decideCtl.listeners.push((p) => startMenu?.decisions(p)); startMenu?.decisions(decideCtl.progress());
    if (decideCtl.kept && !q.get('design') && !q.get('finish')) { for (const [id, v] of Object.entries(decideCtl.kept.chosen)) { const o = options.find((x) => x.id === id); if (o) await setChoice(o, v); } showDesign(); decideCtl.refresh(); }      // back on this device: the choices made before
  }
  // ---- snapshot camera (ADR 0073): this view as a large labelled PNG; Share on phones that can share files
  const snapCtl = setupSnapshot({ renderer, camera, light, manifest: m, touch, toast });
  if (snapCtl) window.__dsgViewer.snapshot = snapCtl;
  const sharedView = decodeView(location.search);
  if (sharedView) applyShare(sharedView);
  loadSwap().catch((e) => console.warn('Choosing other furniture is left out:', e.message));

  // ---- VR headset mode (ADR 0055): the Enter VR button exists only when WebXR reports a headset (or the emulator)
  vrCtl = setupVR({
    THREE, renderer, scene, camera, walk, light, eyeHeight: camCfg.eye_height_m, setMode, getMode: () => mode, setCut,
    meshes: () => [...meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && o.userData.dsg.kind !== 'glazing' && visibleChain(o)), ground],     // what a controller ray can land on
    setQuality: async (q) => { const opt = options.find((x) => Object.keys(x.target || {})[0] === 'quality'); if (opt) { await setChoice(opt, q); showDesign(); } else await light.setQuality(q); },
    nextPreset: () => { const s = $('lighting-scene'); if (s && s.options.length > 1) { s.selectedIndex = (s.selectedIndex + 1) % s.options.length; s.onchange?.(); } },
  });
  if (vrCtl) window.__dsgViewer.vr = vrCtl;

  // ---- comment pins (ADR 0054): kept in this browser; export / import moves them between people
  commentsCtl = setupComments({
    THREE, camera, canvas, manifest: m, getMode: () => mode, getCut: () => cut, levelOrder: Object.fromEntries(m.levels.map((l) => [l.id, l.order])),
    pickables: () => [...meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && o.userData.dsg.kind !== 'glazing' && visibleChain(o)), ...furn.shown()],
    clipY: () => (cut !== null && dollhouse ? m.levels.find((l) => l.order === cut).ffl_m + DOLL.cutM : null),
    getView: () => viewState(), applyView: (v) => applyShare({ ...v, el: undefined, fur: undefined, wal: undefined, kit: undefined }), setToolActive: toolFor('comments'), requestRender: (ms) => light.requestRender(ms),
  });
  if (commentsCtl) window.__dsgViewer.comments = commentsCtl;

  // ---- info points (ADR 0071): dots with a note, from the property's hotspots.json; More > Info points
  const HS_OCCLUDE = new Set(['wall', 'floor', 'slab', 'ceiling', 'roof', 'dormer_roof', 'gable', 'dormer_cheek', 'stair', 'void_lining', 'door_leaf', 'block']);
  hotspotsCtl = setupHotspots({
    THREE, camera, canvas, manifest: m, getCut: () => cut, levelOrder: Object.fromEntries(m.levels.map((l) => [l.id, l.order])), base: new URL('.', url).href,
    occluders: () => meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && HS_OCCLUDE.has(o.userData.dsg.kind) && visibleChain(o)),
    clipY: () => (cut !== null && dollhouse ? m.levels.find((l) => l.order === cut).ffl_m + DOLL.cutM : null),
    requestRender: (ms) => light.requestRender(ms),
  });
  if (hotspotsCtl) window.__dsgViewer.hotspots = hotspotsCtl;
  // ---- neighbours (ADR 0076): grey massing and roads around the house, More > Neighbours, with the OpenStreetMap credit
  neighboursCtl = setupNeighbours({ scene, manifest: m, groundY: ground.position.y, isExteriorShown: () => exterior.root.visible, requestRender: () => { light.invalidate(); light.requestRender(200); } });
  if (neighboursCtl) window.__dsgViewer.neighbours = neighboursCtl;

  // ---- rough finish costs (ADR 0053): only when the manifest declares a price list (example prices until a real list exists)
  const costDefault = (opt) => {
    const t = opt.target ?? {};
    if (t.floor_family) { const room = Object.keys(m.visual?.floor_category ?? {}).find((r) => m.visual.floor_category[r] === `floor_${t.floor_family}`); return room ? mats.floorFinish(room) : null; }
    if (t.exterior) return mats.surfaceFinish('exterior_wall');
    return t.surface ? mats.surfaceFinish(t.surface) : null;
  };
  setupAbout({ manifest: m, preliminary: (m.label ?? 'PRELIMINARY') === 'PRELIMINARY' });      // what this is, and credits (ADR 0061)
  setupCosts({
    manifest: m, meshes, options, getChoices: () => ({ ...choices }), defaultFinish: costDefault,
    finishLabel: (id) => m.visual?.finishes?.[id]?.label ?? id,
    setChoice: async (opt, v) => { await setChoice(opt, v); showDesign(); },
  }).then((c) => { if (c) window.__dsgViewer.costs = c; });

  // ---- guided tour (ADR 0051): rooms in the property's gallery order, then floor by floor; Play / Pause / Next / Previous; MP4 / WebM recording
  const tourTopBox = new THREE.Box3();
  tour = setupTour({
    THREE, camera, canvas, manifest: m, spawnRooms, levelOrder, roomPose: tourPose, eyeHeight: camCfg.eye_height_m, camCfg,
    galleryRoomIds: () => [...new Set((pvData?.views ?? []).map((v) => v.room).filter((r) => r && r !== 'Exterior'))],
    topY: () => { tourTopBox.makeEmpty(); meshes.forEach((o) => tourTopBox.expandByObject(o)); return tourTopBox.max.y; },
    setMode, getMode: () => mode, setCut, goToRoom, goToStart, light, setRecordSize,
  });
  if (tour) {
    window.__dsgViewer.tour = tour;
    // find the stops in the browser's spare time, in steps of a few milliseconds, so pressing Tour starts at once and nothing stutters
    const todo = [...spawnRooms], idle = window.requestIdleCallback ?? ((fn) => setTimeout(() => fn({ timeRemaining: () => 6 }), 60));
    let steps = null, drawn = renders, quiet = performance.now();
    const warm = (deadline) => {
      const t0 = performance.now();
      if (renders !== drawn) { drawn = renders; quiet = t0; }      // the picture is moving: wait until it has been still for a moment
      if (t0 - quiet < 700) { setTimeout(() => idle(warm), 250); return; }
      while (mode === 'orbit' && !fly && !document.hidden && (steps || todo.length) && deadline.timeRemaining() > 3 && performance.now() - t0 < 6) {
        steps ??= tourPoses.has(todo[0].id) ? [][Symbol.iterator]() : tourPoseSteps(todo[0]);
        if (steps.next().done) { steps = null; todo.shift(); }
      }
      if (steps || todo.length) idle(warm);
      else window.__dsgViewer.tourWarm = true;
    };
    setTimeout(() => idle(warm), 3000);
  }
  // ---- "Continue on your phone" QR code and the sales-suite / TV mode ?kiosk=1 (ADR 0074)
  const handoffCtl = setupHandoff({ shareUrl });
  const kioskCtl = setupKiosk({ tour, handoff: handoffCtl, closePanels: () => { panelsCtl?.closeAll(); $('more-menu').hidden = true; } });
  window.__dsgViewer.handoff = handoffCtl;
  // ---- augmented reality on a phone (ADR 0085): only where the house has the models and the device can open them
  if (defs.ar) window.__dsgViewer.ar = setupAr({ base: new URL('ar/', url), modelSha: m.model.sha256, note: toast });
  // ---- brochure PDF (ADR 0075): cover, floor plans, six tour-stop pictures and the design choices, made in the browser
  const MODE_NAMES = { off: 'Off', essential: 'Essential', furnished: 'Furnished', styled: 'Styled' };
  const brochureCtl = setupBrochure({
    manifest: m, tour, light, touch, toast, windows: planWindows,
    renderStill: (w, h) => renderStill({ renderer, camera, light, before: mirrors }, w, h),
    getView: viewState, setView: applyShare,
    toStart: () => { if (mode !== 'orbit') setMode('orbit'); setCut(null); resetDrone(); light.invalidate(); },
    designRows: () => options.filter((o) => Object.keys(o.target || {})[0] !== 'quality').flatMap((o) => {
      if (kitchenPaint && o === kitchenOpt) return layoutCtl?.kitchenRows() ?? [];      // a row for each part: one line has no room for all of it
      const kind = Object.keys(o.target || {})[0], c = choices[o.id] ?? null;
      const value = kind === 'furniture' ? (MODE_NAMES[c ?? 'off'] ?? c) : kind === 'site' ? mats.finish(c ?? o.choices[0]).label : kind === 'solar' ? solarLabel(c ?? 'none', m.solar) : c ? (o.labels?.[c] ?? mats.finish(c).label) : 'As designed';
      return { label: o.label ?? o.id, value };
    }),
    lighting: () => (leds?.sceneName ? (m.lighting?.scenes?.[leds.sceneName]?.label ?? leds.sceneName) : null),
  });
  window.__dsgViewer.brochure = brochureCtl;
  window.__dsgViewer.kiosk = kioskCtl;
  const toolbarCtl = setupToolbar({ isAuto: () => mode === 'walk' || !!tour?.active, isTour: () => !!tour?.active, onChange: syncHud });      // collapse tab + fade in Walk / on the tour (ADR 0058)
  window.__dsgViewer.toolbar = toolbarCtl;
  if (layoutCtl) window.__dsgViewer.layout = layoutCtl;
  if (elCtl) window.__dsgViewer.electrics = elCtl;
  window.__dsgViewer.roomAtPoint = (level, x, z) => (m.minimap ? roomAt(m.minimap, level, x, z) ?? null : null);

  // ---- help card, keyboard shortcuts and screen readers (ADR 0063). A shortcut presses the button it stands for, so both always do the same.
  const press = (b) => { if (!b || b.hidden) return false; b.click(); return true; };
  const helpCtl = setupHelp({ plain: q.get('ui') !== '0' && q.get('selftest') !== '1' && q.get('kiosk') !== '1', touch, levels: floorsUp, closeOthers: () => panelsCtl?.closeAll() });
  setupShortcuts({
    act: {
      close: () => panelsCtl?.closeAll(), help: () => helpCtl?.toggle(), lights: () => press($('lights-btn')), tour: () => press($('tour-btn')),
      floor: (n) => (tour?.active || fly || held ? false : press(levelButtons.find(([, v]) => v === (n === 0 ? null : floorsUp[n - 1]?.order))?.[0])),
    },
    drone: { orbit, camera, active: () => mode === 'orbit' && !fly && !held && !tour?.active && !vrCtl?.active, start: () => { camTween = null; },
      limits: () => ({ minPolar: orbit.minPolarAngle, maxPolar: orbit.maxPolarAngle, minDist: orbit.minDistance, maxDist: orbit.maxDistance }) },
    isModal: () => !!$('pv-stage') && !$('pv-stage').hidden, isEditing: () => !!layoutCtl?.editing,
  });
  setupMotion(() => { orbit.enableDamping = !calm(); });
  const roomName = new Map((m.rooms ?? spawnRooms).map((r) => [r.id, r.name ?? r.id]));
  setupA11y({ state: () => {
    if (tour?.active || fly) return { mode, floor: undefined, room: null, quiet: true };      // the tour reads out its own captions
    const s = mapState();
    return { mode, floor: cut === null ? null : m.levels.find((l) => l.order === cut)?.name ?? null, room: mode === 'walk' && m.minimap ? roomName.get(roomAt(m.minimap, s.levelId, s.x, s.z)) ?? null : null };
  } });
  // ---- What's new (ADR 0092): for somebody who comes back after an update; "Go and see" uses the same buttons as everybody else
  const seeBtn = { design: null, checklist: 'decide-btn', send: 'send-btn', planner: 'el-btn', sun: 'sun-btn', tour: 'tour-btn', ar: 'ar-btn', stages: 'stages-btn', space: 'space-btn' }, qualityOpt = options.find((o) => Object.keys(o.target || {})[0] === 'quality');
  const newsCtl = setupNews({ manifest: m, base: url, been: !!helpCtl?.been, plain: q.get('ui') !== '0' && q.get('selftest') !== '1' && q.get('kiosk') !== '1', closePanels: () => panelsCtl?.closeAll(),
    can: (see) => (see.startsWith('room:') ? spawnRooms.some((r) => r.id === see.slice(5)) : see === 'realistic' ? !!qualityOpt?.choices.includes('realistic') : see === 'photos' ? !!pv : see === 'start' ? !$('home-btn').hidden : see === 'design' ? options.length > 0 : see === 'outside' || (!!$(seeBtn[see]) && !$(seeBtn[see]).hidden)),
    go: async (see) => {
      if (see.startsWith('room:')) { if (mode === 'walk') goToRoom(see.slice(5)); else flyToRoom(see.slice(5)); roomSel.value = see.slice(5); } else if (see === 'realistic') { await setChoice(qualityOpt, 'realistic'); showDesign(); }
      else if (see === 'photos') pv.open(pv.views[0].id); else if (see === 'start') $('home-btn').click(); else if (see === 'design') $('design').hidden = false; else if (see === 'outside') { if (mode !== 'orbit') setMode('orbit'); setCut(null); resetDrone(); } else $(seeBtn[see]).click();
    } });
  if (newsCtl) { window.__dsgViewer.news = newsCtl; if (!startMenu?.showed || !(await startMenu.available())) newsCtl.first(); }
  if (helpCtl) { window.__dsgViewer.help = helpCtl; if (!startMenu?.showed || !(await startMenu.available())) helpCtl.first(); }       // with a start menu: on first entering Drone or Walk
  // ---- start menu (ADR 0087)
  if (startMenu && await startMenu.available()) {
    window.__dsgViewer.start = startMenu;
    const home = $('home-btn'); home.hidden = false; home.onclick = () => { panelsCtl?.closeAll(); if (tour?.active) tour.end(); startMenu.home(); };
    document.addEventListener('dsg-start', (e) => { if (!e.detail.open) { light.invalidate(); light.requestRender(600); } });
    startMenu.ready({
      applyStyle: (id) => packs.apply(id), styleNow: () => packs.now(), help: () => { helpCtl?.first(); newsCtl?.first(); },
      go: async (where) => {
        if (where === 'walk') { if (mode !== 'walk') setMode('walk'); goToStart(); return; }
        if (mode !== 'orbit') setMode('orbit'); setCut(null); resetDrone();
        if (where === 'design') $('design').hidden = false;
        if (where === 'decide') decideCtl?.toggle(true);
        if (where === 'tour') $('tour-btn').click();
        if (where === 'photos') { if (pv) pv.open(pv.views[0].id); else toast('There are no photos of this house here'); }
      },
    });
  }

  // ---- sun path (ADR 0050)
  const sunPanel = setupSunPanel({ light, manifest: m, closeOthers: () => { const lc = $('lt-card'); if (lc && !lc.hidden) { lc.hidden = true; $('lights-btn')?.classList.remove('active'); } } });
  // ---- sun on the garden (ADR 0077): hours of direct sun per month over the gardens, in the Sun card; north must be confirmed
  sunGarden = setupSunGarden({ scene, manifest: m, groundY: ground.position.y, meshes, touch,
    siteRoots: () => [exterior.root, ...(obs?.items ?? []).map((it) => it.group)], neighbourTris: () => neighbourTriangles(m.neighbours, ground.position.y),
    isExteriorShown: () => exterior.root.visible, setSunDay: (date) => sunPanel?.set({ date }),
    requestRender: () => { light.invalidate(); light.requestRender(200); } });
  if (sunGarden) window.__dsgViewer.sunGarden = sunGarden;
  // ---- sun in each room (ADR 0094): the same shade as the garden's, asked from the glass of every window
  const roomSun = sunGarden && setupRoomSun({ manifest: m, meshes, shade: () => sunGarden.triangles(), closePanels: () => panelsCtl?.closeAll() });
  if (roomSun) window.__dsgViewer.roomSun = roomSun;
  if (solarCtl) window.__dsgViewer.solar = solarCtl;
  if (sunPanel) {
    onSceneChanged = ((prev) => () => { prev(); sunPanel.refresh(); })(onSceneChanged);      // the Night preset has the moon, not the sun
    window.__dsgViewer.sunPanel = sunPanel;
  }

  // ---- Existing / Proposed (ADR 0049): shown only when the property has an existing-state model; New work tints what is new in Proposed
  setupStateToggle({ manifest: m, getView: viewState }).then(({ available }) => {
    if (!available || m.state !== 'proposed') return;
    const nw = setupNewWork({ THREE, scene, meshes, levels: m.levels, getCut: () => cut, requestRender: (ms) => light.requestRender(ms) });
    const b = $('newwork-btn');
    if (!nw.count) return;
    b.hidden = false;
    const label = $('nw-label'), flip = async (v) => { await nw.set(v); b.classList.toggle('active', nw.on); label.hidden = !nw.on; };
    newWorkOff = () => { if (nw.on) flip(false); }; $('nw-off').onclick = newWorkOff; $('lo-reset')?.addEventListener('click', newWorkOff);
    b.onclick = () => flip(!nw.on);
    stateTick = () => nw.update();
    window.__dsgViewer.newWork = nw;
  });
  if (q.get('selftest') === '1') {
    while (!loading.done) await new Promise((r) => setTimeout(r, 50));
    startCalls();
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

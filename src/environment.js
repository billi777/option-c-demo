// Provisional exterior (generic, ADR 0017): what you see through the windows. A grass lawn with natural variation,
// a timber boundary fence, shrubs and trees, a patio behind the house and a path to the front door, under the sky from
// lighting.js. It is a visual placeholder, not a garden design: the plot is the building footprint plus a fixed
// margin, "front" is the side the walk start faces, and a property may override sizes with visual.site.environment
// (plot_margin_m, rear_m, front_m, fence_height_m, fence: false, planting: false). Everything is drawn with
// procedural textures (no downloads), seeded so the same build always looks the same, never collides and never
// changes the building. Quality tier: Performance = smaller textures, fewer plants, no foliage shadows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildFrontGarden, onFrontGarden } from './frontgarden.js';
import { rng } from './noise.js';                 // mulberry32: deterministic, the same build always gets the same garden
import { foliageMaterials, treeGeometry, shrubGeometry, hedgeGeometry, keepOutOfAO } from './foliage.js';
import { loadPlants, plantKinds } from './plants.js';
import { closeYards, grassPicture, grassBlades, lawnMaterial, siteUniforms, treeline, weathered } from './lawn.js';

function canvasTexture(size, draw, { repeat = null, colour = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.repeat.set(...repeat);
  return t;
}

const grassTex = (S, seed) => { const t = new THREE.CanvasTexture(grassPicture(S, seed)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };

const bumpTex = (S, r) => canvasTexture(S, (g) => {
  g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S);
  g.lineWidth = Math.max(1, S / 600);
  for (let i = 0; i < S * 20; i++) {
    const x = r() * S, y = r() * S, l = 80 + r() * 150, len = 3 + r() * 6;
    g.strokeStyle = `rgba(${l},${l},${l},0.6)`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - len); g.stroke();
  }
}, { colour: false });

// 2 x 2 concrete flags, 600 mm each, worn at the edges, with recessed joints: [colour, height]
const pavingTex = (S, r, height) => canvasTexture(S, (g) => {
  const n = 2, f = S / n, j = Math.max(2, S / 85);
  g.fillStyle = height ? 'rgb(60,60,60)' : 'rgb(88,86,80)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
    const l = height ? 205 + r() * 22 : 138 + r() * 30, x = i * f + j / 2, y = k * f + j / 2, w = f - j;
    g.fillStyle = height ? 'rgb(140,140,140)' : `rgb(${l * 0.82},${l * 0.81},${l * 0.78})`; g.fillRect(x, y, w, w);
    g.fillStyle = height ? `rgb(${l},${l},${l})` : `rgb(${l},${l - 2},${l - 7})`; g.fillRect(x + j * 0.45, y + j * 0.45, w - j * 0.9, w - j * 0.9);
  }
  for (let i = 0; i < S * 26; i++) {
    const l = height ? 90 + r() * 165 : 84 + r() * 130, d = 0.6 + r() * 2.2;
    g.fillStyle = `rgba(${l},${l},${l - 4},${height ? 0.22 : 0.2})`; g.fillRect(r() * S, r() * S, d, d);
  }
}, { colour: !height, aniso: 16 });

const fenceTex = (S, r) => canvasTexture(S, (g) => {     // closeboard, 14 boards per 1.8 m: weathered brown going grey, each its own shade, with grain, knots and a dark gap between them
  const n = 14, w = S / n, gap = Math.max(1, S * 0.0035);
  for (let i = 0; i < n; i++) {
    const l = 0.74 + r() * 0.44, grey = r(), x0 = i * w;
    g.fillStyle = `rgb(${(126 - grey * 10) * l},${(103 + grey * 2) * l},${(80 + grey * 14) * l})`; g.fillRect(x0, 0, w + 1, S);
    for (let k = 0; k < 16; k++) {
      const dark = r() < 0.62; g.strokeStyle = dark ? `rgba(52,39,28,${0.10 + r() * 0.22})` : `rgba(190,176,156,${0.05 + r() * 0.13})`; g.lineWidth = Math.max(0.6, S * (0.0006 + r() * 0.0016));
      const x = x0 + r() * w, b = (r() - 0.5) * w * 0.25; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + b, S * 0.33, x - b, S * 0.66, x, S); g.stroke();
    }
    if (r() < 0.6) { const y = r() * S, x = x0 + w * (0.3 + r() * 0.4); g.fillStyle = 'rgba(48,33,22,0.55)'; g.beginPath(); g.ellipse(x, y, w * 0.10, w * 0.17, 0, 0, 7); g.fill(); }
    const s = g.createLinearGradient(0, S, 0, S * 0.72); s.addColorStop(0, 'rgba(38,36,28,0.45)'); s.addColorStop(1, 'rgba(38,36,28,0)'); g.fillStyle = s; g.fillRect(x0, S * 0.72, w, S * 0.28);
    g.fillStyle = 'rgba(18,13,9,0.85)'; g.fillRect(x0, 0, gap, S); g.fillStyle = 'rgba(214,202,182,0.22)'; g.fillRect(x0 + gap, 0, gap, S);
  }
});

/** Shadow blur works in every browser (canvas filters do not): draw `paint` off the canvas and let its soft shadow fall on it. */
const softly = (g, S, blur, colour, paint) => { g.save(); g.shadowColor = colour; g.shadowBlur = blur; g.shadowOffsetX = S * 2; g.translate(-S * 2, 0); g.fillStyle = g.strokeStyle = colour; paint(g); g.restore(); };

const TREE_TINTS = [0xffffff, 0xf4f2e2, 0xdfe6d6, 0xfff3d6, 0xe8ecd8, 0xd3dccb], SHRUB_TINTS = [0xffffff, 0xe6efe0, 0xf3efd8, 0xdde8d4];
/** Woods round about: a loose belt of trees far off, thicker in some places than in others, always the same. */
function skyline(centre, high) {
  const r = rng(91), out = [], rows = high ? 3 : 2;
  for (let k = 0; k < rows; k++) for (let a = 0; a < 6.2832;) {                     // rows of trees standing close, their feet behind the rise of the field
    const d = 118 + 26 * Math.sin(a * 2 + 0.7) + 14 * Math.sin(a * 5 + 2.1) + k * 11 + r() * 5, s = 0.72 + 0.22 * Math.sin(a * 7 + k * 2) + r() * 0.5; out.push({ x: centre.x + Math.sin(a) * d, z: centre.z + Math.cos(a) * d, y: -2.3 * s - r() * 0.6, s: s * 1.05, sy: 0.80 + r() * 0.3, rot: r() * 6.283, tint: r() }); a += ((3.4 + r() * 3.2) * (high ? 1 : 1.35)) / d;
  }
  return out.sort((p, q) => Math.hypot(p.x - centre.x, p.z - centre.z) - Math.hypot(q.x - centre.x, q.z - centre.z));      // near ones first: what stands behind them is not drawn twice
}

export function buildExterior({ scene, ground, box, manifest, tier = 'high', siteMaterial = null, base = null, changed = () => {}, anisotropy = 4 }) {
  const root = new THREE.Group();
  root.name = 'exterior';
  scene.add(root);
  const cfg = { plot_margin_m: 6.5, rear_m: 13, front_m: 7, fence_height_m: 1.8, fence: true, planting: true,
    ...(manifest.visual?.site?.environment || {}) };
  const high = tier === 'high';
  const gy = ground.position.y;
  const floorY = manifest.levels?.[0]?.ffl_m ?? 0;
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  // "front": the side the property's front garden is on; without one, the side the walk start faces towards the house from (a state whose
  // walk starts at a back door would otherwise get its patio in front of the house)
  const ws = manifest.walk_start?.position, side = manifest.site?.front_garden?.front?.normal;
  let fx = 0, fz = 1;
  if (side) { fx = side[0]; fz = side[2]; } else if (ws) {
    const dx = ws[0] - centre.x, dz = ws[2] - centre.z;
    if (Math.abs(dx) > Math.abs(dz)) { fx = Math.sign(dx); fz = 0; } else { fx = 0; fz = Math.sign(dz) || 1; }
  }
  // local frame: u across the plot, v towards the front; origin at the footprint centre, ground level
  const frame = new THREE.Group();
  frame.position.set(centre.x, 0, centre.z);
  frame.rotation.y = Math.atan2(fx, fz);
  root.add(frame);
  const halfU = (fx ? size.z : size.x) / 2, halfV = (fx ? size.x : size.z) / 2;
  const plot = { u0: -halfU - cfg.plot_margin_m, u1: halfU + cfg.plot_margin_m, vRear: -halfV - cfg.rear_m, vFront: halfV + cfg.front_m };
  const r = rng(20261202);
  const bnd = manifest.site?.boundary ?? null;
  const fg = manifest.site?.front_garden ?? null;      // the property's own front (ADR 0069) replaces the generic path to the door
  const disposables = [], greenery = { kinds: null, sharp: null, waiting: Promise.resolve() };      // the grown plants (plants.js), once they are here
  let gone = false;
  const keep = (x) => { disposables.push(x); return x; };

  // ---- the site from above: red = open grass, green = how close something standing on the ground is (soft contact shade); shared by lawn, blades and paving
  const u = siteUniforms(), touch = !high || matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).get('touch') === '1';
  const gain = Math.max(1, 1 / (manifest.defaults?.look?.exposure ?? 1)); u.uGain.value = gain;      // a look with a low exposure (bright rooms) would leave the garden dark
  const siteMap = (() => {
    const N = high ? 1024 : 512, span = 64, x0 = centre.x - span / 2, z0 = centre.z - span / 2, k = N / span, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), P = (x, z) => [(x - x0) * k, (z - z0) * k];
    const poly = (gg, pts) => { gg.beginPath(); pts.forEach(([x, z], i) => { const q = P(x, z); if (i) gg.lineTo(...q); else gg.moveTo(...q); }); gg.closePath(); gg.fill(); };
    const low = manifest.levels?.find((l) => l.order === 0)?.id, plan = manifest.minimap?.levels?.[low];
    const house = [...(plan?.rooms ?? []).flatMap((q) => q.polys), ...(plan?.walls ?? []),
      ...(manifest.openings ?? []).filter((o) => o.level === low && o.normal && o.width_m && o.thickness_m).map((o) => { const n = [o.normal[0], o.normal[2]], t = [-n[1], n[0]], w = o.width_m / 2, d = o.thickness_m / 2; return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [o.center[0] + t[0] * p + n[0] * q, o.center[2] + t[1] * p + n[1] * q]); })];      // doorways too: no grass on a threshold
    const obs = (manifest.site?.outbuildings ?? []).map((o) => { const [w, d] = o.size_mm.map((v) => v / 2000), a = THREE.MathUtils.degToRad(o.rotation_deg ?? 0), cs = Math.cos(a), sn = Math.sin(a); return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [o.centre[0] + p * cs + q * sn, o.centre[2] - p * sn + q * cs]); });
    const flat = (fg?.surfaces ?? []).map((f) => f.polygon.map((p) => [p[0], p[2]])), parts = (fg?.parts ?? []).map((p) => { const a = THREE.MathUtils.degToRad(p.yaw_deg), cs = Math.cos(a), sn = Math.sin(a), w = p.size[0] / 2, d = p.size[2] / 2; return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => [p.centre[0] + x * cs + z * sn, p.centre[2] - x * sn + z * cs]); });
    g.fillStyle = '#f00'; g.fillRect(0, 0, N, N);
    const map = { x0, z0, span, lines: [], hard: [], finish() {
      g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000';
      for (const q of [...house, ...obs, ...flat, ...map.hard]) poly(g, q);
      const px = g.getImageData(0, 0, N, N); if (closeYards(px.data, N, N, k * k)) g.putImageData(px, 0, 0);      // the floor of a bay is no lawn
      g.globalCompositeOperation = 'lighter';
      const stands = (gg) => { for (const q of [...house, ...obs, ...parts]) poly(gg, q); gg.lineWidth = 0.12 * k; for (const [a, b] of map.lines) { gg.beginPath(); gg.moveTo(...P(...a)); gg.lineTo(...P(...b)); gg.stroke(); } };
      softly(g, N, 0.75 * k, 'rgb(0,150,0)', stands); softly(g, N, 0.22 * k, 'rgb(0,120,0)', stands);
      const t = keep(new THREE.CanvasTexture(c)); t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; u.uSite.value = t; u.uSiteBox.value.set(x0, z0, span, span);
    } };
    return map;
  })();
  // ---- lawn: the existing ground plane gets a real grass material; colour and patches come from the place, not from a repeating picture
  const S = high ? 1024 : 512;
  const lawnMap = keep(grassTex(S, 11)), lawnBump = keep(bumpTex(S, rng(12)));
  lawnBump.repeat.set(1800 / 1.6, 1800 / 1.6);
  const gGeo = new THREE.PlaneGeometry(1800, 1800, 1, 1);
  ground.geometry.dispose();
  ground.geometry = gGeo;
  const oldMat = ground.material;
  ground.material = lawnMaterial(u, { map: lawnMap, bump: lawnBump, keep });
  ground.userData.exteriorOldMaterial = oldMat;
  {
    const c = [[plot.u0, plot.vRear], [plot.u1, plot.vFront]].map(([a, b]) => [centre.x + a * fz + b * fx, centre.z - a * fx + b * fz]), b2 = bnd?.polygon;
    const xs = b2 ? b2.map((p) => p[0]) : c.map((p) => p[0]), zs = b2 ? b2.map((p) => p[2]) : c.map((p) => p[1]);
    u.uPlot.value.set(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)); u.uMow.value.set(Math.abs(fz), Math.abs(fx));
  }

  // ---- patio behind the house (extends 0.6 m under the footprint edge so a notched rear never leaves a gap)
  const patioTop = Math.min(gy + 0.2, floorY - 0.06);
  const pavingMat = weathered(keep(new THREE.MeshStandardMaterial({ map: keep(pavingTex(high ? 512 : 256, rng(31))), bumpMap: keep(pavingTex(high ? 512 : 256, rng(31), true)), bumpScale: 2.2, roughness: 0.82, envMapIntensity: 0.7 })), u);
  const world = (a, b) => [centre.x + a * fz + b * fx, centre.z - a * fx + b * fz];       // plot frame (across, towards the front) -> x, z
  const slab = (u0, u1, v0, v1, top) => {
    const w = u1 - u0, d = v1 - v0, h = Math.max(0.05, top - gy);
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;           // 600 mm flags (the texture holds two): world-scaled on the top face
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.2, uv.getY(i) * d / 1.2);
    const m = new THREE.Mesh(geo, pavingMat);
    m.position.set((u0 + u1) / 2, gy + h / 2, (v0 + v1) / 2);
    m.receiveShadow = true; m.castShadow = false;
    m.userData.site = 'patio';
    siteMap.hard.push([world(u0, v0), world(u1, v0), world(u1, v1), world(u0, v1)]);
    frame.add(m);
    return m;
  };
  slab(-halfU, halfU, -halfV - 3.4, -halfV + 0.6, patioTop);
  // path from the entrance to the front boundary (1.0 m wide), centred on the walk start
  const lateral = ws ? (ws[0] - centre.x) * fz - (ws[2] - centre.z) * fx : 0;
  if (ws && !fg) slab(lateral - 0.5, lateral + 0.5, halfV - 0.2, plot.vFront, Math.min(gy + 0.1, floorY - 0.1));

  if (fg) buildFrontGarden(fg, { root, gy, high, rng, canvasTexture, keep, siteMaterial, weather: (m, o) => weathered(m, u, o), rooms: (manifest.minimap?.levels?.[manifest.levels?.find((l) => l.order === 0)?.id]?.rooms ?? []).flatMap((r) => r.polys) });

  // garden paths from the site data (outbuilding patio to the house patio): oriented paved strips in world space
  for (const p of manifest.site?.paths ?? []) {
    const a = p.polygon, w = Math.hypot(a[0][0] - a[3][0], a[0][2] - a[3][2]), len = Math.hypot(a[1][0] - a[0][0], a[1][2] - a[0][2]);
    const geo = new THREE.BoxGeometry(w, 0.05, len);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.2, uv.getY(i) * len / 1.2);
    const m = new THREE.Mesh(geo, pavingMat);
    m.position.set((a[0][0] + a[2][0]) / 2, gy + 0.025, (a[0][2] + a[2][2]) / 2);
    m.rotation.y = Math.atan2(a[1][0] - a[0][0], a[1][2] - a[0][2]);
    m.receiveShadow = true; m.userData.site = 'path';
    siteMap.hard.push(a.map((q) => [q[0], q[2]]));
    root.add(m);
  }

  // ---- fence: closeboard panels on the sides and rear, 1.8 m posts every 1.8 m
  const stats = { shrubs: 0, trees: 0, fenceM: 0, posts: 0, boundary: !!bnd };
  if (cfg.fence) {
    const boards = [], posts = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    /** One straight run between two points (x, z): feather-edge boards on a gravel board, a capping rail, and a post every 1.8 m. */
    const run = (a, b, H) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), turn = q.setFromAxisAngle(up, Math.atan2(-dz, dx)).clone(), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const box = (w, h, d, y, list, uk) => { const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uk[0], uk[2] + uv.getY(i) * uk[1]); geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(mid[0], gy + y, mid[1]), turn, one)); list.push(geo); };
      box(len, H - 0.19, 0.035, 0.15 + (H - 0.19) / 2, boards, [len / 1.8, 0.9, 0.05]); box(len, 0.15, 0.05, 0.075, posts, [len / 2, 0.1, 0]); box(len, 0.04, 0.075, H - 0.02, posts, [len / 2, 0.05, 0]);
      const n = Math.max(2, Math.round(len / 1.8) + 1);
      for (let i = 0; i < n; i++) { const t = i / (n - 1), geo = new THREE.BoxGeometry(0.1, H + 0.12, 0.1); geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(a[0] + dx * t, gy + (H + 0.12) / 2, a[1] + dz * t), turn, one)); posts.push(geo); }
      siteMap.lines.push([a, b]); stats.fenceM += len; stats.posts += n;
    };
    if (bnd) {
      // provisional site boundary (ADR 0023): fence every edge that is not marked open (the street frontage)
      const Hb = (manifest.site.garden?.fence_height_mm ?? cfg.fence_height_m * 1000) / 1000;
      bnd.edges.forEach((e, i) => { if (e.open) return; const a = bnd.polygon[i], b = bnd.polygon[(i + 1) % bnd.polygon.length]; run([a[0], a[2]], [b[0], b[2]], Hb); });
    } else {
      const H = cfg.fence_height_m;
      run(world(plot.u0, plot.vRear), world(plot.u1, plot.vRear), H);                // rear
      run(world(plot.u0, plot.vRear), world(plot.u0, plot.vFront), H);               // sides
      run(world(plot.u1, plot.vRear), world(plot.u1, plot.vFront), H);
    }
    const map = keep(fenceTex(high ? 1024 : 256, rng(41))), bump = high ? keep(fenceTex(512, rng(41))) : null;
    const boardMat = keep(new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2.5, roughness: 0.88, envMapIntensity: 0.6 })), postMat = keep(new THREE.MeshStandardMaterial({ map, color: 0xb0a494, roughness: 0.92, envMapIntensity: 0.6 }));
    for (const [list, mat] of [[boards, boardMat], [posts, postMat]]) {
      const m = new THREE.Mesh(mergeGeometries(list, false), mat); list.forEach((x) => x.dispose());
      m.castShadow = true; m.receiveShadow = true; m.userData.site = 'fence'; root.add(m);
    }
  }

  // ---- planting: shrubs along the fence, a front hedge, trees beyond the boundary
  if (cfg.planting) {
    const { leaves, bark } = foliageMaterials({ high, keep, gain: Math.sqrt(gain) });
    const density = high ? (touch ? 0.6 : 1) : 0.4;
    const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), upv = new THREE.Vector3(0, 1, 0), tmp = new THREE.Color();
    const greens = [0xe6f0d2, 0xffffff, 0xd2e6c0, 0xfff6cf, 0xdcf0c4, 0xc8dcc0];              // gentle tints over the leaves' own green
    /** Plants of one kind (x, z on the ground, s = scale): one draw call for all their leaves. */
    const plant = (geo, mat, specs, parent, castShadow, tinted = true) => {
      const mesh = keep(new THREE.InstancedMesh(geo, mat, specs.length));
      specs.forEach((p, i) => {
        q.setFromAxisAngle(upv, p.rot);
        mesh.setMatrixAt(i, mat4.compose(pos.set(p.x, gy, p.z), q, sc.set(p.s, p.s * (p.sy ?? 1), p.s)));
        if (tinted) mesh.setColorAt(i, tmp.setHex(greens[Math.floor(p.tint * greens.length)]));
      });
      mesh.castShadow = castShadow; mesh.receiveShadow = true; mesh.userData.site = 'planting';
      if (mat === leaves) keepOutOfAO(mesh);
      parent.add(mesh);
      return mesh;
    };
    const inset = 0.7, shrubs = [];
    const nS = high ? 14 : 6;
    const edge = (n, f) => { for (let i = 0; i < n; i++) f(r(), i); };
    const wshrubs = [];                         // world-space shrubs (site boundary), x/z in glTF metres
    const obRects = (manifest.site?.outbuildings ?? []).map((o) => ({ x: o.centre[0], z: o.centre[2], rad: Math.hypot(o.size_mm[0], o.size_mm[1]) / 2000 + 1.4 }));
    const houseBox = { x0: box.min.x - 0.6, x1: box.max.x + 0.6, z0: box.min.z - 0.6, z1: box.max.z + 0.6 };
    const blocked = (x, z) => obRects.some((o) => Math.hypot(x - o.x, z - o.z) < o.rad) || (x > houseBox.x0 && x < houseBox.x1 && z > houseBox.z0 && z < houseBox.z1);
    let kept = 0;
    if (bnd) {
      // restrained planting: a soft border of shrubs just inside each fenced edge, with gaps (clear of the garden room)
      const cen = bnd.polygon.reduce((a, p) => [a[0] + p[0] / bnd.polygon.length, a[1] + p[2] / bnd.polygon.length], [0, 0]);
      bnd.edges.forEach((e, i) => {
        if (e.open) return;
        const a = bnd.polygon[i], b = bnd.polygon[(i + 1) % bnd.polygon.length];
        const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
        let nx = -dz / len, nz = dx / len;
        if ((cen[0] - a[0]) * nx + (cen[1] - a[2]) * nz < 0) { nx = -nx; nz = -nz; }
        // the same candidates in both tiers; Performance keeps every other one, so High always has at least as many plants (and
        // more whenever there are two or more), instead of a different random draw that can come out the other way round
        for (let d = 1.2; d < len - 0.8; d += 1.7 + r() * 1.6) {
          if (r() < 0.22) continue;
          const off = 0.55 + r() * 0.5, x = a[0] + dx * d / len + nx * off, z = a[2] + dz * d / len + nz * off;
          if (blocked(x, z)) continue;
          { const s = 0.34 + r() * 0.36, sh = { x, z, s, sy: 0.9 + r() * 0.3, rot: r() * 6, tint: r() }; if (high || kept++ % 2 === 0) wshrubs.push(sh); }
        }
      });
    } else {
    edge(nS, (t) => shrubs.push({ u: plot.u0 + inset + r() * 0.5, v: plot.vRear + (plot.vFront - plot.vRear) * 0.15 + t * (plot.vFront - plot.vRear) * 0.8, y: 0.45, s: 0.7 + r() * 0.7, sy: 0.8, rot: r() * 6 }));
    edge(nS, (t) => shrubs.push({ u: plot.u1 - inset - r() * 0.5, v: plot.vRear + (plot.vFront - plot.vRear) * 0.15 + t * (plot.vFront - plot.vRear) * 0.8, y: 0.45, s: 0.7 + r() * 0.7, sy: 0.8, rot: r() * 6 }));
    edge(nS, (t) => shrubs.push({ u: plot.u0 + 1.5 + t * (plot.u1 - plot.u0 - 3), v: plot.vRear + inset + r() * 0.5, y: 0.5, s: 0.8 + r() * 0.8, sy: 0.85, rot: r() * 6 }));
    }
    // front hedge with a gap for the path
    const lat = lateral;
    // front hedge: clipped runs of leaves, split around the path
    const hedgeRuns = bnd ? [] : [[plot.u0, lat - 1.0], [lat + 1.0, plot.u1]].filter(([a, b]) => b - a > 0.5);
    if (hedgeRuns.length) {
      const geo = mergeGeometries(hedgeRuns.map(([a, b], i) => hedgeGeometry(71 + i, b - a, 1.3, 0.8, density).translate((a + b) / 2, 0, plot.vFront - 0.45)), false);
      const hm = keepOutOfAO(new THREE.Mesh(geo, leaves)); hm.position.y = gy;
      hm.castShadow = high; hm.receiveShadow = true; hm.userData.site = 'planting'; frame.add(hm);
      siteMap.lines.push(...hedgeRuns.map(([a, b]) => [world(a, plot.vFront - 0.45), world(b, plot.vFront - 0.45)]));
    }
    const all = [...wshrubs, ...shrubs.map((p) => { const [x, z] = world(p.u, p.v); return { x, z, s: p.s * 0.72, sy: 1, rot: p.rot, tint: r() }; }),
      // a few taller specimen shrubs near the rear corners
      ...(bnd ? [] : [[plot.u0 + 2.2, plot.vRear + 2.0, 1.15, 1.35], [plot.u1 - 2.4, plot.vRear + 1.8, 1.05, 1.4]].map(([a, b, k, sy]) => { const [x, z] = world(a, b); return { x, z, s: k, sy, rot: r() * 6, tint: r() }; }))];
    stats.shrubs = all.length + hedgeRuns.length;
    const drawnShrubs = () => { if (all.length) plant(shrubGeometry(62, density), leaves, all, root, high); };
    // trees outside the boundary, on the rear and sides: two different trees, turned and sized so that no two look alike
    const nT = high ? 9 : 4;
    const trees = [];
    for (let i = 0; i < nT; i++) {
      const side = i % 3;
      const t = (i + 0.5) / nT;
      const u = side === 0 ? plot.u0 + (plot.u1 - plot.u0) * t + (r() - 0.5) * 3
        : side === 1 ? plot.u0 - 4 - r() * 8 : plot.u1 + 4 + r() * 8;
      const v = side === 0 ? plot.vRear - 4 - r() * 8 : plot.vRear + (plot.vFront - plot.vRear) * (0.2 + 0.7 * r());
      const [x, z] = world(u, v);
      trees.push({ x, z, s: 0.78 + r() * 0.42, sy: 0.92 + r() * 0.2, rot: r() * 6, tint: r() });
    }
    // a tree never stands on the front garden, the pavement or the road
    const standing = fg ? trees.filter((t) => !onFrontGarden(fg, t.x, t.z, 1.5)) : trees;
    const kinds = high && !touch ? 2 : 1;
    const drawnTrees = () => {
      for (let k = 0; k < kinds; k++) {
        const here = standing.filter((_, i) => i % kinds === k); if (!here.length) continue;
        const g = treeGeometry(81 + k * 7, density);
        plant(g.leaves, leaves, here, root, high); plant(g.wood, bark, here, root, high, false);
      }
    };
    // plants grown of real leaves where this build has them (ADR 0106), the drawn ones where it has not
    const expected = base && manifest.defaults?.plants;
    if (!expected) { drawnShrubs(); drawnTrees(); }
    else greenery.waiting = loadPlants(base, true, anisotropy).then((sets) => {
      if (gone) return; const kindsNow = plantKinds(sets, keep, gain); if (!kindsNow?.tree || !kindsNow.shrub) { drawnShrubs(); drawnTrees(); changed(); return; }
      greenery.kinds = kindsNow; if (all.length) root.add(kindsNow.shrub.mesh(all, gy, { size: 1.05, tints: SHRUB_TINTS })); if (standing.length) root.add(kindsNow.tree.mesh(standing, gy, { size: 0.92, tints: TREE_TINTS }));
      if (cfg.backdrop !== false) { const wood = root.getObjectByName('treeline'); if (wood) wood.visible = false; const far = kindsNow.tree.mesh(skyline(centre, high), gy, { tints: TREE_TINTS, cast: false }); far.name = 'plants:skyline'; far.userData.site = 'backdrop'; root.add(far); }
      root.updateMatrixWorld(true); changed();
    });
    stats.trees = standing.length;
    if (cfg.backdrop !== false) root.add(keepOutOfAO(treeline({ high, keep, centre, groundY: gy })));
  }
  siteMap.finish(); root.userData.site = u;
  if (high) root.add(keepOutOfAO(grassBlades(u, { count: touch ? 6000 : 26000, radius: touch ? 5.5 : 8.5, groundY: gy, keep })));
  frame.traverse((o) => { o.matrixAutoUpdate = true; });
  root.updateMatrixWorld(true);
  ground.updateMatrixWorld(true);

  const api = {
    root, stats, tier, plot, front: [fx, fz], site: u, greenery,
    /** Realistic asks for the sharp pictures of the plants; High goes back to the small ones. */
    async sharpPlants(on) { await greenery.waiting; if (!greenery.kinds || greenery.sharp === on) return; greenery.sharp = on; const sets = await loadPlants(base, !on, anisotropy); if (!sets || gone || greenery.sharp !== on) return; for (const [k, v] of Object.entries(greenery.kinds)) v.use(sets[k].tex); changed(); },
    dispose() {
      gone = true;
      scene.remove(root);
      root.traverse((o) => { o.geometry?.dispose?.(); });
      for (const d of disposables) {
        d.map?.dispose?.(); d.bumpMap?.dispose?.(); d.dispose?.();
      }
      ground.geometry.dispose();
    },
    textureBytes: () => (S * S * 4 * 2 + (high ? 512 : 256) ** 2 * 8 + (high ? 256 : 128) ** 2 * 4) * 1.33,
  };
  root.userData.garden = api;
  return api;
}

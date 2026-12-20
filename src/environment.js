// Provisional exterior (generic, ADR 0017): what you see through the windows. A grass lawn with natural variation,
// a timber boundary fence, shrubs and trees, a patio behind the house and a path to the front door, under the sky from
// lighting.js. It is a visual placeholder, not a garden design: the plot is the building footprint plus a fixed
// margin, "front" is the side the walk start faces, and a property may override sizes with visual.site.environment
// (plot_margin_m, rear_m, front_m, fence_height_m, fence: false, planting: false). Everything is drawn with
// procedural textures (no downloads), seeded so the same build always looks the same, never collides and never
// changes the building. Quality tier: Performance = smaller textures, fewer plants, no foliage shadows.
import * as THREE from 'three';
import { buildFrontGarden, onFrontGarden } from './frontgarden.js';

const rng = (seed) => () => {                       // mulberry32: deterministic
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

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

const grassTex = (S, r) => canvasTexture(S, (g) => {
  g.fillStyle = 'rgb(86,112,52)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < S * 1.4; i++) {                    // soft blotches
    const x = r() * S, y = r() * S, rad = 6 + r() * 26, l = r();
    g.fillStyle = `rgba(${60 + l * 50},${86 + l * 50},${34 + l * 24},0.16)`;
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { g.beginPath(); g.arc(x + dx, y + dy, rad, 0, 7); g.fill(); }
  }
  g.lineWidth = Math.max(1, S / 700);
  for (let i = 0; i < S * 26; i++) {                     // blades
    const x = r() * S, y = r() * S, l = r(), len = 3 + r() * 7, a = -1.57 + (r() - 0.5) * 1.1;
    g.strokeStyle = `rgba(${52 + l * 70},${82 + l * 80},${28 + l * 34},0.55)`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
}, { aniso: 16 });

const bumpTex = (S, r) => canvasTexture(S, (g) => {
  g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S);
  g.lineWidth = Math.max(1, S / 600);
  for (let i = 0; i < S * 20; i++) {
    const x = r() * S, y = r() * S, l = 80 + r() * 150, len = 3 + r() * 6;
    g.strokeStyle = `rgba(${l},${l},${l},0.6)`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - len); g.stroke();
  }
}, { colour: false });

const pavingTex = (S, r) => canvasTexture(S, (g) => {   // 2 x 2 flags, 600 mm each
  const n = 2, f = S / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const l = 150 + r() * 26;
    g.fillStyle = `rgb(${l},${l - 2},${l - 6})`;
    g.fillRect(i * f, j * f, f, f);
  }
  for (let i = 0; i < S * 14; i++) {
    const l = 110 + r() * 110;
    g.fillStyle = `rgba(${l},${l},${l - 5},0.18)`; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  g.strokeStyle = 'rgb(96,96,92)'; g.lineWidth = Math.max(2, S / 70);
  for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * f, 0); g.lineTo(i * f, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * f); g.lineTo(S, i * f); g.stroke(); }
});

const fenceTex = (S, r) => canvasTexture(S, (g) => {     // closeboard, 6 boards per 1.8 m
  const n = 6, w = S / n;
  for (let i = 0; i < n; i++) {
    const l = 0.82 + r() * 0.3;
    g.fillStyle = `rgb(${128 * l},${98 * l},${68 * l})`; g.fillRect(i * w, 0, w, S);
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = `rgba(60,42,26,${0.1 + r() * 0.16})`; g.lineWidth = 1;
      const x = i * w + r() * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 6, S); g.stroke();
    }
    g.fillStyle = 'rgba(30,20,12,0.5)'; g.fillRect(i * w, 0, 2, S);
  }
});

const leafTex = (S, r) => canvasTexture(S, (g) => {
  g.fillStyle = 'rgb(150,150,150)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < S * 2; i++) {
    const l = 40 + r() * 215;
    g.fillStyle = `rgba(${l},${l},${l},0.7)`;
    g.beginPath(); g.ellipse(r() * S, r() * S, 2 + r() * 5, 1.5 + r() * 3, r() * 3, 0, 7); g.fill();
  }
});

// low-frequency value noise (0..1) for large-scale lawn colour variation
const valueNoise = (seed) => {
  const g = new Float32Array(64 * 64); const r = rng(seed);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x, y) => g[((y & 63) << 6) | (x & 63)];
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
};

function blobGeometry(detail, seed, [sx, sy, sz]) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position, n = valueNoise(seed), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.78 + 0.42 * n(v.x * 2.3 + 9, v.y * 2.3 + v.z * 1.7 + 9);
    p.setXYZ(i, v.x * sx * k, v.y * sy * k, v.z * sz * k);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildExterior({ scene, ground, box, manifest, tier = 'high', siteMaterial = null }) {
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
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ---- lawn: the existing ground plane gets a real grass material with large-scale colour variation
  const S = high ? 1024 : 512;
  const lawnMap = keep(grassTex(S, rng(11)));
  lawnMap.repeat.set(900 / 1.6, 900 / 1.6);
  const lawnBump = keep(bumpTex(S, rng(12)));
  lawnBump.repeat.copy(lawnMap.repeat);
  const gGeo = new THREE.PlaneGeometry(900, 900, 120, 120);
  const gp = gGeo.attributes.position, colours = new Float32Array(gp.count * 3), nz = valueNoise(5), tmp = new THREE.Color();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), y = gp.getY(i);
    const a = nz(x / 14 + 20, y / 14 + 20), b = nz(x / 4 + 7, y / 4 + 7);
    const dry = Math.max(0, a - 0.55) * 1.4;                         // pale patches
    const stripe = 1 + (Math.floor((y + 450) / 1.3) % 2 ? 0.07 : -0.05) * Math.max(0, 1 - Math.hypot(x, y) / 60);  // mown
    tmp.setRGB((0.88 + 0.2 * b - 0.06 * a + dry * 0.25) * stripe, (0.95 + 0.1 * b - 0.05 * a + dry * 0.18) * stripe, (0.8 + 0.12 * b - dry * 0.1) * stripe);
    colours.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  gGeo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  gGeo.setAttribute('uv', gGeo.attributes.uv);
  ground.geometry.dispose();
  ground.geometry = gGeo;
  const oldMat = ground.material;
  ground.material = keep(new THREE.MeshStandardMaterial({ map: lawnMap, bumpMap: lawnBump, bumpScale: 1.2,
    vertexColors: true, roughness: 0.98, metalness: 0, envMapIntensity: 0.55 }));
  ground.userData.exteriorOldMaterial = oldMat;

  // ---- patio behind the house (extends 0.6 m under the footprint edge so a notched rear never leaves a gap)
  const patioTop = Math.min(gy + 0.2, floorY - 0.06);
  const pavingMap = keep(pavingTex(high ? 512 : 256, rng(31)));
  const pavingMat = keep(new THREE.MeshStandardMaterial({ map: pavingMap, roughness: 0.85, envMapIntensity: 0.6 }));
  const slab = (u0, u1, v0, v1, top) => {
    const w = u1 - u0, d = v1 - v0, h = Math.max(0.05, top - gy);
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;           // 600 mm flags (the texture holds two): world-scaled on the top face
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.2, uv.getY(i) * d / 1.2);
    const m = new THREE.Mesh(geo, pavingMat);
    m.position.set((u0 + u1) / 2, gy + h / 2, (v0 + v1) / 2);
    m.receiveShadow = true; m.castShadow = false;
    m.userData.site = 'patio';
    frame.add(m);
    return m;
  };
  slab(-halfU, halfU, -halfV - 3.4, -halfV + 0.6, patioTop);
  // path from the entrance to the front boundary (1.0 m wide), centred on the walk start
  const lateral = ws ? (ws[0] - centre.x) * fz - (ws[2] - centre.z) * fx : 0;
  if (ws && !fg) slab(lateral - 0.5, lateral + 0.5, halfV - 0.2, plot.vFront, Math.min(gy + 0.1, floorY - 0.1));

  if (fg) buildFrontGarden(fg, { root, gy, high, rng, canvasTexture, keep, siteMaterial });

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
    root.add(m);
  }

  // ---- fence: closeboard panels on the sides and rear, 1.8 m posts every 1.8 m
  const stats = { shrubs: 0, trees: 0, fenceM: 0, posts: 0, boundary: !!bnd };
  if (cfg.fence) {
    const H = cfg.fence_height_m;
    const fenceMap = keep(fenceTex(high ? 512 : 256, rng(41)));
    const fenceMat = keep(new THREE.MeshStandardMaterial({ map: fenceMap, roughness: 0.9, envMapIntensity: 0.5 }));
    const postMat = keep(new THREE.MeshStandardMaterial({ color: 0x6b5238, roughness: 0.9 }));
    const run = (a, b, fixed, alongU) => {
      const len = b - a;
      const geo = alongU ? new THREE.BoxGeometry(len, H, 0.04) : new THREE.BoxGeometry(0.04, H, len);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 1.8);
      const m = new THREE.Mesh(geo, fenceMat);
      const mid = (a + b) / 2;
      m.position.set(alongU ? mid : fixed, gy + H / 2, alongU ? fixed : mid);
      m.castShadow = true; m.receiveShadow = true;
      m.userData.site = 'fence';
      frame.add(m);
      stats.fenceM += len;
      const nPosts = Math.max(2, Math.round(len / 1.8) + 1);
      const posts = keep(new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, H + 0.12, 0.1), postMat, nPosts));
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < nPosts; i++) {
        const t = a + (len * i) / (nPosts - 1);
        m4.makeTranslation(alongU ? t : fixed, gy + (H + 0.12) / 2, alongU ? fixed : t);
        posts.setMatrixAt(i, m4);
      }
      posts.castShadow = true;
      frame.add(posts);
      stats.posts += nPosts;
    };
    if (bnd) {
      // provisional site boundary (ADR 0023): fence every edge that is not marked open (the street frontage)
      const Hb = (manifest.site.garden?.fence_height_mm ?? cfg.fence_height_m * 1000) / 1000;
      const fenceMap = keep(fenceTex(high ? 512 : 256, rng(41)));
      const fenceMat = keep(new THREE.MeshStandardMaterial({ map: fenceMap, roughness: 0.9, envMapIntensity: 0.5 }));
      const postMat = keep(new THREE.MeshStandardMaterial({ color: 0x6b5238, roughness: 0.9 }));
      bnd.edges.forEach((e, i) => {
        if (e.open) return;
        const a = bnd.polygon[i], b = bnd.polygon[(i + 1) % bnd.polygon.length];
        const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz), ang = Math.atan2(-dz, dx);
        const geo = new THREE.BoxGeometry(len, Hb, 0.04);
        const uv = geo.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * len / 1.8);
        const m = new THREE.Mesh(geo, fenceMat);
        m.position.set((a[0] + b[0]) / 2, gy + Hb / 2, (a[2] + b[2]) / 2);
        m.rotation.y = ang;
        m.castShadow = true; m.receiveShadow = true; m.userData.site = 'fence';
        root.add(m);
        stats.fenceM += len;
        const n = Math.max(2, Math.round(len / 1.8) + 1);
        const posts = keep(new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, Hb + 0.12, 0.1), postMat, n));
        const m4 = new THREE.Matrix4();
        for (let k = 0; k < n; k++) {
          const t = k / (n - 1);
          posts.setMatrixAt(k, m4.makeTranslation(a[0] + dx * t, gy + (Hb + 0.12) / 2, a[2] + dz * t));
        }
        posts.castShadow = true;
        root.add(posts);
        stats.posts += n;
      });
    } else {
      run(plot.u0, plot.u1, plot.vRear, true);                // rear
      run(plot.vRear, plot.vFront, plot.u0, false);           // sides
      run(plot.vRear, plot.vFront, plot.u1, false);
    }
  }

  // ---- planting: shrubs along the fence, a front hedge, trees beyond the boundary
  if (cfg.planting) {
    const leaf = keep(leafTex(high ? 256 : 128, rng(51)));
    leaf.repeat.set(2, 2);
    const foliageMat = keep(new THREE.MeshStandardMaterial({ map: leaf, color: 0xffffff, roughness: 0.92, metalness: 0,
      envMapIntensity: 0.5 }));
    const detail = high ? 3 : 1;
    const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    const greens = [0x5a8a3a, 0x6b9a42, 0x4d7a35, 0x7aa04a, 0x84a653, 0x5f8f4a];
    const blobs = (specs, geoSeed, shape, castShadow) => {
      if (!specs.length) return;
      const mesh = keep(new THREE.InstancedMesh(blobGeometry(detail, geoSeed, shape), foliageMat, specs.length));
      specs.forEach((s, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot);
        pos.set(s.u, gy + s.y, s.v);
        sc.set(s.s, s.s * (s.sy ?? 1), s.s);
        mesh.setMatrixAt(i, mat4.compose(pos, q, sc));
        mesh.setColorAt(i, tmp.setHex(greens[Math.floor(r() * greens.length)]).offsetHSL(0, 0, (r() - 0.5) * 0.06));
      });
      mesh.castShadow = castShadow; mesh.receiveShadow = true;
      mesh.userData.site = 'planting';
      frame.add(mesh);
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
          { const s = 0.32 + r() * 0.4, sh = { x, z, y: s * 0.55, s, sy: 0.82, rot: r() * 6 }; if (high || kept++ % 2 === 0) wshrubs.push(sh); }
        }
      });
    } else {
    edge(nS, (t) => shrubs.push({ u: plot.u0 + inset + r() * 0.5, v: plot.vRear + (plot.vFront - plot.vRear) * 0.15 + t * (plot.vFront - plot.vRear) * 0.8, y: 0.45, s: 0.7 + r() * 0.7, sy: 0.8, rot: r() * 6 }));
    edge(nS, (t) => shrubs.push({ u: plot.u1 - inset - r() * 0.5, v: plot.vRear + (plot.vFront - plot.vRear) * 0.15 + t * (plot.vFront - plot.vRear) * 0.8, y: 0.45, s: 0.7 + r() * 0.7, sy: 0.8, rot: r() * 6 }));
    edge(nS, (t) => shrubs.push({ u: plot.u0 + 1.5 + t * (plot.u1 - plot.u0 - 3), v: plot.vRear + inset + r() * 0.5, y: 0.5, s: 0.8 + r() * 0.8, sy: 0.85, rot: r() * 6 }));
    }
    // front hedge with a gap for the path
    const lat = lateral;
    // front hedge: clipped box runs with a leafy, noise-displaced surface, split around the path
    const hedgeRuns = bnd ? [] : [[plot.u0, lat - 1.0], [lat + 1.0, plot.u1]].filter(([a, b]) => b - a > 0.5);
    const hn = valueNoise(77);
    for (const [a, b] of hedgeRuns) {
      const len = b - a, geo = new THREE.BoxGeometry(len, 1.35, 0.9, Math.ceil(len * 5), 8, 4);
      const hp = geo.attributes.position, hv = new THREE.Vector3(), huv = geo.attributes.uv;
      for (let i = 0; i < hp.count; i++) {
        hv.fromBufferAttribute(hp, i);
        const k = 1 + 0.09 * (hn(hv.x * 3 + a * 3 + 40, hv.y * 3 + 40) - 0.5) * 2 + 0.05 * (hn(hv.x * 9 + 90, hv.y * 9 + hv.z * 9) - 0.5);
        hp.setXYZ(i, hv.x, hv.y * k, hv.z * k);
        huv.setXY(i, huv.getX(i) * len * 1.2, huv.getY(i) * 1.4);
      }
      geo.computeVertexNormals();
      const hm = new THREE.Mesh(geo, keep(new THREE.MeshStandardMaterial({ map: leaf, color: 0x5f8f44, roughness: 0.95,
        envMapIntensity: 0.5 })));
      hm.position.set((a + b) / 2, gy + 0.68, plot.vFront - 0.45);
      hm.castShadow = high; hm.receiveShadow = true; hm.userData.site = 'planting';
      frame.add(hm);
    }
    stats.shrubs = shrubs.length + hedgeRuns.length;
    blobs(shrubs, 61, [1, 1, 1], high);
    if (wshrubs.length) {                       // world-space shrubs live in the root group (not the plot frame)
      const mesh = keep(new THREE.InstancedMesh(blobGeometry(detail, 62, [1, 1, 1]), foliageMat, wshrubs.length));
      wshrubs.forEach((s, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot);
        mesh.setMatrixAt(i, mat4.compose(pos.set(s.x, gy + s.y, s.z), q, sc.set(s.s, s.s * s.sy, s.s)));
        mesh.setColorAt(i, tmp.setHex(greens[Math.floor(r() * greens.length)]).offsetHSL(0, 0, (r() - 0.5) * 0.06));
      });
      mesh.castShadow = high; mesh.receiveShadow = true; mesh.userData.site = 'planting';
      root.add(mesh);
      stats.shrubs += wshrubs.length;
    }
    // a few taller specimen shrubs near the rear corners
    const specimens = bnd ? [] : [{ u: plot.u0 + 2.2, v: plot.vRear + 2.0, y: 1.2, s: 1.1, sy: 1.25, rot: 1 },
      { u: plot.u1 - 2.4, v: plot.vRear + 1.8, y: 1.15, s: 1.0, sy: 1.3, rot: 2 }];
    blobs(specimens, 63, [1, 1, 1], high);
    stats.shrubs += specimens.length;
    // trees: trunk + crown, outside the boundary on the rear and sides
    const trunkMat = keep(new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 1 }));
    const nT = high ? 9 : 4;
    const trees = [];
    for (let i = 0; i < nT; i++) {
      const side = i % 3;
      const t = (i + 0.5) / nT;
      const u = side === 0 ? plot.u0 + (plot.u1 - plot.u0) * t + (r() - 0.5) * 3
        : side === 1 ? plot.u0 - 4 - r() * 8 : plot.u1 + 4 + r() * 8;
      const v = side === 0 ? plot.vRear - 4 - r() * 8 : plot.vRear + (plot.vFront - plot.vRear) * (0.2 + 0.7 * r());
      trees.push({ u, v, y: 3.7, s: 1.7 + r() * 1.0, sy: 1.2, rot: r() * 6 });
    }
    // a tree never stands on the front garden, the pavement or the road
    const clear = (t) => { const a = frame.rotation.y, x = centre.x + t.u * Math.cos(a) + t.v * Math.sin(a), z = centre.z - t.u * Math.sin(a) + t.v * Math.cos(a); return !onFrontGarden(fg, x, z, 1.5); };
    if (fg) trees.splice(0, trees.length, ...trees.filter(clear));
    blobs(trees, 64, [1, 1, 1], high);
    const trunks = keep(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.2, 4.6, 7), trunkMat, trees.length));
    trees.forEach((tr, i) => trunks.setMatrixAt(i, mat4.compose(pos.set(tr.u, gy + 2.3, tr.v), q.identity(), sc.set(0.7 + tr.s / 6, 1, 0.7 + tr.s / 6))));
    trunks.castShadow = high;
    frame.add(trunks);
    stats.trees = trees.length;
  }
  frame.traverse((o) => { o.matrixAutoUpdate = true; });
  root.updateMatrixWorld(true);
  ground.updateMatrixWorld(true);

  return {
    root, stats, tier, plot, front: [fx, fz],
    dispose() {
      scene.remove(root);
      root.traverse((o) => { o.geometry?.dispose?.(); });
      for (const d of disposables) {
        d.map?.dispose?.(); d.bumpMap?.dispose?.(); d.dispose?.();
      }
      ground.geometry.dispose();
    },
    textureBytes: () => (S * S * 4 * 2 + (high ? 512 : 256) ** 2 * 8 + (high ? 256 : 128) ** 2 * 4) * 1.33,
  };
}

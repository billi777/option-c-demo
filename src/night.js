// The Night preset's scenery (generic, ADR 0043). Everything here is static: a sky texture drawn once, one merged mesh of warm
// window panes and one merged mesh of soft light washes beside the facade LEDs. Nothing costs more than two draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const NIGHT_HORIZON = 0x141f3d;
// towards the moon: low, beyond the rear-right of the house, so it is in view from the front
const MOON_AZ = 26 * Math.PI / 180, MOON_EL = 13 * Math.PI / 180;

const prng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Equirectangular night sky: navy-to-black gradient, small stars and a thin crescent moon low down. Deterministic. */
export function nightSkyTexture(width) {
  const W = width, H = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#01020a'); grad.addColorStop(0.24, '#050a1d'); grad.addColorStop(0.4, '#0b1536');
  grad.addColorStop(0.5, '#1a2a52'); grad.addColorStop(0.515, '#0a0f1c'); grad.addColorStop(1, '#03050a');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const rnd = prng(20261214), px = W / 4096;
  for (let i = 0; i < 2600; i++) {
    const el = Math.asin(0.03 + rnd() * 0.97);                  // uniform over the upper hemisphere
    const x = rnd() * W, y = (0.5 - el / Math.PI) * H;
    const bright = rnd() ** 3, r = (0.5 + bright * 1.1) * Math.max(px, 0.75);
    g.fillStyle = `rgba(${225 + rnd() * 30 | 0},${230 + rnd() * 25 | 0},255,${0.25 + bright * 0.75})`;
    g.beginPath();
    g.ellipse(x, y, r / Math.max(0.25, Math.cos(el)), r, 0, 0, Math.PI * 2);
    g.fill();
  }
  const dir = [Math.sin(MOON_AZ) * Math.cos(MOON_EL), Math.sin(MOON_EL), -Math.cos(MOON_AZ) * Math.cos(MOON_EL)];
  const mx = (Math.atan2(dir[2], dir[0]) / (2 * Math.PI) + 0.5) * W, my = (0.5 - MOON_EL / Math.PI) * H, R = 13 * px;
  const halo = g.createRadialGradient(mx, my, R, mx, my, R * 6);
  halo.addColorStop(0, 'rgba(170,190,235,0.20)'); halo.addColorStop(1, 'rgba(170,190,235,0)');
  g.fillStyle = halo;
  g.fillRect(mx - R * 6, my - R * 6, R * 12, R * 12);
  const moon = document.createElement('canvas');
  moon.width = moon.height = Math.ceil(R * 2 + 4);
  const m = moon.getContext('2d'), c = moon.width / 2;
  m.fillStyle = '#f3f1e4';
  m.beginPath(); m.arc(c, c, R, 0, Math.PI * 2); m.fill();
  m.globalCompositeOperation = 'destination-out';
  m.beginPath(); m.arc(c - R * 0.48, c - R * 0.2, R * 0.93, 0, Math.PI * 2); m.fill();
  g.drawImage(moon, mx - c, my - c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Warm light behind every window pane, seen from outside: one merged, unlit, semi-transparent mesh. */
function windowGlow(meshes) {
  const parts = [];
  meshes.forEach((o, i) => {
    o.updateWorldMatrix(true, false);
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    g.applyMatrix4(o.matrixWorld);
    // rooms differ: some bright, some softer (stable per pane)
    const k = 0.55 + 0.45 * prng(97 + i * 13)();
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let v = 0; v < col.length; v += 3) { col[v] = k; col[v + 1] = 0.60 * k; col[v + 2] = 0.24 * k; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
    src.dispose();
  });
  if (!parts.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.66, depthWrite: false, fog: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  parts.forEach((g) => g.dispose());
  mesh.name = 'night-windows';
  mesh.renderOrder = 3;                                             // after the glass it sits on
  return mesh;
}

/** The soft wash a facade strip throws on the wall below it (a gradient quad, additive), so no light per strip is needed. */
function washes(elements) {
  const pos = [], col = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const el of elements.filter((e) => e.exterior)) {
    const n = new THREE.Vector3(...el.n).normalize();
    if (Math.abs(n.y) > 0.9) continue;                                 // under-side strips light nothing vertical
    const p0 = new THREE.Vector3(...el.p0), p1 = new THREE.Vector3(...el.p1);
    const disc = el.kind === 'disc';
    const along = disc ? new THREE.Vector3().crossVectors(up, n) : p1.clone().sub(p0);
    if (disc) { p0.addScaledVector(along.normalize(), -0.14); p1.addScaledVector(along, 0.14); along.multiplyScalar(0.28); }
    // "down" within the wall face, square to the strip (so gable verges wash into the gable)
    const down = new THREE.Vector3().crossVectors(along, n).normalize();
    if (down.y > 0) down.negate();
    const reach = disc ? 1.1 : 0.7, lift = 0.006 - el.protrusion_m;
    const a = p0.clone().addScaledVector(n, lift), b = p1.clone().addScaledVector(n, lift);
    const c = b.clone().addScaledVector(down, reach), d = a.clone().addScaledVector(down, reach);
    const k = (disc ? 0.8 : 0.85) * el.brightness / 0.6;
    const lit = el.rgb.map((v, i) => v * k * [1, 0.62, 0.22][i]), dark = [0, 0, 0];
    const mid0 = a.clone().lerp(d, 0.3), mid1 = b.clone().lerp(c, 0.3), half = lit.map((v) => v * 0.35);
    const quad = (q, cs) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(q[i].x, q[i].y, q[i].z); col.push(...cs[i]); } };
    quad([a, b, mid1, mid0], [lit, lit, half, half]);
    quad([mid0, mid1, c, d], [half, half, dark, dark]);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  mesh.name = 'night-washes';
  return mesh;
}

/** Built on first use. `update(on, indoors, floorCut)` is cheap: it only toggles visibility; true when something changed. */
export function createNightScenery(scene, meshes, elements) {
  let built = null;
  const build = () => {
    const root = new THREE.Group();
    root.name = 'night-scenery';
    root.userData.noCollide = true;
    const glow = windowGlow(meshes.filter((o) => o.userData.dsg?.kind === 'glazing' && !o.userData.dsg.ghost));
    const wash = washes(elements);
    for (const m of [glow, wash]) if (m) { m.raycast = () => {}; root.add(m); }
    scene.add(root);
    return { root, glow, wash };
  };
  return {
    update(on, indoors, floorCut) {
      if (!on && !built) return false;
      built ??= build();
      const show = on && !floorCut, windows = show && !indoors;
      const changed = built.root.visible !== show || (!!built.glow && built.glow.visible !== windows);
      built.root.visible = show;
      if (built.glow) built.glow.visible = windows;
      return changed;
    },
  };
}

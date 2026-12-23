// The Night preset's scenery (generic, ADR 0043). Everything here is static: a sky texture drawn once and four merged, unlit
// meshes (warm window panes, the gold facade LED bars, the soft washes below them, the glow at the front door). No lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const NIGHT_HORIZON = 0x141f3d;
// towards the moon: low, beyond the rear-right of the house, so it is in view from the front
const MOON_AZ = 26 * Math.PI / 180, MOON_EL = 13 * Math.PI / 180;

// linear HDR: tone mapping turns it into a bright 2700 K gold that out-shines the windows (and blooms in High Quality)
const LED_GOLD = [2.6, 1.0, 0.13];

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

/** What a lit window shows (greyscale, tinted warm by the pane's colour): three looks side by side in one 3 x 1 atlas, each with a
 *  frame shadow (dark head and reveals), so a pane is not a flat orange card: 0 open room, 1 blinds half down, 2 dim room. */
let windowAtlas = null;
function windowTexture() {
  if (windowAtlas) return windowAtlas;
  const w = 128, h = 128, canvas = document.createElement('canvas');
  canvas.width = w * 3; canvas.height = h;
  const g = canvas.getContext('2d');
  const shade = (a, x0, y0, x1, y1, from, to) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, `rgba(0,0,0,${from})`); gr.addColorStop(1, `rgba(0,0,0,${to})`);
    g.fillStyle = gr; g.fillRect(a * w, 0, w, h);
  };
  for (let v = 0; v < 3; v++) {
    const x = v * w;
    g.fillStyle = ['#e8e8e8', '#d4d4d4', '#7a7a7a'][v]; g.fillRect(x, 0, w, h);
    if (v === 0) {                                              // ceiling band darker, a soft lit wall, darker furniture line low down
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, 0, w, h * 0.2);
      g.fillStyle = 'rgba(0,0,0,0.34)'; g.fillRect(x, h * 0.84, w, h * 0.16);
    } else if (v === 1) {                                       // blinds: slats over the upper 72%, a bright gap below
      for (let y = h * 0.06; y < h * 0.72; y += 7) { g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x, y, w, 2.5); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y + 2.5, w, 1.5); }
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x, h * 0.72, w, 3);
    } else {                                                    // dim room: one lamp patch, a dark sofa back
      const lamp = g.createRadialGradient(x + w * 0.66, h * 0.42, 2, x + w * 0.66, h * 0.42, w * 0.55);
      lamp.addColorStop(0, 'rgba(255,255,255,0.75)'); lamp.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = lamp; g.fillRect(x, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x + w * 0.05, h * 0.68, w * 0.62, h * 0.32);
    }
    g.save(); g.beginPath(); g.rect(x, 0, w, h); g.clip(); g.translate(x, 0);
    for (const [x0, y0, x1, y1, from, to] of [[0, 0, 0, h * 0.26, 0.7, 0], [0, 0, w * 0.16, 0, 0.5, 0], [w, 0, w * 0.84, 0, 0.5, 0], [0, h, 0, h * 0.88, 0.4, 0]]) {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, `rgba(0,0,0,${from})`); gr.addColorStop(1, `rgba(0,0,0,${to})`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    g.restore();
  }
  windowAtlas = new THREE.CanvasTexture(canvas);
  windowAtlas.colorSpace = THREE.SRGBColorSpace;
  windowAtlas.anisotropy = 4;
  return windowAtlas;
}

/** Warm light behind every window pane, seen from outside: one merged, unlit, semi-transparent mesh. Each pane takes one of the
 *  window looks and its own brightness (stable per pane), so rooms differ a little. */
function windowGlow(meshes) {
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  meshes.forEach((o, i) => {
    o.updateWorldMatrix(true, false);
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    g.applyMatrix4(o.matrixWorld);
    const pos = g.attributes.position, n = pos.count;
    // pane plane: horizontal axis across it, vertical up; uv = position within the pane's extent (a roof light falls back to 0..1 on x/z)
    const a = new THREE.Vector3().fromBufferAttribute(pos, 0), b = new THREE.Vector3().fromBufferAttribute(pos, 1), c = new THREE.Vector3().fromBufferAttribute(pos, 2);
    const nrm = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const across = Math.abs(nrm.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(up, nrm).normalize();
    const down = Math.abs(nrm.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : up;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    const tmp = new THREE.Vector3();
    for (let k = 0; k < n; k++) { tmp.fromBufferAttribute(pos, k); const u = tmp.dot(across), v = tmp.dot(down); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const r = prng(97 + i * 13);
    const k = 0.5 + 0.5 * r();                                          // rooms differ: some bright, some softer
    const look = (() => { const x = r(); return x < 0.45 ? 0 : x < 0.78 ? 1 : 2; })();
    const uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
    for (let q = 0; q < n; q++) {
      tmp.fromBufferAttribute(pos, q);
      const u = (tmp.dot(across) - u0) / Math.max(1e-6, u1 - u0), v = (tmp.dot(down) - v0) / Math.max(1e-6, v1 - v0);
      uv[q * 2] = (look + 0.01 + 0.98 * u) / 3; uv[q * 2 + 1] = 0.01 + 0.98 * v;
      col[q * 3] = 1.0 * k; col[q * 3 + 1] = 0.54 * k; col[q * 3 + 2] = 0.17 * k;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
    src.dispose();
  });
  if (!parts.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), new THREE.MeshBasicMaterial({
    map: windowTexture(), vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, fog: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  parts.forEach((g) => g.dispose());
  mesh.name = 'night-windows';
  mesh.renderOrder = 3;                                             // after the glass it sits on
  return mesh;
}

/** At night each facade strip is drawn as a thicker bar of warm gold over its (slim) daytime fitting. */
function ledBars(elements) {
  const parts = [];
  for (const el of elements.filter((e) => e.exterior && e.kind !== 'disc' && e.on)) {
    const n = new THREE.Vector3(...el.n).normalize();
    const p0 = new THREE.Vector3(...el.p0), p1 = new THREE.Vector3(...el.p1);
    const d = p1.clone().sub(p0), L = d.length();
    d.normalize();
    const s = new THREE.Vector3().crossVectors(n, d).normalize();
    const g = new THREE.BoxGeometry(L, Math.max(0.09, el.width_m * 3), 0.02);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(d, s, n)
      .setPosition(p0.add(p1).multiplyScalar(0.5).addScaledVector(n, 0.006)));
    parts.push(g);
  }
  if (!parts.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), new THREE.MeshBasicMaterial({ fog: false }));
  // High tone maps the whole frame afterwards (HDR in, gold out, plus bloom); Performance draws straight to the screen, where
  // tone mapping would bleach the gold to cream, so there the bar is given its screen colour directly
  mesh.material.toneMapped = false;
  mesh.onBeforeRender = (renderer) => { mesh.material.color.setRGB(...(renderer.getRenderTarget() ? LED_GOLD : [1, 0.56, 0.09])); };
  parts.forEach((g) => g.dispose());
  mesh.name = 'night-leds';
  return mesh;
}

/** A soft ellipse of light (additive, fading to nothing at the rim): centre, two half-axis vectors, peak colour. */
function softDisc(pos, col, c, u, v, peak, segments = 32, rings = [[0, 1], [0.45, 0.55], [1, 0]]) {
  const at = (r, a) => c.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r);
  for (let k = 0; k + 1 < rings.length; k++) {
    const [r0, f0] = rings[k], [r1, f1] = rings[k + 1];
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2, a1 = ((i + 1) / segments) * Math.PI * 2;
      for (const [p, f] of [[at(r0, a0), f0], [at(r1, a0), f1], [at(r1, a1), f1], [at(r0, a0), f0], [at(r1, a1), f1], [at(r0, a1), f0]]) {
        pos.push(p.x, p.y, p.z); col.push(...peak.map((x) => x * f));
      }
    }
  }
}

/** A warm glow round the front door and a pool of light on the path, from the manifest's walk start (faces the entrance). */
function doorGlow(entrance) {
  if (!entrance) return null;
  const dir = new THREE.Vector3(...entrance.dir).setY(0).normalize();           // towards the door
  const door = new THREE.Vector3(...entrance.position).addScaledVector(dir, entrance.distance_m);
  const out = dir.clone().negate(), side = new THREE.Vector3(-dir.z, 0, dir.x), up = new THREE.Vector3(0, 1, 0);
  const ground = Math.max(0, entrance.position[1]);
  const at = (o, y) => door.clone().addScaledVector(out, o).setY(y);
  const pos = [], col = [];
  // gentle: a faint halo on the door, a small lantern point, and a soft-edged pale pool on the path (no bright blob)
  const soft = [[0, 1], [0.3, 0.62], [0.62, 0.24], [0.85, 0.07], [1, 0]];
  softDisc(pos, col, at(0.32, ground + 1.3), side.clone().multiplyScalar(0.6), up.clone().multiplyScalar(1.1), [0.1, 0.05, 0.01], 32, soft);
  softDisc(pos, col, at(0.34, ground + 2.3), side.clone().multiplyScalar(0.11), up.clone().multiplyScalar(0.09), [0.5, 0.25, 0.05], 20, soft);
  softDisc(pos, col, at(1.05, ground + 0.06), side.clone().multiplyScalar(0.8), out.clone().multiplyScalar(1.15), [0.15, 0.08, 0.02], 32, soft);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  mesh.name = 'night-door';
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
    const reach = disc ? 1.1 : 0.85, lift = 0.006 - el.protrusion_m;
    const k = (disc ? 0.7 : 0.8) * el.brightness / 0.6;
    const lit = el.rgb.map((v, i) => v * k * [1, 0.52, 0.12][i]);
    // columns along the strip so the wash also fades out at both ends (no hard-edged panel), rows down the wall
    const L = p0.distanceTo(p1), end = Math.min(0.3, L / 3) / L;
    const cols = [[0, 0], [end, 1], [1 - end, 1], [1, 0]], rows = [[0, 1], [0.3, 0.38], [1, 0]];
    const at = (t, r) => p0.clone().lerp(p1, t).addScaledVector(n, lift).addScaledVector(down, reach * r);
    for (let x = 0; x + 1 < cols.length; x++) {
      for (let y = 0; y + 1 < rows.length; y++) {
        const q = [[cols[x], rows[y]], [cols[x + 1], rows[y]], [cols[x + 1], rows[y + 1]], [cols[x], rows[y + 1]]];
        for (const c of [0, 1, 2, 0, 2, 3]) {
          const [[t, fx], [r, fy]] = q[c], p = at(t, r);
          pos.push(p.x, p.y, p.z); col.push(...lit.map((v) => v * fx * fy));
        }
      }
    }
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
export function createNightScenery(scene, meshes, elements, entrance = null) {
  let built = null;
  const build = () => {
    const root = new THREE.Group();
    root.name = 'night-scenery';
    root.userData.noCollide = true;
    const glow = windowGlow(meshes.filter((o) => o.userData.dsg?.kind === 'glazing' && !o.userData.dsg.ghost));
    const wash = washes(elements);
    for (const m of [glow, wash, ledBars(elements), doorGlow(entrance)]) {
      if (!m) continue;
      m.raycast = () => {};
      // glows are not surfaces: keep them out of the ambient-occlusion depth pass, which would ring them with shade
      if (m.material.transparent) m.onBeforeRender = (r, s, c, geometry, material) => { geometry.drawRange.count = material === m.material ? Infinity : 0; };
      root.add(m);
    }
    scene.add(root);
    return { root, glow, wash };
  };
  return {
    update(on, indoors, floorCut, real = false) {
      if (!on && !built) return false;
      built ??= build();
      const show = on && !floorCut, windows = show && !indoors, wash = !(real && indoors);      // Realistic: the painted wash hangs before the window like a sunset when seen from the room behind it
      const changed = built.root.visible !== show || (!!built.glow && built.glow.visible !== windows) || (!!built.wash && built.wash.visible !== wash);
      built.root.visible = show;
      if (built.glow) built.glow.visible = windows; if (built.wash) built.wash.visible = wash;
      return changed;
    },
  };
}

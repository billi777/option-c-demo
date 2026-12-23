// The front garden (ADR 0069): drawn from manifest.site.front_garden (compiled from the property's site.json). Flat surfaces, low brick walls and
// a few fixed objects, merged into at most four meshes whatever their number, with small procedural textures (nothing is downloaded). Like the rest of
// the exterior it never collides. Its on-screen label says what it is worth: "Front garden: approximate".
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { outsideRooms } from './lawn.js';

const SURFACE = { concrete: 0x877c6b, gravel: 0xffffff, grey: 0x7a7873, pavement: 0x5d5b57, kerb: 0x8f8b82, road: 0x474644, stamped: 0x877c6b, border: 0x4a4947 };
export const PART = { brick: 0xffffff, black: 0x1d1f21, red: 0x741019, green: 0x2f5a35, blue: 0x27466f, brown: 0x5a4030, white: 0xe9e9e6 };

// tarmac and concrete seen close: packed stone chips in a darker binder. Light enough for the surface's own colour to carry it.
const speckle = (g, S, r) => {
  g.fillStyle = 'rgb(176,176,176)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < S * 60; i++) {
    const k = i / (S * 60), l = 120 + r() * 135 * (0.5 + 0.5 * k), x = r() * S, y = r() * S, d = S * (0.0016 + r() * r() * 0.0052);
    g.fillStyle = `rgba(${l + r() * 8},${l},${l - r() * 10},0.8)`; g.beginPath(); g.ellipse(x, y, d, d * (0.55 + r() * 0.4), r() * 3, 0, 7); g.fill();
  }
};
const pebbles = (g, S, r) => {
  g.fillStyle = 'rgb(92,74,54)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const l = 0.6 + r() * 0.55, warm = r(), x = r() * S, y = r() * S, a = S * (0.007 + r() * 0.011), rot = r() * 3;
    g.fillStyle = `rgb(${Math.min(255, 186 * l)},${(148 + warm * 24) * l},${(104 + warm * 44) * l})`;
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (x + dx > -20 && x + dx < S + 20 && y + dy > -20 && y + dy < S + 20) { g.beginPath(); g.ellipse(x + dx, y + dy, a, a * 0.72, rot, 0, 7); g.fill(); }
  }
};
// stretcher bond: 4 bricks by 12 courses = 0.9 x 0.9 m; soft-edged facing bricks with their own shade, fire marks and grit
const bricks = (g, S, r, height = false) => {
  g.fillStyle = height ? 'rgb(70,70,70)' : 'rgb(158,146,130)'; g.fillRect(0, 0, S, S);
  const w = S / 4, h = S / 12, j = Math.max(1, S * 0.0115), round = S * 0.004;
  for (let c = 0; c < 12; c++) for (let i = 0; i < 4; i++) {
    const k = 0.80 + r() * 0.34, warm = r(), burnt = r() < 0.12 ? 0.72 : 1, x = i * w + (c % 2 ? w / 2 : 0), marks = Array.from({ length: 3 }, () => [r(), r(), r()]);
    for (const dx of [0, -S]) {
      const X = x + dx + j / 2, Y = c * h + j / 2, W = w - j, H = h - j;
      g.fillStyle = height ? `rgb(${200 + k * 30},${200 + k * 30},${200 + k * 30})` : `rgb(${(132 + warm * 22) * k * burnt},${(80 + warm * 20) * k * burnt},${(64 + warm * 18) * k * burnt})`;
      g.beginPath(); g.roundRect(X, Y, W, H, round); g.fill();
      if (!height) { g.save(); g.clip(); for (const [a, b, m] of marks) { g.fillStyle = m > 0.5 ? 'rgba(60,34,30,0.16)' : 'rgba(214,160,128,0.14)'; g.beginPath(); g.ellipse(X + a * W, Y + b * H, W * 0.22, H * 0.4, m * 3, 0, 7); g.fill(); } g.restore(); }
    }
  }
  for (let i = 0; i < S * 26; i++) { const l = r() * 255, d = 0.6 + r() * 1.5; g.fillStyle = `rgba(${l},${l * 0.94},${l * 0.88},${height ? 0.2 : 0.13})`; g.fillRect(r() * S, r() * S, d, d); }
};
const BRICK_M = 0.9;

const tint = (geo, hex) => {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
};
const inside = (x, z, poly) => {
  let odd = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const [xi, , zi] = poly[i], [xk, , zk] = poly[k];
    if ((zi > z) !== (zk > z) && x < ((xk - xi) * (z - zi)) / (zk - zi) + xi) odd = !odd;
  }
  return odd;
};

/** Is (x, z) on the front garden, or within `margin` metres of it? */
export const onFrontGarden = (fg, x, z, margin = 0) => {
  const at = [[0, 0], ...(margin ? [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos(k * Math.PI / 4) * margin, Math.sin(k * Math.PI / 4) * margin]) : [])];
  return (fg?.surfaces ?? []).some((s) => at.some(([dx, dz]) => inside(x + dx, z + dz, s.polygon)));
};

/** One flat surface as a thin slab, coloured by its kind. */
export function surfaceShape(s, gy) {
  const shape = new THREE.Shape(s.polygon.map((p) => new THREE.Vector2(p[0], -p[2])));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: s.top_m, bevelEnabled: false });       // the texture follows the plan in metres
  geo.rotateX(-Math.PI / 2); geo.translate(0, gy, 0);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.6, uv.getY(i) / 1.6);
  return tint(geo, SURFACE[s.kind] ?? SURFACE.grey);
}

/** deps: the exterior's seeded random source and texture maker; `siteMaterial('driveway')` = { finish, material } of the property's Driveway choice, or
 *  null when it has none (a stamped surface is then plain concrete). Adds the meshes to `root`. */
export function buildFrontGarden(fg, { root, gy, high, rng, canvasTexture, keep, siteMaterial = null, weather = (m) => m, rooms = [] }) {
  const tex = high ? 512 : 256;
  const material = (draw, seed, extra) => keep(new THREE.MeshStandardMaterial({ map: keep(canvasTexture(tex, (g, S) => draw(g, S, rng(seed)), { aniso: 16 })), bumpMap: high ? keep(canvasTexture(tex, (g, S) => draw(g, S, rng(seed), true), { colour: false })) : null, bumpScale: 2, vertexColors: true,
    roughness: 0.92, metalness: 0, envMapIntensity: 0.7, ...extra }));
  const add = (all, mat, cast) => {
    const geos = all.filter(Boolean); if (!geos.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    geos.forEach((g) => g.dispose());
    mesh.castShadow = cast; mesh.receiveShadow = true; mesh.userData.site = 'front-garden';
    root.add(mesh);
    return mesh;
  };
  // the outline of a drive may run on under the house: only what is outside the rooms is laid (Realistic trims its stones the same way)
  const flat = (poly) => { const p = poly.map(([x, z]) => new THREE.Vector2(x, z)); return THREE.ShapeUtils.triangulateShape(p, []).map((t) => t.map((i) => [p[i].x, p[i].y])); }, inRooms = rooms.flatMap(flat);
  const surface = (s) => {
    const whole = flat(s.polygon.map((p) => [p[0], p[2]])), left = outsideRooms(whole, inRooms); if (left.length === whole.length && left.every((c, i) => c === whole[i])) return surfaceShape(s, gy);
    return left.length ? mergeGeometries(left.map((c) => surfaceShape({ ...s, polygon: c.map(([x, z]) => [x, 0, z]) }, gy)), false) : null;
  };
  const style = siteMaterial?.('driveway') ?? null, styled = (s) => style && s.kind === 'stamped';
  add(fg.surfaces.filter((s) => s.kind !== 'gravel' && !styled(s)).map(surface), weather(material(speckle, 71)), false);
  const gravel = fg.surfaces.filter((s) => s.kind === 'gravel');
  if (gravel.length) add(gravel.map(surface), weather(material(pebbles, 72)), false);
  const drive = add(fg.surfaces.filter(styled).map(surface), style && weather(style.material), false);      // textured by position in the world, like the house
  if (drive) Object.assign(drive.userData, { siteTarget: 'driveway', finish: style.finish });
  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  add(fg.parts.map((p) => {
    const [w, h, d] = p.size, geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv, n = geo.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      if (p.material !== 'brick') { uv.setXY(i, 0.5, 0.5); continue; }                             // plain colour: no picture and no relief
      const along = Math.abs(n.getX(i)) > 0.5 ? d : w, rise = Math.abs(n.getY(i)) > 0.5 ? d : h;
      uv.setXY(i, uv.getX(i) * along / BRICK_M, uv.getY(i) * rise / BRICK_M);
    }
    geo.setAttribute('plain', new THREE.BufferAttribute(new Float32Array(uv.count).fill(p.material === 'brick' ? 0 : 1), 1));
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p.centre[0], p.centre[1] + gy, p.centre[2]), new THREE.Quaternion().setFromAxisAngle(up, THREE.MathUtils.degToRad(p.yaw_deg)), one));
    return tint(geo, PART[p.material] ?? PART.black);
  }), weather(plainParts(material(bricks, 73, { roughness: 0.86 })), { flat: false, wet: 0, stain: 0.10 }), true);
}

/** Bins and wall boxes share the wall's mesh and material (one draw call): where `plain` is 1 the brick picture is left out. */
function plainParts(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float plain; varying float vPlain;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPlain = plain;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPlain;')
      .replace('#include <map_fragment>', 'vec4 dsgMap = texture2D(map, vMapUv); diffuseColor.rgb *= mix(dsgMap.rgb, vec3(1.0), vPlain);');
  };
  mat.customProgramCacheKey = () => 'dsg-front-garden-parts';
  return mat;
}

/** The label: a small tag over the garden, shown while the garden itself is on screen and the camera is on its side of the house. */
export function setupFrontGardenLabel({ fg, camera, canvas, THREE: T, groundY = 0, isShown }) {
  if (!fg) return null;
  const el = document.createElement('div');
  el.id = 'front-garden-label'; el.className = 'site-label'; el.textContent = fg.label; el.hidden = true;
  if (fg.note) el.title = fg.note;
  document.body.appendChild(el);
  const at = new T.Vector3(fg.label_at[0], groundY + 0.05, fg.label_at[2]), v = new T.Vector3();
  const update = () => {
    const n = fg.front?.normal, c = camera.position;
    let show = isShown() && (!n || c.x * n[0] + c.z * n[2] > fg.front.face_m);
    if (show) { v.copy(at).project(camera); show = v.z > -1 && v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98; }
    if (el.hidden === show) el.hidden = !show;
    if (!show) return;
    const r = canvas.getBoundingClientRect();
    el.style.transform = `translate(${(r.left + ((v.x + 1) / 2) * r.width).toFixed(1)}px, ${(r.top + ((1 - v.y) / 2) * r.height).toFixed(1)}px) translate(-50%, -50%)`;
  };
  return { update, el };
}

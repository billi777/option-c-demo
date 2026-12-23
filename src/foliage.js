// Trees, shrubs and hedges with real leaf shapes (ADR 0082): sprays of drawn leaves on small cards, gathered in clumps round a branching trunk. Everything is
// made in code from a seed; the same house always gets the same garden. One material for all leaves and one for all wood, so a garden is a few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, sway } from './noise.js';

/** Leaves on a card would ring themselves with shade in the ambient-occlusion pass (it sees whole cards, not leaves): keep them out of it. */
export function keepOutOfAO(mesh) {
  mesh.onBeforeRender = (r, s, c, geometry, material) => { geometry.drawRange.count = material.userData.leafy || material === mesh.material ? Infinity : 0; };
  return mesh;
}

/** The leaf picture: left half a spray of separate leaves on twigs (cut out), right half a closed mass of leaves (the inside of a crown). */
function leafAtlas(S, seed) {
  const r = rng(seed), W = S * 2, make = () => { const c = document.createElement('canvas'); c.width = W; c.height = S; return c; };
  const colour = make(), mask = make(), C = colour.getContext('2d', { willReadFrequently: true }), M = mask.getContext('2d', { willReadFrequently: true });
  C.fillStyle = 'rgb(92,112,48)'; C.fillRect(0, 0, W, S);
  M.fillStyle = '#000'; M.fillRect(0, 0, W, S);
  const leaf = (g, x, y, len, a, fill, vein) => {                    // a pointed oval with a slight wave, folded along its rib
    g.save(); g.translate(x, y); g.rotate(a);
    const w = len * 0.30, edge = () => { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.18, -w * 1.15, len * 0.66, -w * 1.05, len, 0); g.bezierCurveTo(len * 0.66, w * 1.05, len * 0.18, w * 1.15, 0, 0); g.closePath(); };
    edge(); g.fillStyle = fill; g.fill();
    if (vein) {
      g.save(); g.clip();
      g.fillStyle = 'rgba(255,255,190,0.16)'; g.fillRect(0, -w * 1.2, len, w * 1.2);
      g.strokeStyle = vein; g.lineWidth = Math.max(1, len * 0.035); g.beginPath(); g.moveTo(0, 0); g.lineTo(len, 0); g.stroke();
      g.lineWidth = Math.max(0.6, len * 0.018); for (let k = 1; k < 5; k++) { const u = len * (0.14 + k * 0.16); g.beginPath(); g.moveTo(u, 0); g.lineTo(u + len * 0.14, -w * 0.8); g.moveTo(u, 0); g.lineTo(u + len * 0.14, w * 0.8); g.stroke(); }
      g.restore();
    }
    g.restore();
  };
  const green = (l) => { const y = r(); return `rgb(${(70 + y * 40) * l | 0},${(90 + y * 30) * l | 0},${(38 + y * 16) * l | 0})`; };
  // the closed mass
  C.save(); C.beginPath(); C.rect(S, 0, S, S); C.clip();
  C.fillStyle = 'rgb(38,50,22)'; C.fillRect(S, 0, S, S);
  for (let i = 0; i < 1700; i++) { const k = i / 1700, x = S + r() * S, y = r() * S; for (const dx of [-S, 0, S]) leaf(C, x + dx, y, S * (0.045 + r() * 0.035), r() * 6.3, green(0.45 + 0.6 * k), k > 0.6 ? 'rgba(210,220,150,0.35)' : null); }
  C.restore();
  M.fillStyle = '#fff'; M.fillRect(S, 0, S, S);
  // the spray: twigs from the lower middle, leaves along them, darker behind and lighter in front
  C.save(); C.beginPath(); C.rect(0, 0, S, S); C.clip(); M.save(); M.beginPath(); M.rect(0, 0, S, S); M.clip();
  const twigs = [];
  for (let i = 0; i < 15; i++) {
    const a = -Math.PI / 2 + (i - 7) * 0.38 + (r() - 0.5) * 0.3, len = S * (0.26 + r() * 0.20), pts = [];
    let x = S * (0.5 + (r() - 0.5) * 0.1), y = S * (0.54 + (r() - 0.5) * 0.1), b = a;
    for (let k = 0; k <= 9; k++) { pts.push([x, y, b]); b += (r() - 0.5) * 0.35; x += Math.cos(b) * len / 9; y += Math.sin(b) * len / 9; }
    twigs.push(pts);
    for (const [g, col] of [[C, 'rgb(84,68,42)'], [M, '#fff']]) { g.strokeStyle = col; g.lineWidth = S * 0.008; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke(); }
  }
  for (let layer = 0; layer < 3; layer++) for (const pts of twigs) for (let k = 1; k < pts.length; k++) for (const side of [-1, 1]) {
    if (r() < 0.12) continue;
    const [x, y, b] = pts[k], a = b + side * (0.5 + r() * 0.9), len = S * (0.050 + r() * 0.034), j = S * 0.024;
    const px = x + (r() - 0.5) * j * 2, py = y + (r() - 0.5) * j * 2;
    leaf(C, px, py, len, a, green(0.62 + layer * 0.24 + r() * 0.12), 'rgba(214,222,150,0.45)'); leaf(M, px, py, len, a, '#fff', null);
  }
  C.restore(); M.restore();
  const cd = C.getImageData(0, 0, W, S).data, md = M.getImageData(0, 0, W, S).data, px = new Uint8Array(W * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, o = ((S - 1 - y) * W + x) * 4; px[o] = cd[i]; px[o + 1] = cd[i + 1]; px[o + 2] = cd[i + 2]; px[o + 3] = md[i]; }      // straight alpha: the colour runs on under the cut-out, so no dark rims
  const t = new THREE.DataTexture(px, W, S);
  Object.assign(t, { colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return t;
}

function barkTexture(S, seed) {
  const r = rng(seed), c = document.createElement('canvas'); c.width = S; c.height = S * 2;
  const g = c.getContext('2d'); g.fillStyle = 'rgb(104,90,72)'; g.fillRect(0, 0, S, S * 2);
  for (let i = 0; i < S * 5; i++) { const x = r() * S, y = r() * S * 2, l = 40 + r() * 110, h = 8 + r() * 34; g.strokeStyle = `rgba(${l + 14},${l},${l * 0.8},0.5)`; g.lineWidth = 1 + r() * 2.4; for (const dx of [-S, 0, S]) { g.beginPath(); g.moveTo(x + dx, y); g.quadraticCurveTo(x + dx + (r() - 0.5) * 7, y + h / 2, x + dx + (r() - 0.5) * 4, y + h); g.stroke(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Growing arrays of leaf cards: position, normal (rounded over the clump, so a crown is shaded as a body), uv, shade and how far the wind moves it. */
class Cards {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.s = []; this.i = []; }
  quad(at, right, up, normal, shade, swing, closed, flip) {
    const b = this.p.length / 3, u0 = closed ? 0.515 : 0.004, u1 = closed ? 0.985 : 0.496;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.p.push(at.x + right.x * x + up.x * y, at.y + right.y * x + up.y * y, at.z + right.z * x + up.z * y);
      this.n.push(normal.x, normal.y, normal.z); this.u.push((flip ? -x : x) > 0 ? u1 : u0, y > 0 ? 0.995 : 0.005);
      this.c.push(shade, shade, shade); this.s.push(swing * (0.6 + 0.4 * y));
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [k, a, n] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.u, 2], ['color', this.c, 3], ['aSway', this.s, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const onSphere = (r) => { const z = r() * 2 - 1, a = r() * 6.2832, k = Math.sqrt(1 - z * z); return V(k * Math.cos(a), z, k * Math.sin(a)); };

function clump(cards, r, centre, rad, count, size, crown, swing) {
  for (let i = 0; i < count; i++) {
    const d = onSphere(r); d.y = d.y * 0.9 + 0.12; d.normalize();
    const k = 0.45 + 0.62 * Math.sqrt(r()), at = centre.clone().addScaledVector(d, rad * k);
    const out = d.clone().multiplyScalar(0.62).add(at.clone().sub(crown.c).divide(crown.r).multiplyScalar(0.5)).add(V(0, 0.22, 0)).normalize();
    const face = out.clone().addScaledVector(onSphere(r), 0.85).normalize();
    const up = V(0, 1, 0).addScaledVector(onSphere(r), 0.7).addScaledVector(d, 0.5), right = up.clone().cross(face).normalize(); up.copy(face).cross(right).normalize();
    const s = size * (0.75 + r() * 0.55), high = (at.y - crown.c.y) / crown.r.y;
    const shade = (0.24 + 0.76 * THREE.MathUtils.smoothstep(k, 0.42, 1.0)) * (0.80 + 0.20 * THREE.MathUtils.clamp(high * 0.5 + 0.5, 0, 1)) * (0.90 + r() * 0.2);
    cards.quad(at, right.multiplyScalar(s), up.multiplyScalar(s), out, shade, swing * k, false, r() < 0.5);
  }
}

function limb(a, b, ra, rb, bend, sides, steps) {                       // a tapering, slightly bent branch
  const mid = a.clone().lerp(b, 0.5).add(bend), curve = new THREE.QuadraticBezierCurve3(a, mid, b), p = [], n = [], u = [], idx = [];
  for (let j = 0; j <= steps; j++) {
    const t = j / steps, c = curve.getPoint(t), tan = curve.getTangent(t), x = Math.abs(tan.y) > 0.95 ? V(1, 0, 0) : V(0, 1, 0), s = x.clone().cross(tan).normalize(), q = tan.clone().cross(s), rad = ra + (rb - ra) * t;
    for (let i = 0; i <= sides; i++) { const an = (i / sides) * 6.2832, d = s.clone().multiplyScalar(Math.cos(an)).addScaledVector(q, Math.sin(an)); p.push(c.x + d.x * rad, c.y + d.y * rad, c.z + d.z * rad); n.push(d.x, d.y, d.z); u.push(i / sides, t * a.distanceTo(b) * 0.8); }
  }
  for (let j = 0; j < steps; j++) for (let i = 0; i < sides; i++) { const k = j * (sides + 1) + i; idx.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(idx);
  return g;
}

/** A broad-leaved tree about 7 m tall standing on the origin: { leaves, wood }. `density` 0..1 thins it out for the lighter tier. */
export function treeGeometry(seed, density = 1) {
  const r = rng(seed), H = 8.2 + r() * 1.4, crown = { c: V(0, H * 0.62, 0), r: V(H * 0.40, H * 0.37, H * 0.40) }, cards = new Cards(), wood = [];
  const fork = H * (0.27 + r() * 0.05), top = V((r() - 0.5) * 0.4, H * 0.62, (r() - 0.5) * 0.4);
  wood.push(limb(V(0, -0.1, 0), V(top.x * 0.4, fork, top.z * 0.4), 0.24, 0.17, V((r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12), 9, 4), limb(V(top.x * 0.4, fork, top.z * 0.4), top, 0.15, 0.05, V(0, 0, 0), 7, 3));
  const n = 34;
  for (let i = 0; i < n; i++) {                                          // clumps spread evenly over the crown (golden angle), uneven in reach
    const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + r() * 0.5, k = Math.sqrt(1 - y * y), reach = 0.62 + r() * 0.20;
    const at = V(Math.cos(a) * k * crown.r.x, y * crown.r.y * (y < 0 ? 0.80 : 1), Math.sin(a) * k * crown.r.z).multiplyScalar(reach).add(crown.c);
    const rad = H * (0.110 + r() * 0.055);
    clump(cards, r, at, rad, Math.round(46 * density), 0.36, crown, 0.055);
    if (i % 2 === 0 || y < 0) { const from = V(top.x * 0.4, fork, top.z * 0.4).lerp(top, Math.max(0, Math.min(0.9, (at.y - fork) / (H * 0.5) * 0.6))); wood.push(limb(from, at, 0.065, 0.018, V((r() - 0.5) * 0.3, -0.15, (r() - 0.5) * 0.3), 5, 3)); }
  }
  clump(cards, r, crown.c, H * 0.24, Math.round(60 * density), 0.6, crown, 0.02);
  return { leaves: cards.geometry(), wood: mergeGeometries(wood, false), height: H };
}

/** A round garden shrub of radius about 1, standing on the origin. */
export function shrubGeometry(seed, density = 1) {
  const r = rng(seed), cards = new Cards(), crown = { c: V(0, 0.62, 0), r: V(1, 0.85, 1) };
  for (let i = 0; i < 9; i++) { const a = i * 2.4 + r(), k = i ? 0.52 + r() * 0.14 : 0, at = V(Math.cos(a) * k, 0.42 + r() * 0.42 + (i ? 0 : 0.2), Math.sin(a) * k); clump(cards, r, at, 0.40 + r() * 0.1, Math.round(26 * density), 0.17, crown, 0.02); }
  // a dark heart, so the wall behind never shows through
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI, s = 0.62; cards.quad(V(0, 0.52, 0), V(Math.cos(a) * s, 0, Math.sin(a) * s), V(0, 0.5, 0), V(0, 0.8, 0.6), 0.30, 0, true, false); }
  return cards.geometry();
}

/** A clipped hedge, centred on its length, standing on the origin. */
export function hedgeGeometry(seed, len, h, d, density = 1) {
  const r = rng(seed), cards = new Cards(), n = Math.round((len * h * 2 + len * d + h * d * 2) * 46 * density);
  const core = [[V(0, h * 0.47, d * 0.40), V(len / 2 * 0.98, 0, 0), V(0, h * 0.46, 0), V(0, 0.2, 1)], [V(0, h * 0.47, -d * 0.40), V(-len / 2 * 0.98, 0, 0), V(0, h * 0.46, 0), V(0, 0.2, -1)], [V(0, h * 0.92, 0), V(len / 2 * 0.98, 0, 0), V(0, 0, -d * 0.42), V(0, 1, 0)]];
  for (const [c, a, b, nn] of core) for (let k = 0, m = Math.max(1, Math.round(len / 1.4)); k < m; k++) cards.quad(c.clone().addScaledVector(a, ((k + 0.5) / m) * 2 - 1), a.clone().multiplyScalar(1 / m), b, nn, 0.42, 0, true, k % 2 === 1);
  for (let i = 0; i < n; i++) {
    const t = r() * (h * 2 + d), x = (r() - 0.5) * len, at = t < h ? V(x, t, d / 2) : t < h * 2 ? V(x, t - h, -d / 2) : V(x, h, t - h * 2 - d / 2);
    const out = (t < h ? V(0, 0.25, 1) : t < h * 2 ? V(0, 0.25, -1) : V(0, 1, 0)).addScaledVector(onSphere(r), 0.35).normalize(), face = out.clone().addScaledVector(onSphere(r), 0.7).normalize();
    const up = V(0, 1, 0).addScaledVector(onSphere(r), 0.8), right = up.clone().cross(face).normalize(); up.copy(face).cross(right).normalize();
    at.addScaledVector(out, (r() - 0.6) * 0.08); const s = 0.085 + r() * 0.05;
    cards.quad(at, right.multiplyScalar(s), up.multiplyScalar(s), out, (0.62 + 0.38 * Math.min(1, at.y / h)) * (0.8 + r() * 0.3), 0.012, false, r() < 0.5);
  }
  return cards.geometry();
}

/** The two materials. Leaves: cut out, lit from both sides with the light showing through, moved by the wind. */
/** A crown would fill the whole picture when the camera flies past it: seen from the air, a plant thins out and goes as the camera comes near. On foot nothing changes. */
const makeWay = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vStay;').replace('#include <project_vertex>', `#include <project_vertex>
    #ifdef USE_INSTANCING
      { vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; vStay = mix(1.0, smoothstep(6.5, 10.0, distance(cameraPosition.xz, root.xz)), smoothstep(2.6, 3.6, cameraPosition.y - root.y)); }
    #else
      vStay = 1.0;
    #endif`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vStay;')
    .replace('#include <map_fragment>', 'if (vStay < 0.999 && vStay <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;\n#include <map_fragment>');
};

export function foliageMaterials({ high, keep, gain = 1 }) {
  const map = keep(leafAtlas(high ? 512 : 256, 51));
  const leaves = keep(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.62, metalness: 0, envMapIntensity: 0.75, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: high }));
  leaves.userData.leafy = true; leaves.color.setScalar(gain);
  leaves.onBeforeCompile = (s) => {
    makeWay(s);
    s.uniforms.uSway = sway;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSway; uniform float uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 foot = instanceMatrix[3].xyz;
        #else
          vec3 foot = modelMatrix[3].xyz;
        #endif
        float gust = sin(uSway * 0.9 + foot.x * 0.35 + foot.z * 0.21) * 0.6 + sin(uSway * 1.7 + foot.z * 0.5) * 0.4;
        transformed.xz += aSway * (vec2(gust, gust * 0.6) + vec2(sin(uSway * 2.6 + position.x * 5.0 + position.y * 3.0), cos(uSway * 2.2 + position.z * 5.0)) * 0.55);
        transformed.y += aSway * 0.35 * sin(uSway * 2.9 + position.x * 7.0 + position.z * 6.0);`);
    s.fragmentShader = s.fragmentShader
      // far away the small pictures of the leaves lose their gaps and edges: keep the crown as full as it is close up
      .replace('#include <map_fragment>', `vec2 leafPx = vMapUv * vec2(textureSize(map, 0)); vec2 lx = dFdx(leafPx), ly = dFdy(leafPx);
        float leafMip = max(0.0, 0.5 * log2(max(dot(lx, lx), dot(ly, ly))));
        vec4 leafTexel = texture2D(map, vMapUv); leafTexel.a = min(1.0, leafTexel.a * (1.0 + leafMip * 0.22)); diffuseColor *= leafTexel;`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/float faceDirection = [^;]+;/, 'float faceDirection = 1.0;'))      // the shading follows the crown, whichever side of a card is seen
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        { vec3 L = directionalLights[0].direction; float through = pow(clamp(dot(normalize(vViewPosition), -L), 0.0, 1.0), 3.0) * 0.9 + 0.22 * clamp(-dot(normal, L), 0.0, 1.0);
          reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.1, 1.25, 0.45) * through * 0.24; }
        #endif`);
  };
  leaves.customProgramCacheKey = () => 'dsg-leaves';
  const bark = keep(new THREE.MeshStandardMaterial({ map: keep(barkTexture(high ? 128 : 64, 52)), roughness: 0.95, envMapIntensity: 0.6 })); bark.onBeforeCompile = makeWay; bark.customProgramCacheKey = () => 'dsg-bark';
  return { leaves, bark };
}

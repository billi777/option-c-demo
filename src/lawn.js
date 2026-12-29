// The ground outside (ADR 0082): a lawn with patches, mowing stripes and separate blades near the camera, fields beyond it, a line of trees far off, and the
// weathering and damp of paving, tarmac and concrete. Drawn in code; one shared top-down map says where there is grass and where things stand on the ground.
import * as THREE from 'three';
import { noiseTexture, rng, sway } from './noise.js';

/** The lawn seen from above, 1.6 m square: overlapping blades over dark soil, lighter towards the tips. */
export function grassPicture(S, seed) {
  const r = rng(seed), c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.fillStyle = 'rgb(44,56,24)'; g.fillRect(0, 0, S, S);
  const n = S * 34;
  for (let i = 0; i < n; i++) {
    const k = i / n, x = r() * S, y = r() * S, len = S * (0.010 + r() * 0.016), a = r() * 6.2832, l = 0.45 + 0.62 * k + (r() - 0.5) * 0.24, dry = r() < 0.07;
    g.strokeStyle = dry ? `rgba(${168 * l},${152 * l},${92 * l},0.8)` : `rgba(${(88 + r() * 34) * l},${(116 + r() * 30) * l},${(44 + r() * 16) * l},0.85)`;
    g.lineWidth = Math.max(0.8, S / 620) * (0.7 + r() * 0.8);
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len, mx = (x + ex) / 2 + (r() - 0.5) * len * 0.5, my = (y + ey) / 2 + (r() - 0.5) * len * 0.5;
    for (const dx of x < len ? [0, S] : x > S - len ? [0, -S] : [0]) for (const dy of y < len ? [0, S] : y > S - len ? [0, -S] : [0]) { g.beginPath(); g.moveTo(x + dx, y + dy); g.quadraticCurveTo(mx + dx, my + dy, ex + dx, ey + dy); g.stroke(); }
  }
  return c;
}

/** The lawn's map (red: open grass) with small patches of grass that walls close off on every side taken out: the floor of a bay is no lawn. `per`: pixels in a square metre. Gives how many patches went. */
export function closeYards(px, w, h, per, most = 5) {
  const seen = new Uint8Array(w * h), open = (i) => px[i * 4] > 127; let gone = 0;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !open(s)) continue; const patch = [s]; let edge = false; seen[s] = 1;
    for (let k = 0; k < patch.length; k++) { const i = patch[k], x = i % w, y = (i - x) / w; if (!x || !y || x === w - 1 || y === h - 1) edge = true; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !seen[j] && open(j)) { seen[j] = 1; patch.push(j); } }
    if (!edge && patch.length < most * per) { gone++; for (const i of patch) px[i * 4] = 0; }
  }
  return gone;
}

/** Shared by the lawn and its blades: colour by place. `mown` 1 inside the plot (stripes), 0 in the fields beyond. */
const LAWN_GLSL = `
uniform sampler2D uNoise, uSite; uniform vec4 uSiteBox; uniform vec4 uPlot; uniform vec2 uMow; uniform float uGain;
vec3 lawnTint(vec2 w, out float mown) {
  vec4 n1 = texture2D(uNoise, w / 46.0), n2 = texture2D(uNoise, w / 11.0 + 0.31), n3 = texture2D(uNoise, w / 3.1);
  vec2 q = max(uPlot.xy - w, w - uPlot.zw); mown = 1.0 - smoothstep(-0.2, 0.6, max(q.x, q.y));
  vec3 t = mix(vec3(0.84, 0.76, 0.72), vec3(1.26, 1.06, 1.06), smoothstep(0.25, 0.75, n2.g)) * mix(0.82, 1.16, n3.r);
  t = mix(t, vec3(1.42, 1.22, 0.86), smoothstep(0.52, 0.80, n1.g * 0.6 + n2.a * 0.4) * 0.62);                 // drier patches
  t *= 1.0 + mown * 0.085 * smoothstep(-0.25, 0.25, sin(dot(w, uMow) * 5.7)) - mown * 0.04;                   // mowing stripes
  vec2 f = w / vec2(82.0, 61.0) + (texture2D(uNoise, w / 420.0).rg - 0.5) * 1.1; vec2 id = floor(f); float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  vec3 field = h < 0.34 ? vec3(1.16, 1.02, 0.98) : h < 0.62 ? vec3(0.88, 0.84, 0.86) : h < 0.84 ? vec3(1.52, 1.20, 1.05) : vec3(1.02, 0.95, 0.90);
  vec2 e = abs(fract(f) - 0.5); field *= 1.0 - 0.45 * smoothstep(0.482, 0.496, max(e.x, e.y));                 // hedge lines between the fields
  float far = smoothstep(14.0, 60.0, max(q.x, q.y));
  return t * mix(vec3(1.0), field, far);
}
vec4 siteAt(vec2 w) { vec2 u = (w - uSiteBox.xy) / uSiteBox.zw; return all(greaterThan(u, vec2(0.0))) && all(lessThan(u, vec2(1.0))) ? texture2D(uSite, vec2(u.x, 1.0 - u.y)) : vec4(1.0, 0.0, 0.0, 1.0); }`;

export const siteUniforms = () => ({ uNoise: { value: noiseTexture() }, uSite: { value: null }, uSiteBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uPlot: { value: new THREE.Vector4() }, uMow: { value: new THREE.Vector2(1, 0) }, uGain: { value: 1 },      // uGain: grass in a house whose pictures are kept dark for its rooms
  // damp paving at night: a picture of the lit front (left half) and rear (right half) of the house, looked up where the mirrored line of sight meets it
  uFace: { value: null }, uFaceBox: { value: new THREE.Vector4() }, uFaceZ: { value: new THREE.Vector4() }, uFaceAxis: { value: new THREE.Vector2(0, 1) }, uWet: { value: 0 } });

const withWorld = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
};

export function lawnMaterial(u, { map, bump, keep }) {
  const m = keep(new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, roughness: 0.93, metalness: 0, envMapIntensity: 0.7 }));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); withWorld(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGround;${LAWN_GLSL}`)
      .replace('#include <map_fragment>', `float mown, w0 = vGround.y; vec2 w = vGround.xz; vec3 tint = lawnTint(w, mown);
        vec3 ga = texture2D(map, w / 1.6).rgb, gb = texture2D(map, vec2(w.y * 0.83 + w.x * 0.55, w.x * 0.83 - w.y * 0.55) / 2.7).rgb;
        vec3 g = mix(ga, gb, smoothstep(0.38, 0.62, texture2D(uNoise, w / 5.3).g));
        vec4 at = siteAt(w); diffuseColor.rgb = g * tint * uGain * (1.0 + 0.15 * smoothstep(3.0, 14.0, cameraPosition.y - w0)) * (1.0 - 0.62 * at.g);`);
  };
  m.customProgramCacheKey = () => 'dsg-lawn';
  return m;
}

/** Separate blades of grass round the camera: one patch that follows it, planted by the shared map, thinning out with distance. */
export function grassBlades(u, { count, radius, groundY, keep }) {
  const r = rng(77), pos = [], tip = [], idx = [], per = 5;
  for (let b = 0; b < per; b++) {                                        // a tuft: blades leaning out from one root
    const a = (b / per) * 6.2832 + r(), out = 0.010 + r() * 0.026, h = 0.032 + r() * 0.030, w = 0.0030, lean = 0.014 + r() * 0.026, i = pos.length / 3, cx = Math.cos(a) * out, cz = Math.sin(a) * out, sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
    pos.push(cx - sx, 0, cz - sz, cx + sx, 0, cz + sz, cx + Math.cos(a) * lean * 0.45 - sx * 0.8, h * 0.6, cz + Math.sin(a) * lean * 0.45 - sz * 0.8, cx + Math.cos(a) * lean * 0.45 + sx * 0.8, h * 0.6, cz + Math.sin(a) * lean * 0.45 + sz * 0.8, cx + Math.cos(a) * lean, h, cz + Math.sin(a) * lean);
    tip.push(0, 0, 0.6, 0.6, 1); idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2, i + 2, i + 3, i + 4);
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1)); g.setIndex(idx);
  const seat = new Float32Array(count * 4); for (let i = 0; i < seat.length; i++) seat[i] = r();
  g.setAttribute('aSeat', new THREE.InstancedBufferAttribute(seat, 4)); g.instanceCount = count;
  const m = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 0.7, side: THREE.DoubleSide }));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uSway: sway, uPatch: { value: radius * 2 }, uGroundY: { value: groundY } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float aTip; attribute vec4 aSeat; uniform float uSway, uPatch, uGroundY; varying vec3 vBlade;${LAWN_GLSL}`)
      .replace('#include <begin_vertex>', `vec2 seat = aSeat.xy * uPatch, w = seat + uPatch * floor((cameraPosition.xz - seat) / uPatch + 0.5);
        float away = distance(cameraPosition, vec3(w.x, uGroundY, w.y)) / (uPatch * 0.5); vec4 at = siteAt(w); float mown; vec3 tint = lawnTint(w, mown);
        float k = step(0.55, at.r) * (1.0 - smoothstep(0.55 + 0.4 * aSeat.w, 1.0, away)) * mix(1.5, 0.85, mown) * (0.75 + 0.6 * aSeat.z);
        float ca = cos(aSeat.z * 6.2832), sa = sin(aSeat.z * 6.2832); vec3 b = position; b.xz = mat2(ca, sa, -sa, ca) * b.xz; b.xz *= 1.0 + away * 2.2;
        float gust = sin(uSway * 1.6 + w.x * 0.9 + w.y * 0.6) + 0.5 * sin(uSway * 3.1 + w.y * 2.0); b.xz += vec2(0.7, 0.4) * gust * 0.006 * aTip * aTip;
        vec3 transformed = vec3(w.x, uGroundY, w.y) + b * k; vBlade = tint * mix(vec3(0.030, 0.046, 0.013), vec3(0.155, 0.215, 0.060), aTip) * (0.8 + 0.4 * aSeat.w) * uGain * (1.0 - 0.5 * at.g);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBlade;').replace('#include <map_fragment>', 'diffuseColor.rgb = vBlade;')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/float faceDirection = [^;]+;/, 'float faceDirection = 1.0;'));
  };
  m.customProgramCacheKey = () => 'dsg-blades';
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.name = 'grass'; mesh.userData.site = 'grass'; mesh.raycast = () => {};
  return mesh;
}

/** Woods and hedgerows on the skyline: three broken rings of drawn tree shapes, softened by the haze. One draw call. */
export function treeline({ high, keep, centre, groundY }) {
  const W = high ? 4096 : 2048, H = W / 16, r = rng(91), c = document.createElement('canvas'), k = document.createElement('canvas'); c.width = k.width = W; c.height = k.height = H;
  const C = c.getContext('2d', { willReadFrequently: true }), K = k.getContext('2d', { willReadFrequently: true });
  C.fillStyle = 'rgb(60,74,42)'; C.fillRect(0, 0, W, H); K.fillStyle = '#000'; K.fillRect(0, 0, W, H);
  const dab = (x, y, rad, col) => { for (const dx of [-W, 0, W]) { if (x + dx < -rad || x + dx > W + rad) continue; C.fillStyle = col; C.beginPath(); C.arc(x + dx, y, rad, 0, 7); C.fill(); if (rad > 0) { K.fillStyle = '#fff'; K.beginPath(); K.arc(x + dx, y, rad, 0, 7); K.fill(); } } };
  K.fillStyle = '#fff'; K.fillRect(0, H * 0.72, W, H * 0.28);
  for (let i = 0; i < 420; i++) {                                         // each tree: a crown of dabs, dark below and light on top
    const x = r() * W, tall = H * (0.28 + r() * 0.52), wide = tall * (0.32 + r() * 0.22), hue = r(), n = 46;
    for (let j = 0; j < n; j++) { const v = j / n, y = H - tall * (0.15 + 0.83 * v), half = wide * Math.sqrt(Math.max(0.02, 1 - (v * 1.9 - 0.85) ** 2)); for (let q = 0; q < 3; q++) { const l = 0.45 + v * 0.55 + (r() - 0.5) * 0.3; dab(x + (r() - 0.5) * 2 * half, y + (r() - 0.5) * tall * 0.05, H * (0.010 + r() * 0.022), `rgb(${(66 + hue * 34) * l | 0},${(84 + hue * 18) * l | 0},${(44 + hue * 6) * l | 0})`); } }
  }
  const cd = C.getImageData(0, 0, W, H).data, kd = K.getImageData(0, 0, W, H).data, px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, o = ((H - 1 - y) * W + x) * 4; px[o] = cd[i]; px[o + 1] = cd[i + 1]; px[o + 2] = cd[i + 2]; px[o + 3] = kd[i]; }
  const map = keep(new THREE.DataTexture(px, W, H)); Object.assign(map, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  const pos = [], nor = [], uv = [], idx = [];
  const arc = (rad, a0, a1, h, turns, shift) => { const n = Math.max(2, Math.ceil((a1 - a0) / 0.09)), b = pos.length / 3; for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, x = centre.x + Math.sin(a) * rad, z = centre.z + Math.cos(a) * rad; for (const v of [0, 1]) { pos.push(x, groundY - 0.3 + v * h, z); nor.push(-Math.sin(a) * 0.45, 0.85, -Math.cos(a) * 0.45); uv.push(shift + (a / 6.2832) * turns, v * 0.985); } if (i < n) idx.push(b + i * 2, b + i * 2 + 1, b + i * 2 + 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2); } };
  arc(300, 0, 6.2832, 13, 6, 0);
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + r() * 0.5; arc(190 + r() * 60, a, a + 0.45 + r() * 0.5, 7 + r() * 2.5, 5, r()); }
  for (let i = 0; i < 4; i++) { const a = i * 1.6 + r() * 0.8; arc(125 + r() * 35, a, a + 0.25 + r() * 0.3, 3.2 + r() * 1.6, 9, r()); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = keep(new THREE.MeshStandardMaterial({ map, roughness: 1, envMapIntensity: 0.8, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: high })); m.userData.leafy = true;
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/float faceDirection = [^;]+;/, 'float faceDirection = 1.0;')); };
  m.customProgramCacheKey = () => 'dsg-treeline';
  const mesh = new THREE.Mesh(g, m); mesh.name = 'treeline'; mesh.userData.site = 'backdrop'; mesh.raycast = () => {};
  return mesh;
}

/** Paving, tarmac, concrete, brick: stains and unevenness by place, darker where something stands on it, and damp at night so that lit windows and LED lines
 *  shine in it. Added to a finished material; its own pattern and colour stay. */
export function weathered(m, u, { stain = 0.16, wet = 1, flat = true } = {}) {
  if (m.userData.weathered) return m;
  m.userData.weathered = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), own = { uStain: { value: stain }, uDamp: { value: wet } };
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r); Object.assign(s.uniforms, { uNoise: u.uNoise, uSite: u.uSite, uSiteBox: u.uSiteBox, uFace: u.uFace, uFaceBox: u.uFaceBox, uFaceZ: u.uFaceZ, uFaceAxis: u.uFaceAxis, uWet: u.uWet, ...own }); withWorld(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGround; uniform sampler2D uNoise, uSite, uFace; uniform vec4 uSiteBox, uFaceBox, uFaceZ; uniform vec2 uFaceAxis; uniform float uWet, uStain, uDamp;
      vec3 faceAt(float x, float y, float side, float lod) { vec2 q = vec2((x - uFaceBox.x) / uFaceBox.y, y / uFaceBox.z); float e = smoothstep(-0.02, 0.06, q.x) * smoothstep(1.02, 0.94, q.x) * smoothstep(1.0, 0.9, q.y) * step(0.0, y); q = clamp(q, 0.004, 0.996); return textureLod(uFace, vec2((side > 0.0 ? q.x : 1.0 - q.x) * 0.5 + (side > 0.0 ? 0.0 : 0.5), q.y), lod).rgb * e; }`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
        vec4 stainA = texture2D(uNoise, vGround.xz / 5.7), stainB = texture2D(uNoise, vGround.xz / 1.3 + 0.4); float stainK = (stainA.r - 0.5) * 1.3 + (stainB.g - 0.5) * 0.7;
        vec2 su = (vGround.xz - uSiteBox.xy) / uSiteBox.zw; float stand = all(greaterThan(su, vec2(0.0))) && all(lessThan(su, vec2(1.0))) ? texture2D(uSite, vec2(su.x, 1.0 - su.y)).g : 0.0;
        diffuseColor.rgb *= (1.0 + stainK * uStain * 2.0) * (1.0 - ${flat ? '0.55' : '0.0'} * stand) * (1.0 - 0.35 * uWet * uDamp);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + stainK * 0.10, 0.05, 1.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uWet > 0.001 && uDamp > 0.0) {
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz); if (nW.y > 0.5) {
            nW = normalize(mix(vec3(0.0, 1.0, 0.0), nW, 0.35)); vec3 eye = normalize(vGround - cameraPosition), rf = reflect(eye, nW);
            float puddle = smoothstep(0.30, 0.75, stainA.g * 0.6 + stainB.r * 0.4), fr = 0.05 + 0.95 * pow(1.0 - clamp(dot(-eye, nW), 0.0, 1.0), 5.0);
            float across = dot(vGround.xz, uFaceAxis), side = across > uFaceZ.y ? 1.0 : -1.0, plane = side > 0.0 ? uFaceZ.x : uFaceZ.z, gap = abs(plane - across), go = -side * dot(rf.xz, uFaceAxis);
            vec2 along = vec2(uFaceAxis.y, -uFaceAxis.x); float px = dot(vGround.xz, along); vec3 shine = vec3(0.0);
            if (go > 0.02) { float t = gap / go; float lod = clamp(log2(1.0 + t * mix(4.5, 1.6, puddle)), 0.0, 6.0); for (int i = 0; i < 5; i++) { float o = (float(i) - 2.0) * 0.5; float hy = vGround.y + rf.y * t * exp2(o * mix(0.55, 0.22, puddle)); shine += faceAt(px + dot(rf.xz, along) * t, hy, side, lod) * exp(-o * o) ; } shine *= 0.52; }
            vec3 spill = faceAt(px, 1.3, side, 5.0) * 0.55 / (1.0 + gap * gap * 0.16) + faceAt(px, 3.6, side, 6.0) * 0.45 / (1.0 + gap * gap * 0.05);
            totalEmissiveRadiance += uWet * uDamp * (shine * fr * mix(1.6, 3.4, puddle) + spill * diffuseColor.rgb * 2.6);
          } }`);
  };
  m.customProgramCacheKey = () => `${key ? key() : ''}|weathered${flat ? 1 : 0}`;
  m.needsUpdate = true;
  return m;
}

/** The lit front and rear of the house at night as one picture (front left, rear right): what the damp ground mirrors. `hide` = everything that is not the house.
 *  The haze is moved out of reach and lamps are dimmed to nothing, not taken away: a scene with fewer lights or without fog needs every shader anew, and the page froze for seconds when Night was picked (ADR 0138). */
export function captureFaces(renderer, scene, u, box, [fx, fz], hide) {
  const W = 1024, along = new THREE.Vector3(fz, 0, -fx), front = new THREE.Vector3(fx, 0, fz), c = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const hw = Math.abs(along.x) * half.x + Math.abs(along.z) * half.z + 0.6, hd = Math.abs(front.x) * half.x + Math.abs(front.z) * half.z, top = box.max.y + 0.4;
  const rt = (captureFaces.rt ??= new WeakMap()); let target = rt.get(u);
  if (!target) { target = new THREE.WebGLRenderTarget(W, W / 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); rt.set(u, target); u.uFace.value = target.texture; }
  const cam = new THREE.OrthographicCamera(-hw, hw, top, 0, 0.1, hd * 2 + 40), lamps = [], off = hide.flatMap((o) => { const own = [], drawn = []; o?.traverse((x) => { if (x.isLight) own.push(x); else if (x.isMesh || x.isLine || x.isPoints || x.isSprite) drawn.push(x); }); lamps.push(...own); return !o ? [] : own.length ? drawn : [o]; }), was = off.map((o) => o.visible), glow = lamps.map((l) => l.intensity), bg = scene.background, fog = scene.fog, haze = fog && [fog.near, fog.far], keep = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear, wet = u.uWet.value;
  off.forEach((o) => { o.visible = false; }); lamps.forEach((l) => { l.intensity = 0; }); scene.background = null; if (fog) { fog.near = 1e6; fog.far = 2e6; } u.uWet.value = 0; renderer.setClearColor(0x000000, 1); renderer.autoClear = false;
  renderer.setRenderTarget(target); target.scissorTest = true; target.scissor.set(0, 0, W, W / 2); renderer.setRenderTarget(target); renderer.clear();
  for (const side of [1, -1]) {
    cam.position.copy(c).setY(0).addScaledVector(front, side * (hd + 12)); cam.lookAt(c.x, 0, c.z); cam.updateMatrixWorld(true);
    target.viewport.set(side > 0 ? 0 : W / 2, 0, W / 2, W / 2); target.scissor.copy(target.viewport); renderer.setRenderTarget(target); renderer.render(scene, cam);
  }
  renderer.setRenderTarget(keep); renderer.setClearColor(clear, alpha); renderer.autoClear = auto; scene.background = bg; if (fog) [fog.near, fog.far] = haze; u.uWet.value = wet; off.forEach((o, i) => { o.visible = was[i]; }); lamps.forEach((l, i) => { l.intensity = glow[i]; });
  const mid = c.dot(along), cz = c.dot(front);
  u.uFaceBox.value.set(mid - hw, hw * 2, top, 0); u.uFaceZ.value.set(cz + hd, cz, cz - hd, 0); u.uFaceAxis.value.set(fx, fz);
}

/** Convex pieces [[x, z], ...] with every convex room taken out of them: what is left of a drive that was drawn on under the house (ADR 0105). Untouched pieces come back as they were. */
export function outsideRooms(pieces, rooms) {
  const area = (c) => c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const half = (c, a, n, keep) => { const out = [], d = (p) => ((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]) * keep; c.forEach((p, i) => { const q = c[(i + 1) % c.length], u = d(p), v = d(q); if (u <= 0) out.push(p); if ((u < 0 && v > 0) || (u > 0 && v < 0)) { const t = u / (u - v); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); return out; };
  const real = (c) => c.length >= 3 && Math.abs(area(c)) > 1e-5;
  for (const room of rooms) {
    if (!real(room)) continue; const s = Math.sign(area(room)), next = [];
    for (const piece of pieces) {
      const parts = []; let rest = piece;                                          // cut off, edge by edge, what lies outside that edge; what is left at the end is inside the room
      for (let i = 0; i < room.length && real(rest); i++) { const a = room[i], b = room[(i + 1) % room.length], n = [(b[1] - a[1]) * s, (a[0] - b[0]) * s]; const cut = half(rest, a, n, -1); if (real(cut)) parts.push(cut); rest = half(rest, a, n, 1); }
      next.push(...(real(rest) ? parts : [piece]));
    }
    pieces = next;
  }
  return pieces;
}

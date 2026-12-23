// Trees and shrubs that look like themselves from every side (ADR 0106). engine/dsg/blender/plant_models.py grows a plant of real leaves and takes its colour, its depth and how
// six lights fall on it from all round. Here one flat card stands in for the whole plant: it always faces the visitor, and every point of it looks up, in the nearest pictures, what
// a ray from the eye would have met. The light is put together for the sun of the moment. One draw call per kind of plant and set, on a phone too.
import * as THREE from 'three';
import { sway } from './noise.js';

const BRIGHT = [4.6, 4.1, 3.5];      // the leaves' own colour is measured dark; the garden round them is drawn lighter than life, so they are too
const FILES = ['colour', 'light1', 'light2'];
/** Which files a kind needs: the small set for phones and Performance. */
export const filesOf = (kind, small) => FILES.map((f) => `${kind}-${f}${small ? '-s' : ''}.webp`);
/** Rings (how high one looks from) and how much each counts at this height; pure, for tests. The shader below does the same. */
export function ringWeights(rings, el) {
  const w = rings.map(() => 0); if (el <= rings[0].el) { w[0] = 1; return w; } const n = rings.length; if (el >= rings[n - 1].el) { w[n - 1] = 1; return w; }
  let k = 0; while (el > rings[k + 1].el) k++; const t = Math.min(1, Math.max(0, ((el - rings[k].el) / (rings[k + 1].el - rings[k].el) - 0.25) * 2)), s = t * t * (3 - 2 * t); w[k] = 1 - s; w[k + 1] = s; return w;
}
/** How much each of the four low lights and the high one count for a sun in this direction (plant axes: x east, -z north); pure, for tests. */
export function sunWeights([x, y, z], sideEl) {
  const h = Math.hypot(x, z) || 1e-6, el = Math.asin(Math.max(-1, Math.min(1, y))) * 57.29578, top = Math.min(1, Math.max(0, (el - sideEl) / (84 - sideEl))), c = [x / h, -z / h, -x / h, z / h].map((v) => Math.max(0, v) ** 2 * (1 - top)); return [...c, top];
}

const VERT = /* glsl */`
uniform float uHalf, uMid; varying vec3 vPl, vEye; varying vec4 vTurn; varying float vStay;
vec3 plantCard() {
  mat4 im = modelMatrix * instanceMatrix; vec3 sx = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz)); mat3 R = mat3(im[0].xyz / sx.x, im[1].xyz / sx.y, im[2].xyz / sx.z);
  vec3 c = vec3(0.0, uMid, 0.0), root = im[3].xyz, d; bool flat_ = projectionMatrix[2][3] == 0.0;
  if (flat_) { d = normalize((vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) * R) / sx); vEye = d; }
  else { vec3 eye = -(viewMatrix[3].xyz * mat3(viewMatrix)); vEye = ((eye - root) * R) / sx; d = normalize(vEye - c); }
  vec3 r = normalize(abs(d.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : cross(vec3(0.0, 1.0, 0.0), d)), u = cross(d, r);
  vPl = c + (r * position.x + u * position.y) * uHalf; vTurn = vec4(R[0][0], R[0][2], flat_ ? 1.0 : 0.0, fract(root.x * 0.37 + root.z * 0.61));
  vec3 cam = flat_ ? root + vec3(99.0, 0.0, 99.0) : -(viewMatrix[3].xyz * mat3(viewMatrix)); vStay = mix(1.0, smoothstep(6.5, 10.0, distance(cam.xz, root.xz)), smoothstep(2.6, 3.6, cam.y - root.y));      // seen from the air a plant makes way for the camera
  return vPl;
}`;
const FRAG = /* glsl */`
uniform vec3 uHaze; uniform sampler2D uA, uL1, uL2; uniform vec4 uRing[3]; uniform vec2 uAtlas; uniform float uMid, uSwayT; varying vec3 vPl, vEye; varying vec4 vTurn; varying float vStay;
vec3 pL1, pL2;
// one picture of the plant: where the ray meets it is found by its depth, then its colour and light are read there
void tile(int ring, float turn, float w, vec3 o, vec3 d, vec2 gx, vec2 gy, inout vec4 sum, inout vec3 s1, inout vec3 s2) {
  if (w < 0.004) return; vec4 g = uRing[ring]; float a = turn * 0.78539816, e = radians(g.x), half_ = g.y; vec3 z = vec3(cos(e) * cos(a), sin(e), -cos(e) * sin(a)), x = vec3(-sin(a), 0.0, -cos(a)), y = cross(z, x), c = vec3(0.0, uMid, 0.0);
  float across = uAtlas.x / g.z; vec2 cell = vec2(mod(turn, across), floor(turn / across)) * g.z + vec2(0.0, g.w), k = g.z / uAtlas; float dz = dot(d, z), h = 0.0, soft = max(0.0, log2(g.z * float(textureSize(uL1, 0).x) / uAtlas.x / 24.0));      /* the depth of the crown, not of every leaf */ vec2 q = vec2(0.5), dx = gx * k / (2.0 * half_), dy = gy * k / (2.0 * half_);
  for (int i = 0; i < 3; i++) { vec3 p = o + d * ((h - dot(o - c, z)) / dz) - c; q = vec2(dot(p, x), dot(p, y)) / (2.0 * half_) + 0.5; if (i < 2) h = (textureLod(uL1, (cell + clamp(q, 0.04, 0.96) * g.z) / uAtlas, soft).a - 0.5) * 2.0 * half_; }
  if (q.x < 0.003 || q.y < 0.003 || q.x > 0.997 || q.y > 0.997) return; vec2 uv = (cell + q * g.z) / uAtlas; vec4 t = textureGrad(uA, uv, dx, dy); float n = t.a * w;
  sum += vec4(t.rgb * n, n); vec3 l1 = textureGrad(uL1, uv, dx, dy).rgb, l2 = textureGrad(uL2, uv, dx, dy).rgb; s1 += l1 * l1 * n; s2 += l2 * l2 * n;
}
vec4 plant() {
  vec3 c = vec3(0.0, uMid, 0.0), o = vEye, d, look; if (vTurn.z > 0.5) { look = normalize(vEye); d = -look; o = vPl + look * 20.0; } else { d = normalize(vPl - vEye); look = normalize(vEye - c); }
  vec3 stir = vPl * vec3(5.1, 4.3, 4.7) + uSwayT * vec3(1.9, 2.3, 1.6) + vTurn.w * 40.0; o += (vec3(sin(stir.x + stir.y), 0.6 * sin(stir.y * 1.3), sin(stir.z - stir.y)) * 0.011 + vec3(sin(uSwayT * 0.8 + vTurn.w * 20.0), 0.0, 0.0) * 0.018) * clamp(vPl.y / (uMid * 2.0), 0.0, 1.0);
  float el = degrees(asin(clamp(look.y, -1.0, 1.0))), az = mod(atan(-look.z, look.x) / 0.78539816, 8.0), f = smoothstep(0.2, 0.8, fract(az)), a0 = floor(az), a1 = mod(a0 + 1.0, 8.0);
  int r0 = 0, r1 = 0; float v = 0.0; if (el > uRing[1].x) { r0 = 1; r1 = 2; v = (el - uRing[1].x) / (uRing[2].x - uRing[1].x); } else if (el > uRing[0].x) { r1 = 1; v = (el - uRing[0].x) / (uRing[1].x - uRing[0].x); } v = smoothstep(0.25, 0.75, v);
  vec2 gx = vec2(length(dFdx(vPl)), 0.0), gy = vec2(0.0, length(dFdy(vPl))); vec4 sum = vec4(0.0); vec3 s1 = vec3(0.0), s2 = vec3(0.0);
  tile(r0, a0, (1.0 - f) * (1.0 - v), o, d, gx, gy, sum, s1, s2); tile(r0, a1, f * (1.0 - v), o, d, gx, gy, sum, s1, s2); if (v > 0.004) { tile(r1, a0, (1.0 - f) * v, o, d, gx, gy, sum, s1, s2); tile(r1, a1, f * v, o, d, gx, gy, sum, s1, s2); }
  float m = max(sum.a, 1e-4); pL1 = s1 / m; pL2 = s2 / m; if (vStay < 0.999 && vStay <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard; return vec4(sum.rgb / m, sum.a);
}`;

/** One kind of plant from its pictures: { material, depth, mesh(list, gy) }. `gain`: how bright the garden's surfaces are drawn in this setting. */
function kindOf(meta, tex, keep, gain) {
  const most = Math.max(...meta.rings.map((r) => r.half)), geo = keep(new THREE.PlaneGeometry(2, 2)), ratio = meta.ratio_max.toFixed(3);
  const u = { uA: { value: tex[0] }, uL1: { value: tex[1] }, uL2: { value: tex[2] }, uRing: { value: meta.rings.map((r) => new THREE.Vector4(r.el, r.half, r.size, r.y)) }, uAtlas: { value: new THREE.Vector2(meta.width, meta.height) }, uMid: { value: meta.centre_m }, uHalf: { value: most * 1.12 }, uSwayT: sway, uHaze: { value: new THREE.Color(0.50, 0.60, 0.70) } };
  const wire = (s, shadow) => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT}`).replace('#include <begin_vertex>', 'vec3 transformed = plantCard();');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}`).replace('#include <map_fragment>', shadow ? 'diffuseColor.a = plant().a;' : 'diffuseColor *= plant(); diffuseColor.a = min(1.0, diffuseColor.a * 1.12);');
  };
  const material = keep(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1, alphaTest: 0.45, alphaToCoverage: true })); material.userData.leafy = true; material.color.setRGB(BRIGHT[0] * gain, BRIGHT[1] * gain, BRIGHT[2] * gain);
  material.onBeforeCompile = (s) => {
    wire(s, false);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float all = dot(pL2, vec3(0.0, 0.0, 1.0)) * ${ratio}; reflectedLight.indirectDiffuse *= all * 0.9; reflectedLight.directSpecular = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);
        #if NUM_DIR_LIGHTS > 0
          vec3 L = inverseTransformDirection(directionalLights[0].direction, viewMatrix), col = directionalLights[0].color; reflectedLight.directDiffuse = max(vec3(0.0), reflectedLight.directDiffuse - saturate(dot(normal, directionalLights[0].direction)) * col * BRDF_Lambert(material.diffuseColor));
          vec3 P = vec3(L.x * vTurn.x + L.z * vTurn.y, L.y, -L.x * vTurn.y + L.z * vTurn.x); float fl = max(length(P.xz), 1e-4), top = clamp((degrees(asin(clamp(P.y, -1.0, 1.0))) - ${meta.side_el.toFixed(1)}) / ${(84 - meta.side_el).toFixed(1)}, 0.0, 1.0); vec4 q = max(vec4(P.x, -P.z, -P.x, P.z) / fl, 0.0); q *= q * (1.0 - top);
          float air = 1.0 - exp(-max(0.0, length(vViewPosition) - 40.0) / 420.0); reflectedLight.indirectDiffuse *= 1.0 - air; reflectedLight.indirectDiffuse += uHaze * air * dot(col, vec3(0.12)) * 0.55; col *= 1.0 - air;
          float lit = (dot(q.xyz, pL1) + q.w * pL2.x + top * pL2.y) * ${ratio}, through = pow(saturate(dot(normalize(vViewPosition), -directionalLights[0].direction)), 2.0); reflectedLight.directDiffuse += col * lit * mix(vec3(1.0), vec3(1.30, 1.18, 0.50), through * 0.75) * BRDF_Lambert(material.diffuseColor);
        #endif
        }`);
  };
  material.customProgramCacheKey = () => `dsg-plant-${meta.kind}`;
  const depth = keep(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.45, side: THREE.DoubleSide })); depth.onBeforeCompile = (s) => wire(s, true); depth.customProgramCacheKey = () => `dsg-plant-shade-${meta.kind}`;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  return { kind: meta.kind, height: meta.centre_m * 2, material, depth,
    /** `list`: { x, z, s, sy, rot, tint } as elsewhere in the garden; `size`: metres of the drawn plant for s = 1. `far`: a wood on the skyline, no shade. */
    mesh(list, gy, { size = 1, tints = null, cast = true, dispose = keep } = {}) {
      const m = dispose(new THREE.InstancedMesh(geo, material, list.length)); let r2 = 0, y1 = 0; const mid = [0, 0]; for (const p of list) { mid[0] += p.x / list.length; mid[1] += p.z / list.length; }
      list.forEach((p, i) => { const k = p.s * size; m.setMatrixAt(i, m4.compose(at.set(p.x, gy + (p.y ?? 0) - 0.03, p.z), q.setFromAxisAngle(up, p.rot), sc.set(k, k * (p.sy ?? 1), k))); if (tints) m.setColorAt(i, c.setHex(tints[Math.floor((p.tint ?? 0) * tints.length) % tints.length])); r2 = Math.max(r2, Math.hypot(p.x - mid[0], p.z - mid[1]) + most * k * 1.3); y1 = Math.max(y1, most * 2.4 * k * (p.sy ?? 1)); });
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(mid[0], gy + y1 / 2, mid[1]), Math.hypot(r2, y1)); m.customDepthMaterial = depth; m.castShadow = cast; m.receiveShadow = false; m.raycast = () => {}; m.userData.site = 'planting'; m.name = `plants:${meta.kind}`;
      m.onBeforeRender = (r, s, cam, geometry, mat) => { geometry.drawRange.count = mat === material || mat === depth ? Infinity : 0; };                          // cards do not ring themselves with shade in the ambient-occlusion pass
      m.onBeforeShadow = (r, s, cam, sc2, geometry) => { geometry.drawRange.count = Infinity; };
      return m;
    },
    /** Other pictures of the same plant: the sharp ones for Realistic, the small ones again after it. */
    use(t) { [u.uA, u.uL1, u.uL2].forEach((x, i) => { x.value = t[i]; }); } };
}

/** The plants of this build, or null when it has none: { tree, shrub }. Fetched once per size. */
const got = new Map();
export function loadPlants(base, small, maxAnisotropy = 4) {
  const key = `${base}|${small}`; if (got.has(key)) return got.get(key);
  const one = (file, colour) => new Promise((yes, no) => new THREE.TextureLoader().load(new URL(`plants/${file}`, base).href, (t) => { t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = maxAnisotropy; t.premultiplyAlpha = false; yes(t); }, undefined, no));
  const all = (async () => { const idx = await (await fetch(new URL('plants/index.json', base))).json(), out = {}; await Promise.all(idx.plants.map(async (meta) => { out[meta.kind] = { meta, tex: await Promise.all(filesOf(meta.kind, small).map((f, i) => one(f, i === 0))) }; })); return out; })().catch((e) => { console.info('plants: drawn ones used', String(e).slice(0, 120)); return null; });
  got.set(key, all); return all;
}
/** Ready to plant with: a material each for this garden. */
export const plantKinds = (sets, keep, gain) => (sets ? Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, kindOf(v.meta, v.tex, keep, gain)])) : null);

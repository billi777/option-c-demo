// The Realistic setting (ADR 0084), above High: light worked out beforehand by the baker (tools/bake_light.mjs) and mixed here for the present preset and sliders.
// Walls, floors and ceilings read it from a light map; furniture and everything else inside reads it from a grid of points through the house. The sun itself, its
// shadows, reflections and the lit fittings stay live. Switched off, every material is exactly what High uses.
import * as THREE from 'three';
import { unwrap } from './lightuv.js';
import { meanLinear } from './materials.js';
import { detailFor, DETAIL_PARS } from './realmaterials.js';

const nameOf = (o) => `${o.userData.furniture.asset}|${o.userData.furniture.finish}|${(o.userData.furniture.levels ?? []).join()}`;
export const DENSITY = { floor: 1, ceiling: 1, interior_wall: 1, wall: 0.7, stair_tread: 1, internal_door: 0.8, trim: 0.8, skirting: 1, sill: 0.8, exterior_wall: 0.5, window_frame: 0.4, external_door: 0.6, structure: 0.08, slab: 0.12, roof_tile: 0.2, roof_trim: 0.25, roof_ridge: 0.2, rainwater: 0.2, outbuilding: 0.5 };

/** Timber shown in the finish's own colour: a photographed board is often darker than the oak that was chosen. One factor per colour, 1 for everything else. */
const means = new Map();
export function trueTint(m, finishes) {
  const f = finishes?.[m.userData.finish]; if (!f || !['timber', 'furniture_timber'].includes(f.family) || !m.map?.image || m.map.isDataTexture || !(m.map.image.width > 0) || (m.map.isCompressedTexture && !m.userData.mapMean)) return [1, 1, 1];
  if (!means.has(m.map)) means.set(m.map, m.map.isCompressedTexture ? m.userData.mapMean : meanLinear(m.map.image)); const t = means.get(m.map), want = new THREE.Color(m.userData.recoloured ?? f.color); return ['r', 'g', 'b'].map((k) => Math.min(2.6, Math.max(0.6, want[k] / Math.max(0.01, t[k] * m.color[k]))));
}
/** Built-in joinery made of plain boards (slat walls, fitted units) is lit as finely as the walls it stands on. */
const boarded = (o, assets) => o.isInstancedMesh && o.count === 1 && assets?.[o.userData.furniture?.asset]?.fixed && (assets[o.userData.furniture.asset].parts ?? []).filter((p) => p.material === o.userData.furniture.finish).every((p) => p.shape === 'box');

/** What the baked light depends on besides the building itself: where the furniture stands and where the lights are. A bake for another design is refused. */
export function designKey(m) {
  const r = (x) => Math.round(x * 1000), F = m.visual?.furniture, s = JSON.stringify([(F?.items ?? []).map((i) => [i.id, i.asset, (i.position ?? []).map(r), i.rotation_deg ?? 0]), (m.lighting?.elements ?? []).map((e) => [e.id, e.group, (e.p0 ?? []).map(r), (e.p1 ?? []).map(r), e.lumens])]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16).padStart(8, '0');
}

/** The building's own faces and its built-in joinery, in one fixed order: what the light map covers. */
export function litMeshes(meshes, outbuildings, furn = null, assets = null) {
  const joinery = []; furn?.traverse((o) => { if (boarded(o, assets)) joinery.push(o); }); joinery.sort((a, b) => (nameOf(a) < nameOf(b) ? -1 : 1));
  const out = [], v = new THREE.Vector3();
  for (const o of [...meshes, ...(outbuildings?.items ?? []).flatMap((i) => i.group.children.filter((c) => c.isMesh && !c.isInstancedMesh && c.userData.dsg)), ...joinery]) {
    if (o.userData.dsg?.ghost || /glass|glazing/.test(`${o.userData.surface} ${o.userData.dsg?.kind}`)) continue;
    o.updateWorldMatrix(true, false);
    const g = o.userData.raw ?? o.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, pos = new Float32Array(n * 3), M = o.isInstancedMesh ? new THREE.Matrix4().fromArray(o.instanceMatrix.array).premultiply(o.matrixWorld) : o.matrixWorld;
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(M); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
    out.push({ o, M, pos, two: !!o.userData.back, scale: DENSITY[o.userData.surface] ?? DENSITY[o.userData.dsg?.kind] ?? 0.5 });
  }
  return out;
}

const PARS = `
varying vec4 vRl; varying vec3 vRw;
uniform sampler2D uRlMap; uniform highp sampler3D uRlR, uRlG, uRlB; uniform vec3 uRlMin, uRlDim, uRlBoxLo, uRlBoxHi, uRlEye; uniform float uRlGlow, uRlCell, uRlRoomE, uRlBox; uniform vec3 uRlShade, uRlTint; uniform sampler2D uRlMir, uRlMirD; uniform mat4 uRlMirM, uRlMirInv; uniform float uRlPlane, uRlMirOn; uniform vec2 uRlMirPx;
vec3 rlVolume(vec3 p, vec3 n) {
  vec3 q = (p + n * 0.09 + normalize(cameraPosition - p) * 0.15 - uRlMin) / uRlCell, t = (q + 0.5) / uRlDim; vec4 b = vec4(1.0, n.y, n.z, n.x);
  vec4 r = texture(uRlR, t), g = texture(uRlG, t), c = texture(uRlB, t); vec4 k = vec4(0.2820948, 0.3257350, 0.3257350, 0.3257350) * b;
  return max(vec3(dot(r, k), dot(g, k), dot(c, k)), vec3(r.x, g.x, c.x) * 0.035);
}
vec3 rlLight(vec3 nW) {
  bool outer = gl_FrontFacing;
  #ifdef FLIP_SIDED
    outer = !outer;                                                    // the inside of a roof is drawn as a back face turned round
  #endif
  vec2 at = outer ? vRl.xy : vRl.zw; if (at.x > 0.0) return texture2D(uRlMap, at).rgb; vec3 t = (vRw - uRlMin) / (uRlDim * uRlCell); return rlVolume(vRw, nW); }
vec4 rlMirror(vec3 nW, float rough) {                                 // the polished floor: what stands on it is sharp at its foot, softer and longer the higher it is
  if (uRlMirOn < 0.5 || abs(vRw.y - uRlPlane) > 0.03 || nW.y < 0.8) return vec4(0.0);
  vec4 q = uRlMirM * vec4(vRw + vec3(nW.x, 0.0, nW.z) * 0.25, 1.0); vec2 at = q.xy / q.w; float d = texture2D(uRlMirD, at).x;
  vec4 h = uRlMirInv * vec4(vec3(at, d) * 2.0 - 1.0, 1.0); float up = d > 0.99999 ? 3.0 : max(0.0, h.y / h.w - uRlPlane), away = distance(cameraPosition, vRw);
  float px = clamp(rough * rough * 1.6 * up / (up + away) * uRlMirPx.y, 0.0, 60.0), lod = log2(max(1.0, px * 0.6)); vec3 s = vec3(0.0); float w = 0.0;
  for (int i = -3; i <= 3; i++) { float f = float(i) / 3.0, g = exp(-f * f * 2.0); s += textureLod(uRlMir, clamp(at + vec2(0.0, f * px * 1.6) / uRlMirPx, 0.002, 0.998), lod).rgb * g; w += g; }
  vec2 e = smoothstep(vec2(0.0), vec2(0.04), at) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - at); return vec4(s / w, e.x * e.y);
}
vec3 rlParallax(vec3 dir) {                                          // reflections of the room line up with its walls, not with the horizon
  if (uRlBox < 0.5 || any(lessThan(vRw, uRlBoxLo - 0.05)) || any(greaterThan(vRw, uRlBoxHi + 0.05))) return dir;
  vec3 a = (uRlBoxHi - vRw) / dir, b = (uRlBoxLo - vRw) / dir, f = max(a, b); float d = min(min(f.x, f.y), f.z); return vRw + dir * max(d, 0.0) - uRlEye;
}`;

// A camera's film curve: soft at the bright end, and strong light keeps its colour instead of turning white.
// (It takes the place of the Cineon curve, which nothing here uses: the output pass has no slot for a curve of one's own.)
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 (Optimized)?CineonToneMapping\( vec3 color \) \{[\s\S]*?\n\}/, `vec3 rlFilm(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 CineonToneMapping( vec3 color ) { color = max(color, vec3(0.0)) * toneMappingExposure * 0.6; float l = max(1e-5, dot(color, vec3(0.2126, 0.7152, 0.0722))); vec3 b = color * (rlFilm(vec3(l)).x / l); float over = max(b.r, max(b.g, b.b)); b = over > 1.0 ? mix(b / over, vec3(1.0), clamp((over - 1.0) * 0.5, 0.0, 0.6)) : b; return mix(rlFilm(color), b, 0.4); }`);

export async function createRealistic({ url, renderer, scene, meshes, outbuildings, manifest, light, leds, strips, mats, furn, roots, outside = () => [] }) {
  const base = new URL('.', url), index = await fetch(url).then((r) => { if (!r.ok) throw new Error('no baked light'); return r.json(); }), groups = index.groups;
  const pixels = async (f) => { const bmp = await createImageBitmap(await (await fetch(new URL(f, base))).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close(); return g.getImageData(0, 0, c.width, c.height).data; };
  // a layer's three channels stand under each other in one grey picture: put side by side again
  const image = async (f) => { const d = await pixels(f), N = index.width * index.height, px = new Uint8Array(N * 4); for (let k = 0; k < 3; k++) for (let i = 0, o = k * N * 4; i < N; i++, o += 4) px[i * 4 + k] = d[o]; const t = new THREE.DataTexture(px, index.width, index.height); Object.assign(t, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true }); return t; };
  const numbers = async (p) => { const d = await pixels(p.file), out = new Uint8Array(p.count); for (let i = 0, q = 0; q < p.count; i++) if (i % 4 !== 3) out[q++] = d[i]; return out; };
  if (index.format !== 'dsg-realistic/2' || index.model !== manifest.model?.sha256 || index.design !== designKey(manifest)) throw new Error('the baked light belongs to another build');
  const [tex, probes] = await Promise.all([Promise.all(index.layers.map((l) => image(l.file))), numbers(index.probes)]);

  // ---- the light map: every layer, weighted, into one picture
  const target = new THREE.WebGLRenderTarget(index.width, index.height, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const nL = index.layers.length, mu = { uW: { value: Array.from({ length: nL * 3 }, () => new THREE.Vector3()) } }; tex.forEach((t, i) => { mu[`uL${i}`] = { value: t }; });
  const mix = new THREE.ShaderMaterial({ uniforms: mu, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; ${tex.map((_, i) => `uniform sampler2D uL${i};`).join(' ')} uniform vec3 uW[${nL * 3}]; void main() { vec3 s = vec3(0.0), t; ${tex.map((_, i) => `t = texture2D(uL${i}, vUv).rgb; t *= t; t *= t; s += t.r * uW[${i * 3}] + t.g * uW[${i * 3 + 1}] + t.b * uW[${i * 3 + 2}];`).join(' ')} gl_FragColor = vec4(s, 1.0); }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mix), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qs.add(quad);
  // ---- the grid of points: twelve numbers each (red, green and blue: how much light, and from where)
  const [nx, ny, nz] = index.grid.n, n = nx * ny * nz, D = index.probes.max.length, vols = [0, 1, 2].map(() => { const t = new THREE.Data3DTexture(new Float32Array(n * 4), nx, ny, nz); Object.assign(t, { format: THREE.RGBAFormat, type: THREE.FloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1 }); return t; });
  renderer.extensions.get('OES_texture_float_linear');
  const L0 = new Float32Array(n * D), dirs = new Float32Array(n * D * 3);
  for (let c = 0; c < D; c++) for (let i = 0; i < n; i++) { const v = probes[c * 4 * n + i] / 255, L = v * v * v * v * index.probes.max[c]; L0[c * n + i] = L; for (let k = 0; k < 3; k++) dirs[(c * n + i) * 3 + k] = (probes[(c * 4 + 1 + k) * n + i] - 127.5) / 127.5 * L * 1.7321; }

  const u = { uRlMap: { value: target.texture }, uRlR: { value: vols[0] }, uRlG: { value: vols[1] }, uRlB: { value: vols[2] }, uRlMin: { value: new THREE.Vector3(...index.grid.min) }, uRlDim: { value: new THREE.Vector3(nx, ny, nz) }, uRlCell: { value: index.grid.cell }, uRlRoomE: { value: 0.1 }, uRlBox: { value: 0 }, uRlBoxLo: { value: new THREE.Vector3() }, uRlBoxHi: { value: new THREE.Vector3() }, uRlEye: { value: new THREE.Vector3() }, uRlShade: { value: new THREE.Vector3() }, uRlMir: { value: null }, uRlMirD: { value: null }, uRlMirM: { value: new THREE.Matrix4() }, uRlMirInv: { value: new THREE.Matrix4() }, uRlPlane: { value: 0 }, uRlGlow: { value: 2 }, uRlMirOn: { value: 0 }, uRlMirPx: { value: new THREE.Vector2(1, 1) } };
  const state = { on: false, dirty: true, last: 0, exposure: 1, want: 1, key: '' };

  // ---- the faces' places on the light map
  let placed = false; const joints = new Map(), faces = new Map();
  /** The house's own geometry while the setting is off, the same faces with their places on the light map while it is on. */
  const swap = (on) => { for (const [o, f] of faces) { if (on) f.was = o.geometry; else if (!f.was) continue; o.geometry = on ? f.real : f.was; if (o.userData.back) o.userData.back.geometry = o.geometry; } };
  /** Furniture was rebuilt: the joinery that is still the same piece gets its places back. */
  const replace = () => { if (!placed) return; furn.root.traverse((o) => { const a = o.isInstancedMesh && o.count === 1 && !o.geometry.attributes.aRl && o.userData.furniture ? joints.get(nameOf(o)) : null; if (!a) return; const g = o.geometry.toNonIndexed(); if (g.attributes.position.count * 4 !== a.length) { g.dispose(); return; } g.setAttribute('aRl', new THREE.BufferAttribute(a, 4)); o.geometry = g; }); };
  const place = () => {
    if (placed) return; placed = true;
    const lit = litMeshes(meshes, outbuildings, furn.root, manifest.visual.furniture.assets), map = unwrap(lit, index.density, index.width);
    if (map.height !== index.height) throw new Error(`the baked light belongs to another build (${map.height} rows, not ${index.height})`);
    lit.forEach((l, i) => { const own = l.o.userData.raw ?? l.o.geometry, g = own.index ? own.toNonIndexed() : own.clone(); g.setAttribute('aRl', new THREE.BufferAttribute(map.uv[i], 4)); if (l.o.isInstancedMesh) { joints.set(nameOf(l.o), map.uv[i]); l.o.geometry = g; } else faces.set(l.o, { real: g, was: null }); });
  };

  // ---- materials: patched once; the patch does nothing until the setting is on
  const patched = new Set(), tints = new Map();                 // timber: material -> its tint, worked out again when another picture arrives
  const retint = () => { for (const [m, t] of tints) if (t.map !== m.map || t.color !== m.color) { t.map = m.map; t.color = m.color; t.u.value.set(...trueTint(m, mats.visual.finishes)); state.redraw = true; } };
  const attach = (m, glow = false) => {
    if (!m?.isMeshStandardMaterial || patched.has(m) || m.userData.leafy) return m; patched.add(m);
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), id = m.userData.finish, d = detailFor(id, id ? mats.visual.finishes?.[id] : null), shade = /lamp_shade/.test(id ?? '');
    m.onBeforeCompile = (s, r) => {
      // the inputs go in even while the setting is off: three.js uses a finished shader again WITHOUT asking here, with the inputs of the last one it made
      prev?.call(m, s, r); if (!tints.has(m)) tints.set(m, { map: null, color: null, u: { value: new THREE.Vector3(1, 1, 1) } }); Object.assign(s.uniforms, u, { uRlTint: tints.get(m).u }, d ? { ...d.uniforms, uRdTint: { value: d.tint } } : {}); if (!state.on) return;
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= uRlTint;');
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRl; varying vec4 vRl; varying vec3 vRw;').replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          q = instanceMatrix * q;
        #endif
        vRw = (modelMatrix * q).xyz; vRl = aRl; }`);
      if (d) {
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${DETAIL_PARS} uniform vec3 uRdTint;`);
        if (d.flat) s.fragmentShader = s.fragmentShader.replace('diffuseColor *= texture2D(map, tuv);', 'diffuseColor.rgb = uRdTint;').replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * 0.10;').replace('roughnessFactor *= texture2D(roughnessMap, tuv).g;', '');
        s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `
          { vec3 rdN = normalize((vec4(normal, 0.0) * viewMatrix).xyz), rdB; float rdFar = clamp(1.6 - length(vViewPosition) * 0.13, 0.25, 1.0); vec4 rdT = rdAt(vRw, normalize((vec4(nonPerturbedNormal, 0.0) * viewMatrix).xyz), rdB);
            rdB -= rdN * dot(rdB, rdN); normal = normalize((viewMatrix * vec4(normalize(rdN + rdB * uRd.y * rdFar), 0.0)).xyz); diffuseColor.rgb *= mix(1.0, rdT.b * 2.0, uRd.z);
            float rdV = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); diffuseColor.rgb = mix(diffuseColor.rgb, min(vec3(1.0), diffuseColor.rgb * 1.7 + 0.04), rdV * uRd.w); }
          #include <lights_physical_fragment>`);
      }
      if (m.userData.ceilingLift) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vec3(0.0);');
      if (glow) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= min(1.0, uRlGlow / max(1e-4, max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b))));');
      if (shade) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 sN = normalize((vec4(normal, 0.0) * viewMatrix).xyz), sB; float th = rdAt(vRw, sN, sB).b * 2.0, rim = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); totalEmissiveRadiance = uRlShade * mix(0.5, 1.0, rim) * (0.45 + 0.55 * th) * (sN.y < -0.6 || !gl_FrontFacing ? 1.5 : 1.0); }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${PARS}`)
        .replace('#include <lights_fragment_maps>', `
          #if defined(RE_IndirectDiffuse)
            vec3 rlN = normalize((vec4(normal, 0.0) * viewMatrix).xyz), rlE = rlLight(rlN); vec4 rlFloor = vec4(0.0); irradiance = vec3(0.0); iblIrradiance = rlE * PI;
          #endif
          #if defined(USE_ENVMAP) && defined(STANDARD) && defined(ENVMAP_TYPE_CUBE_UV) && defined(RE_IndirectSpecular)
            { vec3 rlR = reflect(-geometryViewDir, normal); rlR = normalize(mix(rlR, normal, material.roughness * material.roughness)); rlR = rlParallax(inverseTransformDirection(rlR, viewMatrix));
              float rlOcc = clamp(dot(rlE, vec3(0.3, 0.5, 0.2)) / max(uRlRoomE, 1e-4), 0.10, 1.25);
              vec3 rlS = textureCubeUV(envMap, envMapRotation * normalize(rlR), material.roughness).rgb * envMapIntensity * rlOcc; vec4 rlM = rlMirror(rlN, material.roughness); radiance += mix(rlS, rlM.rgb, rlM.a * smoothstep(0.62, 0.4, material.roughness)); rlFloor = rlM; }
            #ifdef USE_CLEARCOAT
              { vec4 rlC = rlMirror(vec3(0.0, inverseTransformDirection(geometryClearcoatNormal, viewMatrix).y, 0.0), material.clearcoatRoughness); clearcoatRadiance += mix(textureCubeUV(envMap, envMapRotation * normalize(rlParallax(inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix))), material.clearcoatRoughness).rgb * envMapIntensity, rlC.rgb, rlC.a); }
            #endif
          #endif`);
    };
    m.customProgramCacheKey = () => `${key ? key() : ''}|${state.on ? `real${d?.kind ?? ''}${shade ? 's' : ''}${glow ? 'g' : ''}${m.userData.ceilingLift ? 'c' : ''}` : ''}`;
    return m;
  };
  const attachAll = () => { if (state.on) replace(); for (const m of mats.cache.values()) if (m.userData.finish && !/^glass/.test(m.name)) attach(m); for (const g of leds?.glowMeshes ?? []) attach(g.material, true); for (const r of roots()) r?.traverse((o) => { if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && !m.transparent) attach(m); }); };

  // ---- how bright each layer is now
  const GAIN = { sky: 1, sun: 1, led: 0.85, lamps: 2.2, kitchen: 1.0 }, warm = { lamps: [1, 0.655, 0.36], kitchen: [1, 0.72, 0.44] }, rgb = {};
  for (const g of groups) { const e = (manifest.lighting?.elements ?? []).find((x) => x.group === g); rgb[g] = e?.rgb ?? warm[g] ?? [1, 0.7, 0.44]; }
  const WHITE = 0;      // 0 = lamplight as warm as it is, 1 = corrected to white
  const adapt = (c) => { const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15; return c.map((x) => (x + (l - x) * WHITE) / l); };
  const weights = () => {
    const sk = light.realisticSky(), w = {}; w.sky = sk.sky.map((x) => x * GAIN.sky); w.sun_day = sk.day.map((x) => x * GAIN.sun); w.sun_low = sk.low.map((x) => x * GAIN.sun);
    for (const g of groups) { const lv = g === 'lamps' ? (leds?.master.room ?? 0) * GAIN.lamps : g === 'kitchen' ? (strips?.level ?? 0) * GAIN.kitchen : g === 'garden' ? 1.6 : (leds?.level(g) ?? 0) * GAIN.led; w[g] = adapt(rgb[g]).map((x) => x * lv); }
    return w;
  };
  const compose = () => {
    const w = weights(), ch = []; index.layers.forEach((l, i) => { for (let k = 0; k < 3; k++) { const v = mu.uW.value[i * 3 + k], m = l.max[k]; if (l.name.startsWith('leds_')) { const g = groups[+l.name.slice(5) * 3 + k], c = g ? w[g] : [0, 0, 0]; v.set(c[0] * m, c[1] * m, c[2] * m); } else { v.set(0, 0, 0); v.setComponent(k, w[l.name][k] * m); } } });
    const seen = renderer.getRenderTarget(), auto = renderer.shadowMap.needsUpdate; renderer.setRenderTarget(target); renderer.render(qs, qc); renderer.setRenderTarget(seen); renderer.shadowMap.needsUpdate = auto;
    for (const s of ['sky', 'sun_day', 'sun_low']) for (let k = 0; k < 3; k++) ch.push([0, 1, 2].map((q) => (q === k ? w[s][k] : 0))); for (const g of groups) ch.push(w[g]);
    for (let q = 0; q < 3; q++) { const a = vols[q].image.data; a.fill(0); for (let c = 0; c < D; c++) { const f = ch[c][q]; if (f < 1e-5) continue; for (let i = 0, o = c * n; i < n; i++, o++) { a[i * 4] += L0[o] * f; a[i * 4 + 1] += dirs[o * 3] * f; a[i * 4 + 2] += dirs[o * 3 + 1] * f; a[i * 4 + 3] += dirs[o * 3 + 2] * f; } } vols[q].needsUpdate = true; }
  };
  // ---- what stands outside is lit by the sky, also while the camera is in a room (whose own light then fills the scene): otherwise a fence in the shade is black
  const open = new Map(), setOutside = () => {
    const [tex, k] = state.on ? light.outdoorLight() : [null, 0]; if (state.on && tex) for (const g of outside()) g?.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) if (m?.isMeshStandardMaterial && !patched.has(m) && !open.has(m)) open.set(m, { map: m.envMap, k: m.envMapIntensity }); });
    for (const [m, was] of open) { if (tex) { if (m.envMap !== tex) { m.envMap = tex; state.redraw = true; } m.envMapIntensity = k; } else { m.envMap = was.map; m.envMapIntensity = was.k; } } if (!tex) open.clear();
  };
  // ---- the panes: from inside, the bright outside is brought down to what a photograph of the room would show; reflections stay
  const panes = new Map(), eachPane = (fn) => { for (const m of mats.cache.values()) if (/^glass_(clear|internal)/.test(m.userData.finish ?? '')) fn(m); };
  const setPanes = (keep) => eachPane((m) => {
    if (state.on && !panes.has(m)) { panes.set(m, { color: m.color.clone(), opacity: m.opacity, roughness: m.roughness, env: m.envMapIntensity }); m.color.set(0x000000); m.roughness = 0.03; m.envMapIntensity = 0.4; m.premultipliedAlpha = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.needsUpdate = true; }
    if (!state.on && panes.has(m)) { const p = panes.get(m); panes.delete(m); m.color.copy(p.color); Object.assign(m, { opacity: p.opacity, roughness: p.roughness, envMapIntensity: p.env, premultipliedAlpha: false, blending: THREE.NormalBlending, needsUpdate: true }); return; }
    if (state.on) m.envMapIntensity = state.inside ? 0.4 : 1.3;
    if (state.on) m.opacity = m.userData.finish === 'glass_internal' ? 0.06 : 1 - keep;
  });
  // ---- the polished floor: the house once more, seen from under the floor at half size
  const mir = { cam: new THREE.PerspectiveCamera(), rt: null, blank: new THREE.DataTexture(new Uint8Array(4), 1, 1), size: new THREE.Vector2(), draws: 0 }; mir.blank.needsUpdate = true; u.uRlMir.value = u.uRlMirD.value = mir.blank;
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), dir = new THREE.Vector3(), upv = new THREE.Vector3(), rq = new THREE.Quaternion(), pl = new THREE.Plane(), cp = new THREE.Vector4(), qv = new THREE.Vector4(), plain = new THREE.Matrix4();
  const mirror = (camera) => {
    const r = state.on && state.inside ? roomAt(camera.position) : null; u.uRlMirOn.value = 0; if (!r) return;
    const y = r.box.min.y; renderer.getDrawingBufferSize(mir.size); const w = Math.max(2, mir.size.x >> 1), h = Math.max(2, mir.size.y >> 1);
    if (!mir.rt) { mir.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); } else if (mir.rt.width !== w || mir.rt.height !== h) mir.rt.setSize(w, h);
    const c = mir.cam; camera.getWorldDirection(dir); camera.getWorldQuaternion(rq); upv.set(0, 1, 0).applyQuaternion(rq); c.position.copy(camera.position); c.position.y = 2 * y - c.position.y; c.up.set(upv.x, -upv.y, upv.z); dir.y = -dir.y; c.lookAt(dir.add(c.position)); c.projectionMatrix.copy(camera.projectionMatrix); c.near = camera.near; c.far = camera.far; c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert(); pl.setComponents(0, 1, 0, -(y + 0.004)).applyMatrix4(c.matrixWorldInverse); cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); const e = c.projectionMatrix.elements;
    qv.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); cp.multiplyScalar(2 / cp.dot(qv)); e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    plain.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); u.uRlMirInv.value.copy(plain).invert(); u.uRlMirM.value.multiplyMatrices(bias, plain); u.uRlPlane.value = y; u.uRlMirPx.value.set(w, h);
    const was = renderer.getRenderTarget(), sh = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, eye = u.uRlMir.value; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; u.uRlMir.value = u.uRlMirD.value = mir.blank;
    renderer.setRenderTarget(mir.rt); renderer.clear(); renderer.render(scene, c); mir.draws = renderer.info.render.calls; renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = sh; renderer.shadowMap.needsUpdate = need; u.uRlMir.value = mir.rt.texture; u.uRlMirD.value = mir.rt.depthTexture; u.uRlMirOn.value = 1;
  };
  // rooms as boxes, for reflections that line up with the walls
  const rooms = Object.values(manifest.minimap?.levels ?? {}).flatMap((lv) => lv.rooms.map((r) => { const l = manifest.levels.find((q) => r.id.startsWith(`${q.id}-`)), b = new THREE.Box3(); for (const p of r.polys) for (const [x, z] of p) b.expandByPoint(new THREE.Vector3(x, l?.ffl_m ?? 0, z)); b.max.y = (l?.ffl_m ?? 0) + 2.36; return { id: r.id, polys: r.polys, box: b }; }));
  const inside = (poly, x, z) => { let hit = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit; } return hit; };
  for (const ob of (outbuildings?.items ?? []).map((i) => i.ob)) if (ob?.size_mm && ob.centre) {          // the garden room is a room like any other
    const [w, d] = ob.size_mm.map((x) => x / 2000), a = THREE.MathUtils.degToRad(ob.rotation_deg ?? 0), poly = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => [ob.centre[0] + x * Math.cos(a) + z * Math.sin(a), ob.centre[2] - x * Math.sin(a) + z * Math.cos(a)]), b = new THREE.Box3(); for (const [x, z] of poly) b.expandByPoint(new THREE.Vector3(x, ob.floor_top_m ?? 0, z)); b.max.y = (ob.height_mm ?? 2500) / 1000 - 0.2; rooms.push({ id: ob.level, polys: [poly], box: b });
  }
  const roomAt = (p) => rooms.find((r) => p.y > r.box.min.y && p.y < r.box.max.y + 0.6 && r.polys.some((q) => inside(q, p.x, p.z))) ?? null;
  /** Mean light round a point (what the camera's exposure and the reflections' shade go by). */
  const lightAt = (p) => { let s = 0, m = 0; for (const [dx, dy, dz] of [[0, 0, 0], [0.9, 0, 0], [-0.9, 0, 0], [0, 0, 0.9], [0, 0, -0.9], [0, -0.6, 0], [0, 0.5, 0]]) { const x = Math.round((p.x + dx - u.uRlMin.value.x) / index.grid.cell), y = Math.round((p.y + dy - u.uRlMin.value.y) / index.grid.cell), z = Math.round((p.z + dz - u.uRlMin.value.z) / index.grid.cell); if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue; const i = ((z * ny + y) * nx + x) * 4; s += 0.2820948 * (vols[0].image.data[i] * 0.3 + vols[1].image.data[i] * 0.55 + vols[2].image.data[i] * 0.15); m++; } return m ? s / m : null; };

  // ---- the light meter: a 32 x 18 copy of what the camera sees, read back without waiting. It sees sunlit walls and dark corners alike, as a camera's does.
  const MW = 32, MH = 18, mt = new THREE.WebGLRenderTarget(MW, MH, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), mpx = new Float32Array(MW * MH * 4);
  const mm = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D t; varying vec2 vUv; void main() { float s = 0.0; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) s += log(max(1e-5, dot(min(vec3(1e4), texture2D(t, vUv + (vec2(x, y) - 1.5) / vec2(${MW * 4}.0, ${MH * 4}.0)).rgb), vec3(0.2126, 0.7152, 0.0722)))); gl_FragColor = vec4(s / 16.0); }` });
  const mq = new THREE.Mesh(quad.geometry, mm), msc = new THREE.Scene(); mq.frustumCulled = false; msc.add(mq); let reading = false;
  const meter = { enabled: true, needsSwap: false, clear: false, renderToScreen: false, setSize() {}, dispose() {}, value: null, render(r, _w, read) {
    if (reading || !state.on) return; reading = true; const inside = state.inside; mm.uniforms.t.value = read.texture; const was = r.getRenderTarget(); r.setRenderTarget(mt); r.render(msc, qc); r.setRenderTarget(was);
    r.readRenderTargetPixelsAsync(mt, 0, 0, MW, MH, mpx).then(() => { const v = []; let s = 0, w = 0; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const l = mpx[(y * MW + x) * 4], k = 1 - 0.6 * Math.hypot((x + 0.5) / MW - 0.5, (y + 0.5) / MH - 0.45) * 1.4; v.push(l); s += l * k; w += k; } v.sort((a, b) => a - b); meter.value = { inside, avg: Math.exp(s / w), high: Math.exp(v[Math.floor(v.length * 0.93)]) }; }).catch(() => {}).finally(() => { reading = false; });
  } };

  const api = {
    meter,
    index, mirror, mir, uniforms: u, state, target, attachAll, attach, lightAt, GAIN,
    get on() { return state.on; },
    set(on) {
      if (on === state.on) return; if (on) place(); swap(on); state.on = on; state.fresh = true; for (const m of mats.cache.values()) if (m.side === THREE.FrontSide) m.shadowSide = on ? THREE.DoubleSide : null;      // a roof is one sheet: it keeps the sun out from both sides
      if (on) { state.tone = renderer.toneMapping; renderer.toneMapping = THREE.CineonToneMapping; } else renderer.toneMapping = state.tone; attachAll(); for (const m of patched) m.needsUpdate = true;
      setOutside(); if (!on) setPanes(1); light.realLook(on); leds?.setPool(!on); for (const i of outbuildings?.items ?? []) i.group.traverse((o) => { if (o.userData.outbuildingLight) o.visible = !on; }); state.dirty = true;
    },
    changed() { state.dirty = true; },
    roomAt, captured(p) { const r = roomAt(p); api.setRoom(r?.box ?? null, p); },
    /** Every display frame: the exposure follows the light where the camera is, like a camera or an eye. Returns true while it is still settling. */
    expose(camera, dt, dollhouse = false) {
      if (!state.on) return false; const r = dollhouse ? null : roomAt(camera.position), L = r ? Math.max(0.004, lightAt(camera.position) ?? 0.1) : null, out = light.outsideExposure();
      const v = meter.value, d = light.night ? 0 : light.daylight;            // by lamplight a photograph is kept lower and warmer than by day
      state.inside = !!r; state.want = !r ? out : v?.inside ? Math.min((0.14 + 0.08 * d) / v.avg, (0.50 + 0.30 * d) / v.high) : 0.56 / L; const jump = state.fresh || dt > 0.4; state.fresh = false;
      const k = jump ? 1 : 1 - Math.exp(-dt * 3.2), was = state.exposure; state.exposure = Math.exp(Math.log(was) + (Math.log(state.want) - Math.log(was)) * k); if (Math.abs(state.exposure / state.want - 1) < 0.004) state.exposure = state.want;
      renderer.toneMappingExposure = state.exposure; setPanes(r ? Math.max(0.02, Math.min(0.94, out * 2.0 / state.exposure)) : 0.9);
      const g = (leds?.master.room ?? 0); u.uRlShade.value.set(1.0, 0.70, 0.42).multiplyScalar(g * (r ? 0.8 : 1.2) / state.exposure);
      u.uRlGlow.value = 4.0 / state.exposure; light.setGlowLine(1.8 / state.exposure); return Math.abs(state.exposure - was) > 1e-6;
    },
    /** Called before a frame is drawn: mixes the layers again when something changed. Returns true when it did. */
    update() {
      if (!state.on) return false; setOutside(); retint(); const key = JSON.stringify(weights()); if (key === state.key && !state.dirty) return false;
      const now = performance.now(); if (now - state.last < 45) { state.dirty = true; return false; } state.last = now; state.key = key; state.dirty = false; compose(); return true;
    },
    /** The box of the room the reflections were taken in. */
    setRoom(b, eye) { u.uRlBox.value = b ? 1 : 0; if (b) { u.uRlBoxLo.value.copy(b.min); u.uRlBoxHi.value.copy(b.max); } if (eye) { u.uRlEye.value.copy(eye); const e = lightAt(eye); if (e) u.uRlRoomE.value = e; } },
    dispose() { target.dispose(); tex.forEach((t) => t.dispose()); vols.forEach((t) => t.dispose()); },
  };
  return api;
}

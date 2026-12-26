// The Realistic setting (ADR 0084), above High: light worked out beforehand by the baker (tools/bake_light.mjs) and mixed here for the present preset and sliders.
// Walls, floors and ceilings read it from a light map; furniture and everything else inside reads it from a grid of points through the house. The sun itself, its
// shadows, reflections and the lit fittings stay live. Switched off, every material is exactly what High uses.
import * as THREE from 'three';
import { unwrap } from './lightuv.js';
import { meanLinear } from './materials.js';
import { detailFor, DETAIL_PARS } from './realmaterials.js';
import { treads } from './treads.js';
import { dressed, readPieces } from './softpieces.js';
import { partsGeometry } from './partmesh.js';
import { levers } from './levers.js';
import { realFront } from './realfront.js';
import { createOutlook, inFrontOf, seenFrom, streetTrees, unseen } from './outlook.js';
import { around } from './realaround.js';
import { PART, onFrontGarden } from './frontgarden.js';
import { createStill } from './still.js';
import { weathered } from './lawn.js';
import { skyColours } from './sky.js';

const nameOf = (o) => `${o.userData.furniture.merged ? 'merged' : o.userData.furniture.asset}|${o.userData.furniture.finish}|${(o.userData.furniture.levels ?? []).join()}`;
export const DENSITY = { floor: 1, ceiling: 1, interior_wall: 1, wall: 0.7, stair_tread: 1, internal_door: 0.8, trim: 0.8, skirting: 1, sill: 0.8, exterior_wall: 0.5, window_frame: 0.4, external_door: 0.6, structure: 0.08, slab: 0.12, roof_tile: 0.2, roof_trim: 0.25, roof_ridge: 0.2, rainwater: 0.2, outbuilding: 0.5 };

/** Timber shown in the finish's own colour: a photographed board is often darker than the oak that was chosen. One factor per colour, 1 for everything else. */
const means = new Map();
export function trueTint(m, finishes) {
  const f = finishes?.[m.userData.finish ?? m.userData.standsFor]; if (!f || !['timber', 'furniture_timber'].includes(f.family) || !m.map?.image || m.map.isDataTexture || !(m.map.image.width > 0) || (m.map.isCompressedTexture && !m.userData.mapMean)) return [1, 1, 1];
  if (!means.has(m.map)) means.set(m.map, m.map.isCompressedTexture ? m.userData.mapMean : meanLinear(m.map.image)); const t = means.get(m.map), want = new THREE.Color(m.userData.recoloured ?? f.color); return ['r', 'g', 'b'].map((k) => Math.min(2.6, Math.max(0.6, want[k] / Math.max(0.01, t[k] * m.color[k]))));
}
/** A bought model in one wooden material stands for a piece whose finish was chosen: it is shown in that finish's colour. */
export const standsFor = (asset, finishes) => { const vol = new Map(); for (const p of asset?.parts ?? []) vol.set(p.material, (vol.get(p.material) ?? 0) + p.size[0] * p.size[1] * p.size[2]); const top = [...vol].sort((a, b) => b[1] - a[1])[0]?.[0]; return ['timber', 'furniture_timber'].includes(finishes?.[top]?.family) ? top : null; };
export function markModels(root, visual) {
  const seen = new Map(); root?.traverse((o) => { const f = o.userData.furniture; if (!o.isMesh || !f?.external) return; const e = seen.get(f.asset) ?? seen.set(f.asset, new Set()).get(f.asset); for (const m of [o.material].flat()) e.add(m); });
  for (const [a, ms] of seen) if (ms.size === 1) { const [m] = ms, id = m.userData.finish ? null : standsFor(visual.furniture.assets[a], visual.finishes); if (id) { m.userData.standsFor = id; let far = 0; root.traverse((o) => { if (!o.isMesh || o.material !== m) return; const b = new THREE.Box3().setFromObject(o), s = b.max.sub(b.min), l = Math.max(s.x, s.z); if (l > far) { far = l; m.userData.along = s.x > s.z ? [1, 0] : [0, 1]; } }); } }
}
/** Built-in joinery made of plain boards (slat walls, fitted units) is lit as finely as the walls it stands on. */
const boarded = (o, assets) => {
  const f = o.userData.furniture; if (!o.isMesh || !f?.finish || /glass|lamp_shade/.test(f.finish)) return false; const boxes = (a) => a?.fixed && (a.parts ?? []).filter((p) => p.material === f.finish).every((p) => p.shape === 'box');
  return f.merged ? f.members.some((m) => boxes(assets?.[m.asset])) : o.isInstancedMesh && o.count === 1 && boxes(assets?.[f.asset]);
};
/** Which corners of a merged mesh belong to such joinery: [first, count] each; null when all of them do. */
const joineryOf = (o, assets) => { const f = o.userData.furniture; if (!f?.merged) return null; const out = []; let at = 0; for (const m of f.members) { if ((assets?.[m.asset]?.parts ?? []).filter((p) => p.material === f.finish).every((p) => p.shape === 'box') && assets?.[m.asset]?.fixed) out.push([at, m.corners]); at += m.corners; } return out; };

/** The furniture meshes with soft pieces in them, in one fixed order, and their finished shapes: { o, key, geometry } each. `pieces` as softpieces.js reads them. */
const ordinary = (parts) => { const g = partsGeometry(parts, 1); return { position: g.attributes.position.array, normal: g.attributes.normal.array, index: g.index.array }; };
export function softMeshes(root, visual, pieces, made = new Map()) {
  const out = []; root?.traverse((o) => { const f = o.userData.furniture; if (!o.isInstancedMesh || !f?.asset || f.external || !f.finish) return; const key = `${f.asset}|${f.finish}`, a = visual.furniture.assets?.[f.asset]; if (!a) return;
    if (!made.has(key)) { const d = dressed(a, f.finish, visual.finishes, pieces, ordinary); let g = null; if (d) { g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3)); g.setIndex(new THREE.BufferAttribute(d.index, 1)); g.userData.soft = d.soft; if (d.paper) g.setAttribute('aPg', new THREE.BufferAttribute(d.paper, 1, true)); g.computeBoundingSphere(); g.computeBoundingBox(); } made.set(key, g); }
    if (made.get(key)) out.push({ o, key, geometry: made.get(key) }); });
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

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
    const g = o.userData.raw ?? o.geometry, p = g.attributes.position, ix = g.index, part = joineryOf(o, assets), list = part ? part.flatMap(([a, n]) => Array.from({ length: n }, (_, i) => a + i)) : null, n = list ? list.length : ix ? ix.count : p.count, pos = new Float32Array(n * 3), M = o.isInstancedMesh ? new THREE.Matrix4().fromArray(o.instanceMatrix.array).premultiply(o.matrixWorld) : o.matrixWorld;
    for (let i = 0; i < n; i++) { const c = list ? list[i] : i; v.fromBufferAttribute(p, ix ? ix.getX(c) : c).applyMatrix4(M); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
    out.push({ o, M, pos, list, two: !!o.userData.back, scale: DENSITY[o.userData.surface] ?? DENSITY[o.userData.dsg?.kind] ?? (o.userData.furniture ? 0.9 : 0.5) });
  }
  return out;
}

/** Where rain runs off: every sill outside as [middle x, middle z, underside, half its length], the length negative for one that lies along z. */
export function sillsOf(meshes) {
  const out = [], b = new THREE.Box3(); for (const o of meshes) if (/sill/.test(`${o.userData.surface} ${o.userData.dsg?.kind}`) && out.length < 16) { b.setFromObject(o); const x = b.max.x - b.min.x, z = b.max.z - b.min.z; if (Math.max(x, z) > 0.2) out.push(new THREE.Vector4((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, b.min.y, x > z ? x / 2 : -z / 2)); }
  while (out.length < 16) out.push(new THREE.Vector4()); return out;
}

const PARS = `
varying vec4 vRl; varying vec3 vRw; varying float vOc; varying float vPg;
uniform sampler2D uRlMap; uniform highp sampler3D uRlR, uRlG, uRlB; uniform vec3 uRlMin, uRlDim, uRlBoxLo, uRlBoxHi, uRlEye; uniform float uRlMode, uRlGlow, uRlCell, uRlRoomE, uRlBox; uniform vec3 uRlShade, uRlTint; uniform vec4 uRlBulb[16]; uniform sampler2D uRlMir, uRlMirD; uniform mat4 uRlMirM, uRlMirInv; uniform float uRlPlane, uRlMirOn; uniform vec2 uRlMirPx;
vec3 rlVolume(vec3 p, vec3 n) {
  vec3 q = (p + n * 0.09 + normalize(cameraPosition - p) * 0.15 - uRlMin) / uRlCell, t = (q + 0.5) / uRlDim; vec4 b = vec4(1.0, n.y, n.z, n.x);
  vec4 r = texture(uRlR, t), g = texture(uRlG, t), c = texture(uRlB, t); vec4 k = vec4(0.2820948, 0.3257350, 0.3257350, 0.3257350) * b;
  return max(vec3(dot(r, k), dot(g, k), dot(c, k)), vec3(r.x, g.x, c.x) * 0.035);
}
vec3 rlLight(vec3 nW) {
  vec3 light = vec3(0.0); bool outer = gl_FrontFacing;
  #ifdef FLIP_SIDED
    outer = !outer;                                                    // the inside of a roof is drawn as a back face turned round
  #endif
  vec2 at = outer ? vRl.xy : vRl.zw; light = at.x > 0.0 ? texture2D(uRlMap, at).rgb : rlVolume(vRw, nW) * (1.0 - vOc); return light; }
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
  if (index.format !== 'dsg-realistic/3' || index.model !== manifest.model?.sha256 || index.design !== designKey(manifest)) throw new Error('the baked light belongs to another build');
  const [tex, probes, pieces] = await Promise.all([Promise.all(index.layers.map((l) => image(l.file))), numbers(index.probes), index.models?.soft ? fetch(new URL(index.models.soft.file, base)).then((r) => r.arrayBuffer()).then(readPieces).catch((e) => { console.warn('Realistic furniture:', e.message); return null; }) : null]);
  const shade = pieces && index.occlusion ? await numbers(index.occlusion) : null;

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

  const u = { uRlMap: { value: target.texture }, uRlR: { value: vols[0] }, uRlG: { value: vols[1] }, uRlB: { value: vols[2] }, uRlMin: { value: new THREE.Vector3(...index.grid.min) }, uRlDim: { value: new THREE.Vector3(nx, ny, nz) }, uRlCell: { value: index.grid.cell }, uRlRoomE: { value: 0.1 }, uRlSill: { value: sillsOf(meshes) }, uRlBox: { value: 0 }, uRlBoxLo: { value: new THREE.Vector3() }, uRlBoxHi: { value: new THREE.Vector3() }, uRlEye: { value: new THREE.Vector3() }, uRlShade: { value: new THREE.Vector3() }, uRlBulb: { value: Array.from({ length: 16 }, () => new THREE.Vector4(0, -99, 0, 1)) }, uRlMir: { value: null }, uRlMirD: { value: null }, uRlMirM: { value: new THREE.Matrix4() }, uRlMirInv: { value: new THREE.Matrix4() }, uRlPlane: { value: 0 }, uRlGlow: { value: 2 }, uRlMode: { value: 0 }, uRlMirOn: { value: 0 }, uRlMirPx: { value: new THREE.Vector2(1, 1) } };
  const state = { on: false, dirty: true, last: 0, exposure: 1, want: 1, key: '', show: 0, least: 0.04, most: 2.4 };      // the meter may move the exposure this far from what the light in the room asks for: glowing lamps are drawn against the exposure, so without limits the two could chase each other

  // ---- the faces' places on the light map
  let placed = false; const joints = new Map(), faces = new Map();
  /** The house's own geometry while the setting is off, the same faces with their places on the light map while it is on. */
  const swap = (on) => { for (const [o, f] of faces) { if (on) f.was = o.geometry; else if (!f.was) continue; o.geometry = on ? f.real : f.was; if (o.userData.back) o.userData.back.geometry = o.geometry; } };
  /** Furniture was rebuilt: the joinery that is still the same piece gets its places back. */
  const replace = () => { if (!placed) return; furn.root.traverse((o) => { const f = o.userData.furniture, a = o.isMesh && f && (f.merged || (o.isInstancedMesh && o.count === 1)) && !o.geometry.attributes.aRl ? joints.get(nameOf(o)) : null; if (!a) return; const g = o.geometry.toNonIndexed(); if (g.attributes.position.count * 4 !== a.length) { g.dispose(); return; } g.setAttribute('aRl', new THREE.BufferAttribute(a, 4)); o.geometry = g; }); };
  const place = () => {
    const lit = litMeshes(meshes, outbuildings, furn.root, manifest.visual.furniture.assets), map = unwrap(lit, index.density, index.width);
    if (map.height !== index.height) throw new Error(`the baked light belongs to another build (${map.height} rows, not ${index.height})`);
    placed = true;
    lit.forEach((l, i) => { const own = l.o.userData.raw ?? l.o.geometry, g = own.index ? own.toNonIndexed() : own.clone(); let uv = map.uv[i]; if (l.list) { uv = new Float32Array(g.attributes.position.count * 4); l.list.forEach((c, k) => uv.set(map.uv[i].subarray(k * 4, k * 4 + 4), c * 4)); } g.setAttribute('aRl', new THREE.BufferAttribute(uv, 4)); if (l.o.userData.surface === 'stair_tread') grainSteps(l.o, g); if (l.o.userData.furniture) { joints.set(nameOf(l.o), uv); l.o.geometry = g; } else faces.set(l.o, { real: g, was: null }); });
  };

  // ---- soft furniture: the made pieces take the place of the plain shapes while the setting is on, each point with how much of its surroundings it is hidden from
  const handles = new Map(), dressHandles = () => { if (state.on) for (const o of meshes) if (o.userData.surface === 'ironmongery') { if (!handles.has(o)) { const own = o.userData.raw ?? faces.get(o)?.was ?? o.geometry, d = levers(own.attributes.position.array); let g = null; if (d) { g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3)); g.setIndex(new THREE.BufferAttribute(d.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); } handles.set(o, g); } if (handles.get(o)) o.geometry = handles.get(o); } };
  const shapes = new Map(), dressSoft = () => {
    dressHandles(); if (!pieces) return; if (state.on) for (const { o, key, geometry } of softMeshes(furn.root, manifest.visual, pieces, shapes)) {
      if (o.geometry === geometry) continue; if (!geometry.attributes.aOc) { const w = index.occlusion?.meshes.find((x) => x.key === key), n = geometry.attributes.position.count, a = new Uint8Array(n); if (w && shade && w.count === geometry.userData.soft) a.set(shade.subarray(w.at, w.at + w.count)); geometry.setAttribute('aOc', new THREE.BufferAttribute(a, 1, true)); }
      o.userData.plainShape = o.geometry; o.geometry = geometry; o.boundingSphere = o.boundingBox = null;
    } else furn.root.traverse((o) => { if (o.userData.plainShape) { o.geometry = o.userData.plainShape; o.userData.plainShape = null; o.boundingSphere = o.boundingBox = null; } });
  };

  // ---- materials: patched once; the patch does nothing until the setting is on
  const patched = new Set(), tints = new Map();                 // timber: material -> its tint, worked out again when another picture arrives
  const retint = () => { for (const [m, t] of tints) if (t.map !== m.map || t.color !== m.color) { t.map = m.map; t.color = m.color; t.u.value.set(...trueTint(m, mats.visual.finishes)); state.redraw = true; } };
  const attach = (m, glow = false) => {
    if (!m?.isMeshStandardMaterial || patched.has(m) || m.userData.leafy) return m; patched.add(m);
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), id = m.userData.finish, d = detailFor(id, id ? mats.visual.finishes?.[id] : null), shade = /lamp_shade/.test(id ?? ''), thin = /curtain|voile/.test(id ?? ''), oak = veneer(m);
    m.onBeforeCompile = (s, r) => {
      // the inputs go in even while the setting is off: three.js uses a finished shader again WITHOUT asking here, with the inputs of the last one it made
      prev?.call(m, s, r); if (!tints.has(m)) tints.set(m, { map: null, color: null, u: { value: new THREE.Vector3(1, 1, 1) } }); Object.assign(s.uniforms, u, { uRlTint: tints.get(m).u }, oak ?? {}, d ? { ...d.uniforms, uRdTint: { value: d.tint } } : {}); if (!state.on) return;
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= uRlTint; if (vPg > 0.5) diffuseColor.rgb = vec3(0.76, 0.71, 0.60) * (0.86 + 0.14 * step(0.45, fract(vRw.y * 900.0)));');
      if (oak) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uRlOak; uniform vec4 uRlOakT; uniform vec2 uRlAx;').replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 oN = abs(normalize((vec4(vNormal, 0.0) * viewMatrix).xyz + 1e-6)); float al = dot(vRw.xz, uRlAx), ac = dot(vRw.xz, uRlAx.yx); vec2 oq = oN.y > 0.6 ? vec2(ac, al) : dot(oN.xz, uRlAx) > 0.6 ? vec2(vRw.y, ac) : vec2(vRw.y, al); vec3 oc = texture2D(uRlOak, oq * uRlOakT.w + 0.37).rgb * uRlOakT.rgb;
          diffuseColor.rgb = oc / max(uRlTint, vec3(1e-3)); }`);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRl; attribute float aOc; attribute float aPg; varying vec4 vRl; varying vec3 vRw; varying float vOc; varying float vPg;').replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          q = instanceMatrix * q;
        #endif
        vRw = (modelMatrix * q).xyz; vRl = aRl; vOc = aOc; vPg = aPg; }`);
      if (d) {
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${DETAIL_PARS} uniform vec3 uRdTint; uniform vec4 uRlSill[16];`);
        if (d.flat) s.fragmentShader = s.fragmentShader.replace('diffuseColor *= texture2D(map, tuv);', 'diffuseColor.rgb = uRdTint;').replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * 0.10;').replace('roughnessFactor *= texture2D(roughnessMap, tuv).g;', '');
        s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `
          { vec3 rdN = normalize((vec4(normal, 0.0) * viewMatrix).xyz), rdB; float rdFar = clamp(1.6 - length(vViewPosition) * 0.13, 0.25, 1.0); vec4 rdT = rdAt(vRw, normalize((vec4(nonPerturbedNormal, 0.0) * viewMatrix).xyz), rdB);
            rdB -= rdN * dot(rdB, rdN); normal = normalize((viewMatrix * vec4(normalize(rdN + rdB * uRd.y * rdFar * (uRlMode > 0.5 ? mix(0.12, 0.7, smoothstep(0.35, 0.8, roughnessFactor)) : 1.0)), 0.0)).xyz); diffuseColor.rgb *= mix(1.0, rdT.b * 2.0, uRd.z);
${d.kind === 'render' ? `            { float old = texture2D(uRdMap, vec2(vRw.x + vRw.z, vRw.y) * 0.11).b * 2.0, run = texture2D(uRdMap, vec2((vRw.x + vRw.z) * 0.55, vRw.y * 0.035)).b * 2.0, foot = smoothstep(0.55, 0.0, vRw.y);      // weather: a little uneven, faint runs down the wall, splashed at its foot
              diffuseColor.rgb *= (1.0 + (old - 1.0) * 0.13) * (1.0 - 0.10 * max(0.0, run - 1.0)) * mix(vec3(1.0), vec3(0.74, 0.71, 0.65), foot * clamp(0.62 + (old - 1.0) * 1.6, 0.0, 1.0));
              for (int i = 0; i < 16; i++) { vec4 sl = uRlSill[i]; if (sl.w == 0.0) break; float q = sl.w > 0.0 ? vRw.x - sl.x : vRw.z - sl.y, o = sl.w > 0.0 ? vRw.z - sl.y : vRw.x - sl.x, hw = abs(sl.w), dn = sl.z - vRw.y; if (abs(o) > 0.35 || dn < 0.0 || dn > 1.3 || abs(q) > hw + 0.05) continue;      // rain off a sill: faint runs, most at its two ends
                float dr = smoothstep(0.42, 0.62, texture2D(uRdMap, vec2(q * 1.7 + sl.x, dn * 0.022)).b) * 0.6 + 0.9 * exp(-pow((hw - abs(q)) / 0.045, 2.0)); diffuseColor.rgb *= 1.0 - vec3(0.15, 0.16, 0.18) * dr * exp(-dn * 2.4) * smoothstep(0.0, 0.03, dn); } }\n` : ''}            float rdV = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); diffuseColor.rgb = mix(diffuseColor.rgb, min(vec3(1.0), diffuseColor.rgb * 1.7 + 0.04), rdV * uRd.w); }
          #include <lights_physical_fragment>`);
      }
      if (m.userData.ceilingLift) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vec3(0.0);');
      if (glow) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= min(1.0, uRlGlow / max(1e-4, max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b))));');
      if (shade) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 sN = normalize((vec4(normal, 0.0) * viewMatrix).xyz), sB; float th = rdAt(vRw, sN, sB).b * 2.0, th2 = rdAt(vRw * 0.31, sN, sB).b * 2.0, rim = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
          vec4 bulb = uRlBulb[0]; float d2 = 1e9; for (int i = 0; i < 16; i++) { vec3 q = vRw - uRlBulb[i].xyz; float e = dot(q, q); if (e < d2) { d2 = e; bulb = uRlBulb[i]; } }
          float r2 = bulb.w * bulb.w, up = vRw.y - bulb.y, near = r2 / (r2 * 0.45 + d2 * 0.55 + up * up * 2.2), weave = 0.55 + 0.28 * th + 0.17 * th2 * th2;      // the cloth is brightest beside the bulb and falls off to its hems
          totalEmissiveRadiance = uRlShade * mix(vec3(1.0, 0.86, 0.70), vec3(1.0), clamp(near, 0.0, 1.0)) * (0.22 + 0.95 * near * near) * mix(0.62, 1.0, rim) * weave * (sN.y < -0.6 || !gl_FrontFacing ? 1.7 : 1.0); }`);
      // for the still picture (still.js) the same shader hands out what it is made of: its colour and roughness, its direction, its place
      s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uRlMode > 0.5) { float rlRough = material.roughness;
          #ifdef USE_CLEARCOAT
            if (material.clearcoat > 0.5) rlRough = material.clearcoatRoughness;
          #endif
          vec3 rlG = normalize(cross(dFdx(vRw), dFdy(vRw))); rlG /= abs(rlG.x) + abs(rlG.y) + abs(rlG.z); vec2 rlO = rlG.z >= 0.0 ? rlG.xy : (1.0 - abs(rlG.yx)) * vec2(rlG.x < 0.0 ? -1.0 : 1.0, rlG.y < 0.0 ? -1.0 : 1.0); rlO = floor((rlO * 0.5 + 0.5) * 4095.0 + 0.5);
          gl_FragColor = uRlMode < 1.5 ? vec4(diffuseColor.rgb, dot(totalEmissiveRadiance, vec3(1.0)) > 1e-4 ? 1.0 : 2.0 + clamp(rlRough, 0.0, 1.0)) : uRlMode < 2.5 ? vec4(normalize((vec4(normal, 0.0) * viewMatrix).xyz), ${thin ? '-0.45' : 'metalnessFactor'}) : vec4(vRw, rlO.x + rlO.y * 4096.0); }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${PARS}`)
        .replace('#include <lights_fragment_maps>', `
          #if defined(RE_IndirectDiffuse)
            vec3 rlN = normalize((vec4(normal, 0.0) * viewMatrix).xyz), rlE = rlLight(rlN)${thin ? ' + rlVolume(vRw, -rlN) * 0.45 * (1.0 - 0.5 * vOc)' : ''}; vec4 rlFloor = vec4(0.0); irradiance = vec3(0.0); iblIrradiance = rlE * PI;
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
    m.customProgramCacheKey = () => `${key ? key() : ''}|${state.on ? `real${d?.kind ?? ''}${shade ? 's' : ''}${thin ? 't' : ''}${oak ? 'o' : ''}${glow ? 'g' : ''}${m.userData.ceilingLift ? 'c' : ''}` : ''}`;
    return m;
  };
  const bulbs = () => { const b = new THREE.Box3(), m4 = new THREE.Matrix4(), c = new THREE.Vector3(), s = new THREE.Vector3(); let n = 0; const add = (bx) => { if (n > 15) return; bx.getCenter(c); bx.getSize(s); u.uRlBulb.value[n++].set(c.x, c.y - s.y * 0.06, c.z, Math.max(0.05, Math.min(s.x, s.z) / 2)); }; for (const r of roots()) r?.traverse((o) => { if (!o.isMesh || !/lamp_shade/.test(o.material?.name ?? '')) return; o.geometry.computeBoundingBox(); if (o.userData.furniture?.members) for (const mb of o.userData.furniture.members) add(mb.box); else if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); add(b.copy(o.geometry.boundingBox).applyMatrix4(m4.premultiply(o.matrixWorld))); } else add(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); }); };
  const attachAll = () => { if (state.on) replace(); dressSoft(); setWood(); markModels(furn.root, manifest.visual); bulbs(); for (const m of mats.cache.values()) if (m.userData.finish && !/^glass/.test(m.name)) attach(m); for (const g of leds?.glowMeshes ?? []) attach(g.material, true); for (const r of roots()) r?.traverse((o) => { if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && !m.transparent) attach(m); }); };

  // ---- real wood: one long-grained veneer in place of the small glued boards, along every board, step and slat, a different piece of it for each (ADR 0100)
  const wood = { maps: null, was: new Map() }, WOODS = ['furniture_timber', 'timber'];
  if (index.materials?.oak) { const o = index.materials.oak, one = async (f, colour) => { const t = await new THREE.TextureLoader().loadAsync(new URL(f, base).href); Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 16, colorSpace: colour ? THREE.SRGBColorSpace : THREE.NoColorSpace }); return t; }; try { const [map, normalMap, roughnessMap] = await Promise.all([one(o.maps.map, true), one(o.maps.normal), one(o.maps.rough)]); wood.maps = { map, normalMap, roughnessMap }; wood.size = o.size_m; } catch (e) { console.warn('Realistic wood:', e.message); } }
  /** A bought wooden model keeps its own joints and grooves, but its boards are cut from the same veneer as everything else in that finish. */
  const veneer = (m) => { const f = mats.visual.finishes?.[m.userData.standsFor]; if (!wood.maps || !f) return null; if (!means.has(wood.maps.map)) means.set(wood.maps.map, meanLinear(wood.maps.map.image)); const t = means.get(wood.maps.map), c = new THREE.Color(f.color); return { uRlOak: { value: wood.maps.map }, uRlOakT: { value: new THREE.Vector4(...['r', 'g', 'b'].map((k) => c[k] / Math.max(0.01, t[k])), 1 / wood.size) }, uRlAx: { value: new THREE.Vector2(...(m.userData.along ?? [1, 0])) } }; };
  const isWood = (m) => { const f = mats.visual.finishes?.[m.userData.finish]; return !!wood.maps && !!m.userData.wm && !!f && (f.family === 'furniture_timber' || (f.family === 'timber' && steps.has(m.userData.finish))); };
  const steps = new Set(); for (const o of meshes) if (o.userData.surface === 'stair_tread') steps.add(o.userData.finish);
  const setWood = () => { for (const m of mats.cache.values()) {
    const was = wood.was.get(m); if (state.on && isWood(m)) { if (m.map === wood.maps.map) continue; wood.was.set(m, { map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, tile: m.userData.wm.uTile.value.clone(), grain: m.userData.wm.uGrainU.value, defines: m.defines, mean: m.userData.mapMean, ns: m.normalScale.clone() });
      Object.assign(m, wood.maps); m.normalScale.set(0.7, 0.7); m.userData.mapMean = null; m.defines = { ...m.defines, USE_GRAIN: '' }; m.userData.wm.uTile.value.set(wood.size, wood.size); m.userData.wm.uGrainU.value = 0; m.needsUpdate = true;
    } else if (!state.on && was) { Object.assign(m, { map: was.map, normalMap: was.normalMap, roughnessMap: was.roughnessMap, defines: was.defines, needsUpdate: true }); m.normalScale.copy(was.ns); m.userData.mapMean = was.mean; m.userData.wm.uTile.value.copy(was.tile); m.userData.wm.uGrainU.value = was.grain; wood.was.delete(m); }
  } };
  /** The treads and risers of a stair run across it, each its own board. */
  const grainSteps = (o, g) => {
    const st = (manifest.stairs ?? []).find((x) => x.id === o.name); if (!st) return; const T = treads(o).map((t) => t.y), p = g.attributes.position, n = g.attributes.normal, a = new Int8Array(p.count * 4), v = new THREE.Vector3(), w = new THREE.Vector3(), ax = Math.abs(st.start_dir[0]) > 0.7 ? 2 : 0;
    for (let i = 0; i < p.count; i += 3) { let y = 0; for (let k = 0; k < 3; k++) y += v.fromBufferAttribute(p, i + k).applyMatrix4(o.matrixWorld).y / 3; w.fromBufferAttribute(n, i); const up = Math.abs(w.y) > 0.7; let s = T.findIndex((t) => t > y - (up ? 0.02 : 0)); if (s < 0) s = T.length; const r = Math.round(((((s * 2 + (up ? 0 : 1)) * 0.618034 + 0.17) % 1) * 2 - 1) * 127); for (let k = 0; k < 3; k++) { a[(i + k) * 4 + ax] = 127; a[(i + k) * 4 + 3] = r; } }
    g.setAttribute('aGr', new THREE.BufferAttribute(a, 4, true));
  };

  // ---- how bright each layer is now
  const GAIN = { sky: 1, sun: 1, led: 0.85, outer: 5.5, lamps: 2.0, kitchen: 0.06, strips: 0.22, garden: [1.6, 5], night: [0.055, 0.058, 0.074] }, warm = { lamps: [1, 0.655, 0.36], kitchen: [1, 0.72, 0.44] }, rgb = {};
  for (const g of groups) { const e = (manifest.lighting?.elements ?? []).find((x) => x.group === g); rgb[g] = e?.rgb ?? warm[g] ?? [1, 0.7, 0.44]; }
  const outer = new Set(groups.filter((g) => { const e = (manifest.lighting?.elements ?? []).filter((x) => x.group === g); return e.length && e.every((x) => x.exterior); }));      // light along the outside walls: seen against the evening sky
  const NEXT = [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]], near = new THREE.Vector3();      // a doorway between two rooms belongs to neither, but it is not outdoors
  const SHOW = 8;      // by day a room seen through its window has its lamps on, as bright beside the daylight as a photographer would make them
  const WHITE = 0.48;      // 0 = lamplight as warm as it is, 1 = corrected to white
  const adapt = (c) => { const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15; return c.map((x) => (x + (l - x) * WHITE) / l); };
  // at night the eye outside has got used to the dark: the sky counts for more there than seen from a lit room
  const weights = () => {
    const sk = light.realisticSky(), w = {}; w.sky = light.night && !state.inside ? GAIN.night : sk.sky.map((x) => x * GAIN.sky); w.sun_day = sk.day.map((x) => x * GAIN.sun); w.sun_low = sk.low.map((x) => x * GAIN.sun);
    for (const g of groups) { const lv = g === 'lamps' ? Math.max(leds?.master.room ?? 0, state.show * SHOW) * GAIN.lamps : g === 'kitchen' ? (strips?.level ?? 0) * GAIN.kitchen : g === 'garden' ? GAIN.garden[0] + (GAIN.garden[1] - GAIN.garden[0]) * (light.night ? 1 : 1 - light.daylight) : (leds?.level(g) ?? 0) * (outer.has(g) ? GAIN.outer : GAIN.led); w[g] = adapt(rgb[g]).map((x) => x * lv); }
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
    if (state.on) { setFront(); setRound(); } const [tex, k] = state.on ? light.outdoorLight() : [null, 0]; if (state.on && tex) for (const g of outside()) g?.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) if (m?.isMeshStandardMaterial && !patched.has(m) && !open.has(m)) open.set(m, { map: m.envMap, k: m.envMapIntensity }); });
    for (const [m, was] of open) { if (tex) { if (m.envMap !== tex) { m.envMap = tex; state.redraw = true; } m.envMapIntensity = k; } else { m.envMap = was.map; m.envMapIntensity = was.k; } } if (!tex) open.clear();
  };
  // ---- what the windows mirror from outside (outlook.js)
  const outlook = createOutlook({ renderer, scene }), street = { mesh: null, kinds: null }, lookOut = () => {
    const [ext, near, ground] = outside(), garden = ext?.userData.garden, tree = garden?.greenery.kinds?.tree ?? null; if (!ext) return;
    if (street.mesh && (street.mesh.parent !== ext || street.tree !== tree)) { street.mesh.removeFromParent(); street.mesh.dispose(); street.mesh = null; }
    const box = new THREE.Box3(); for (const r of rooms) box.union(r.box); const c = box.getCenter(new THREE.Vector3()), n = garden?.front;
    if (!street.mesh && tree && n && !near?.visible) { const e = Math.max(...[box.min.x, box.max.x].flatMap((x) => [box.min.z, box.max.z].map((z) => x * n[0] + z * n[1]))); street.tree = tree; street.mesh = unseen(tree.mesh(streetTrees(n, e, [c.x, c.z]), ground.position.y, { size: 1, cast: false, dispose: (x) => x }), outlook, true); street.mesh.name = 'real:street-trees'; ext.add(street.mesh); }
    if (!state.outdoors || light.night) return; const s = light.sun, d = s.position.clone().sub(s.target.position).normalize();
    if (outlook.take([d.x.toFixed(2), d.y.toFixed(2), d.z.toFixed(2), s.intensity.toFixed(1), light.daylight.toFixed(1), !!tree, !!near?.visible, front.key, ext.id].join('|'), new THREE.Vector3(c.x, ground.position.y + 2.6, c.z), [ext, near, ground, light.sky.dome])) { state.redraw = true; return; }
    for (const a of annexes()) if (a.group.visible && a.outlook.take([outlook.key, state.rev ?? 0, a.group.id].join('|'), a.at, a.sees)) { state.redraw = true; return; }      // one picture a frame
  };
  // The glass of an outbuilding looks back at the house, so it mirrors a picture of its own: taken from in front of its glass, with the house in it (ADR 0108)
  let annex = null; const annexes = () => (annex ??= (outbuildings?.items ?? []).map(({ ob, group }) => {
    const glass = []; group.traverse((o) => { if (o.isMesh && o.userData.site === ob.id && o.material?.userData?.finish === 'glass_clear') glass.push(o); }); if (!glass.length || !ob.centre) return null;
    const id = `glass_clear_${ob.id}`, F = manifest.visual.finishes; F[id] ??= { ...F.glass_clear }; const own = mats.material(id, THREE.DoubleSide); own.userData.outlook = createOutlook({ renderer, scene });
    const b = new THREE.Box3(); for (const o of glass) b.expandByObject(o); const at = new THREE.Vector3(...inFrontOf({ min: b.min.toArray(), max: b.max.toArray() }, [ob.centre[0], ob.centre[2]], ob.floor_top_m ?? 0));
    return { group, glass, was: glass.map((o) => o.material), own, outlook: own.userData.outlook, at, sees: seenFrom(group) };
  }).filter(Boolean)), setAnnexes = () => { for (const a of state.on || annex ? annexes() : []) a.glass.forEach((o, i) => { o.material = state.on ? a.own : a.was[i]; }); };
  // ---- the front garden, made of what it is made of (realfront.js); the ordinary one waits, hidden, for High
  const front = { group: null, key: '', hid: [] }, setFront = () => {
    const fg = manifest.site?.front_garden, [ext, , ground] = outside(); if (!fg || !ext) return; const mine = ext.children.filter((o) => o.isMesh && o.userData.site === 'front-garden'), drive = mine.find((o) => o.userData.siteTarget === 'driveway'), key = state.on ? `${drive?.userData.finish ?? ''}` : null;
    if (key === null) { for (const o of front.hid) o.visible = true; front.hid = []; if (front.group) front.group.visible = false; return; }
    if (!front.group || front.key !== key || front.group.parent !== ext) { front.group?.userData.dispose(); front.key = key; const rest = mine.find((o) => o.geometry.attributes.color && !o.geometry.attributes.plain && o !== drive); front.group = realFront(fg, { gy: ground.position.y, rooms: rooms.filter((r) => Math.abs(r.box.min.y) < 0.2).flatMap((r) => r.polys), look: mats.visual.finishes?.[key], colours: PART, rest: rest.material, sun: light.sun.position.clone().sub(light.sun.target.position).normalize().toArray() }); if (ext.userData.site) front.group.traverse((o) => { if (/^real:(stones|joints)$/.test(o.name)) weathered(o.material, ext.userData.site, { stain: 0.05, wet: 0.55 }); }); ext.add(front.group); }
    front.group.visible = true; for (const o of mine) if (o.visible) { o.visible = false; front.hid.push(o); }
  };
  // ---- a hedge and trees round the plot (realaround.js); where the real neighbours are shown instead, or the site has its own surroundings, nothing is made up
  const ring = { group: null }, setRound = () => {
    const [ext, near, ground] = outside(); if (!ext) return; ext.userData.garden?.sharpPlants(state.on); const show = state.on && !near?.visible && manifest.visual?.site?.environment?.planting !== false; if (!show) { if (ring.group) ring.group.visible = false; return; }
    const garden = ext.userData.garden, kinds = garden?.greenery.kinds ?? null;
    if (ring.group && (ring.group.parent !== ext || ring.kinds !== kinds)) { ring.group.userData.dispose(); ring.group = null; } ring.kinds = kinds;
    if (!ring.group) {
      let leaves = null, bark = null; ext.traverse((o) => { if (!o.isMesh || o.userData.site !== 'planting') return; if (o.material.userData.leafy) leaves ??= o.material; else bark ??= o.material; }); if (!kinds && (!leaves || !bark)) return;
      const box = new THREE.Box3(), fg = manifest.site?.front_garden, bd = manifest.site?.boundary?.polygon, add = (x, z) => box.expandByPoint(new THREE.Vector3(x, 0, z)); for (const r of rooms) for (const p of r.polys) for (const [x, z] of p) add(x, z); const mid = box.getCenter(new THREE.Vector3()); if (bd) for (const p of bd) add(p[0], p[2]); else box.expandByScalar(8);
      const n = fg?.front?.normal, far = fg ? Math.max(...fg.surfaces.flatMap((s) => s.polygon.map((p) => p[0] * n[0] + p[2] * n[2]))) + 1.4 : null, grow = [6, 7, 6, 7], rect = [box.min.x - grow[0], box.min.z - grow[1], box.max.x + grow[2], box.max.z + grow[3]];
      if (fg) { const ax = Math.abs(n[0]) > 0.5 ? 0 : 1, s = n[ax ? 2 : 0]; rect[ax + (s > 0 ? 2 : 0)] = far * s; }
      const keep = [], c = [mid.x, mid.z]; for (const v of Object.values(manifest.visual?.cameras ?? {})) { const p = v.position; if (!p || roomAt(new THREE.Vector3(...p))) continue; keep.push({ p: [p[0], p[2]], r: 3.5 }, { a: [p[0], p[2]], b: c, r: 2.2 }); }      // saved views from outside stay as they are framed
      ring.group = around({ rect, keep, off: (x, z) => !!fg && onFrontGarden(fg, x, z, 0.9), gy: ground.position.y, leaves, bark, kinds }); ext.add(ring.group);
    }
    ring.group.visible = true;
  };
  // ---- the panes: from inside, the bright outside is brought down to what a photograph of the room would show; reflections stay
  const panes = new Map(), eachPane = (fn) => { for (const m of mats.cache.values()) if (/^glass_(clear|internal)/.test(m.userData.finish ?? '')) fn(m); };
  // glass inside the house (a partition, the guard of a stair, a window between two rooms) shares the windows' finish but has a room behind it, not the bright outside: it gets a clear glass of its own
  const inner = { list: null, mat: null, was: new Map() }, setInner = () => {
    if (!state.on) { for (const [o, m] of inner.was) if (o.material === inner.mat) o.material = m; inner.was.clear(); return; }
    if (!inner.list) {
      const box = new THREE.Box3(), c = new THREE.Vector3(), s = new THREE.Vector3(), p = new THREE.Vector3(), all = []; scene.traverse((o) => { if (o.isMesh && o.parent?.name !== 'render-batches' && !Array.isArray(o.material) && o.material.userData.finish === 'glass_clear' && o.material.side === THREE.DoubleSide) all.push(o); });
      inner.list = all.filter((o) => { if (o.userData.partition || /guard/.test(o.name)) return true; box.setFromObject(o); box.getCenter(c); box.getSize(s); const t = s.x < s.z ? [1, 0] : [0, 1]; return [0.45, -0.45].every((d) => roomAt(p.set(c.x + t[0] * d, c.y, c.z + t[1] * d))); });
      if (inner.list.length) { const F = manifest.visual.finishes; F.glass_internal ??= { ...F.glass_clear }; inner.mat = mats.material('glass_internal', THREE.DoubleSide); }
    }
    for (const o of inner.list) if (o.material !== inner.mat) { inner.was.set(o, o.material); o.material = inner.mat; state.redraw = true; }
  };
  const MIRROR = 1.6;      // the shader weakens a mirrored picture by how clear the glass is; glass does not
  const setPanes = (keep) => eachPane((m) => {
    if (state.on && !panes.has(m)) { panes.set(m, { color: m.color.clone(), opacity: m.opacity, roughness: m.roughness, env: m.envMapIntensity }); m.color.set(0x000000); m.roughness = 0.03; m.envMapIntensity = 0.4; m.premultipliedAlpha = true; if (!m.userData.rlPane) { m.userData.rlPane = true; const own = m.customProgramCacheKey?.bind(m), was = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { was?.call(m, s, r); if (state.on) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor = vec3(0.16); material.specularF90 = 1.0;'); }; m.customProgramCacheKey = () => `${own ? own() : ''}|${state.on ? 'pane' : ''}`; } m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.needsUpdate = true; }
    if (!state.on && panes.has(m)) { const p = panes.get(m); panes.delete(m); m.color.copy(p.color); Object.assign(m, { envMap: null, opacity: p.opacity, roughness: p.roughness, envMapIntensity: p.env, premultipliedAlpha: false, blending: THREE.NormalBlending, needsUpdate: true }); return; }
    if (state.on) { const [tex, k] = light.outdoorLight(), seen = light.night || !state.outdoors ? null : (m.userData.outlook ?? outlook).texture, map = state.inside ? null : seen ?? tex; if (m.envMap !== map) { m.envMap = map; m.needsUpdate = true; } m.envMapIntensity = state.inside ? 0.4 : k * (1.5 + 2 * light.daylight); }      // from outside a window mirrors the sky; the strength only counts for a picture of the material's own
    if (state.on) m.opacity = m.userData.finish === 'glass_internal' || m.side === THREE.FrontSide ? 0.05 : 1 - keep; if (state.on && !state.inside && !light.night && m.envMap && m.envMap === (m.userData.outlook ?? outlook).texture) m.envMapIntensity = MIRROR / m.opacity;      // one-sided glass belongs to furniture: a shower screen, a cabinet door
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
  // A wall in a visitor's colour (ADR 0123) must not make the meter brighten the rest of the room: then it looks at a small copy of the same view with the approved walls. null while no wall is painted.
  let small = null; const approved = (r) => {
    if (!state.cam || !light.asApproved?.(true)) return null; small ??= new THREE.WebGLRenderTarget(MW * 4, MH * 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const was = r.getRenderTarget(), sh = r.shadowMap.autoUpdate, need = r.shadowMap.needsUpdate, auto = r.autoClear; r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; r.autoClear = true; r.setRenderTarget(small); r.render(scene, state.cam);
    r.setRenderTarget(was); r.shadowMap.autoUpdate = sh; r.shadowMap.needsUpdate = need; r.autoClear = auto; light.asApproved(false); return small.texture;
  };
  const meter = { enabled: true, needsSwap: false, clear: false, renderToScreen: false, setSize() {}, dispose() {}, value: null, render(r, _w, read) {
    if (reading || !state.on) return; reading = true; const inside = state.inside; mm.uniforms.t.value = approved(r) ?? read.texture; const was = r.getRenderTarget(); r.setRenderTarget(mt); r.render(msc, qc); r.setRenderTarget(was);
    r.readRenderTargetPixelsAsync(mt, 0, 0, MW, MH, mpx).then(() => { const v = []; let s = 0, w = 0; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const l = mpx[(y * MW + x) * 4], k = 1 - 0.6 * Math.hypot((x + 0.5) / MW - 0.5, (y + 0.5) / MH - 0.45) * 1.4; v.push(l); s += l * k; w += k; } v.sort((a, b) => a - b); const avg = Math.exp(s / w), high = Math.exp(v[Math.floor(v.length * 0.93)]); if (avg > 0 && high > 0) meter.value = { inside, avg, high }; }).catch(() => {}).finally(() => { reading = false; });
  } };

  // the usual light of a room (the middle one of nine places at chest height): someone standing in the one bright spot still sees the rest of the room
  const usual = new Map(), usualLight = (r) => {
    const was = usual.get(r); if (was?.key === state.key) return was.v; const lo = r.box.min, hi = r.box.max, at = new THREE.Vector3(), v = []; for (const a of [0.2, 0.5, 0.8]) for (const b of [0.2, 0.5, 0.8]) { at.set(lo.x + (hi.x - lo.x) * a, lo.y + 1.2, lo.z + (hi.z - lo.z) * b); if (roomAt(at) === r) { const e = lightAt(at); if (e) v.push(e); } }
    v.sort((x, y) => x - y); const m = v.length ? v[v.length >> 1] : Infinity; usual.set(r, { key: state.key, v: m }); return m;
  };
  const api = {
    meter, weights, still: null,
    index, mirror, mir, uniforms: u, state, target, attachAll, attach, lightAt, GAIN,
    get on() { return state.on; },
    set(on) {
      if (on === state.on) return; if (on && !placed) furn.asDesigned(place); swap(on); state.on = on; state.fresh = true; for (const m of mats.cache.values()) if (m.side === THREE.FrontSide) m.shadowSide = on || m.userData.sheet ? THREE.DoubleSide : null;      // a roof is one sheet: it keeps the sun out from both sides
      if (on) { state.tone = renderer.toneMapping; renderer.toneMapping = THREE.CineonToneMapping; } else renderer.toneMapping = state.tone; attachAll(); for (const m of patched) m.needsUpdate = true;
      setFront(); setRound(); setOutside(); setInner(); setAnnexes(); strips?.setGain(on ? GAIN.strips : 1); if (!on) setPanes(1); light.realLook(on); leds?.setPool(!on); for (const i of outbuildings?.items ?? []) i.group.traverse((o) => { if (o.userData.outbuildingLight) o.visible = !on; }); state.dirty = true;
    },
    changed() { state.dirty = true; state.rev = (state.rev ?? 0) + 1; },
    roomAt, captured(p) { const r = roomAt(p); api.setRoom(r?.box ?? null, p); },
    /** Every display frame: the exposure follows the light where the camera is, like a camera or an eye. Returns true while it is still settling. */
    expose(camera, dt, dollhouse = false, allow = 1) {      // allow: a detailed room lifts its dim walls by day, and the meter must not answer by darkening everything else
      state.cam = camera; if (!state.on || api.still?.state.on) return false;                 // the photograph being made keeps the exposure it began with
      const r = dollhouse ? null : roomAt(camera.position), L = r ? Math.max(0.004, Math.min(lightAt(camera.position) ?? 0.1, usualLight(r))) : null, out = light.outsideExposure();
      const v = meter.value, d = light.night ? 0 : light.daylight;            // by lamplight a photograph is kept lower and warmer than by day
      state.inside = !!r; state.want = !r ? out * (1 + 0.24 * d) : v?.inside ? Math.min(state.most / L, Math.max(state.least / L, allow * Math.min((0.215 + 0.05 * d) / v.avg, (0.74 + 0.28 * d) / v.high))) : 0.8 / L; const jump = state.fresh || dt > 0.4; state.fresh = false;
      const k = jump ? 1 : 1 - Math.exp(-dt * 3.2), was = state.exposure; state.exposure = Math.exp(Math.log(was) + (Math.log(state.want) - Math.log(was)) * k); if (Math.abs(state.exposure / state.want - 1) < 0.004) state.exposure = state.want;
      renderer.toneMappingExposure = state.exposure; setInner(); setPanes(r ? Math.max(0.02, Math.min(0.96, out * 2.7 / state.exposure)) : 0.9);
      state.outdoors = !r && !NEXT.some(([x, z]) => roomAt(near.set(camera.position.x + x, camera.position.y, camera.position.z + z))); const show = !state.outdoors || light.night ? 0 : light.daylight; state.show = jump ? show : Math.abs(show - state.show) < 0.02 ? show : state.show + (show - state.show) * (1 - Math.exp(-dt * 4)); if (state.show !== show) state.redraw = true;
      const g = Math.max(leds?.master.room ?? 0, state.show); u.uRlShade.value.set(1.0, 0.71, 0.43).multiplyScalar(g * (r ? 1.15 : 1.4) / state.exposure);
      u.uRlGlow.value = 4.0 / state.exposure; light.setGlowLine(1.8 / state.exposure); return Math.abs(state.exposure - was) > 1e-6;
    },
    /** Called before a frame is drawn: mixes the layers again when something changed. Returns true when it did. */
    update() {
      if (!state.on) return false; setOutside(); lookOut(); retint(); const key = JSON.stringify(weights()); if (key === state.key && !state.dirty) return false;
      const now = performance.now(); if (now - state.last < 45) { state.dirty = true; return false; } state.last = now; state.key = key; state.dirty = false; compose(); return true;
    },
    /** The box of the room the reflections were taken in. */
    setRoom(b, eye) { u.uRlBox.value = b ? 1 : 0; if (b) { u.uRlBoxLo.value.copy(b.min); u.uRlBoxHi.value.copy(b.max); } if (eye) { u.uRlEye.value.copy(eye); const e = lightAt(eye); if (e) u.uRlRoomE.value = e; } },
    outlook, annexes, dispose() { outlook.dispose(); for (const a of annex ?? []) a.outlook.dispose(); target.dispose(); tex.forEach((t) => t.dispose()); vols.forEach((t) => t.dispose()); },
  };
  // ---- stand still and it turns into a photograph (still.js)
  const mean16 = new Map(), meanMap = (m) => { const t = m.map; if (!t?.image) return [1, 1, 1]; if (t.isCompressedTexture) { const c = m.userData.mapMean; return c ? [c.r, c.g, c.b] : [1, 1, 1]; } if (!mean16.has(t)) { let v = [1, 1, 1]; try { const c = meanLinear(t.image); v = [c.r, c.g, c.b]; } catch { /* unreadable: the material's own colour */ } mean16.set(t, v); } return mean16.get(t); };
  const colourOf = (m) => { const t = meanMap(m), k = trueTint(m, mats.visual.finishes), c = m.color ?? { r: 0.5, g: 0.5, b: 0.5 }; return [c.r * t[0] * k[0], c.g * t[1] * k[1], c.b * t[2] * k[2]].map((x) => Math.min(0.92, Math.max(0.01, x))); };
  const glowOf = (m) => { if (/lamp_shade/.test(m.userData.finish ?? m.name)) return u.uRlShade.value.toArray().map((x) => x * 0.6); const e = m.emissive, i = m.emissiveIntensity ?? 1, v = e ? [e.r * i, e.g * i, e.b * i] : [0, 0, 0], k = Math.min(1, u.uRlGlow.value / Math.max(1e-4, ...v)); return v.map((x) => x * k); };
  const bakedSky = () => { const k = skyColours(46), kc = 0.32, mx = (a, b, q) => a.map((x, i) => x + (b[i] - x) * q), w = weights(), by = (c) => c.map((x, i) => x * w.sky[i]); return { up: by(mx(k.up, k.lit.map((x) => x * 0.8), kc)), low: by(mx(k.low, k.lit.map((x) => x * 0.7), kc * 0.6)), ground: by([0.29, 0.29, 0.25]), sun: [0, 1, 2].map((i) => (w.sun_day[i] + w.sun_low[i]) * 3.4) }; };
  api.startStill = (camera) => {
    const skip = new Set(outside().filter(Boolean)), roots2 = scene.children.filter((o) => !skip.has(o) && !o.isLight && !o.isCamera && !/sky|dome|cloud|scenery|label|helper|led-lighting/i.test(o.name));
    api.still = createStill({ renderer, scene, real: api, mode: u.uRlMode, colourOf, glowOf, sky: bakedSky, sun: () => light.sun.position.clone().sub(light.sun.target.position).normalize(), light, V: { camera, fit: { manifest, furn, strips, outbuildings }, get roots() { return [...roots2, front.group].filter(Boolean); }, get glow() { return [...(leds?.glowMeshes ?? [])]; } } }); return api.still;
  };
  return api;
}

// Detailed rooms (ADR 0110): one room of the house drawn from a package made beforehand in Blender (dsg_run.py room-set): its furniture made finely, with cloth, oak and
// stone you can come close to, and light worked out for every fitting apart, so the presets and the sliders mix it at once. The sun, its shadow and all reflections stay
// live. The ordinary room is still there underneath and comes back with one switch, and by itself when a piece is moved, the room is emptied or a floor is opened.
import * as THREE from 'three';
import { unpack } from './roomshapes.js';
import { lampCentres, shadeGlow } from './floorreflect.js';

const REFLECT_PX = 256;                            // the empty stand-in has the same size as the reflections that follow: a shader made for one size is made again for another, and the page freezes meanwhile
const LAYER = 7;                                   // what the polished floor mirrors
const adapt = (c, white = WHITE) => { const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15; return c.map((x) => (x + (l - x) * white) / l); };
const lum = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const TUNE = Object.fromEntries((new URLSearchParams(location.search).get('roomtune') ?? '').split(',').filter(Boolean).map((x) => { const [k, v] = x.split(':'); return [k, +v]; }));
const GAIN = { led: TUNE.led ?? 0.4, lamps: TUNE.lamps ?? 3.8 }, WARM = [1, 0.655, 0.36], WHITE = TUNE.white ?? 0.65;           // how far the eye gets used to the lamps' colour: at 0 the walls are yellow in the evening, at 1 they are grey
const DAY = TUNE.day ?? 4, DUSK = TUNE.dusk ?? 0.9;                         // the eye makes less of the difference between outdoors and indoors than a light meter does

// By day the eye opens up in the corners the window does not reach: dim walls and ceilings come up towards the bright ones, which stay as they are, so the window does not burn out.
// Nothing of it is left at dusk. How far: LIFT_BY (0 = as the light meter says), up to a level that is the same share of the picture's white in either setting.
const LIFT_BY = TUNE.lift ?? 0.5, LIFT_TO = TUNE.liftto ?? 0.9, LIFT_REAL = TUNE.liftreal ?? 0.9, REAL_DAY = TUNE.realday ?? 6, LIFT_SHARE = { interior_wall: 1, ceiling: 1, trim: 1, skirting: 1, sill: 1, internal_door: 0.7 };      // everything else half, a lamp shade none
const LIFT = 'rsE *= pow(max(1.0, uRsLiftTo / max(1e-4, dot(rsE, vec3(0.2126, 0.7152, 0.0722)))), uRsLift * uRsLiftBy);';

const shaped = (p) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2)); g.setAttribute('aLight', new THREE.BufferAttribute(p.light, 2, true)); g.setIndex(new THREE.BufferAttribute(p.ix, 1)); return { material: p.material, thin: p.thin, geometry: g }; };

const PARS = /* glsl */`
uniform sampler2D uRsLight, uRsLean, uRsTex, uRsNor, uRsMir; uniform vec3 uRsCol, uRsLo, uRsHi, uRsEye; uniform float uRsGain, uRsTile, uRsDeep, uRsFuzz, uRsLeanOn, uRsMirOn, uRsRoomE, uRsSlab, uRsShine, uRsSoft, uRsPolish, uRsGlow, uRsLift, uRsLiftTo, uRsLiftBy, uRsMatt; uniform vec3 uRsBulb; uniform vec4 uRsMirS; uniform sampler2D uRsMirD; uniform mat4 uRsMirM;
varying vec3 vRsP, vRsN; varying vec2 vRsUv, vRsL; varying float vRsT;
vec3 rsT, rsB;
void rsFrame(vec3 N, vec2 uv) { vec3 a = dFdx(vRsP), b = dFdy(vRsP); vec2 c = dFdx(uv), d = dFdy(uv); vec3 q = cross(b, N), r = cross(N, a); rsT = q * c.x + r * d.x; rsB = q * c.y + r * d.y; rsT /= max(1e-9, length(rsT)); rsB /= max(1e-9, length(rsB)); }
vec3 rsBox(vec3 R) { vec3 a = (uRsHi - vRsP) / R, b = (uRsLo - vRsP) / R, m = max(a, b); float t = max(0.0, min(min(m.x, m.y), m.z)); return vRsP + R * t - uRsEye; }
vec4 rsHash(vec2 p) { vec4 q = fract(vec4(p.xyx, p.y) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
// the floor's mirror picture: the further something stands from the floor, the softer; what stands on it is nearly sharp. s = size of the picture, and how the eye sees it
vec4 rsMirror(vec3 lean) {
  vec4 c = uRsMirM * vec4(vRsP, 1.0); vec2 k = c.xy / c.w + lean.xz * 2.0; float z = c.w, away = 0.0;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? 1.0 : -1.0, (i & 1) == 0 ? 1.0 : -1.0) * 0.006; float d = texture2D(uRsMirD, k + o).r; float e = uRsMirS.z * uRsMirS.w / (uRsMirS.w - d * (uRsMirS.w - uRsMirS.z)); away += clamp(e / max(z, 0.05) - 1.0, 0.0, 6.0) * 0.25; }
  float path = away * distance(cameraPosition, vRsP), r = clamp(RSBLUR * path / (path + distance(cameraPosition, vRsP)), 0.0012, 0.030); vec2 q = vec2(r * uRsMirS.y / uRsMirS.x, r * 1.35); float b = max(0.0, log2(r * uRsMirS.y * 0.85));
  vec4 t = textureLod(uRsMir, k, b) * 0.2; for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982, h = (i & 1) == 0 ? 1.0 : 0.55; t += textureLod(uRsMir, k + vec2(cos(a), sin(a)) * q * h, b) * ((i & 1) == 0 ? 0.075 : 0.125); }
  return t;
}
`.replace('RSBLUR', (TUNE.blur ?? 0.016).toFixed(4));
// what the surface is here: its colour, and which way its threads or pores lean
const SURFACE = {
  weave: 'vec3 q = texture2D(uRsTex, vRsUv / uRsTile).rgb; rsC *= q.b * 2.0; rsFrame(rsN, vRsUv); vec2 s = (q.rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x + rsB * s.y);',
  plain: '',
  wood: 'vec2 w = vRsUv / uRsTile; rsC *= texture2D(uRsTex, w).rgb; rsFrame(rsN, vRsUv); vec2 s = (texture2D(uRsNor, w).rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x + rsB * s.y);',
  leaf: 'rsC *= texture2D(uRsTex, vRsUv).rgb; rsFrame(rsN, vRsUv); vec2 s = (texture2D(uRsNor, vRsUv).rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x + rsB * s.y);',
  stone: `vec2 w = vRsP.xz / uRsSlab, id = floor(w), f = w - id; vec4 h = rsHash(id + 17.0); vec2 dx = dFdx(w), dy = dFdy(w); float a = floor(h.x * 4.0) * 1.5707963; mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
    rsC *= textureGrad(uRsTex, r * (f - 0.5) * uRsSlab / uRsTile + h.yz, r * dx * uRsSlab / uRsTile, r * dy * uRsSlab / uRsTile).rgb * (0.985 + 0.03 * h.w);
    vec2 e = min(f, 1.0 - f) * uRsSlab, px = fwidth(w) * uRsSlab; float j = min(e.x, e.y), pw = max(1e-4, e.x < e.y ? px.x : px.y), g = clamp((0.0011 - j) / pw + 0.5, 0.0, 1.0) * min(1.0, 0.0022 / pw + 0.25); rsC *= mix(vec3(1.0), vec3(0.62, 0.60, 0.57), g); rsJoint = g;
    rsM = normalize(rsN + vec3(h.y - 0.5, 0.0, h.z - 0.5) * 0.0022);`,
};

export async function createRoomset({ url, room, renderer, scene, light, leds, mats, manifest, furn, meshes, groundY = 0, indoors = () => true, small = false, leavesHidden = () => false, fits = () => true }) {
  const get = async (f) => { const r = await fetch(new URL(f, url)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  const doc = await (await get(`${room}.json`)).json(), shapes = small ? doc.shapes_small : doc.shapes; let bytes = 0;
  const image = async (f, srgb = false, flip = true) => { const b = await (await get(f)).blob(); bytes += b.size; const bm = await createImageBitmap(b, { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new THREE.Texture(bm); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; };
  const surface = async (f, srgb) => { const t = await image(f, srgb); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = small ? 4 : 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  const map = async (f, half) => { const t = await image(f); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; if (half) t.userData.half = true; return t; };
  const file = (e, k) => (small && e[`${k}_small`]) || e[k];
  const pics = {}, jobs = Object.entries(doc.pictures).map(async ([n, e]) => { pics[n] = e.type === 'weave' ? { map: await surface(small ? e.small : e.file, false) } : { map: await surface(file(e, 'map'), true), normal: e.normal ? await surface(file(e, 'normal'), false) : null }; });
  const layers = doc.layers.map((l) => ({ ...l })); for (const l of layers) jobs.push(map(small ? l.small : l.file).then((t) => { l.map = t; })); if (!small) for (const l of layers) jobs.push(map(l.lean).then((t) => { l.leanMap = t; }));
  let parts = null; jobs.push(get(shapes.file).then(async (r) => { const b = await r.blob(); bytes += b.size; parts = unpack(new Uint8Array(await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), shapes).map(shaped); }));
  await Promise.all(jobs);

  // ---- the light of now: every layer times how bright its fittings are, in one picture; and from which side it comes, in another
  const px = layers[0].map.image.width, HF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const lit = new THREE.WebGLRenderTarget(px, px, HF), lean = new THREE.WebGLRenderTarget(small ? 1 : 1024, small ? 1 : 1024, HF), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), qs = new THREE.Scene();
  const mixer = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, g: { value: null }, w: { value: new THREE.Vector3() }, lean: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D t, g; uniform vec3 w; uniform float lean; varying vec2 v; void main() { vec3 c = texture2D(t, v).rgb; c *= c; c *= c; c *= w; if (lean > 0.5) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor = vec4((texture2D(g, v).rg - 0.5) * 3.2 * l, l, 1.0); } else gl_FragColor = vec4(c, 1.0); }' });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mixer); quad.frustumCulled = false; qs.add(quad);
  const rgb = {}; for (const l of layers) rgb[l.name] = l.name === 'lamps' ? WARM : (manifest.lighting?.elements ?? []).find((e) => e.group === l.name)?.rgb ?? [1, 1, 1];
  const state = { on: false, key: '', gain: 1, mean: 0, dirty: true, last: 0, reflect: 'full' };
  const weights = (asSet = true) => { const white = light.real?.on ? TUNE.white ?? 0.6 : WHITE, s = light.realisticSky(), w = {}, d = DUSK + (DAY - DUSK) * light.daylight; for (const l of layers) w[l.name] = l.name === 'sky' ? s.sky.map((x) => x * d) : l.name === 'sun_day' ? s.day.map((x) => x * d) : l.name === 'sun_low' ? s.low.map((x) => x * d) : l.name === 'lamps' ? adapt(WARM, white).map((x) => x * (asSet ? leds.master : leds.starts).room * GAIN.lamps) : adapt(rgb[l.name], white).map((x) => x * (asSet ? leds.level(l.name) : leds.sceneLevel(l.name)) * GAIN.led); return w; };
  const byDay = () => (light.night ? 0 : Math.max(0, light.daylight - 0.1) / 0.9);                  // nothing of what belongs to the day is left in the evening scene
  const u = { uRsLight: { value: lit.texture }, uRsLean: { value: lean.texture }, uRsMir: { value: null }, uRsLo: { value: new THREE.Vector3(...doc.box.lo) }, uRsHi: { value: new THREE.Vector3(...doc.box.hi) }, uRsEye: { value: new THREE.Vector3() }, uRsGain: { value: 1 }, uRsLeanOn: { value: small ? 0 : 1 }, uRsMirOn: { value: 0 }, uRsMirD: { value: null }, uRsMirS: { value: new THREE.Vector4(1, 1, 0.05, 100) }, uRsMatt: { value: 0 }, uRsSoft: { value: TUNE.soft ?? 2.2 }, uRsGlow: { value: 1 }, uRsLift: { value: 0 }, uRsLiftTo: { value: 1 }, uRsBulb: { value: new THREE.Vector3() }, uRsPolish: { value: TUNE.polish ?? 1 }, uRsRoomE: { value: 0.1 }, uRsMirM: { value: new THREE.Matrix4() } };
  const quiet = (fn) => { const rt = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, clear = renderer.autoClear; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; fn(); renderer.setRenderTarget(rt); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need; renderer.autoClear = clear; };
  const cc = new THREE.Color(), empty = (rt) => { renderer.getClearColor(cc); const a = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.setClearColor(cc, a); };
  const mix = () => {
    const w = weights(), sum = [0, 0, 0];
    quiet(() => { for (const [rt, k] of small ? [[lit, 0]] : [[lit, 0], [lean, 1]]) { empty(rt); renderer.autoClear = false; for (const l of layers) { const c = w[l.name]; if (Math.max(...c) < 1e-5) continue; mixer.uniforms.t.value = l.map; mixer.uniforms.g.value = l.leanMap ?? null; mixer.uniforms.lean.value = k; mixer.uniforms.w.value.set(...c.map((x) => x * l.max)); renderer.render(qs, qc); if (!k) for (let q = 0; q < 3; q++) sum[q] += l.mean[q] * c[q]; } } });
    u.uRsRoomE.value = Math.max(1e-4, lum(sum));
    // the eye settles on the scene as it was picked, not on where the sliders are: turning a light down makes the room darker (turned up far, it does settle)
    const at = weights(false); state.mean = Math.max(1e-4, u.uRsRoomE.value * 0.6, layers.reduce((a, l) => a + lum(l.mean.map((x, q) => x * at[l.name][q])), 0));
  };

  // ---- the materials: three's own, with the ordinary lights taken out and this room's light put in
  const F = manifest.visual.finishes, blankCube = new THREE.WebGLCubeRenderTarget(REFLECT_PX, { type: THREE.HalfFloatType }), pm = new THREE.PMREMGenerator(renderer); quiet(() => { for (let i = 0; i < 6; i++) { renderer.setRenderTarget(blankCube, i); renderer.clear(); } });
  let env = null; quiet(() => { env = pm.fromCubemap(blankCube.texture); }); const made = [];
  const only = (s) => s.replace(/NUM_(POINT|SPOT|RECT_AREA|HEMI)_LIGHTS/g, '0');
  const material = (name, spec, thin) => {
    const pic = spec.tex ? pics[spec.tex] : null, e = spec.tex ? doc.pictures[spec.tex] : null, kind = spec.kind, how = kind === 'stone' ? 'stone' : kind === 'leaf' || kind === 'thing' ? 'leaf' : kind === 'wood' ? 'wood' : pic ? 'weave' : 'plain';
    const m = new THREE.MeshStandardMaterial({ name: `room:${name}`, color: 0xffffff, roughness: kind === 'metal' ? Math.max(0.5, spec.rough ?? 0.5) : spec.rough ?? 0.8, metalness: kind === 'metal' ? 1 : 0, envMap: env.texture, side: thin || kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide });
    const own = { uRsCol: { value: new THREE.Vector3(0.5, 0.5, 0.5) }, uRsTex: { value: pic?.map ?? null }, uRsNor: { value: pic?.normal ?? null }, uRsTile: { value: e?.tile_m ?? 1 }, uRsLiftBy: { value: LIFT_SHARE[spec.surface] ?? (kind === 'shade' || kind === 'bulb' ? 0 : TUNE.liftrest ?? 0.5) }, uRsSlab: { value: spec.slab_m ?? 0.6 }, uRsDeep: { value: { cloth: 1, velvet: 0.9, curtain: 0.8, shade: 0.6, wood: 0.8, leaf: 1, thing: 1, paint: 0.8 }[kind] ?? 0.9 }, uRsFuzz: { value: { cloth: 0.35, velvet: 1.5, curtain: 0.15 }[kind] ?? 0 }, uRsShine: { value: { cloth: 0.35, velvet: 0.3, curtain: 0.2, shade: 0.2, paper: 0.4, paint: 0.7, leaf: 0.8, metal: 1.7 }[kind] ?? 1 } };
    if (name.startsWith('surface:')) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
    m.userData = { roomset: name, spec, own, mean: e?.mean ?? null, finish: spec.finish };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u, own);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLight; attribute float aThru; varying vec3 vRsP, vRsN; varying vec2 vRsUv, vRsL; varying float vRsT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRsP = (modelMatrix * vec4(position, 1.0)).xyz; vRsN = mat3(modelMatrix) * normal; vRsUv = uv; vRsL = aLight; vRsT = aThru;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}`)
        .replace('#include <map_fragment>', `vec3 rsN = normalize(vRsN) * (gl_FrontFacing ? 1.0 : -1.0), rsM = rsN, rsC = uRsCol; float rsJoint = 0.0; { ${SURFACE[how]} } diffuseColor.rgb = rsC;
          vec3 rsE = texture2D(uRsLight, vRsL).rgb; if (uRsLeanOn > 0.5) { vec3 l = texture2D(uRsLean, vRsL).rgb; rsFrame(rsN, vRsL); float up = max(0.35, dot(rsM, rsN)); rsE *= clamp(1.0 + (l.r * dot(rsM, rsT) + l.g * dot(rsM, rsB)) / (max(l.b, 1e-6) * up), 0.2, 2.4); } vec3 rsV = normalize(cameraPosition - vRsP);`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rsM, 0.0)).xyz);')
        .replace('#include <lights_fragment_begin>', only(THREE.ShaderChunk.lights_fragment_begin) + `\n${kind === 'curtain' || kind === 'shade' ? 'reflectedLight.directDiffuse = reflectedLight.directSpecular = vec3(0.0);' : 'reflectedLight.directDiffuse *= uRsGain; reflectedLight.directSpecular *= uRsGain;'}`)
        .replace('#include <lights_fragment_maps>', `rsE *= uRsGain${kind === 'shade' ? ' * 1.5' : kind === 'leaf' ? ' * 1.7' : kind === 'cloth' ? ' * 1.12' : ''}; ${LIFT} ${kind === 'shade' ? 'float rsY = max(1e-5, dot(rsE, vec3(0.2126, 0.7152, 0.0722))), rsX = rsY * 2.2 / uRsSoft; rsE *= min(1.0, uRsGlow * 0.34 * pow(rsX, 0.34) / rsY); rsE = mix(rsE, vec3(1.42, 0.91, 0.50) * dot(rsE, vec3(0.2126, 0.7152, 0.0722)), smoothstep(0.6, 3.0, rsX)); rsE *= mix(1.0, vRsT, smoothstep(0.15, 0.9, rsX));' : 'rsE /= 1.0 + rsE / uRsSoft;'} irradiance = rsE * PI; iblIrradiance = vec3(0.0); float rsNV = clamp(dot(rsN, rsV), 0.0, 1.0);
          { vec3 R = reflect(-rsV, rsM); R = normalize(mix(R, rsM, roughness * roughness)); float rough = ${how === 'stone' ? 'mix(roughness, 0.8, max(rsJoint, uRsMatt))' : 'roughness'}; radiance = textureCubeUV(envMap, rsBox(R), rough).rgb * uRsShine * mix(1.0, clamp(dot(rsE, vec3(0.2126, 0.7152, 0.0722)) / (uRsRoomE * uRsGain) * 1.4, 0.0, 1.0), 0.75);
          ${how === 'stone' ? `if (uRsMirOn > 0.5) { vec4 r = rsMirror(rsM - rsN); r.rgb *= 1.0 + ${(TUNE.glint ?? 5).toFixed(2)} * smoothstep(0.7, 1.3, max(r.r, max(r.g, r.b))); radiance = mix(radiance, r.rgb / max(r.a, 1e-3), clamp(r.a, 0.0, 1.0)); }
            float rsK = min(0.6, uRsPolish * (${(TUNE.face ?? 0.2).toFixed(3)} + 0.85 * pow(1.0 - rsNV, 3.0))) * (1.0 - rsJoint); irradiance *= 1.0 - rsK * ${(TUNE.damp ?? 0.75).toFixed(3)}; totalEmissiveRadiance += radiance * rsK; radiance = vec3(0.0);` : ''} }
          ${kind === 'cloth' || kind === 'velvet' || kind === 'curtain' ? 'irradiance *= 1.0 + uRsFuzz * pow(1.0 - clamp(dot(rsM, rsV), 0.0, 1.0), 3.0);' : ''}`);
    };
    if (kind === 'bulb') { const was = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { was(s, r); s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = uRsBulb;'); }; }
    m.customProgramCacheKey = () => `roomset|${how}|${kind}`; made.push(m); return m;
  };
  const group = new THREE.Group(); group.name = 'detailed-room'; group.visible = false; group.userData.roomset = room;
  let floor = null;
  for (const p of parts) {
    const spec = doc.materials[p.material], o = new THREE.Mesh(p.geometry, material(p.material, spec, p.thin)); o.name = `room:${p.material}`; p.geometry.computeBoundingBox(); if (!spec.surface && p.geometry.boundingBox.max.y < doc.box.lo[1] + 0.05) Object.assign(o.material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });      // a rug is nudged forward as much as the floor under it, or the marble comes through it at a flat angle (black patches)
    o.userData.roomset = p.material; o.castShadow = !spec.surface; o.receiveShadow = true; o.layers.enable(LAYER); o.matrixAutoUpdate = false; o.raycast = () => {}; group.add(o); if (spec.surface === 'floor') floor = o;
  }
  scene.add(group);

  // ---- a lamp shines through its shade: brightest beside the bulb, darker towards the rims
  const bulbs = lampCentres(group.children.filter((o) => o.material.userData.spec.kind === 'bulb').flatMap((o) => [...o.geometry.attributes.position.array]));
  for (const o of group.children) if (o.material.userData.spec.kind === 'shade') o.geometry.setAttribute('aThru', new THREE.BufferAttribute(shadeGlow(o.geometry.attributes.position.array, bulbs), 1));

  // ---- colours: as chosen now. A floor of another kind than the one this room was made with is left to the ordinary house
  const col = new THREE.Color(), SHOWN = doc.shown ?? {}, chosen = new Map(); for (const o of meshes) { const s = o.userData.surface; if (s && (o.userData.dsg?.id?.startsWith(`${room}.`) || !chosen.has(s))) chosen.set(s, o); }
  const tint = () => {
    for (const m of made) { const { spec, own, mean } = m.userData; let id = spec.finish; if (spec.surface) id = chosen.get(spec.surface)?.userData.finish ?? chosen.get(spec.surface)?.material?.userData?.finish ?? spec.finish; const f = F[id];
      if (spec.kind === 'leaf' || spec.kind === 'thing') { own.uRsCol.value.set(1, 1, 1); continue; } col.set(spec.color ?? SHOWN[id] ?? f?.color ?? '#888888'); const c = [col.r, col.g, col.b].map((x, i) => (mean ? Math.min(3, x / Math.max(0.02, mean[i])) : x)); own.uRsCol.value.set(...c); if (m.metalness) m.color.set(0xffffff);
      if (spec.surface === 'floor') state.floorFits = id === spec.finish; }
  };

  // ---- reflections: a picture taken all round from the middle of the room, once for every change of light
  // ---- what stands across the road, for eyes inside the house (roomview.js)
  const street = doc.view ? await import('./roomview.js').then((V) => V.createRoomView({ url, view: doc.view, scene, light, site: manifest.site, groundY, small })).catch((e) => { console.warn('the street outside is left out', e); return null; }) : null; bytes += street?.bytes ?? 0;
  const seen = (camera) => { const on = !!street && state.on && api.outside() && camera.position.y > doc.box.lo[1] - 0.2 && camera.position.y < doc.box.hi[1] + 0.4 && indoors(camera.position); if (street && on !== street.on) { street.update(on); if (on && !state.seen) state.seen = state.dirty = true; } else if (on) street.update(true); };
  const cube = new THREE.WebGLCubeRenderTarget(REFLECT_PX, { type: THREE.HalfFloatType, generateMipmaps: false }), eye = new THREE.CubeCamera(0.05, 200, cube), mid = u.uRsEye.value.addVectors(u.uRsLo.value, u.uRsHi.value).multiplyScalar(0.5); mid.y = doc.box.lo[1] + 1.25; eye.position.copy(mid); eye.coordinateSystem = renderer.coordinateSystem; eye.updateCoordinateSystem(); eye.updateMatrixWorld(true);
  let face = -1, rounds = 0; const look = () => { quiet(() => { if (face < 6) { const fogged = scene.fog; renderer.setRenderTarget(cube, face); renderer.render(scene, eye.children[face]); scene.fog = fogged; } else { const e = pm.fromCubemap(cube.texture); env.dispose(); env = e; for (const m of made) m.envMap = e.texture; } }); face++; if (face > 6) { face = --rounds > 0 ? 0 : -1; light.redrawOnly(); } };

  // ---- the polished floor
  const mir = { rt: null, cam: new THREE.PerspectiveCamera(), size: new THREE.Vector2() }, bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), dir = new THREE.Vector3(), up = new THREE.Vector3(), rq = new THREE.Quaternion();
  mir.cam.layers.set(LAYER); const view = new THREE.Frustum(), m4 = new THREE.Matrix4(), slab = new THREE.Box3(new THREE.Vector3(...doc.box.lo), new THREE.Vector3(doc.box.hi[0], doc.box.lo[1] + 0.02, doc.box.hi[2]));
  const poly = (x, z) => doc.floor.some(([a, b, c]) => { const s = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]), d = [s(a, b), s(b, c), s(c, a)]; return d.every((v) => v >= -1e-6) || d.every((v) => v <= 1e-6); });
  const within = (p) => p.y > doc.box.lo[1] && p.y < doc.box.hi[1] + 0.05 && poly(p.x, p.z);
  const near = (p) => p.y > doc.box.lo[1] && p.y < doc.box.hi[1] + 0.05 && p.x > doc.box.lo[0] - 4 && p.x < doc.box.hi[0] + 4 && p.z > doc.box.lo[2] - 4 && p.z < doc.box.hi[2] + 4;
  const api = {
    room, doc, group, state, mirrorFrames: 0, uniforms: u, layers, weights, within, materials: made, bytes, settled: false, wanted: true, street, outside: () => true, items: new Set(doc.items),
    get on() { return state.on; },
    /** How the polished floor mirrors the room: 'full' (drawn anew for every picture), 'light' (from the picture taken all round) or 'off' (a satin sheen). */
    get reflect() { return state.reflect; }, set reflect(v) { state.reflect = v; u.uRsMatt.value = v === 'off' ? 1 : 0; u.uRsPolish.value = v === 'off' ? 0.25 : TUNE.polish ?? 1; if (v !== 'full' && mir.rt) { u.uRsMirOn.value = 0; u.uRsMir.value = u.uRsMirD.value = null; mir.rt.depthTexture.dispose(); mir.rt.dispose(); mir.rt = null; } light.requestRender(100); },
    /** How much brighter the camera may take the picture in here than its meter says (the lifted walls are not a reason to darken the rest). */
    get allow() { return state.inside ? 1 + (TUNE.allow ?? 0.3) * u.uRsLift.value / 0.5 : 1; },
    /** Show the detailed room, or the ordinary one. */
    set(on) { if (on === state.on) return; state.on = on; group.visible = on; furn.setReplaced(on ? doc.items : null); state.dirty = true; light.invalidate(); light.requestRender(300); },
    /** Before a frame: is the room as it was made, and has its light changed? */
    update(camera) {
      const now = performance.now(); if (now - state.last > 150 || state.dirty) { state.last = now; const want = api.wanted && fits(); if (want !== state.on) api.set(want); if (state.on) { tint(); const hide = leavesHidden(); for (const o of group.children) { const s = o.material.userData.spec.surface; if (s === 'internal_door' || s === 'ironmongery') o.visible = !hide; else if (s === 'floor') o.visible = state.floorFits; } street?.refresh(); } }
      seen(camera);
      state.inside = state.on && within(camera.position); light.bakedCorners = state.inside; if (!state.on) return;
      const key = JSON.stringify(weights()) + (light.real?.on ? 'r' : ''); // in Realistic one exposure holds for the whole house: the stronger daylight above is taken back for the room as a whole, or the rooms next to it would be drawn black
      if (key !== state.key || state.dirty) { state.key = key; state.dirty = false; mix(); state.gain = light.real?.on ? 1 / (1 + (REAL_DAY - 1) * byDay()) : Math.min(TUNE.most ?? 9, Math.pow(((TUNE.aim ?? 0.17) + (TUNE.dayaim ?? 0.20) * (light.night ? 0 : light.daylight)) / state.mean, TUNE.pull ?? 0.72)); u.uRsGain.value = state.gain; const real = light.real?.on, soft = real ? 4 * (TUNE.soft ?? 2.2) * state.gain : TUNE.soft ?? 2.2; u.uRsSoft.value = soft; u.uRsLift.value = (light.real?.on ? 0.9 : 1) * LIFT_BY * byDay(); u.uRsLiftTo.value = real ? LIFT_REAL * state.gain : LIFT_TO; u.uRsGlow.value = real ? 1.7 * state.gain : 1; u.uRsBulb.value.set(...adapt(WARM)).multiplyScalar(leds.master.room * soft * 0.9); face = 0; rounds = 2; light.redrawOnly(); api.settled = false; }
      if (face >= 0) { look(); light.redrawOnly(); } else api.settled = true;
    },
    /** Before a frame is drawn: the room once more, seen from under its floor, at half size. */
    mirror(camera) {
      u.uRsMirOn.value = 0; if (!state.on || state.reflect !== 'full' || !floor?.visible || !near(camera.position)) return; camera.updateMatrixWorld(); view.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); if (!view.intersectsBox(slab)) return; const y = doc.box.lo[1], c = mir.cam;
      renderer.getDrawingBufferSize(mir.size); const w = Math.max(2, mir.size.x >> 1), h = Math.max(2, mir.size.y >> 1); if (!mir.rt) { mir.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); u.uRsMir.value = mir.rt.texture; u.uRsMirD.value = mir.rt.depthTexture; } else if (mir.rt.width !== w || mir.rt.height !== h) mir.rt.setSize(w, h);
      for (const l of [light.sun, light.hemi, ...leds.pool]) l.layers.enable(LAYER); for (const g of leds.glowMeshes) g.layers.enable(LAYER);
      camera.getWorldDirection(dir); camera.getWorldQuaternion(rq); up.set(0, 1, 0).applyQuaternion(rq); c.position.copy(camera.position); c.position.y = 2 * y - c.position.y; c.up.set(up.x, -up.y, up.z); dir.y = -dir.y; c.lookAt(dir.add(c.position)); c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrixInverse.copy(camera.projectionMatrixInverse); c.near = camera.near; c.far = camera.far; c.updateMatrixWorld();
      u.uRsMirM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).premultiply(bias); floor.visible = false; const bg = scene.background, map = u.uRsMir.value, deep = u.uRsMirD.value; u.uRsMirS.value.set(w, h, camera.near, camera.far); scene.background = null; u.uRsMir.value = u.uRsMirD.value = null;
      quiet(() => { empty(mir.rt); renderer.autoClear = false; renderer.render(scene, c); }); scene.background = bg; floor.visible = true; u.uRsMir.value = map; u.uRsMirD.value = deep; u.uRsMirOn.value = 1; api.mirrorFrames++;
    },
    dispose() { api.set(false); street?.dispose(); scene.remove(group); for (const p of parts) p.geometry.dispose(); for (const m of made) m.dispose(); for (const l of layers) { l.map.dispose(); l.leanMap?.dispose(); } lit.dispose(); lean.dispose(); mir.rt?.depthTexture.dispose(); mir.rt?.dispose(); cube.dispose(); env.dispose(); pm.dispose(); },
  };
  scene.traverse((o) => { if (o.isLight) o.layers.enable(LAYER); });      // the floor's mirror counts the same lights as the picture itself: one shader does for both
  tint(); mix(); await light.prepare(group); return api;
}

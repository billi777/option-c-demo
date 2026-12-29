// Detailed rooms (ADR 0110): one room of the house drawn from a package made beforehand in Blender (dsg_run.py room-set): its furniture made finely, with cloth, oak and
// stone you can come close to, and light worked out for every fitting apart, so the presets and the sliders mix it at once. The sun, its shadow and all reflections stay
// live. The ordinary room is still there underneath and comes back with one switch, and by itself when a piece is moved, the room is emptied or a floor is opened.
import * as THREE from 'three';
import { PARS as WALL_PARS, useAt as wallColour } from './wallpaint.js';
import { createCleanFace, realColour } from './cleanface.js';
import { ROUGHLY, SHINE, useAt as kitchenColour } from './kitchenpaint.js';
import { unpack } from './roomshapes.js';
import { LAYER } from './roommirror.js';
import { lampCentres, shadeGlow } from './floorreflect.js';
import { createStand } from './roomstand.js';

const REFLECT_PX = 256;                            // the empty stand-in has the same size as the reflections that follow: a shader made for one size is made again for another, and the page freezes meanwhile
const adapt = (c, white = WHITE) => { const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15; return c.map((x) => (x + (l - x) * white) / l); };
const lum = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const TUNE = Object.fromEntries((new URLSearchParams(location.search).get('roomtune') ?? '').split(',').filter(Boolean).map((x) => { const [k, v] = x.split(':'); return [k, +v]; }));
const GAIN = { led: TUNE.led ?? 0.4, lamps: TUNE.lamps ?? 3.8, kitchen: TUNE.kitchen ?? 0.5 }, WARM = [1, 0.655, 0.36], STRIP = [1, 0.72, 0.45], WHITE = TUNE.white ?? 0.65;           // how far the eye gets used to the lamps' colour: at 0 the walls are yellow in the evening, at 1 they are grey
const DAY = TUNE.day ?? 4, DUSK = TUNE.dusk ?? 0.9;                         // the eye makes less of the difference between outdoors and indoors than a light meter does

// By day the eye opens up in the corners the window does not reach: dim walls and ceilings come up towards the bright ones, which stay as they are, so the window does not burn out.
// Nothing of it is left at dusk. How far: LIFT_BY (0 = as the light meter says), up to a level that is the same share of the picture's white in either setting.
const LIFT_BY = TUNE.lift ?? 0.5, LIFT_TO = TUNE.liftto ?? 0.9, LIFT_REAL = TUNE.liftreal ?? 0.9, REAL_DAY = TUNE.realday ?? 6, LIFT_SHARE = { interior_wall: 1, ceiling: 1, trim: 1, skirting: 1, sill: 1, internal_door: 0.7 };      // everything else half, a lamp shade none
const LIFT = 'rsE *= pow(max(1.0, uRsLiftTo / max(1e-4, dot(rsE, vec3(0.2126, 0.7152, 0.0722)))), uRsLift * uRsLiftBy);';

// True colours (0 to 1, ADR 0129): a house may ask for its finishes as they were chosen (look.true_colour), and a colour the visitor picks always comes that way. Two things push a colour away from its sample:
// the lamps' warm light, of which the eye would take back more than the picture does, and the film curve, which works on red, green and blue apart and so makes a plum sofa crimson. CAST: how much of the light's own
// colour is taken off a piece, a little less off walls, ceiling and floor: an evening stays warm; HUE: how far the curve works on brightness alone (bright sunlight still goes to white, or a sunny window reveal would be pink). At 0 neither line changes a dot. CAST_CHOSEN: for a kitchen colour picked from a sample, where a dark blue shows the least warmth.
const CAST = TUNE.cast ?? 0.85, CAST_SHELL = TUNE.castshell ?? 0.65, HUE = TUNE.hue ?? 1, CAST_CHOSEN = 0.95, TRUE_LIGHT = 'rsE = mix(rsE, vec3(dot(rsE, vec3(0.2126, 0.7152, 0.0722))), uRsCast);';
const FWD = 'mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777)', OUT = 'mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602)', FWD_BACK = 'mat3(1.764741, -0.147028, -0.036337, -0.675778, 1.160252, -0.162436, -0.088963, -0.013224, 1.198773)', OUT_BACK = 'mat3(0.643038, 0.059269, 0.005962, 0.311187, 0.931436, 0.063929, 0.045775, 0.009295, 0.930118)';
// The curve (three.js's ACES) follows after this, here or in a pass of its own; so what is wanted on the screen goes through the curve backwards first. uRsCurve: the exposure of the picture, 0 while a reflection is taken and in Realistic, whose curve keeps hues already.
const TRUE_FILM = `
  if (uRsTrue > 0.0 && uRsCurve > 0.0) {
    vec3 rsRaw = max(gl_FragColor.rgb, vec3(0.0)), rsF = ${FWD} * rsRaw * uRsCurve / 0.6, rsO = clamp(${OUT} * ((rsF * (rsF + 0.0245786) - 0.000090537) / (rsF * (0.983729 * rsF + 0.432951) + 0.238081)), 0.0, 1.0);
    float rsY = max(1e-6, dot(rsRaw, vec3(0.2126, 0.7152, 0.0722))), rsG = dot(rsO, vec3(0.2126, 0.7152, 0.0722)); vec3 rsW = rsRaw * (rsG / rsY); float rsTop = max(rsW.r, max(rsW.g, rsW.b)); if (rsTop > 1.0) rsW = mix(vec3(rsG), rsW, clamp((1.0 - rsG) / max(1e-4, rsTop - rsG), 0.0, 1.0));
    vec3 rsV2 = clamp(${OUT_BACK} * mix(rsO, rsW, uRsTrue * ${HUE.toFixed(3)} * (1.0 - smoothstep(0.55, 0.9, rsG))), 0.0, 0.985), rsA = 1.0 - 0.983729 * rsV2, rsB2 = 0.0245786 - 0.432951 * rsV2;
    gl_FragColor.rgb = max(vec3(0.0), ${FWD_BACK} * ((sqrt(rsB2 * rsB2 + 4.0 * rsA * (0.000090537 + 0.238081 * rsV2)) - rsB2) / (2.0 * rsA))) * 0.6 / uRsCurve;
  }
#include <tonemapping_fragment>
`;

/** Does a good part of these shapes (0.2 m2) lie flat within 5 cm of the floor? */
export const liesLow = (g, y0, least = 0.2) => { const p = g.attributes.position, ix = g.index; if (g.boundingBox.min.y > y0 + 0.05) return false; let sum = 0; for (let i = 0; i < ix.count && sum < least; i += 3) { const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2), y = p.getY(a); if (y < y0 + 0.004 || y > y0 + 0.05 || Math.abs(p.getY(b) - y) > 5e-4 || Math.abs(p.getY(c) - y) > 5e-4) continue; const up = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)); if (up > 0) sum += up / 2; } return sum >= least; };
const shaped = (p) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2)); g.setAttribute('aLight', new THREE.BufferAttribute(p.light, 2, true)); g.setIndex(new THREE.BufferAttribute(p.ix, 1)); return { material: p.material, thin: p.thin, geometry: g }; };

const PARS = /* glsl */`
uniform sampler2D uRsLight, uRsLean, uRsTex, uRsNor, uRsMir; uniform vec3 uRsCol, uRsLo, uRsHi, uRsEye; uniform float uRsGain, uRsTile, uRsDeep, uRsFuzz, uRsLeanOn, uRsMirOn, uRsRoomE, uRsSlab, uRsShine, uRsSoft, uRsPolish, uRsGloss, uRsGlow, uRsLift, uRsLiftTo, uRsLiftBy, uRsMatt, uRsTrue, uRsCast, uRsCurve; uniform float uRsFilm; uniform vec3 uRsBulb, uRsWhite; uniform vec4 uRsMirS; uniform sampler2D uRsMirD; uniform mat4 uRsMirM;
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
// The light picture carries a fine grain, so that no steps show in it (one step is about 4 % in the dim part of a bright room). Cloth and plaster hide it, polished white does not: there four places are taken together
const EVEN = '(texture2D(uRsLight, vRsL + vec2(0.75, 0.25) / vec2(textureSize(uRsLight, 0))) + texture2D(uRsLight, vRsL + vec2(-0.25, 0.75) / vec2(textureSize(uRsLight, 0))) + texture2D(uRsLight, vRsL + vec2(-0.75, -0.25) / vec2(textureSize(uRsLight, 0))) + texture2D(uRsLight, vRsL + vec2(0.25, -0.75) / vec2(textureSize(uRsLight, 0)))).rgb * 0.25';
const SURFACE = {
  weave: 'vec3 q = texture2D(uRsTex, vRsUv / uRsTile).rgb; rsC *= q.b * 2.0; rsFrame(rsN, vRsUv); vec2 s = (q.rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x + rsB * s.y);',
  plain: '',
  wood: 'vec2 w = vRsUv / uRsTile; rsC *= texture2D(uRsTex, w).rgb; rsFrame(rsN, vRsUv); vec2 s = (texture2D(uRsNor, w).rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x + rsB * s.y);',
  leaf: 'rsC *= texture2D(uRsTex, vRsUv).rgb; rsFrame(rsN, vRsUv); vec2 s = (texture2D(uRsNor, vRsUv).rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x + rsB * s.y);',
  picked: 'rsC *= texture2D(uRsTex, vRsUv).rgb; rsFrame(rsN, vRsUv); vec2 s = (texture2D(uRsNor, vRsUv).rg * 2.0 - 1.0) * uRsDeep; rsM = normalize(rsN + rsT * s.x - rsB * s.y);',      // a chosen piece: its file counts the picture from the top
  stone: `vec2 w = vRsP.xz / uRsSlab, id = floor(w), f = w - id; vec4 h = rsHash(id + 17.0); vec2 dx = dFdx(w), dy = dFdy(w); float a = floor(h.x * 4.0) * 1.5707963; mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
    rsC *= textureGrad(uRsTex, r * (f - 0.5) * uRsSlab / uRsTile + h.yz, r * dx * uRsSlab / uRsTile, r * dy * uRsSlab / uRsTile).rgb * (0.985 + 0.03 * h.w);
    vec2 e = min(f, 1.0 - f) * uRsSlab, px = fwidth(w) * uRsSlab; float j = min(e.x, e.y), pw = max(1e-4, e.x < e.y ? px.x : px.y), g = clamp((0.0011 - j) / pw + 0.5, 0.0, 1.0) * min(1.0, 0.0022 / pw + 0.25); rsC *= mix(vec3(1.0), vec3(0.62, 0.60, 0.57), g); rsJoint = g;
    rsM = normalize(rsN + vec3(h.y - 0.5, 0.0, h.z - 0.5) * 0.0022);`,
  // wooden blocks laid in a herringbone, turned an eighth like the ordinary floor (ADR 0125): every block has its own piece of the plank and its own tone. BLOCKS: its length in widths
  blocks: `vec2 p = vec2(vRsP.x + vRsP.z, vRsP.z - vRsP.x) * 0.70710678 / uRsSlab, c = floor(p), f = p - c, dx = dFdx(p), dy = dFdy(p); float d = mod(c.x - c.y, 2.0 * BLOCKS); bool lies = d < BLOCKS;
    float run = lies ? d + f.x : 2.0 * BLOCKS - 1.0 - d + f.y, wide = lies ? f.y : f.x; vec4 h = rsHash((lies ? vec2(c.x - d, c.y) : vec2(c.x, c.y + d)) + (lies ? 17.0 : 71.0)); if (lies) { dx = dx.yx; dy = dy.yx; } float k = uRsSlab / uRsTile;
    vec2 q = vec2(wide, run) * k + h.xy; rsC *= textureGrad(uRsTex, q, dx * k, dy * k).rgb * (0.88 + 0.24 * h.z);
    float ew = min(wide, 1.0 - wide) * uRsSlab, er = min(run, BLOCKS - run) * uRsSlab, j = min(ew, er), pw = max(1e-4, (ew < er ? abs(dx.x) + abs(dy.x) : abs(dx.y) + abs(dy.y)) * uRsSlab), g = clamp((0.0007 - j) / pw + 0.5, 0.0, 1.0) * min(1.0, 0.0014 / pw + 0.2); rsC *= mix(1.0, 0.45, g); rsJoint = g;
    vec3 along = vec3(0.70710678, 0.0, lies ? 0.70710678 : -0.70710678) * (lies ? 1.0 : -1.0), over = vec3(lies ? -0.70710678 : 0.70710678, 0.0, 0.70710678); vec2 s = (textureGrad(uRsNor, q, dx * k, dy * k).rg * 2.0 - 1.0) * uRsDeep * 0.35;
    rsM = normalize(rsN + over * s.x + along * s.y + vec3(h.y - 0.5, 0.0, h.w - 0.5) * 0.004);`,
};

const LATE = 90;                                   // ms between two shadows of a piece that is being dragged
let worker = null; const waiting = new Map(); let ticket = 0;
/** The shapes of a room, unpacked beside the page; on the page itself where that is not possible. */
export const unpackBeside = (blob, head) => new Promise((done, fail) => {
  const here = async () => { try { done(unpack(new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), head)); } catch (e) { fail(e); } };
  try { if (!worker) { worker = new Worker(new URL('./roomworker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data }) => { const w = waiting.get(data.n); waiting.delete(data.n); if (data.error) w.here(); else w.done(data.parts); }; worker.onerror = () => { worker = false; for (const w of waiting.values()) w.here(); waiting.clear(); }; }
    if (!worker) { here(); return; } waiting.set(++ticket, { done, here }); worker.postMessage({ n: ticket, blob, head }); } catch { worker = false; here(); }
});
const frame = () => new Promise((r) => { let hit = false; const go = () => { if (!hit) { hit = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 60); });      // a page in the background draws no frames

/** shared: a Map kept by whoever loads several rooms: a cloth or wood picture is fetched and held once for all of them. */
export async function createRoomset({ url, room, renderer, scene, light, leds, mats, manifest, furn, meshes, small = false, leavesHidden = () => false, fits = () => true, shared = new Map(), onShown = null, choiceOf = () => null, paint = null, kitchen = null, onStairs = () => null }) {
  let stamp = ''; const get = async (f) => { const r = await fetch(new URL(f.startsWith(room) ? f + stamp : f, url)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  const told = await (await get(`${room}.json`)).text(); { let h = 5381; for (let i = 0; i < told.length; i++) h = (h * 33 ^ told.charCodeAt(i)) >>> 0; stamp = `?v=${h.toString(36)}`; }      // the files that belong to this list, never older ones a browser has kept
  const doc = JSON.parse(told), shapes = small ? doc.shapes_small : doc.shapes; let bytes = 0;
  const files = shared.files ??= new Map();        // cloth and wood as they were sent (a few MB for the whole house): a room that is let go and entered again fetches none of them twice
  const image = async (f, srgb = false, flip = true) => { let b = files.get(f); if (!b) { b = await (await get(f)).blob(); bytes += b.size; if (/^t-/.test(f)) files.set(f, b); } const bm = await createImageBitmap(b, { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new THREE.Texture(bm); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; };
  const surface = async (f, srgb) => { const t = await image(f, srgb); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = small ? 4 : 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  const map = async (f, half) => { const t = await image(f); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; if (half) t.userData.half = true; return t; };
  const file = (e, k) => (small && e[`${k}_small`]) || e[k];
  const held = [], once = (f, srgb) => { let e = shared.get(f); if (!e) { e = { uses: 0, job: surface(f, srgb) }; shared.set(f, e); } e.uses++; held.push(f); return e.job; };
  const pics = {}, jobs = Object.entries(doc.pictures).map(async ([n, e]) => { pics[n] = e.type === 'weave' ? { map: await once(small ? e.small : e.file, false) } : { map: await once(file(e, 'map'), true), normal: e.normal ? await once(file(e, 'normal'), false) : null }; });
  const layers = doc.layers.map((l) => ({ ...l })); const decode = async (l) => { [l.map, l.leanMap] = await Promise.all([map(small ? l.small : l.file), small ? null : map(l.lean)]); }; for (const l of layers) jobs.push(decode(l));
  let parts = null; jobs.push(get(shapes.file).then(async (r) => { const b = await r.blob(); bytes += b.size; parts = (await unpackBeside(b, shapes)).map(shaped); }));
  await Promise.all(jobs);

  // ---- the light of now: every layer times how bright its fittings are, in one picture; and from which side it comes, in another
  const px = layers[0].map.image.width, HF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const lit = new THREE.WebGLRenderTarget(px, px, HF), lean = new THREE.WebGLRenderTarget(small ? 1 : doc.size >> 1, small ? 1 : doc.size >> 1, HF), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), qs = new THREE.Scene();
  const mixer = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, g: { value: null }, w: { value: new THREE.Vector3() }, lean: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D t, g; uniform vec3 w; uniform float lean; varying vec2 v; void main() { vec3 c = texture2D(t, v).rgb; c *= c; c *= c; c *= w; if (lean > 0.5) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor = vec4((texture2D(g, v).rg - 0.5) * 3.2 * l, l, 1.0); } else gl_FragColor = vec4(c, 1.0); }' });
  // A packed picture rounds its colours off in squares of sixteen dots, and a plain wall shows them in pink and green. The colour of light changes slowly: it is smoothed; the brightness by no more than half a step of the packing, so that no shadow gets softer or sharper.
  const smoother = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, d: { value: 0 } }, defines: { R: small ? 2 : 3 }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: mixer.vertexShader,
    fragmentShader: 'uniform sampler2D t; uniform float d; varying vec2 v; const vec3 L = vec3(0.2126, 0.7152, 0.0722); void main() { vec4 c = texture2D(t, v); float l = dot(c.rgb, L); if (l < 1e-7) { gl_FragColor = c; return; } vec3 k = c.rgb / l, s = k; float n = 1.0, a = 1.0, b = 1.0; for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) { vec3 q = texture2D(t, v + vec2(float(x), float(y)) * d).rgb; float m = dot(q, L); if (m < 1e-7) continue; q /= m; vec3 e = q - k; float w = exp(-dot(e, e) * 40.0), z = (m / l - 1.0) * 4.0, g = exp(-z * z); s += q * w; n += w; a += g * m / l; b += g; } gl_FragColor = vec4(s * l / n * clamp(a / b, 0.982, 1.018), c.a); }' });
  const smooth = () => { const kept = shared.spare?.width === px ? shared.spare : new THREE.WebGLRenderTarget(px, px, HF); renderer.autoClear = false; quad.material = smoother; for (const [from, to, d] of (small ? [[lit, kept, 14], [kept, lit, 5]] : [[lit, kept, 14], [kept, lit, 8], [lit, kept, 4], [kept, lit, 2]])) { smoother.uniforms.t.value = from.texture; smoother.uniforms.d.value = d / px; renderer.setRenderTarget(to); renderer.render(qs, qc); } quad.material = mixer; if (kept !== shared.spare) { if (px <= 2048) { shared.spare?.dispose(); shared.spare = kept; } else kept.dispose(); } };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mixer); quad.frustumCulled = false; qs.add(quad);
  const rgb = {}, rgbOf = (g) => (rgb[g] ??= (manifest.lighting?.elements ?? []).find((e) => e.group === g)?.rgb ?? [1, 1, 1]);
  const LAMP = TUNE.lamp ?? 0.064, state = { all: !!TUNE.all, on: false, key: '', gain: 1, mean: 0, dirty: true, last: 0, reflect: 'full', white: [1, 1, 1], asleep: false, waking: null, stamp: 0, late: false, lateAt: 0, turn: 0 };
  // a room without a window has its lamp on by day too: nobody walks into it in the dark
  const blind = lum(layers.find((l) => l.name === 'sky')?.mean ?? [1, 1, 1]) < 0.0015, lampsOn = (asSet) => (blind && leds.starts.room < 0.05 ? Math.max(0.75, asSet ? leds.master.room : 0) : (asSet ? leds.master : leds.starts).room);
  const weights = (asSet = true) => {
    const white = light.real?.on ? TUNE.white ?? 0.6 : WHITE, sk = light.realisticSky(), w = {}, d = DUSK + (DAY - DUSK) * light.daylight, led = (g, gain = GAIN.led) => adapt(rgbOf(g), white).map((x) => x * (asSet ? leds.level(g) : leds.sceneLevel(g)) * gain);
    const of = (n) => (n === 'sky' ? sk.sky.map((x) => x * d) : n === 'sun_day' ? sk.day.map((x) => x * d) : n === 'sun_low' ? sk.low.map((x) => x * d) : n === 'lamps' ? adapt(WARM, white).map((x) => x * lampsOn(asSet) * GAIN.lamps) : n === 'kitchen' ? adapt(STRIP, white).map((x) => x * (asSet ? leds.master : leds.starts).led * GAIN.kitchen) : led(n));
    for (const l of layers) if (l.name !== 'next') w[l.name] = of(l.name).map((x) => x * (doc.gains?.[l.name] ?? 1)); else { w.next = [0, 0, 0]; for (const [g, part] of Object.entries(doc.next ?? {})) of(g).forEach((x, i) => { w.next[i] += x * part; }); } return w;      // next: what the rooms next door send in, each group by its share
  };
  const byDay = () => (light.night ? 0 : Math.max(0, light.daylight - 0.1) / 0.9);                  // nothing of what belongs to the day is left in the evening scene
  const u = { uRsLight: { value: lit.texture }, uRsLean: { value: lean.texture }, uRsMir: { value: null }, uRsLo: { value: new THREE.Vector3(...doc.box.lo) }, uRsHi: { value: new THREE.Vector3(...doc.box.hi) }, uRsEye: { value: new THREE.Vector3() }, uRsGain: { value: 1 }, uRsFilm: light.film, uRsCurve: light.curve, uRsWhite: { value: new THREE.Vector3(1, 1, 1) }, uRsLeanOn: { value: small ? 0 : 1 }, uRsMirOn: { value: 0 }, uRsMirD: { value: null }, uRsMirS: { value: new THREE.Vector4(1, 1, 0.05, 100) }, uRsMatt: { value: 0 }, uRsSoft: { value: TUNE.soft ?? 2.2 }, uRsGlow: { value: 1 }, uRsLift: { value: 0 }, uRsLiftTo: { value: 1 }, uRsBulb: { value: new THREE.Vector3() }, uRsPolish: { value: TUNE.polish ?? 1 }, uRsRoomE: { value: 0.1 }, uRsMirM: { value: new THREE.Matrix4() } };
  const quiet = (fn) => { const rt = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, clear = renderer.autoClear; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; fn(); renderer.setRenderTarget(rt); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need; renderer.autoClear = clear; };
  const cc = new THREE.Color(), empty = (rt) => { renderer.getClearColor(cc); const a = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.setClearColor(cc, a); };
  const mix = () => {
    const w = weights(), sum = [0, 0, 0];
    quiet(() => { for (const [rt, k] of small ? [[lit, 0]] : [[lit, 0], [lean, 1]]) { empty(rt); renderer.autoClear = false; for (const l of layers) { const c = w[l.name]; if (Math.max(...c) < 1e-5) continue; mixer.uniforms.t.value = l.map; mixer.uniforms.g.value = l.leanMap ?? null; mixer.uniforms.lean.value = k; mixer.uniforms.w.value.set(...c.map((x) => x * l.max)); renderer.render(qs, qc); if (!k) for (let q = 0; q < 3; q++) sum[q] += l.mean[q] * c[q]; } } if (TUNE.smooth !== 0) smooth(); });
    u.uRsRoomE.value = Math.max(1e-4, lum(sum));
    // a room that sees only the sky is blue to a camera; the eye takes most of that back
    { const b = sum[2] / u.uRsRoomE.value, k = 0.85 * Math.min(1, Math.max(0, (b - 1) / 0.12)) * byDay(), c = sum.map((x, q) => Math.pow([1.05, 0.985, 0.955][q] * u.uRsRoomE.value / Math.max(1e-6, x), k)), l = lum(c); state.white = c.map((x) => x / l); u.uRsWhite.value.set(...state.white); }
    // the eye settles on the scene as it was picked, not on where the sliders are: turning a light down makes the room darker (turned up far, it does settle)
    const at = weights(false); state.mean = Math.max(1e-4, u.uRsRoomE.value * 0.6, layers.reduce((a, l) => a + lum(l.mean.map((x, q) => x * at[l.name][q])), 0));
    again(w);
  };
  /** After a change of furniture (or of the light, while something is changed): the light round the changed pieces, worked out once. */
  const again = (w) => {
    const on = !!relight && (moved.size > 0 || state.all); u.uRsLight.value = on ? relight.out.texture : lit.texture; if (!small) u.uRsLean.value = on ? relight.leanOut.texture : lean.texture; if (!on) return;
    const was = {}, now = {}; for (const n of relight.names) { const id = n.startsWith('lamp:') ? n.slice(5) : null; was[n] = w[id ? 'lamps' : n]; now[n] = id && moved.has(id) ? null : was[n]; }
    const list = [], lamps = []; for (const p of pieces.values()) { const m = moved.get(p.id), group = groupNo.get(rootOf(p.id)); if (m) { list.push({ ...p, group, was: true, changed: true }); const st = stands.get(p.id); if (st) { list.push({ id: p.id, boxes: st.model.boxes, holds: st.model.holds, at: m.stand.at, turn: m.stand.turn, group, changed: true }); if (st.model.light) lamps.push({ ...st.lamp(), color: w.lamps.map((x) => x * LAMP) }); } if (!m.gone) { list.push({ ...p, at: m.at, turn: m.turn, group, changed: true }); if (p.lamp) lamps.push({ at: [m.at[0], m.at[1] + p.lamp[0], m.at[2]], radius: p.lamp[1], half: p.lamp[2], color: w.lamps.map((x) => x * LAMP) }); } } else list.push({ ...p, group }); }
    const bulk = (a) => a.reduce((v, p) => v + p.boxes.reduce((q, b) => q + b[3] * b[4] * b[5], 0), 0); relight.light(now, was, Math.min(1.2, bulk(list.filter((p) => !p.was)) / Math.max(1e-6, bulk([...pieces.values()])))); relight.run({ full: lit.texture, lean: lean.texture, list, lamps, all: !!state.all }); for (const st of stands.values()) st.shade(relight);
  };

  // ---- the materials: three's own, with the ordinary lights taken out and this room's light put in
  const F = manifest.visual.finishes, blankCube = new THREE.WebGLCubeRenderTarget(REFLECT_PX, { type: THREE.HalfFloatType }), pm = new THREE.PMREMGenerator(renderer), made = [], hue = new THREE.Color();
  // all round the same brightness: what metal and polish reflect until the first picture of the room itself is ready (black would show as black handles and lamps for a moment)
  let env = null; const plain = (level) => quiet(() => { const alpha = renderer.getClearAlpha(); renderer.getClearColor(hue); for (let i = 0; i < 6; i++) { renderer.setRenderTarget(blankCube, i); renderer.setClearColor(new THREE.Color(level, level * 0.95, level * 0.88), 1); renderer.clear(); } renderer.setRenderTarget(null); renderer.setClearColor(hue, alpha);      /* the colour is turned into what the target of that moment wants */ env?.dispose(); env = pm.fromCubemap(blankCube.texture); for (const m of made) m.envMap = env.texture; }); plain(0.2);
  const trueColour = Math.min(1, Math.max(0, TUNE.true ?? manifest.defaults?.look?.true_colour ?? 0));
  const only = (s) => s.replace(/NUM_(POINT|SPOT|RECT_AREA|HEMI)_LIGHTS/g, '0');
  const material = (name, spec, thin) => {
    const pic = spec.tex ? pics[spec.tex] : null, e = spec.tex ? doc.pictures[spec.tex] : null, kind = spec.kind, how = spec.picked ? (spec.picked.map ? 'picked' : 'plain') : kind === 'stone' ? (spec.blocks ? 'blocks' : 'stone') : kind === 'leaf' || kind === 'thing' ? 'leaf' : kind === 'wood' ? 'wood' : pic ? 'weave' : 'plain', globe = kind === 'bulb' && /^glass_opal/.test(name), even = how === 'plain' && kind === 'plain' && !spec.surface && (spec.rough ?? 0.8) < 0.35;
    const m = new THREE.MeshStandardMaterial({ name: `room:${name}`, color: 0xffffff, roughness: kind === 'mirror' ? 0.02 : kind === 'metal' ? (spec.polish ? 0.2 : Math.max(0.5, spec.rough ?? 0.5)) : spec.rough ?? 0.8, metalness: kind === 'metal' || kind === 'mirror' ? 1 : 0, envMap: env.texture, side: thin || kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide });
    if (spec.picked?.map) m.userData.picked = true;
    const own = { uRsTrue: { value: trueColour }, uRsCast: { value: trueColour * (spec.surface ? CAST_SHELL : CAST) }, uRsCol: { value: new THREE.Vector3(0.5, 0.5, 0.5) }, uRsTex: { value: pic?.map ?? null }, uRsNor: { value: pic?.normal ?? null }, uRsTile: { value: e?.tile_m ?? 1 }, uRsLiftBy: { value: LIFT_SHARE[spec.surface] ?? (kind === 'shade' || kind === 'bulb' ? 0 : TUNE.liftrest ?? 0.5) }, uRsSlab: { value: spec.slab_m ?? 0.6 }, uRsGloss: { value: spec.gloss ?? 1 }, uRsDeep: { value: { cloth: 1, velvet: 0.9, curtain: 0.8, shade: 0.6, wood: 0.8, leaf: 1, thing: 1, paint: 0.8 }[kind] ?? 0.9 }, uRsFuzz: { value: { cloth: 0.35, velvet: 1.5, curtain: 0.15 }[kind] ?? 0 }, uRsShine: { value: { cloth: 0.35, velvet: 0.3, curtain: 0.2, shade: 0.2, paper: 0.4, paint: 0.7, leaf: 0.8, metal: 1.7, mirror: 1.05 }[kind] ?? 1 } };
    const walls = kind === 'paint' && !!paint; if (walls) Object.assign(own, paint.room(spec.surface === 'interior_wall'));      // a wall may have a colour of its own (ADR 0123)
    const kit = !spec.surface && !spec.picked && !thin ? kitchen?.room(spec.finish) : null; if (kit) Object.assign(own, kit);      // the kitchen in other colours (ADR 0130): a chosen colour always looks like its sample
    if (spec.picked) Object.assign(own, { uRsLight: { value: spec.picked.light }, uRsLeanOn: { value: 0 }, uRsTex: { value: spec.picked.map ?? null }, uRsNor: { value: spec.picked.normal ?? null }, uRsTile: { value: 1 } });
    if (name.startsWith('surface:')) { m.polygonOffset = true; m.polygonOffsetFactor = name === 'surface:floor' ? -1 : 0; m.polygonOffsetUnits = -4; }      // by slope only where the floor of the house has that too: a stair tread seen edge-on came right through the wall before it
    m.userData = { roomset: name, spec, own, mean: e?.mean ?? null, finish: spec.finish };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u, own);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLight; attribute float aThru; varying vec3 vRsP, vRsN; varying vec2 vRsUv, vRsL; varying float vRsT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRsP = (modelMatrix * vec4(position, 1.0)).xyz; vRsN = mat3(modelMatrix) * normal; vRsUv = uv; vRsL = aLight; vRsT = aThru;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}${walls ? WALL_PARS : ''}${kit ? kitchen.pars : ''}`)
        .replace('#include <map_fragment>', `vec3 rsN = normalize(vRsN) * (gl_FrontFacing ? 1.0 : -1.0), rsM = rsN, rsC = uRsCol; float rsJoint = 0.0; { ${SURFACE[how].replaceAll('BLOCKS', Number(spec.blocks ?? 1).toFixed(1))} } ${walls ? wallColour('rsC', 'vRsP', 'rsN', 'normalize(vRsP - cameraPosition)') : ''} ${kit ? `${kitchenColour('rsC', 'vRsP', 'rsN')} float rsTrue = kcS >= 0 ? 1.0 : uRsTrue, rsCast = kcS >= 0 ? ${CAST_CHOSEN.toFixed(3)} : uRsCast, rsBy = kcS == 0 || kcS == 1 || kcS == 3 ? 1.0 : uRsLiftBy;` : ''} diffuseColor.rgb = rsC;
          vec3 rsE = ${even ? EVEN : 'texture2D(uRsLight, vRsL).rgb'}; if (uRsLeanOn > 0.5) { vec3 l = texture2D(uRsLean, vRsL).rgb; rsFrame(rsN, vRsL); float up = max(0.35, dot(rsM, rsN)); rsE *= clamp(1.0 + (l.r * dot(rsM, rsT) + l.g * dot(rsM, rsB)) / (max(l.b, 1e-6) * up), ${kind === 'paint' ? '0.965, 1.035' : '0.2, 2.4'}); } vec3 rsV = normalize(cameraPosition - vRsP);`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rsM, 0.0)).xyz);')
        .replace('#include <lights_fragment_begin>', only(THREE.ShaderChunk.lights_fragment_begin) + `\n${kind === 'curtain' || kind === 'shade' ? 'reflectedLight.directDiffuse = reflectedLight.directSpecular = vec3(0.0);' : 'reflectedLight.directDiffuse *= uRsGain; reflectedLight.directSpecular *= uRsGain;'}`)
        .replace('#include <opaque_fragment>', `outgoingLight *= uRsFilm; ${realColour('outgoingLight')}\n#include <opaque_fragment>`).replace('#include <tonemapping_fragment>', kind === 'shade' || kind === 'bulb' || kind === 'glass' ? '#include <tonemapping_fragment>' : TRUE_FILM)
        .replace('#include <lights_fragment_maps>', `rsE *= uRsGain * uRsWhite${kind === 'shade' ? ' * 1.5' : kind === 'leaf' ? ' * 1.7' : kind === 'cloth' ? ' * 1.12' : ''}; ${LIFT} ${kind === 'shade' || kind === 'bulb' ? '' : TRUE_LIGHT} ${kind === 'shade' ? 'float rsY = max(1e-5, dot(rsE, vec3(0.2126, 0.7152, 0.0722))), rsX = rsY * 2.2 / uRsSoft; rsE *= min(1.0, uRsGlow * 0.34 * pow(rsX, 0.34) / rsY); rsE = mix(rsE, vec3(1.42, 0.91, 0.50) * dot(rsE, vec3(0.2126, 0.7152, 0.0722)), smoothstep(0.6, 3.0, rsX)); rsE *= mix(1.0, vRsT, smoothstep(0.15, 0.9, rsX));' : 'rsE /= 1.0 + rsE / uRsSoft;'} irradiance = rsE * PI; iblIrradiance = vec3(0.0); float rsNV = clamp(dot(rsN, rsV), 0.0, 1.0);
          { vec3 R = reflect(-rsV, rsM); R = normalize(mix(R, rsM, roughness * roughness)); float rough = ${kind === 'stone' ? 'mix(roughness, 0.8, max(rsJoint, uRsMatt))' : 'roughness'}; radiance = textureCubeUV(envMap, rsBox(R), rough).rgb * uRsShine${kind === 'mirror' ? '' : ' * mix(1.0, clamp(dot(rsE, vec3(0.2126, 0.7152, 0.0722)) / (uRsRoomE * uRsGain) * 1.4, 0.0, 1.0), 0.75)'};
          ${kind === 'stone' ? `if (uRsMirOn > 0.5) { vec4 r = rsMirror((rsM - rsN) * ${how === 'blocks' ? '0.35' : '1.0'}); r.rgb *= 1.0 + ${(how === 'blocks' ? 0 : TUNE.glint ?? 5).toFixed(2)} * smoothstep(0.7, 1.3, max(r.r, max(r.g, r.b))); radiance = mix(radiance, r.rgb / max(r.a, 1e-3), clamp(r.a, 0.0, 1.0)); }
            float rsK = min(0.6, uRsPolish * uRsGloss * (${(TUNE.face ?? 0.2).toFixed(3)} + 0.85 * pow(1.0 - rsNV, 3.0))) * (1.0 - rsJoint); irradiance *= 1.0 - rsK * ${(TUNE.damp ?? 0.75).toFixed(3)}; totalEmissiveRadiance += radiance * rsK; radiance = vec3(0.0);` : ''} }
          ${kind === 'cloth' || kind === 'velvet' || kind === 'curtain' ? 'irradiance *= 1.0 + uRsFuzz * pow(1.0 - clamp(dot(rsM, rsV), 0.0, 1.0), 3.0);' : ''}`);
    };
    if (kind === 'glass') { Object.assign(m, { transparent: true, depthWrite: false }); const was = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { was(s, r); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float rsF = 0.05 + 0.95 * pow(1.0 - clamp(dot(rsN, rsV), 0.0, 1.0), 5.0), rsA = min(1.0, rsF + 0.05); gl_FragColor = vec4((radiance * rsF + rsC * 0.03 * uRsRoomE * uRsGain) * uRsFilm / rsA, rsA);'); }; }      // clear: what is behind it, and the room in it
    if (kind === 'bulb') { const was = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { was(s, r); s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = uRsBulb / uRsFilm${globe ? ' * (0.3 + 0.7 * clamp(dot(rsN, rsV), 0.0, 1.0))' : ''} + vec3(0.8, 0.79, 0.76) * uRsWhite * uRsRoomE * uRsGain;`); }; }
    if (kit) { const was = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { was(s, r); const at = s.fragmentShader.indexOf('float rsTrue ='), end = s.fragmentShader.indexOf(';', at); s.fragmentShader = s.fragmentShader.slice(0, end) + s.fragmentShader.slice(end).replaceAll('uRsTrue', 'rsTrue').replaceAll('uRsCast', 'rsCast').replaceAll('uRsLiftBy', 'rsBy').replace('float rough = roughness;', 'float rough = roughnessFactor;').replace('#include <roughnessmap_fragment>', ROUGHLY).replace('#include <aomap_fragment>', SHINE); }; }
    m.customProgramCacheKey = () => `roomset|${how}${spec.blocks ?? ''}|${kind}${kit ? '|kitchen' : ''}${even ? '|even' : ''}${globe ? '|globe' : ''}`; made.push(m); return m;
  };
  const group = new THREE.Group(); group.name = 'detailed-room'; group.visible = false; group.userData.roomset = room;
  let floor = null;
  for (const p of parts) {
    const spec = doc.materials[p.material], o = new THREE.Mesh(p.geometry, material(p.material, spec, p.thin)); o.name = `room:${p.material}`; p.geometry.computeBoundingBox(); if (!spec.surface && (p.geometry.boundingBox.max.y < doc.box.lo[1] + 0.05 || /cloth|velvet/.test(spec.kind) && liesLow(p.geometry, doc.box.lo[1]))) Object.assign(o.material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });      // a rug is nudged forward as much as the floor under it, or the marble comes through it at a flat angle (black patches). The top layer of a rug, in the cloth of a cushion, goes with it
    o.userData.roomset = p.material; o.castShadow = !spec.surface && spec.kind !== 'glass'; o.receiveShadow = true; o.layers.enable(LAYER); o.matrixAutoUpdate = false; o.raycast = () => {}; group.add(o); if (spec.surface === 'floor') floor = o;
  }
  // The sun's shadow has to forgive a few centimetres, and so a bright line ran along the top of a wall, right under the ceiling. A lid that nobody sees, a hand above the ceiling, throws the shadow early enough
  const lidded = []; const lids = parts.filter((p) => doc.materials[p.material].surface === 'ceiling'); if (lids.length) { const m = new THREE.MeshBasicMaterial({ name: 'room:lid', colorWrite: false, depthWrite: false, side: THREE.DoubleSide }); m.userData.spec = {}; for (const p of lids) { const o = new THREE.Mesh(p.geometry, m); o.name = 'room:lid'; o.position.y = 0.06; o.updateMatrix(); o.matrixAutoUpdate = false; o.castShadow = true; o.raycast = () => {}; lidded.push(o); group.add(o); } }
  scene.add(group);

  // ---- pieces that may be moved (ADR 0120): the corners of each one stand together in every mesh. aWho: the building 0, a loose piece 1, a changed one 2, a changed lamp 3; and with what it stands together
  const pieces = new Map((doc.bare ? doc.pieces ?? [] : []).map((x) => [x.id, x])), rootOf = (id) => { while (pieces.get(id)?.on) id = pieces.get(id).on; return id; }, groupNo = new Map([...pieces.keys()].map((id) => rootOf(id)).filter((id, i, a) => a.indexOf(id) === i).map((id, i) => [id, i + 1]));
  const spans = new Map(); if (pieces.size) parts.forEach((p, k) => { const g = p.geometry, n = g.attributes.position.count, who = new Uint8Array(n * 2), ix = g.index.array; let at = 0;
    for (const [no, count] of shapes.meshes[k].pieces ?? []) { const id = doc.names[no]; if (pieces.has(id)) { let a = n, b = 0; for (let i = at; i < at + count; i++) { if (ix[i] < a) a = ix[i]; if (ix[i] > b) b = ix[i]; } for (let i = a; i <= b; i++) { who[i * 2] = pieces.get(id).veil ? 0 : 1; who[i * 2 + 1] = groupNo.get(rootOf(id)); } if (!spans.has(id)) spans.set(id, []); spans.get(id).push({ g, a, b: b + 1, pos: null, nor: null }); } at += count; }
    g.setAttribute('aWho', new THREE.BufferAttribute(who, 2)); });
  const moved = new Map(), stands = new Map(); let relight = null, relightJob = null;      // stands: a chosen piece in the place of one of ours, by the id of ours
  const standKey = (q) => (q?.stand ? `${q.stand.key}|${q.stand.at}|${q.stand.turn}` : '');
  const early = new Map(), stand = (id, model, tint, key) => createStand({ model, tint, key, group: groupNo.get(rootOf(id)), material, small, layer: LAYER });      // early: made ready before it is shown
  /** Another piece in the place of ours, or ours again. */
  const settle = (id, q) => { const old = stands.get(id), want = q?.stand; if (old && old.key !== want?.key) { old.dispose(); stands.delete(id); for (const m of old.materials) made.splice(made.indexOf(m), 1); }
    if (!want) return; let st = stands.get(id); if (!st) { const model = choiceOf(want.id); if (!model) return; st = early.get(`${id}|${want.key}`) ?? stand(id, model, want.tint, want.key); early.clear(); stands.set(id, st); group.add(...st.meshes); } st.place(want.at, want.turn); };
  /** Put a piece's corners where it stands now; null: back to its place. */
  const pose = (id, to) => { const from = pieces.get(id), t = to && !to.gone ? ((to.turn - from.turn) * Math.PI) / 180 : 0, c = Math.cos(t), s = Math.sin(t);
    for (const sp of spans.get(id) ?? []) { const P = sp.g.attributes.position, N = sp.g.attributes.normal, W = sp.g.attributes.aWho; if (!sp.pos) { sp.pos = P.array.slice(sp.a * 3, sp.b * 3); sp.nor = N.array.slice(sp.a * 4, sp.b * 4); }
      for (let i = sp.a, k = 0; i < sp.b; i++, k++) { const x = sp.pos[k * 3] - from.at[0], y = sp.pos[k * 3 + 1] - from.at[1], z = sp.pos[k * 3 + 2] - from.at[2], q = to ?? from;
        if (q.gone) { P.array[i * 3] = from.at[0]; P.array[i * 3 + 1] = from.at[1]; P.array[i * 3 + 2] = from.at[2]; } else { P.array[i * 3] = to ? x * c + z * s + q.at[0] : sp.pos[k * 3]; P.array[i * 3 + 1] = to ? y + q.at[1] : sp.pos[k * 3 + 1]; P.array[i * 3 + 2] = to ? z * c - x * s + q.at[2] : sp.pos[k * 3 + 2]; const a = sp.nor[k * 4], b = sp.nor[k * 4 + 2]; N.array[i * 4] = Math.round(a * c + b * s); N.array[i * 4 + 2] = Math.round(b * c - a * s); }
        W.array[i * 2] = from.veil ? 0 : to ? (from.lamp ? 3 : 2) : 1; }
      for (const at of [P, N, W]) { at.addUpdateRange(sp.a * at.itemSize, (sp.b - sp.a) * at.itemSize); at.needsUpdate = true; } sp.g.computeBoundingSphere(); sp.g.computeBoundingBox(); } };

  // ---- a lamp shines through its shade: brightest beside the bulb, darker towards the rims
  const bulbs = lampCentres(group.children.filter((o) => o.material.userData.spec.kind === 'bulb').flatMap((o) => [...o.geometry.attributes.position.array]));
  for (const o of group.children) if (o.material.userData.spec.kind === 'shade') o.geometry.setAttribute('aThru', new THREE.BufferAttribute(shadeGlow(o.geometry.attributes.position.array, bulbs), 1));

  // ---- colours: as chosen now. A floor of another kind than the one this room was made with is left to the ordinary house
  const col = new THREE.Color(), SHOWN = { ...doc.shown, ...manifest.defaults?.look?.room_colours }, chosen = new Map(); for (const o of meshes) { const s = o.userData.surface; if (s && (o.userData.dsg?.id?.startsWith(`${room}.`) || !chosen.has(s))) chosen.set(s, o); }
  const tint = () => {
    for (const m of made) { const { spec, own, mean } = m.userData; if (spec.picked) continue; let id = spec.finish; if (spec.surface) id = chosen.get(spec.surface)?.userData.finish ?? chosen.get(spec.surface)?.material?.userData?.finish ?? spec.finish; const f = F[id];
      if (spec.kind === 'leaf' || spec.kind === 'thing') { own.uRsCol.value.set(1, 1, 1); continue; } col.set(mats?.recolour?.get(id) ?? spec.color ?? SHOWN[id] ?? f?.color ?? '#888888'); const c = [col.r, col.g, col.b].map((x, i) => (mean ? Math.min(3, x / Math.max(0.02, mean[i])) : x)); own.uRsCol.value.set(...c); own.uWpBase?.value.set(col.r, col.g, col.b); if (m.metalness) m.color.set(0xffffff);
      if (spec.surface === 'floor') state.floorFits = id === spec.finish; }
  };

  // ---- reflections: a picture taken all round from the middle of the room, once for every change of light
  const cube = new THREE.WebGLCubeRenderTarget(REFLECT_PX, { type: THREE.HalfFloatType, generateMipmaps: false }), eye = new THREE.CubeCamera(0.05, 200, cube), mid = u.uRsEye.value.addVectors(u.uRsLo.value, u.uRsHi.value).multiplyScalar(0.5); mid.y = doc.box.lo[1] + 1.25; eye.position.copy(mid); eye.coordinateSystem = renderer.coordinateSystem; eye.updateCoordinateSystem(); eye.updateMatrixWorld(true);
  const clean = createCleanFace(renderer); let face = -1, rounds = 0, shotAt = 0; const look = () => { if (!face) shotAt = u.uRsGain.value; quiet(() => { if (face < 6) { const fogged = scene.fog, film = light.film.value, curve = light.curve.value; light.film.value = 1; light.curve.value = 0; clean.take(cube, face, () => renderer.render(scene, eye.children[face])); scene.fog = fogged; light.film.value = film; light.curve.value = curve; } else { const e = pm.fromCubemap(cube.texture); env.dispose(); env = e; for (const m of made) m.envMap = e.texture; } }); face++; if (face > 6) { face = --rounds > 0 ? 0 : -1; light.redrawOnly(); } };

  // ---- the polished floor (drawn by roommirror.js)
  const slab = new THREE.Box3(new THREE.Vector3(...doc.box.lo), new THREE.Vector3(doc.box.hi[0], doc.box.lo[1] + 0.02, doc.box.hi[2]));
  const poly = (x, z) => doc.floor.some(([a, b, c]) => { const s = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]), d = [s(a, b), s(b, c), s(c, a)]; return d.every((v) => v >= -1e-6) || d.every((v) => v <= 1e-6); });
  const within = (p) => p.y > doc.box.lo[1] && p.y < doc.box.hi[1] + 0.05 && poly(p.x, p.z) || onStairs(p)?.room === room;      // on the stairs there is no floor of a room underfoot
  const near = (p) => p.y > doc.box.lo[1] && p.y < doc.box.hi[1] + 0.05 && p.x > doc.box.lo[0] - 4 && p.x < doc.box.hi[0] + 4 && p.z > doc.box.lo[2] - 4 && p.z < doc.box.hi[2] + 4;
  const uploads = async () => { for (const l of layers) for (const t of [l.map, l.leanMap]) if (t) { await frame(); quiet(() => renderer.initTexture(t)); } }, wake = async () => { await Promise.all(layers.map(decode)); await uploads(); state.asleep = false; };
  const api = {
    room, doc, group, state, uniforms: u, layers, weights, within, materials: made, bytes, settled: false, wanted: true, floor, slab, near, items: new Set(doc.items),
    get on() { return state.on; },
    /** A room right under the roof: seen from outside it is left to the ordinary house, whose roof it touches. */
    roofed: Object.keys(doc.materials).some((m) => m.startsWith('surface:roof')),
    /** The lid is for eyes indoors: under a sloping roof it stands out of the tiles, and would throw its shadow on them. True: something changed. */
    lid(on) { if (!lidded.length || lidded[0].visible === on) return false; for (const o of lidded) o.visible = on; return state.on; },
    /** How the polished floor mirrors the room: 'full' (drawn anew for every picture), 'light' (from the picture taken all round) or 'off' (a satin sheen). */
    get reflect() { return state.reflect; }, set reflect(v) { state.reflect = v; u.uRsMatt.value = v === 'off' ? 1 : 0; u.uRsPolish.value = v === 'off' ? 0.25 : TUNE.polish ?? 1; if (v !== 'full') { u.uRsMirOn.value = 0; u.uRsMir.value = u.uRsMirD.value = null; } light.requestRender(100); },
    /** How much brighter the camera may take the picture in here than its meter says (the lifted walls are not a reason to darken the rest). */
    get allow() { return state.inside ? 1 + (TUNE.allow ?? 0.3) * u.uRsLift.value / 0.5 : 1; },
    pieces, moved, lit, get relight() { return relight; }, get mirrored() { return env; },
    /** The loose pieces as they stand now. */
    standing: () => [...pieces.values()].filter((p) => !moved.get(p.id)?.gone || stands.has(p.id)).map((p) => { const st = stands.get(p.id), m = moved.get(p.id); return st ? { id: p.id, boxes: st.model.boxes, at: m.stand.at, turn: m.stand.turn } : { ...p, ...(m ?? {}) }; }),
    /** Is this piece, or the one chosen in its place, drawn here? */
    async warm(id, model) { if (!pieces.has(id)) return; const key = `choice:${model.id}|null`, st = stand(id, model, null, key), g = new THREE.Group(); g.add(...st.meshes); st.place(pieces.get(id).at, 0); await Promise.all([api.ready(), light.prepare(g)]); for (const o of early.values()) { o.dispose(); for (const m of o.materials) made.splice(made.indexOf(m), 1); } early.clear(); early.set(`${id}|${key}`, st); },
    shows: (id) => pieces.has(id) && (!moved.get(id)?.gone || stands.has(id)), stands,
    /** Can this room show the change itself? Only what stands loose in it. */
    takes: (ids) => !ids.length || pieces.size > 0 && ids.every((id) => pieces.has(id)) && (!!relight || (api.ready().catch(() => {}), false)),      // until the light for changes is here, the ordinary room shows it: nothing is ever black
    /** Furniture that is not in its approved place: { id: { at: [x, y, z], turn } or { gone: true } } (ADR 0120). Nothing listed: the approved room, to the dot. */
    async change(list) {
      const next = new Map(Object.entries(list ?? {}).filter(([id]) => pieces.has(id))), same = (a, b) => a && b && !!a.gone === !!b.gone && standKey(a) === standKey(b) && (a.gone || (a.turn === b.turn && a.at.every((v, i) => v === b.at[i]))); let any = false;
      for (const id of moved.keys()) if (!next.has(id)) { pose(id, null); settle(id, null); moved.delete(id); any = true; } for (const [id, q] of next) if (!same(q, moved.get(id))) { pose(id, q); settle(id, q); moved.set(id, q); any = true; }
      if (any) { state.stamp++; if (relight && !state.dirty) state.late = true; else state.dirty = true; light.invalidate(); light.requestRender(400); } if ((moved.size || state.all) && !relight) await api.ready(); return any;
    },
    /** The light pictures of a room nobody is in may go: its light is mixed already. They come back (from the browser's own store) when the light changes. */
    sleep() { if (state.asleep || !api.settled || state.dirty || moved.size) return false; state.asleep = true; for (const l of layers) { l.map.dispose(); l.leanMap?.dispose(); l.map = l.leanMap = null; } return true; },
    /** Seen from the room next door, a room is as bright as from inside this one: one eye looks at both. (Realistic has one exposure for everything already.) */
    expose(g, white) { const v = state.real || !g ? state.gain : g, w = white ?? state.white, W = u.uRsWhite.value; if (Math.abs(u.uRsGain.value - v) < 1e-4 && Math.abs(W.x - w[0]) + Math.abs(W.z - w[2]) < 1e-3) return false; u.uRsGain.value = v; W.set(...w); return true; },
    /** Fetch what a change of furniture needs, before the first one. */
    ready() { relightJob ??= import('./relight.js').then((R) => R.createRelight({ url, doc, renderer, quiet, meshes: parts.map((p) => ({ geometry: p.geometry })), size: px, leanSize: doc.size >> 1, small, image })).then((r) => { relight = r; state.dirty = true; light.requestRender(300); return r; }); return relightJob; },
    /** Show the detailed room, or the ordinary one. */
    set(on) { if (on === state.on) return; state.on = on; group.visible = on; if (onShown) onShown(); else furn.setReplaced(on ? doc.items : null); state.dirty = true; light.invalidate(); light.requestRender(300); },
    /** A wall has another colour: the picture taken all round is taken anew. */
    relook(n = 1) { if (state.on && face < 0) { face = 0; rounds = n; api.settled = false; light.requestRender(400); } },
    /** The eye has settled in here: what was taken all round while it still did (on the way in, through the door) is taken again, or polish and metal stay too dark or too bright. */
    steady() { if (!state.on || Math.abs(shotAt / u.uRsGain.value - 1) < 0.03) return; if (face >= 0) rounds = Math.max(rounds, 2); else { face = 0; rounds = 1; } api.settled = false; light.requestRender(400); },
    /** Before a frame: is the room as it was made, and has its light changed? */
    update(camera) {
      const now = performance.now(); if (now - state.last > 150 || state.dirty) { state.last = now; const want = api.wanted && fits(); if (want !== state.on) api.set(want); if (state.on) { tint(); const hide = leavesHidden(); for (const o of group.children) { const s = o.material.userData.spec.surface; if (s === 'internal_door' || s === 'ironmongery') o.visible = !hide; else if (s === 'floor') o.visible = state.floorFits; } } }
      light.film.value = light.ownFilm(); light.curve.value = light.real?.on ? 0 : renderer.toneMappingExposure; state.inside = state.on && within(camera.position); light.bakedCorners = state.inside; if (!state.on) return;
      const key = JSON.stringify(weights()) + (light.real?.on ? 'r' : ''); // in Realistic one exposure holds for the whole house: the stronger daylight above is taken back for the room as a whole, or the rooms next to it would be drawn black
      if (key !== state.key || state.dirty) { if (state.asleep) { state.waking ??= wake().then(() => { state.waking = null; state.stirred = state.dirty = true; light.redrawOnly(); }, () => { state.waking = null; }); return; } state.key = key; state.dirty = false; mix(); if (state.stirred) { state.stirred = false; state.woke = true; } state.gain = light.real?.on ? 1 / (1 + (REAL_DAY - 1) * byDay()) : Math.min(TUNE.most ?? 9, Math.pow(((TUNE.aim ?? 0.17) + (TUNE.dayaim ?? 0.20) * (light.night ? 0 : light.daylight)) / state.mean, TUNE.pull ?? 0.72)); u.uRsGain.value = state.gain; state.real = !!light.real?.on; const real = light.real?.on, soft = real ? 4 * (TUNE.soft ?? 2.2) * state.gain : TUNE.soft ?? 2.2; u.uRsSoft.value = soft; u.uRsLift.value = (light.real?.on ? 0.9 : 1) * LIFT_BY * byDay(); u.uRsLiftTo.value = real ? LIFT_REAL * state.gain : LIFT_TO; u.uRsGlow.value = real ? 1.7 * state.gain : 1; u.uRsBulb.value.set(...adapt(WARM)).multiplyScalar(leds.master.room * soft * 0.9); if (!state.seen) { state.seen = true; const E = state.mean * state.gain; plain(0.6 * E / (1 + E / soft)); blankCube.dispose(); } face = 0; rounds = 2; state.owed = true; light.redrawOnly(); api.settled = false; }
      // a piece that is being dragged: its shadow follows, a few times a second; the reflections once it stands still
      if (state.late && now - state.lateAt > LATE) { state.late = false; state.lateAt = now; again(weights()); face = -1; state.turn = now + 350; api.settled = false; light.redrawOnly(); } if (state.turn && now > state.turn && !state.late) { state.turn = 0; face = 0; rounds = 1; } if (state.late || state.turn) { light.requestRender(120); return; }
      // what the ordinary house still draws in here (a strip of light in the ceiling) follows the light a little later than the room does: once it has, the room looks round again, or a mirror keeps the lights of before
      if (state.owed && face < 0 && !light.probeBusy) { state.owed = false; if (light.probeActive) { face = 0; rounds = 1; api.settled = false; } }
      if (face >= 0) { look(); light.redrawOnly(); } else api.settled = true;
    },
    dispose() { api.set(false); for (const st of stands.values()) st.dispose(); blankCube.dispose(); scene.remove(group); for (const p of parts) p.geometry.dispose(); for (const m of made) m.dispose(); state.asleep = true; for (const l of layers) { l.map?.dispose(); l.leanMap?.dispose(); } lit.dispose(); lean.dispose(); smoother.dispose(); mixer.dispose(); quad.geometry.dispose(); lidded[0]?.material.dispose(); relight?.dispose(); for (const f of held) { const e = shared.get(f); if (e && --e.uses <= 0) { shared.delete(f); e.job.then((t) => t.dispose()); } } cube.dispose(); clean.dispose(); env.dispose(); pm.dispose(); },
  };
  scene.traverse((o) => { if (o.isLight) o.layers.enable(LAYER); });      // the floor's mirror counts the same lights as the picture itself: one shader does for both
  for (const e of Object.values(pics)) for (const t of [e.map, e.normal]) if (t) { await frame(); quiet(() => renderer.initTexture(t)); }      // one picture at a time: the page stays alive while a room arrives
  await uploads(); tint(); mix(); await light.prepare(group); await light.prepare(group, { aside: true }); await light.prepare(null, { aside: true }); if (state.all) api.ready(); return api;
}

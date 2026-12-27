// The kitchen in other colours (ADR 0130) on the screen. Every kitchen piece of a house shares a few materials; their shaders look up which part of the kitchen the point they are drawing belongs to (kitchen-math.js)
// and give it the chosen colour or pattern. So no shape, no size and no stored light changes: the same light falls on another surface, in the ordinary house, in Realistic and in the detailed rooms. Appliances and the
// sink have other materials; the metal they share with the handles is told apart by its place, just in front of the cupboards.
import * as THREE from 'three';
import { realColour } from './cleanface.js';
import { asSeen } from './wallpaint-math.js';
import { JOINT, KIND, KEYS, MATCH, TILE, kitchenOf, lookOf } from './kitchen-math.js';

const f = (x) => Number(x).toFixed(4), ROUGH = { wood: 0.55, concrete: 0.7, stone: 0.45, marble: 0.2, brick: 0.22, square: 0.25 };
const glsl = (n, z) => /* glsl */`
uniform vec4 uKcA[${n}], uKcB[${n}]; uniform vec3 uKcCol[5], uKcLo, uKcHi; uniform float uKcKind[5], uKcRough[5], uKcOn, uKcPart, uKcTop;
int kcBox(vec3 p, int from, int to) { for (int i = from; i < to; i++) { vec2 d = p.xz - uKcA[i].xy; if (abs(dot(d, uKcA[i].zw)) <= uKcB[i].x + 0.006 && abs(dot(d, vec2(-uKcA[i].w, uKcA[i].z))) <= uKcB[i].y + 0.006 && p.y >= uKcB[i].z - 0.006 && p.y <= uKcB[i].w + 0.006) return i; } return -1; }
/** Which choice belongs to this point: 0 wall units, 1 base units, 2 worktop, 3 splashback, 4 handles; -1: as approved. n: a point on a side is looked up a centimetre inside its own cupboard, or the side of a tall one would belong to the wall unit that touches it. */
int kcSlot(vec3 p, vec3 n) {
  if (uKcOn < 0.5 || uKcPart < 0.5 || any(lessThan(p, uKcLo)) || any(greaterThan(p, uKcHi))) return -1;
  int s = uKcPart < 1.5 ? (kcBox(p - n * 0.012, 0, ${z[0]}) >= 0 ? 0 : 1) : uKcPart < 2.5 ? 2 : uKcPart < 3.5 ? 3 : (kcBox(p, ${z[0]}, ${z[1]}) >= 0 ? 4 : -1); return s >= 0 && uKcKind[s] > 0.5 ? s : -1;
}
float kcHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float kcNoise(vec2 p) { vec2 i = floor(p), g = p - i; g = g * g * (3.0 - 2.0 * g); return mix(mix(kcHash(i), kcHash(i + vec2(1.0, 0.0)), g.x), mix(kcHash(i + vec2(0.0, 1.0)), kcHash(i + 1.0), g.x), g.y); }
float kcCloud(vec2 p) { return kcNoise(p) * 0.5 + kcNoise(p * 2.03 + vec2(7.1, 3.7)) * 0.27 + kcNoise(p * 4.1 + vec2(1.3, 9.2)) * 0.15 + kcNoise(p * 8.3 + vec2(5.5, 2.9)) * 0.08; }
/** p: the point, n: the way the surface faces, wide: how much of it one dot of the picture covers (metres). */
vec3 kcLook(int s, vec3 p, vec3 n, float wide) {
  vec3 c = uKcCol[s]; int kind = int(uKcKind[s] + 0.5); if (kind == 1) return c; n = dot(n, n) > 0.25 ? n : vec3(0.0, 1.0, 0.0); bool light = dot(c, vec3(0.2126, 0.7152, 0.0722)) > 0.3, flat_ = abs(n.y) > 0.6; vec2 way = vec2(1.0, 0.0), t; 
  if (flat_) { int k = kcBox(p, ${z[1]}, ${n}); if (k >= 0) way = uKcA[k].zw; t = vec2(dot(p.xz, way), dot(p.xz, vec2(-way.y, way.x))); } else { vec2 m = n.xz / max(1e-3, length(n.xz)); m = abs(m.x) > 0.98 ? vec2(sign(m.x), 0.0) : abs(m.y) > 0.98 ? vec2(0.0, sign(m.y)) : m; t = vec2(dot(p.xz, vec2(-m.y, m.x)), p.y); if (s < 2 && kind == 2) t = t.yx; }      // the grain of a door stands upright, that of a worktop runs along it
  float fine = 1.0 - smoothstep(0.0012, 0.006, wide), mid = 1.0 - smoothstep(0.006, 0.03, wide);
  if (kind == 2) { if (flat_ || s >= 2) { float no = floor(t.y / 0.07); t.x += kcHash(vec2(no, 3.0)) * 9.0; c *= 0.90 + 0.20 * kcHash(vec2(no, 5.0)); }
    float w = kcNoise(vec2(t.x * 1.1, t.y * 7.0)) - 0.5, ring = sin((t.y * 46.0 + w * 7.0 + kcNoise(vec2(t.x * 0.7 + 3.0, t.y * 2.2)) * 9.0) * 2.0); return c * (1.0 + mid * ring * 0.055 + fine * (kcNoise(vec2(t.x * 5.0, t.y * 420.0)) - 0.5) * 0.26 + mid * (kcNoise(vec2(t.x * 1.6 + 9.0, t.y * 95.0)) - 0.5) * 0.24); }
  if (kind == 3) { vec2 x = (flat_ ? p.xz : vec2(p.x + p.z, p.y * 1.0 + p.x * 0.31)) * 2.1; float q = kcCloud(x + vec2(3.1, 1.7)), v = 1.0 - smoothstep(0.0, 0.055, abs(kcCloud(x * 1.3 + vec2(q * 2.4, -q * 1.9)) - 0.5)), h = 1.0 - smoothstep(0.0, 0.03, abs(kcCloud(x * 3.0 + vec2(-q, q * 2.0)) - 0.5)); return light ? c * (1.03 + (q - 0.5) * 0.16 - v * 0.20 - h * 0.09) : c * (0.7 + (q - 0.5) * 0.5) + (v * 0.16 + h * 0.05) * 0.5; }
  if (kind == 4) return c * (1.0 + (kcCloud(t * 9.0) - 0.5) * 0.22 + fine * (kcNoise(t * 310.0) - 0.5) * 0.34);
  if (kind == 5) return c * (1.0 + (kcCloud(t * 3.2) - 0.5) * 0.30 + mid * (kcNoise(t * 140.0) - 0.5) * 0.06);
  vec2 size = kind == 6 ? vec2(${f(TILE.brick[0])}, ${f(TILE.brick[1])}) : vec2(${f(TILE.square[0])}, ${f(TILE.square[1])}); if (!flat_) t.y -= uKcTop; float row = floor(t.y / size.y), x = t.x / size.x + (kind == 6 ? 0.5 * mod(row, 2.0) : 0.0); vec2 e = min(fract(vec2(x, t.y / size.y)), 1.0 - fract(vec2(x, t.y / size.y))) * size;
  float edge = max(wide, 0.0006), gap = (1.0 - smoothstep(${f(JOINT / 2)} - edge * 0.5, ${f(JOINT / 2)} + edge, min(e.x, e.y))) * min(1.0, ${f(JOINT)} / edge); return mix(c * (0.95 + 0.10 * kcHash(vec2(floor(x), row))), light ? vec3(0.45, 0.44, 0.42) : vec3(0.5, 0.49, 0.47), gap);
}`;
/** kcS: the number of the choice at this point, for the lines that follow. c: the colour to change (vec3); p, n: GLSL for the point and the way it faces towards the eye. */
export const useAt = (c, p, n) => `float kcW = max(length(dFdx(${p})), length(dFdy(${p}))); kcW = kcW >= 0.0 && kcW < 1.0 ? kcW : 1.0; int kcS = kcSlot(${p}, ${n}); if (kcS >= 0) { vec3 kcC = kcLook(kcS, ${p}, ${n}, kcW); ${c} = dot(kcC, vec3(1.0)) >= 0.0 ? kcC : uKcCol[kcS]; }`;
export const ROUGHLY = '#include <roughnessmap_fragment>\nif (kcS >= 0 && uKcRough[kcS] > 0.0) roughnessFactor = uKcRough[kcS];';

/** What a surface mirrors has the colour of the room: on a dark blue door that is as much light as the door's own, and it turned the blue grey. On a chosen colour the shine keeps its strength and takes the colour's own hue. */
export const SHINE = `if (kcS >= 0 && kcS < 4) { const vec3 kcY = vec3(0.2126, 0.7152, 0.0722); vec3 kcH = diffuseColor.rgb / max(1e-4, dot(diffuseColor.rgb, kcY)); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, dot(reflectedLight.indirectSpecular, kcY) * kcH, 1.0); }
#include <aomap_fragment>`;

/** The ordinary rooms and Realistic: most of the lamps' own colour is taken off a chosen colour, as the detailed rooms do (ADR 0129). Under warm lamps a dark blue would be brown. */
const EVEN = `if (kcS >= 0 && kcS < 4) { const vec3 kcL = vec3(0.2126, 0.7152, 0.0722); vec3 kcD = max(diffuseColor.rgb, vec3(1e-4)), kcI = reflectedLight.indirectDiffuse / kcD, kcR = reflectedLight.directDiffuse / kcD;
  reflectedLight.indirectDiffuse = mix(kcI, vec3(dot(kcI, kcL)), 0.85) * kcD; reflectedLight.directDiffuse = mix(kcR, vec3(dot(kcR, kcL)), 0.85) * kcD; }`;

/** null: a house without a kitchen made of units. */
export function createKitchenPaint({ manifest, requestRender = () => {} }) {
  const visual = manifest.visual ?? {}, F = visual.finishes ?? {}, kit = kitchenOf(visual.furniture, F); if (!kit) return null;
  const boxes = [...kit.walls, ...kit.grips, ...kit.tops], z = [kit.walls.length, kit.walls.length + kit.grips.length], n = Math.max(1, boxes.length), pars = glsl(n, z), v4 = (list) => Array.from({ length: n }, (_, i) => new THREE.Vector4(...(list[i] ?? [0, 0, 1, 0])));
  const u = { uKcA: { value: v4(boxes.map((b) => [...b.at, ...b.way])) }, uKcB: { value: v4(boxes.map((b) => [...b.half, ...b.y])) }, uKcLo: { value: new THREE.Vector3(...kit.lo) }, uKcHi: { value: new THREE.Vector3(...kit.hi) }, uKcTop: { value: kit.top }, uKcOn: { value: 0 },
    uKcCol: { value: KEYS.map(() => new THREE.Vector3(1, 1, 1)) }, uKcKind: { value: KEYS.map(() => 0) }, uKcRough: { value: KEYS.map(() => 0) } };
  const partNo = (id) => (kit.use.fronts.has(id) ? 1 : kit.use.top.has(id) ? 2 : kit.use.splash.has(id) ? 3 : kit.use.grip.has(id) ? 4 : 0), looks = KEYS.map(() => null); let now = {}, key = '{}', film = null;
  const own = [...kit.use.top][0], worktop = { id: 'approved', name: 'As approved', hex: manifest.defaults?.look?.room_colours?.[own] ?? F[own]?.color ?? '#ecebe7', kind: 'plain' };
  const mix = () => looks.forEach((l, i) => { if (l) u.uKcCol.value[i].set(...asSeen(l.hex, film)); });
  return {
    kit, uniforms: u, pars, listeners: new Set(), get now() { return now; }, partNo,
    /** The approved colour of a part, as the rooms show it: a house may have its own shade for the detailed rooms (ADR 0129). */
    hexOf: (part) => { const id = [...kit.use[part]][0]; return manifest.defaults?.look?.room_colours?.[id] ?? F[id]?.color ?? '#cccccc'; },
    /** A finish of the ordinary house that the kitchen uses. It does nothing until something is chosen. */
    attach(m) {
      const part = partNo(m.userData.finish); if (!part) return m; const prev = m.onBeforeCompile, was = m.customProgramCacheKey?.bind(m), mine = { uKcPart: { value: part } };
      m.onBeforeCompile = (s, r) => {
        prev?.call(m, s, r); Object.assign(s.uniforms, u, mine);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKc;').replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          q = instanceMatrix * q;
        #endif
        vKc = (modelMatrix * q).xyz; }`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vKc;${pars}`).replace('#include <color_fragment>', `#include <color_fragment>
          vec3 kcF = normalize(cross(dFdx(vKc), dFdy(vKc))); if (dot(kcF, vKc - cameraPosition) > 0.0) kcF = -kcF; ${useAt('diffuseColor.rgb', 'vKc', 'kcF')}`).replace('#include <roughnessmap_fragment>', ROUGHLY).replace('#include <aomap_fragment>', `${EVEN}\n${SHINE}`).replace('#include <opaque_fragment>', `${realColour('outgoingLight')}\n#include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => `${was ? was() : ''}|kitchen`; return m;
    },
    /** The same for a material of a detailed room (roomset.js); null: not of the kitchen. */
    room: (id) => { const part = partNo(id); return part ? { ...u, uKcPart: { value: part } } : null; },
    asApproved(yes) { const any = looks.some(Boolean); u.uKcOn.value = !yes && any ? 1 : 0; return any; },
    filmed(exposure) { if (exposure === film) return; film = exposure; mix(); if (looks.some(Boolean)) requestRender(300); },
    /** what: { wall, base, top, splash, grip } as shown (an id or null). */
    show(what) {
      const k = JSON.stringify(what ?? {}); if (k === key) return false; key = k; now = what ?? {};
      KEYS.forEach((part, i) => { const id = now[part], l = !id ? null : part === 'splash' && id === MATCH ? lookOf('top', now.top) ?? worktop : lookOf(part, id); looks[i] = l; u.uKcKind.value[i] = l ? KIND[l.kind] : 0; u.uKcRough.value[i] = l ? ROUGH[l.kind] ?? 0 : 0; });
      mix(); u.uKcOn.value = looks.some(Boolean) ? 1 : 0; requestRender(300); for (const g of this.listeners) g(now); return true;
    },
  };
}

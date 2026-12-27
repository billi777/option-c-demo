// Wall colours (ADR 0123) on the screen. The house has one plan of its wall sides (wallpaint-math.js) in the graphics card's memory; a wall's own shader looks up which colour belongs to the point it is drawing.
// So nothing about the walls' shapes or their stored light changes: the same light falls on another colour, by day and in the evening, in the ordinary house, in Realistic and in the detailed rooms. What is not
// wall (doors, skirting, sockets, frames) has other materials and never looks; the other side of the wall faces the other way and finds its own number. Slats are drawn as grooves with real depth INTO the wall, with
// the sizes of the house's own slatted walls (22 x 28 mm, one every 50 mm): so a socket, a picture or the skirting stays where it is, in front of them.
import * as THREE from 'three';
import { realColour } from './cleanface.js';
import { asSeen, COLOURS, CELL, REACH, WAYS, codeOf, planOf, shownOn, sideAt, sidesOf, stamp } from './wallpaint-math.js';

export const MOST_LEVELS = 4;
const f3 = (x) => x.toFixed(4);
export const PARS = /* glsl */`
uniform highp sampler2DArray uWpMap; uniform vec4 uWpAt; uniform float uWpMine; uniform vec3 uWpBase; uniform int uWpLay[${MOST_LEVELS * WAYS}]; uniform float uWpFfl[${MOST_LEVELS}]; uniform vec3 uWpCol[${COLOURS.length}];
int wpCode(vec3 p, vec3 n) {                                          // p: the point, n: the way the wall faces, towards the eye
  if (uWpAt.w < 0.5 || uWpMine < 0.5 || abs(n.y) > 0.3) return 0; int lv = 0; for (int i = 1; i < ${MOST_LEVELS}; i++) if (p.y >= uWpFfl[i] - 0.02) lv = i;
  int way = int(floor(atan(n.z, n.x) / ${f3(Math.PI / 4)} + 8.5)) % ${WAYS}, l = uWpLay[lv * ${WAYS} + way]; if (l < 0) return 0;
  ivec2 c = ivec2(floor((p.xz + normalize(n.xz) * ${f3(REACH)} - uWpAt.xy) * uWpAt.z)), s = textureSize(uWpMap, 0).xy; if (c.x < 0 || c.y < 0 || c.x >= s.x || c.y >= s.y) return 0;
  return int(texelFetch(uWpMap, ivec3(c, l), 0).r * 255.0 + 0.5);
}
float wpHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float wpNoise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(wpHash(i), wpHash(i + vec2(1.0, 0.0)), f.x), mix(wpHash(i + vec2(0.0, 1.0)), wpHash(i + 1.0), f.x), f.y); }
vec3 wpOak(float no, float s, float y, float near) { float h = wpHash(vec2(no, 7.0)), g = wpNoise(vec2(s * 420.0 + h * 90.0, y * 3.1 + h * 40.0)), k = wpNoise(vec2(s * 110.0 + h * 31.0, y * 0.9 + h * 17.0)); return vec3(0.468, 0.263, 0.112) * (0.84 + 0.30 * h) * (1.0 + near * ((g - 0.5) * 0.34 + (k - 0.5) * 0.30)); }
// upright boards with dark gaps between them; v: from the eye to the point; wide: how much wall one dot of the picture covers
vec3 wpSlats(vec3 p, vec3 n, vec3 v, float wide) {
  float a = floor(atan(n.z, n.x) * 19.0986 + 0.5) / 19.0986; n = vec3(cos(a), 0.0, sin(a)); vec2 t = vec2(-n.z, n.x);      // in steps of three degrees: metres from the origin, the least noise in the direction would fray the edges
  float s = dot(p.xz, t), go = dot(v.xz, t) / max(0.06, -dot(v, n)), near = 1.0 - smoothstep(0.0015, 0.008, wide); vec3 sum = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    float q = s + (float(k) - 1.5) * 0.25 * wide, no = floor(q / 0.05), f = q - no * 0.05; if (f < 0.022) { sum += wpOak(no, f, p.y, near) * (1.0 - 0.25 * near * (1.0 - smoothstep(0.0, 0.0016, min(f, 0.022 - f)))); continue; }
    float g = f - 0.022, z = (go > 0.0 ? 0.028 - g : g) / max(1e-4, abs(go)); sum += z < 0.028 ? wpOak(go > 0.0 ? no + 1.0 : no, z, p.y, near) * mix(0.62, 0.14, z / 0.028) : vec3(0.010, 0.009, 0.008);
  }
  vec3 oak = vec3(0.468, 0.263, 0.112), far = oak * (0.44 + 0.56 * 0.36 * min(1.0, abs(go))) + 0.005; return mix(sum * 0.25, far, smoothstep(0.03, 0.09, wide));
}`;
/** The lines that give a wall its colour. c: the variable to change (vec3), p, n, v: GLSL for the point, the way it faces towards the eye, and from the eye to it. */
export const useAt = (c, p, n, v) => `{ vec3 wpN = ${n}; vec2 wpT = vec2(-wpN.z, wpN.x); float wpW = length(vec2(dFdx(dot(${p}.xz, wpT)), dFdy(dot(${p}.xz, wpT)))); int wpC = wpCode(${p}, wpN);
  if (wpC == 255) ${c} = wpSlats(${p}, wpN, ${v}, wpW); else if (wpC > 0) ${c} *= uWpCol[min(wpC, ${COLOURS.length}) - 1] / max(uWpBase, vec3(0.02)); }`;

/** visual: the manifest's; rooms: its minimap; levels: its floors. null when the house has no walls to paint. */
export function createWallPaint({ manifest, requestRender = () => {} }) {
  const levels = [...(manifest.levels ?? [])].sort((a, b) => a.ffl_m - b.ffl_m).slice(0, MOST_LEVELS), ids = levels.map((l) => l.id), sides = ids.flatMap((l) => sidesOf(manifest.minimap?.levels?.[l]?.rooms, l)); if (!sides.length) return null;
  const visual = manifest.visual ?? {}, wall = new Set([visual.surfaces?.interior_wall, ...(visual.options ?? []).filter((o) => o.target?.surface === 'interior_wall').flatMap((o) => o.choices)].filter((id) => visual.finishes?.[id]?.family === 'paint'));
  const picture = (data, w, h, d) => { const t = new THREE.DataArrayTexture(data, w, h, d); Object.assign(t, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, unpackAlignment: 1, needsUpdate: true }); return t; };
  const u = { uWpMap: { value: picture(new Uint8Array(1), 1, 1, 1) }, uWpAt: { value: new THREE.Vector4(0, 0, 1 / CELL, 0) }, uWpLay: { value: new Array(MOST_LEVELS * WAYS).fill(-1) }, uWpFfl: { value: Array.from({ length: MOST_LEVELS }, (_, i) => levels[i]?.ffl_m ?? 1e6) }, uWpCol: { value: COLOURS.map((c) => new THREE.Vector3(...asSeen(c.hex))) } };
  let plan = null, now = {}, key = '{}', film = null; const last = new Map();
  const own = (hex) => { const k = new THREE.Color(hex); return { uWpMine: { value: 1 }, uWpBase: { value: new THREE.Vector3(k.r, k.g, k.b) } }; };
  return {
    sides, wall, uniforms: u, listeners: new Set(), get now() { return now; }, get memory() { return plan?.data.length ?? 0; },
    /** Which wall is this? p: a point on it, n: the way it faces there (towards the eye). */
    at: (p, n) => sideAt(sides, [...levels].reverse().find((l) => p.y >= l.ffl_m - 0.02)?.id ?? ids[0], p.x, p.z, n.x, n.z),
    /** A finish of the ordinary house that may be on a wall. Its shader is asked for once; it does nothing until a wall is painted. */
    attach(m) {
      const id = m.userData.finish; if (!wall.has(id)) return m; const prev = m.onBeforeCompile, was = m.customProgramCacheKey?.bind(m), mine = own(visual.finishes[id].color);
      m.onBeforeCompile = (s, r) => {
        prev?.call(m, s, r); Object.assign(s.uniforms, u, mine);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp;${PARS}`).replace('#include <color_fragment>', `#include <color_fragment>
          { vec3 wpV = normalize(vWp - cameraPosition), wpF = normalize(cross(dFdx(vWp), dFdy(vWp))); if (dot(wpF, wpV) > 0.0) wpF = -wpF; ${useAt('diffuseColor.rgb', 'vWp', 'wpF', 'wpV')} }`).replace('#include <opaque_fragment>', `${realColour('outgoingLight')}\n#include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => `${was ? was() : ''}|wall`; return m;
    },
    /** The same for a material of a detailed room (roomset.js): every painted surface gets the lines, only walls use them. */
    room: (isWall) => ({ ...u, uWpMine: { value: isWall ? 1 : 0 }, uWpBase: { value: new THREE.Vector3(0.5, 0.5, 0.5) } }),
    /** While the light of a room is captured, or measured for the exposure, the walls are the approved ones. Returns whether any wall is painted at all. */
    asApproved(yes) { const any = !!plan && Object.keys(now).length > 0; u.uWpAt.value.w = !yes && any ? 1 : 0; return any; },
    /** The exposure of the picture as it is made now, null in Realistic and in detailed rooms: the colours are mixed for it. */
    filmed(exposure) { if (exposure === film) return; film = exposure; COLOURS.forEach((c, i) => u.uWpCol.value[i].set(...asSeen(c.hex, film))); if (Object.keys(now).length) requestRender(300); },
    /** Show these choices (wallpaint-math.js); nothing: the approved walls, to the dot. */
    show(walls) {
      const k = JSON.stringify(walls ?? {}); if (k === key) return false; key = k; now = walls ?? {}; const any = Object.keys(now).length > 0;
      if (any && !plan) { plan = planOf(sides, ids); u.uWpMap.value.dispose(); u.uWpMap.value = picture(plan.data, plan.w, plan.h, plan.layers); u.uWpAt.value.set(...plan.at, 1 / CELL, 0); plan.layerOf.forEach((l, i) => { u.uWpLay.value[i] = l; }); }
      if (plan) { const touched = new Set(); for (const s of sides) { const c = codeOf(shownOn(now, s)); if ((last.get(s.key) ?? 0) !== c) { last.set(s.key, c); for (const l of stamp(plan, s, c)) touched.add(l); } } if (touched.size) { const t = u.uWpMap.value; if (t.version > 1 && t.addLayerUpdate) for (const l of touched) t.addLayerUpdate(l); t.needsUpdate = true; } u.uWpAt.value.w = any ? 1 : 0; }
      requestRender(300); for (const f of this.listeners) f(now); return true;
    },
  };
}

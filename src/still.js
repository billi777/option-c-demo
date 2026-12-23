// Stand still and it turns into a photograph (ADR 0101). About a second after the camera stops, the same view is worked out again with real rays: light from every
// fitting with its true soft shadow, light from the walls round about (read from the baked light where a ray lands) and true reflections. The colours, grain and folds
// are the live picture's own, and so are the exposure and the film curve, so the one turns into the other. The first move brings the live picture back at once.
import * as THREE from 'three';
import { fittings } from './fittings.js';

export const LIMIT = { samples: 320, seconds: 22, rest: 800, views: 24, fadeFrom: 10, fadeTo: 46 };
/** Where in the pixel the picture is taken, view after view: evenly spread, the first one in the middle. */
export const jitterAt = (i) => (i === 0 ? [0, 0] : [((i * 0.7548777) % 1) - 0.5, ((i * 0.5698403) % 1) - 0.5]);
/** How much of the still picture shows after so many rays a point. */
export const shownAfter = (n) => { const t = Math.min(1, Math.max(0, (n - LIMIT.fadeFrom) / (LIMIT.fadeTo - LIMIT.fadeFrom))); return t * t * (3 - 2 * t); };
/** Only cards that are quick enough: a card of its own, or one of the large built-in ones. */
export const strongCard = (name) => /\b(rtx|gtx 1[0-9]{3}|gtx 9[78]0|quadro (rtx|p[2-6])|rx ?[5-9][0-9]{3}|radeon pro (w|5[5-9]|vega)|arc(\(tm\))? (a[5-9]|b[5-9])|apple m[1-9])/i.test(name ?? '');

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const TRACE = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp usampler2D;
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oE; layout(location = 2) out vec4 oS;
uniform sampler2D tA, tN, tP, tL, tBare, tC0, tE0, tS0, tNodes, tTris, tMats, tMap; uniform usampler2D tUv; uniform sampler3D tR, tG, tB;
uniform vec3 uEye, uMin, uDim, uSun, uSunE, uUp, uLow, uGround; uniform float uCell, uMost; uniform int uGlass, uEls, uFirst, uSample, uNew;
const float PI = 3.14159265; uint rs;
float rnd() { rs = rs * 747796405u + 2891336453u; uint w = ((rs >> ((rs >> 28u) + 4u)) ^ rs) * 277803737u; return float(((w >> 22u) ^ w) >> 8u) / 16777216.0; }
vec4 at(sampler2D t, int i) { return texelFetch(t, ivec2(i & 4095, i >> 12), 0); }
float hT; int hI;
// The one search every ray goes through. A ray that only asks whether something stands between stops at the first thing it meets
void trace(vec3 o, vec3 d, float far, bool quick, bool glow) {
  hT = far; hI = -1; vec3 inv = 1.0 / d; int stack[32]; int sp = 0, i = 0; bool go = true;
  for (int guard = 0; guard < 1600 && go; guard++) {
    vec4 a = at(tNodes, i * 2), b = at(tNodes, i * 2 + 1); int n = int(b.w), first = int(a.w), next = -1;
    if (n > 0) {
      for (int k = 0; k < n; k++) {
        vec4 v0 = at(tTris, (first + k) * 3), e1 = at(tTris, (first + k) * 3 + 1), e2 = at(tTris, (first + k) * 3 + 2); vec3 q = cross(d, e2.xyz), s = o - v0.xyz, r = cross(s, e1.xyz); float det = dot(e1.xyz, q), f = abs(det) < 1e-12 ? 0.0 : 1.0 / det, u = f * dot(s, q), v = f * dot(d, r), t = f * dot(e2.xyz, r);
        if (f != 0.0 && u >= 0.0 && v >= 0.0 && u + v <= 1.0 && t > 1e-4 && t < hT && (glow || e2.w < 0.5)) { hT = t; hI = first + k; }
      }
      if (quick && hI >= 0) go = false;
    } else {
      vec3 l0 = (at(tNodes, first * 2).xyz - o) * inv, l1 = (at(tNodes, first * 2 + 1).xyz - o) * inv, r0 = (at(tNodes, first * 2 + 2).xyz - o) * inv, r1 = (at(tNodes, first * 2 + 3).xyz - o) * inv;
      vec3 lm = min(l0, l1), lx = max(l0, l1), rm = min(r0, r1), rx = max(r0, r1); float ln = max(max(lm.x, lm.y), max(lm.z, 0.0)), lf = min(min(lx.x, lx.y), min(lx.z, hT)), rn = max(max(rm.x, rm.y), max(rm.z, 0.0)), rf = min(min(rx.x, rx.y), min(rx.z, hT)); bool hl = ln <= lf, hr = rn <= rf;
      if (hl && hr) { bool left = ln < rn; next = left ? first : first + 1; if (sp < 32) { stack[sp] = left ? first + 1 : first; sp++; } } else if (hl) next = first; else if (hr) next = first + 1;
    }
    if (next < 0 && go) { if (sp == 0) go = false; else { sp--; next = stack[sp]; } } i = next;
  }
}
mat3 basis(vec3 n) { float s = n.z < 0.0 ? -1.0 : 1.0, k = -1.0 / (s + n.z), b = n.x * n.y * k; return mat3(vec3(1.0 + s * n.x * n.x * k, s * b, -s * n.x), vec3(b, s + n.y * n.y * k, -n.y), n); }
vec3 around(vec3 n, float x, float y) { float r = sqrt(x), a = 6.2831853 * y; return normalize(basis(n) * vec3(r * cos(a), r * sin(a), sqrt(max(0.0, 1.0 - x)))); }
vec3 sky(vec3 d) { return d.y < 0.0 ? uGround : mix(uUp, uLow, exp(-d.y * 4.0)); }
vec3 volume(vec3 p, vec3 n) { vec3 t = ((p + n * 0.14 - uMin) / uCell + 0.5) / uDim; vec4 k = vec4(0.2820948, 0.3257350 * n.yzx), r = textureLod(tR, t, 0.0), g = textureLod(tG, t, 0.0), b = textureLod(tB, t, 0.0); return max(vec3(dot(r, k), dot(g, k), dot(b, k)), vec3(r.x, g.x, b.x) * 0.035); }
vec3 unpack(float f) { float y = floor(f / 4096.0), x = f - y * 4096.0; vec2 e = vec2(x, y) / 4095.0 * 2.0 - 1.0; vec3 v = vec3(e, 1.0 - abs(e.x) - abs(e.y)); if (v.z < 0.0) v.xy = (1.0 - abs(v.yx)) * vec2(v.x < 0.0 ? -1.0 : 1.0, v.y < 0.0 ? -1.0 : 1.0); return normalize(v); }
vec2 brdf(float r, float c) { vec4 q = r * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(q.x * q.x, exp2(-9.28 * c)) * q.x + q.y; return vec2(-1.04, 1.04) * a + q.zw; }
vec3 whole(vec3 c) { return vec3(c.r >= 0.0 && c.r < 1e5 ? c.r : 0.0, c.g >= 0.0 && c.g < 1e5 ? c.g : 0.0, c.b >= 0.0 && c.b < 1e5 ? c.b : 0.0); }
vec3 calm(vec3 c) { float m = max(c.r, max(c.g, c.b)); return !(m >= 0.0) || m > 1e6 ? vec3(0.0) : m > uMost ? c * (uMost / m) : c; }
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy); vec4 A = texelFetch(tA, px, 0), N = texelFetch(tN, px, 0), P = texelFetch(tP, px, 0); vec3 C = texelFetch(tL, px, 0).rgb, sum[2]; sum[0] = vec3(0.0); sum[1] = vec3(0.0); float own = A.a < 1.5 ? 0.0 : 1.0;
  // sky, garden, glass and lit lamps stay the live picture's
  uint h = uint(px.x) * 1973u + uint(px.y) * 9277u + 1u; h ^= h >> 15u; h *= 2654435761u; h ^= h >> 13u; float ox = float(h & 0xffffu) / 65536.0, oy = float(h >> 16u) / 65536.0, si = float(uSample); rs = h ^ (uint(uSample + 1) * 26699u); rnd(); rnd();
  vec3 base = A.rgb, v = normalize(uEye - P.xyz), gn = own > 0.5 ? unpack(P.w) : vec3(0.0, 1.0, 0.0), n = own > 0.5 ? normalize(N.xyz) : gn; if (dot(gn, v) < 0.0) gn = -gn; vec3 n1 = dot(n, v) < 0.0 ? normalize(n - 2.0 * dot(n, v) * v) : n, g1 = gn; float rough = clamp(A.a - 2.0, 0.03, 1.0), metal = max(N.w, 0.0), side = 1.0;
  if (N.w < -0.1) { if (rnd() < 0.5) { n = -n; gn = -gn; side = 0.9; } else side = 2.0; }                          // a curtain: half the rays ask what shines through it from behind
  vec3 F0 = mix(vec3(0.04), base, metal); vec2 f = brdf(rough, clamp(dot(n1, v), 0.0, 1.0)); vec3 F = F0 * f.x + f.y; bool shiny = rough < 0.62 || metal > 0.5;
  // One loop, one ray a turn: first the light on the point itself, then what the walls round about send it, then what it mirrors
  int path = 0, deep = 0; bool ask = true, only = false, last = false; vec3 p = P.xyz + gn * 0.0018, thr = vec3(side), d = n, pend = vec3(0.0); float far = 0.0;
  for (int turn = 0; turn < 9 && own > 0.5; turn++) {
    bool quick = false, ended = false;
    if (ask) {                                             // light straight from a fitting or the sun: one is chosen by how much it matters here, a point on a long line by how near it is
      float all = 0.0, keep = 0.0; vec3 to = vec3(0.0); if (uSunE.x + uSunE.y > 1e-5) { vec3 l = normalize(uSun + (around(uSun, rnd(), rnd()) - uSun) * 0.006); float c = dot(n, l); if (c > 0.0 && dot(gn, l) > 0.0) { pend = uSunE * c; keep = all = dot(pend, vec3(0.3, 0.5, 0.2)); to = l * 200.0; } }
      int many = only ? uFirst : uEls;                       // the light map leaves out what falls straight from the kitchen's strips (they stand first in the list)
      for (int e = 0; e < many; e++) {
        vec4 a = at(tMats, 4096 + e * 5), b = at(tMats, 4096 + e * 5 + 1), nr = at(tMats, 4096 + e * 5 + 2), m = at(tMats, 4096 + e * 5 + 3), c = at(tMats, 4096 + e * 5 + 4); int kind = int(a.w); vec3 q = a.xyz + nr.xyz * m.y; float w = 1.0, z1 = rnd(), z2 = rnd();
        if (kind == 0) { vec3 ax = b.xyz - a.xyz; float len = max(length(ax), 1e-4); ax /= len; vec3 s = q - p; float t0 = dot(s, ax), hh = max(length(s - ax * t0), 0.004), a0 = atan(t0 / hh), a1 = atan((t0 + len) / hh), x = hh * tan(mix(a0, a1, z1)); q = p + (s - ax * t0) + ax * x; w = (a1 - a0) * (hh * hh + x * x) / (hh * len); }
        else { float z = z1 * 2.0 - 1.0, g = z2 * 6.2831853, k = sqrt(max(0.0, 1.0 - z * z)); q += vec3(k * cos(g), kind == 1 ? 0.0 : z, k * sin(g)) * (kind == 1 ? 0.9 : 0.62) * m.x; }
        vec3 L = q - p; float d2 = dot(L, L) + 1e-5; vec3 l = L / sqrt(d2); float cr = dot(gn, l) > 0.0 ? max(dot(n, l), 0.0) : 0.0, k = -dot(l, nr.xyz), i;
        if (kind == 0) i = (0.74 * max(k, 0.0) + 0.065 * max(0.0, 1.0 + k)) / PI; else if (kind == 1) { float k0 = max(k, 0.0); i = 2.0 / PI * k0 * k0 * k0; } else i = (0.42 + 1.75 * smoothstep(0.30, 0.96, -l.y) + 1.65 * smoothstep(0.26, 0.94, l.y)) / (4.0 * PI);
        vec3 fl = c.rgb * (nr.w * i * cr * w / max(d2, kind == 0 ? 1e-4 : m.x * m.x)); float g = dot(fl, vec3(0.3, 0.5, 0.2)); if (g > 0.0) { all += g; if (rnd() * all <= g) { to = L; pend = fl; keep = g; } }
      }
      ask = false; if (keep > 0.0) { pend *= all / keep / PI; float l = length(to); d = to / l; far = l - 0.012; quick = true; } else if (last) ended = true;
    }
    if (!quick && !ended) { d = around(n, turn < 2 && path == 0 ? fract(ox + si * 0.7548777) : rnd(), turn < 2 && path == 0 ? fract(oy + si * 0.5698403) : rnd()); float dg = dot(d, gn); if (dg < 0.0) d = normalize(d - 2.0 * dg * gn); far = 1e4;
      if (path == 1 && deep == 0) { float a = rough * rough; mat3 T = basis(n1); vec3 V = v * T; V.z = max(V.z, 1e-3); vec3 Vh = normalize(vec3(a * V.xy, V.z)); float l2 = dot(Vh.xy, Vh.xy), r = sqrt(rnd()), ph = 6.2831853 * rnd(), t1 = r * cos(ph), t2 = r * sin(ph), s = 0.5 * (1.0 + Vh.z); vec3 T1 = l2 > 1e-12 ? vec3(-Vh.y, Vh.x, 0.0) / sqrt(max(l2, 1e-12)) : vec3(1.0, 0.0, 0.0), T2 = cross(Vh, T1); t2 = (1.0 - s) * sqrt(max(0.0, 1.0 - t1 * t1)) + s * t2; vec3 Nh = t1 * T1 + t2 * T2 + sqrt(max(0.0, 1.0 - t1 * t1 - t2 * t2)) * Vh; d = reflect(-v, T * normalize(vec3(a * Nh.xy, max(1e-4, Nh.z)))); float rg = dot(d, g1); if (rg < 0.0) d = normalize(d - 2.0 * rg * g1); } }
    if (!ended) {
      trace(p, d, far, quick, path == 1 && deep == 0 && !quick);
      if (quick) { if (hI < 0) sum[path] += thr * pend; ended = last; }
      else if (hI < 0) { sum[path] += thr * sky(d); ended = true; }
      else {                                               // faces on the light map know their light; furniture asks once more before it asks the grid of points
        vec4 v0 = at(tTris, hI * 3), e1 = at(tTris, hI * 3 + 1), e2 = at(tTris, hI * 3 + 2); int mt = int(v0.w), row = int(e1.w);
        if (e2.w > 0.5) { sum[path] += thr * at(tMats, mt * 2 + 1).rgb; ended = true; }
        else {
          vec3 q = cross(e1.xyz, e2.xyz), s = p + d * hT - v0.xyz; bool back = dot(q, d) > 0.0; n = normalize(back ? -q : q); gn = n; p += d * hT + n * 0.0015; thr *= at(tMats, mt * 2).rgb; vec2 uv = vec2(0.0); deep++;
          if (row >= 0) { float d00 = dot(e1.xyz, e1.xyz), d01 = dot(e1.xyz, e2.xyz), d11 = dot(e2.xyz, e2.xyz), d20 = dot(s, e1.xyz), d21 = dot(s, e2.xyz), den = max(d00 * d11 - d01 * d01, 1e-14), u = clamp((d11 * d20 - d01 * d21) / den, 0.0, 1.0), w = clamp((d00 * d21 - d01 * d20) / den, 0.0, 1.0); int r3 = row * 3;
            vec4 c0 = vec4(texelFetch(tUv, ivec2(r3 & 4095, r3 >> 12), 0)), c1 = vec4(texelFetch(tUv, ivec2((r3 + 1) & 4095, (r3 + 1) >> 12), 0)), c2 = vec4(texelFetch(tUv, ivec2((r3 + 2) & 4095, (r3 + 2) >> 12), 0)), c = (c0 * (1.0 - u - w) + c1 * u + c2 * w) / 65535.0; uv = back ? c.zw : c.xy; }
          ask = true; only = false; last = false; if (uv.x > 0.0) { sum[path] += thr * textureLod(tMap, uv, 0.0).rgb; only = true; last = true; } else if (deep > 1) { if (hT > 0.004) sum[path] += thr * volume(p, n); ask = false; ended = true; }
        }
      }
    }
    if (ended) { if (path == 0 && shiny) { path = 1; deep = 0; ask = false; last = false; n = n1; gn = g1; p = P.xyz + g1 * 0.0018; thr = F; } else break; }
  }
  vec3 E = calm(sum[0]), S = shiny ? calm(sum[1]) : own > 0.5 ? calm(F * volume(P.xyz, reflect(-v, n1))) : vec3(0.0); if (own > 0.5) C = base * (1.0 - metal) * E + S; if (own > 0.5 && uGlass == 1) C = max(vec3(0.0), C + texelFetch(tL, px, 0).rgb - texelFetch(tBare, px, 0).rgb);      // what a shower screen mirrors lies over what stands behind it
  float w = uNew == 1 ? 1.0 : 1.0 / float(uSample + 1); oC = vec4(C, own); oE = vec4(E, own); oS = vec4(own > 0.5 ? base * (1.0 - metal) : vec3(0.0), own); oC.rgb = whole(oC.rgb); oE.rgb = whole(oE.rgb); oS.rgb = whole(oS.rgb);
  if (uNew == 0) { oC = mix(texelFetch(tC0, px, 0), oC, w); oE = mix(texelFetch(tE0, px, 0), oE, w); oS = mix(texelFetch(tS0, px, 0), oS, w); }
}`;
// What little grain is left is smoothed over neighbours that lie in the same plane; the more rays, the less it does
const SMOOTH = /* glsl */`
precision highp float; layout(location = 0) out vec4 o; uniform sampler2D tE, tN, tP, tAll, tCol; uniform int uStep, uShine;
vec4 take(ivec2 q) { vec4 e = texelFetch(tE, q, 0); return uShine == 1 ? vec4(max(vec3(0.0), texelFetch(tAll, q, 0).rgb - texelFetch(tCol, q, 0).rgb * e.rgb), e.a) : e; }
// uShine 1: what is left when the plain light is taken away is the shine
uniform float uK, uFar;
bool sure(vec3 n, vec3 p) { float l = dot(n, n), m = dot(p, p); return l > 0.8 && l < 1.2 && m > 0.0 && m < 1e6; }      // sky and garden have no direction of their own here
void main() { ivec2 px = ivec2(gl_FragCoord.xy), sz = textureSize(tE, 0); vec4 e = take(px); if (e.a < 0.02) { o = e; return; } vec3 n = texelFetch(tN, px, 0).xyz, p = texelFetch(tP, px, 0).xyz; if (!sure(n, p)) { o = e; return; } float le = dot(e.rgb, vec3(0.3, 0.5, 0.2)), W = 1.0; vec3 s = e.rgb; float z = length(p - cameraPosition) * uFar * float(uStep);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { if (x == 0 && y == 0) continue; ivec2 q = px + ivec2(x, y) * uStep; if (q.x < 0 || q.y < 0 || q.x >= sz.x || q.y >= sz.y) continue; vec4 f = take(q); if (f.a < 0.02 || !(f.r + f.g + f.b < 1e5)) continue; vec3 fn = texelFetch(tN, q, 0).xyz, fp = texelFetch(tP, q, 0).xyz; if (!sure(fn, fp)) continue; float lf = dot(f.rgb, vec3(0.3, 0.5, 0.2));
    float w = exp(-0.5 * float(x * x + y * y)) * pow(max(0.0, dot(n, fn)), 48.0) * exp(-abs(dot(fp - p, n)) / (0.35 * z + 1e-4)) * exp(-abs(le - lf) / (uK * (0.5 * (le + lf) + 1e-4))); s += f.rgb * w; W += w; }
  o = vec4(s / W, e.a); }`;
const SHOW = /* glsl */`
precision highp float; layout(location = 0) out vec4 o; uniform sampler2D tLive, tC, tE, tS, tEs, tSs; uniform float uShow;
void main() { ivec2 px = ivec2(gl_FragCoord.xy); vec4 live = texelFetch(tLive, px, 0), c = texelFetch(tC, px, 0); vec3 e = texelFetch(tE, px, 0).rgb, k = texelFetch(tS, px, 0).rgb, es = texelFetch(tEs, px, 0).rgb; o = vec4(mix(live.rgb, max(vec3(0.0), c.rgb + k * (es - e) + texelFetch(tSs, px, 0).rgb - max(vec3(0.0), c.rgb - k * e)), uShow), live.a); }`;

// Outside there is no light map to read from: there the live picture itself is taken many times over, each time with the sun at another point of its disc
const GATHER = /* glsl */`
precision highp float; layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oE; layout(location = 2) out vec4 oS; uniform sampler2D tL, tC0; uniform float uW;
void main() { ivec2 px = ivec2(gl_FragCoord.xy); vec4 a = vec4(texelFetch(tL, px, 0).rgb, 0.0); oC = uW > 0.99 ? a : mix(texelFetch(tC0, px, 0), a, uW); oE = vec4(0.0); oS = vec4(0.0); }`;
export const OUTSIDE = { rest: 1800, samples: 72, disc: 0.009 };

const raw = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT.replace('varying', 'out'), fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])), depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
const texture = (data, rows, format = THREE.RGBAFormat, type = THREE.FloatType, internal = null) => { const t = new THREE.DataTexture(data, 4096, rows, format, type); if (internal) t.internalFormat = internal; t.needsUpdate = true; return t; };

/** The scene as the camera would draw it, triangle by triangle: { corners, tags [material, place on the light map or -1, glowing], places, mats }. */
export function sceneOf(V, colourOf) {
  const list = [], v = new THREE.Vector3(), m4 = new THREE.Matrix4(); let n = 0, lit = 0;
  const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const add = (o, M, glow) => { const g = o.geometry, p = g?.attributes?.position; if (!p) return; const r = g.drawRange, all = g.index ? g.index.count : p.count, from = r?.start ?? 0, count = Math.floor((Math.min(all, from + (r?.count ?? all)) - from) / 3); if (count < 1) return; const e = { g, M: M.clone(), from, count, at: n, mat: o.material, glow, lit: g.attributes.aRl ? lit : -1 }; n += count; if (g.attributes.aRl) lit += count; list.push(e); };
  const visit = (root, glowing = false) => root?.traverse((o) => {
    if (!o.isMesh || (!glowing && (!o.layers.test(V.camera.layers) || !shown(o)))) return; const m = [o.material].flat()[0]; if (!m || (m.transparent && !glowing) || m.transmission > 0 || /glass/.test(m.name)) return; const glow = glowing || /lamp_shade|led_strip/.test(m.name); o.updateWorldMatrix(true, false);
    if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); add(o, m4.premultiply(o.matrixWorld), glow); } else add(o, o.matrixWorld, glow);
  });
  for (const r of V.roots) visit(r); for (const o of V.glow) visit(o, true);      // the lit lines of every floor: those far away are switched off in the live picture only
  const corners = new Float32Array(n * 9), tags = new Float32Array(n * 3), places = new Uint16Array(Math.max(1, Math.ceil((lit * 3) / 4096)) * 4096 * 4), rows = new Map(), mats = [];
  for (const e of list) {
    if (!rows.has(e.mat)) { rows.set(e.mat, mats.length / 8); mats.push(...colourOf([e.mat].flat()[0]), 0, 0, 0, 0, 0); } const row = rows.get(e.mat); if (e.glow) mats[row * 8 + 7] = 1;
    const p = e.g.attributes.position, ix = e.g.index, uv = e.g.attributes.aRl, flip = e.M.determinant() < 0;
    for (let i = 0; i < e.count; i++) { const t = e.at + i; tags[t * 3] = row; tags[t * 3 + 1] = uv ? e.lit + i : -1; tags[t * 3 + 2] = e.glow ? 1 : 0;
      for (let k = 0; k < 3; k++) { const c = e.from + i * 3 + (flip ? [0, 2, 1][k] : k), a = ix ? ix.getX(c) : c, q = t * 9 + k * 3; v.fromBufferAttribute(p, a).applyMatrix4(e.M); corners[q] = v.x; corners[q + 1] = v.y; corners[q + 2] = v.z; if (uv) { const o = ((e.lit + i) * 3 + k) * 4; places[o] = uv.getX(a) * 65535; places[o + 1] = uv.getY(a) * 65535; places[o + 2] = uv.getZ(a) * 65535; places[o + 3] = uv.getW(a) * 65535; } } }
  }
  return { corners, tags, places, mats, rows, count: n };
}

export function createStill({ renderer, scene, real, light, V, mode, sun, colourOf, sky, glowOf }) {
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'), card = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  const st = { on: false, allowed: strongCard(card), card, phase: 'idle', samples: 0, views: 0, show: 0, since: 0, began: 0, ms: 0, tris: 0, done: false, error: null, battery: false };
  navigator.getBattery?.().then((b) => { const f = () => { st.battery = !b.charging; }; f(); b.addEventListener('chargingchange', f); }).catch(() => {});
  if (!gl.getExtension('EXT_color_buffer_float')) st.allowed = false;
  const S = { nodes: null, tris: null, uv: null, mats: null, key: '', rows: null }, /* mats: first row the materials, second the fittings */ size = new THREE.Vector2(), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; qs.add(quad); qs.matrixWorldAutoUpdate = false;
  const u = real.uniforms, blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); let T = null, worker = null, last = '', tile = 0, tiles = 1, view = 0, shotAt = 0, fence = null, rest = 0, slow = 0, quickly = 0, fresh = false;
  const trace = raw(TRACE, { tA: null, tN: null, tP: null, tL: null, tBare: null, tC0: null, tE0: null, tS0: null, tNodes: null, tTris: null, tMats: null, tMap: u.uRlMap.value, tUv: null, tR: u.uRlR.value, tG: u.uRlG.value, tB: u.uRlB.value, uEye: new THREE.Vector3(), uMin: u.uRlMin.value, uDim: u.uRlDim.value, uSun: new THREE.Vector3(0, 1, 0), uSunE: new THREE.Vector3(), uUp: new THREE.Vector3(), uLow: new THREE.Vector3(), uGround: new THREE.Vector3(), uCell: u.uRlCell.value, uMost: 50, uGlass: 0, uEls: 0, uFirst: 0, uSample: 0, uNew: 1 });
  const smooth = raw(SMOOTH.replace('cameraPosition', 'uEye').replace('uniform float uK', 'uniform vec3 uEye; uniform float uK'), { tE: null, tN: null, tP: null, tAll: null, tCol: null, uShine: 0, uStep: 1, uK: 1, uFar: 0.002, uEye: new THREE.Vector3() }), gather = raw(GATHER, { tL: null, tC0: null, uW: 1 }), show = raw(SHOW, { tLive: null, tC: blank, tE: blank, tS: blank, tEs: blank, tSs: blank, uShow: 0 });
  const rt = (w, h, type, count = 1, depth = false) => new THREE.WebGLRenderTarget(w, h, { type, count, depthBuffer: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  const draw = (m, target, part = null) => { const was = renderer.getRenderTarget(), auto = renderer.autoClear; quad.material = m; renderer.autoClear = false; if (part && target) { target.scissor.set(...part); target.scissorTest = true; } renderer.setRenderTarget(target); renderer.render(qs, qc); if (part && target) target.scissorTest = false; renderer.setRenderTarget(was); renderer.autoClear = auto; };
  const targets = () => {
    renderer.getDrawingBufferSize(size); const w = size.x, h = size.y; if (T && T.w === w && T.h === h) return; free(); const F = THREE.FloatType, H = THREE.HalfFloatType;
    T = { w, h, A: rt(w, h, F, 1, true), N: rt(w, h, H, 1, true), P: rt(w, h, F, 1, true), L: rt(w, h, H, 1, true), N0: rt(w, h, H, 1, true), P0: rt(w, h, F, 1, true), sum: [rt(w, h, F, 3), rt(w, h, F, 3)], f: [rt(w, h, H), rt(w, h, H)], s: [rt(w, h, H), rt(w, h, H)], bare: null }; T.L.samples = 4;
  };
  const free = () => { if (!T) return; for (const k of ['A', 'N', 'P', 'L', 'N0', 'P0', 'bare']) T[k]?.dispose(); for (const x of [...T.sum, ...T.f, ...T.s]) x.dispose(); T = null; };

  /** What is lit and shown changed: the lamps' light and the colours are read again (quick); the triangles only when something stands elsewhere. */
  const lamps = () => {
    const F = fittings(V.fit, V.extra), w = real.weights(), out = []; let n = 0, first = 0;
    for (const own of [1, 0]) for (let e = 0; e < F.count; e++) { const q = e * 16; if ((F.data[q + 14] > 0.5 ? 1 : 0) !== own) continue; const g = F.groups[F.data[q + 7]], c = (w[g] ?? [0, 0, 0]).map((x) => x * (own ? 8 : 1)); if (c[0] + c[1] + c[2] < 1e-5 || !(F.data[q + 11] > 0)) continue; out.push(...F.data.subarray(q, q + 16), ...c, 0); n++; first += own; }
    const m = S.mats.image.data; m.fill(0, 16384); m.set(out.slice(0, 16384), 16384); trace.uniforms.uEls.value = Math.min(n, 819); trace.uniforms.uFirst.value = first; const k = sky(), U = trace.uniforms; U.uUp.value.set(...k.up); U.uLow.value.set(...k.low); U.uGround.value.set(...k.ground); U.uSunE.value.set(...k.sun); U.uSun.value.copy(sun());
    { for (const [mat, row] of S.rows) { const x = [mat].flat()[0], c2 = colourOf(x), g = m[row * 8 + 7] ? glowOf(x) : [0, 0, 0]; m.set(c2, row * 8); m.set(g, row * 8 + 4); } S.mats.needsUpdate = true; }
  };
  const signature = () => { let h = 0, n = 0; const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }; for (const r of V.roots) r?.traverse((o) => { if (!o.isMesh || !shown(o)) return; n++; h = (Math.imul(h ^ o.geometry.id, 16777619) + o.id + Math.round((o.matrixWorld.elements[12] + o.matrixWorld.elements[14] * 7) * 1000)) | 0; }); return `${n}|${h}`; };
  const build = async (key) => {
    st.phase = 'building'; const t0 = performance.now(), s = sceneOf(V, colourOf); st.tris = s.count; st.collectMs = performance.now() - t0;
    worker ??= new Worker(new URL('./bvh.js', import.meta.url), { type: 'module' }); const r = await new Promise((ok, no) => { worker.onmessage = (e) => ok(e.data); worker.onerror = (e) => no(new Error(e.message || 'worker')); worker.postMessage({ corners: s.corners, tags: s.tags }, [s.corners.buffer, s.tags.buffer]); });
    for (const k of ['nodes', 'tris', 'uv', 'mats']) S[k]?.dispose(); S.nodes = texture(r.nodes, r.nodeRows); S.tris = texture(r.tris, r.rows); S.uv = texture(s.places, s.places.length / 16384, THREE.RGBAIntegerFormat, THREE.UnsignedShortType, 'RGBA16UI'); if (s.mats.length > 16384) throw new Error('too many materials'); const m = new Float32Array(32768); m.set(s.mats); S.mats = texture(m, 2); S.rows = s.rows; S.key = key;
    for (const k of ['nodes', 'tris', 'uv', 'mats']) { S[k].onUpdate = () => { if (k !== 'mats' && S[k]) S[k].image.data = null; S[k].onUpdate = null; }; } Object.assign(trace.uniforms, { tNodes: { value: S.nodes }, tTris: { value: S.tris }, tUv: { value: S.uv }, tMats: { value: S.mats } });
    for (const m of [trace, smooth, show]) { quad.material = m; await renderer.compileAsync(qs, qc); const made = renderer.properties.get(m).currentProgram; if (made && !gl.getProgramParameter(made.program, gl.LINK_STATUS)) throw new Error('this graphics card cannot build it'); } st.buildMs = performance.now() - t0; st.phase = 'idle';
  };

  const thinGlass = (o) => [o.material].flat().every((m) => m?.transparent && m.opacity <= 0.1 && /^glass/.test(m.userData.finish ?? ''));      // a shower screen, a glass balustrade: seen through, and lightly mirroring
  // ---- one view: colour, direction and place of what every pixel shows, and the live picture with the camera moved by a part of a pixel
  const views = (camera) => {
    const [jx, jy] = jitterAt(st.views), e = camera.projectionMatrix.elements, keep = [e[8], e[9]], inv = camera.projectionMatrixInverse.clone(), was = renderer.getRenderTarget(), sh = [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate], bg = scene.background; e[8] += (2 * jx) / T.w; e[9] += (2 * jy) / T.h; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false;
    if (view === 0) {
      renderer.setRenderTarget(T.L); renderer.clear(); renderer.render(scene, camera); const thin = []; scene.traverseVisible((o) => { if (o.isMesh && o.layers.isEnabled(0) && thinGlass(o)) thin.push(o); }); trace.uniforms.uGlass.value = thin.length ? 1 : 0;
      if (thin.length) { if (!T.bare) { T.bare = rt(T.w, T.h, THREE.HalfFloatType, 1, true); T.bare.samples = 4; } for (const o of thin) o.visible = false; renderer.setRenderTarget(T.bare); renderer.clear(); renderer.render(scene, camera); for (const o of thin) o.visible = true; } trace.uniforms.tBare.value = T.bare?.texture ?? blank;
    }
    else {                                                                                                       // glass and other see-through things: where they stand, the live picture stays
      const see = []; scene.traverse((o) => { if (o.isMesh && o.layers.isEnabled(0) && [o.material].flat().some((m) => m?.transparent || m?.transmission > 0)) see.push(o); }); const layers = see.map((o) => o.layers.mask); for (const o of see) o.layers.set(7);
      const thin = new Set(see.filter(thinGlass)); const target = [null, T.A, T.N, T.P][view]; scene.background = null; mode.value = view; const cc = renderer.getClearColor(new THREE.Color()).clone(), ca = renderer.getClearAlpha(); renderer.setClearColor(0, 0); renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
      if (view === 1 && see.length) { const cam = camera.layers.mask, over = scene.overrideMaterial, auto = renderer.autoClear; for (const o of thin) o.layers.set(8); camera.layers.set(7); renderer.autoClear = false; scene.overrideMaterial = st.hole ??= new THREE.MeshBasicMaterial({ color: 0, opacity: 0, side: THREE.DoubleSide, blending: THREE.NoBlending }); mode.value = 0; st.hole.transparent = true; renderer.render(scene, camera); scene.overrideMaterial = over; camera.layers.mask = cam; renderer.autoClear = auto; }
      if (st.views === 0 && view > 1) { mode.value = view; renderer.setRenderTarget(view === 2 ? T.N0 : T.P0); renderer.clear(); renderer.render(scene, camera); }      // kept as the smoother's guide
      renderer.setClearColor(cc, ca); mode.value = 0; scene.background = bg; see.forEach((o, i) => { o.layers.mask = layers[i]; });
    }
    e[8] = keep[0]; e[9] = keep[1]; camera.projectionMatrixInverse.copy(inv); renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = sh[0]; renderer.shadowMap.needsUpdate = sh[1];
  };
  /** The still picture as it stands goes into the frame between the light meter and the glow. */
  const pass = { enabled: true, needsSwap: true, clear: false, renderToScreen: false, setSize() {}, dispose() {}, render(r, write, read) { show.uniforms.tLive.value = read.texture; draw(show, write); } }; pass.enabled = false;
  const refresh = () => {
    const cur = T.sum[st.samples % 2 ? 0 : 1], K = Math.max(0.5, 5.5 / Math.sqrt(st.samples)); let src = cur.textures[1]; const U = smooth.uniforms; U.tN.value = T.N0.texture; U.tP.value = T.P0.texture; U.uEye.value.copy(trace.uniforms.uEye.value);
    for (let i = 0; i < 4; i++) { U.tE.value = src; U.uStep.value = 1 << i; U.uK.value = K / (1 << i) + 0.004; draw(smooth, T.f[i % 2]); src = T.f[i % 2].texture; }
    U.tAll.value = cur.textures[0]; U.tCol.value = cur.textures[2]; let shine = cur.textures[1]; for (let i = 0; i < 3; i++) { U.uShine.value = i ? 0 : 1; U.tE.value = shine; U.uStep.value = 1 << i; U.uK.value = K * 0.8 / (1 << i); draw(smooth, T.s[i % 2]); shine = T.s[i % 2].texture; } U.uShine.value = 0;
    const W = show.uniforms; W.tSs.value = shine; W.tC.value = cur.textures[0]; W.tE.value = cur.textures[1]; W.tS.value = cur.textures[2]; W.tEs.value = src; W.uShow.value = st.show = shownAfter(st.samples); pass.enabled = st.show > 0;
  };
  const reset = () => { const was = st.show > 0; Object.assign(st, { on: false, samples: 0, views: 0, show: 0, done: false, began: 0, spent: 0 }); view = 0; tile = 0; pass.enabled = false; show.uniforms.uShow.value = 0; if (fence) { gl.deleteSync(fence); fence = null; } return was; };
  const outdoors = (camera, now) => {
    if (now - rest < OUTSIDE.rest || st.done) return false; if (!st.samples) { targets(); light.still(); st.began = now; st.on = true; }
    if (fence) { const s = gl.clientWaitSync(fence, 0, 0); if (s === gl.TIMEOUT_EXPIRED) return false; gl.deleteSync(fence); fence = null; }
    const i = st.samples, [jx, jy] = jitterAt(i), e = camera.projectionMatrix.elements, keep = [e[8], e[9]], inv = camera.projectionMatrixInverse.clone(), was = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, S0 = light.sun, home = S0.position.clone(), dir = home.clone().sub(S0.target.position), far = dir.length(); dir.normalize();
    const a = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), b = a.clone().cross(dir), rad = Math.sqrt((i * 0.618034 + 0.13) % 1) * OUTSIDE.disc * far, turn = i * 2.39996; if (i) S0.position.addScaledVector(a, Math.cos(turn) * rad).addScaledVector(b, Math.sin(turn) * rad); S0.updateMatrixWorld();
    e[8] += (2 * jx) / T.w; e[9] += (2 * jy) / T.h; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(T.L); renderer.clear(); renderer.render(scene, camera);
    S0.position.copy(home); S0.updateMatrixWorld(); e[8] = keep[0]; e[9] = keep[1]; camera.projectionMatrixInverse.copy(inv); renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = auto;
    const [from, to] = i % 2 ? [T.sum[0], T.sum[1]] : [T.sum[1], T.sum[0]]; gather.uniforms.tL.value = T.L.texture; gather.uniforms.tC0.value = from.textures[0]; gather.uniforms.uW.value = 1 / (i + 1); draw(gather, to); fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); st.samples++;
    if (st.samples >= OUTSIDE.samples) { st.done = true; st.took = now - st.began; renderer.shadowMap.needsUpdate = true; } if (!st.done && (st.samples < LIMIT.fadeFrom || st.samples % 6)) return false;
    const W = show.uniforms; W.tC.value = to.textures[0]; W.tE.value = to.textures[1]; W.tS.value = W.tEs.value = to.textures[2]; W.tSs.value = to.textures[0]; W.uShow.value = st.show = shownAfter(st.samples); pass.enabled = st.show > 0; return true;
  };
  const api = {
    state: st, pass, setAllowed(v) { st.allowed = v; if (!v) { reset(); free(); } }, reset, get scene() { return S; }, get targets() { return T; }, trace, mode,
    /** After every display frame. `drew`: the live picture was drawn just now because something changed. Returns true when the picture should be shown again. */
    tick(camera, drew, place, now = performance.now()) {
      if (!st.allowed || st.battery || st.error || !real.on || !place || document.hidden) { rest = now; return st.show > 0 && reset(); }
      const key = `${camera.matrixWorld.elements.map((x) => x.toFixed(5)).join()}|${camera.projectionMatrix.elements.map((x) => x.toFixed(5)).join()}|${real.state.key}|${renderer.domElement.width}|${place}`;
      if (key !== last || drew) { last = key; rest = now; if (st.samples || st.views || view) return reset(); return false; }
      if (place === 'out') return outdoors(camera, now);
      if (now - rest < LIMIT.rest || st.phase === 'building' || st.done) return false;
      if (!st.samples && !view) { const k = signature(); if (k !== S.key) { build(k).catch((e) => { st.error = e.message; console.warn('Still picture:', e.message); }); return false; } targets(); lamps(); st.began = now; st.on = true; trace.uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld); trace.uniforms.uMost.value = 6 / real.state.exposure; }
      if (fence) { const s = gl.clientWaitSync(fence, 0, 0); if (s === gl.TIMEOUT_EXPIRED) return false; gl.deleteSync(fence); fence = null; const ms = now - shotAt; st.ms = ms; if (tile === 0 && !fresh) { slow = ms > 52 ? slow + 1 : 0; quickly = ms < 25 ? quickly + 1 : 0; if (slow > 1 && tiles < 32) { tiles *= 2; slow = 0; } else if (quickly > 2 && tiles > 1) { tiles /= 2; quickly = 0; } } fresh = false; }      // the card gets short pieces of work, so the rest of the computer stays quick
      if (view < 4) { views(camera); view++; fresh = true; return false; }
      const [a, b] = st.samples % 2 ? [T.sum[0], T.sum[1]] : [T.sum[1], T.sum[0]], U = trace.uniforms; U.tA.value = T.A.texture; U.tN.value = T.N.texture; U.tP.value = T.P.texture; U.tL.value = T.L.texture; U.tC0.value = a.textures[0]; U.tE0.value = a.textures[1]; U.tS0.value = a.textures[2]; U.uSample.value = st.samples; U.uNew.value = st.samples ? 0 : 1;
      const H = Math.ceil(T.h / tiles); draw(trace, b, [0, tile * H, T.w, H]); fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); shotAt = now; if (++tile < tiles) return false; tile = 0; st.samples++;
      const per = Math.max(2, Math.round(LIMIT.samples / LIMIT.views / 2)); if (st.samples % (st.samples < 48 ? 4 : per) === 0 && st.views < LIMIT.views * 2) { st.views++; view = 0; }
      if (st.samples >= LIMIT.samples || now - st.began > LIMIT.seconds * 1000) { st.done = true; st.took = now - st.began; }
      if (st.done || (st.samples >= LIMIT.fadeFrom && (st.samples < LIMIT.fadeTo ? st.samples % 3 === 0 : st.samples % 24 === 0))) { refresh(); return true; } return false;
    },
    dispose() { reset(); free(); worker?.terminate(); },
  };
  return api;
}

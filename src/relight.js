// Light that lets furniture be changed (ADR 0120). A detailed room (roomset.js) shows the light that was worked out with everything in its approved place. When a loose piece is
// moved, turned, taken away or put in, the light is worked out again once, here: around the change it is taken from a second set of pictures of the same room without its loose
// pieces, times the soft shadow of every piece that stands there now. Each piece brings its own shadow, from a few plain boxes. Far from the change not a dot differs. Nothing of
// this is fetched, and nothing costs anything, until something is changed.
import * as THREE from 'three';

const TUNE = Object.fromEntries((new URLSearchParams(location.search).get('roomtune') ?? '').split(',').filter(Boolean).map((x) => { const [k, v] = x.split(':'); return [k, +v]; }));
export const BOX = 3;                              // dots of the box picture for one box
/** The boxes of the pieces as numbers for the shader: middle and group; half sizes and how much light they hold back; turn, whether the piece stood there before (1) or stands there now (0), and 1 for a changed piece plus 2 for the first box of a piece. */
export function boxRows(list) {
  const out = []; for (const p of list) { const t = (p.turn * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); p.boxes.forEach((b, i) => { const x = b[0] * (p.sx ?? 1), z = b[2]; out.push([p.at[0] + x * c + z * s, p.at[1] + b[1], p.at[2] - x * s + z * c, p.group, b[3] * Math.abs(p.sx ?? 1), b[4], b[5], p.holds ?? 1, c, s, p.was ? 1 : 0, (p.changed ? 1 : 0) + (i ? 0 : 2)]); }); } return out;
}

// How much of the half sphere over a spot a box covers, weighted as light falls (Lambert's sum over the edges of the sides that face the spot).
const put = (g) => g.replace(/HOLD/g, (TUNE.hold ?? 0.7).toFixed(3)).replace(/SOFTER/g, (TUNE.softer ?? 0.35).toFixed(3)).replace(/MORE/g, (TUNE.more ?? 0.35).toFixed(3)).replace(/LEAST/g, (TUNE.least ?? 0.6).toFixed(3)).replace(/OFF/g, (TUNE.off ?? 0.05).toFixed(3));      // OFF: a sofa against a wall has rounded corners, its boxes have not: seen from the wall it stands a little off, and its shadow has a soft edge
const GLSL = /* glsl */`
uniform sampler2D uBoxes; uniform int uCount; uniform highp sampler3D uAir, uAirWas; uniform vec3 uLo, uHi, uDims; uniform vec4 uLamp[4]; uniform vec4 uLampBy[4];
vec3 cubeAt(highp sampler3D t, vec3 k, float side) { return texture(t, vec3((k.xy + 0.5) / uDims.xy, (side * uDims.z + clamp(k.z, 0.0, uDims.z - 1.0) + 0.5) / (uDims.z * 6.0))).rgb; }
vec3 place(vec3 p) { return clamp((p - uLo) / (uHi - uLo), 0.0, 1.0) * (uDims - 1.0); }
vec3 airAt(highp sampler3D t, vec3 k, vec3 n) { vec3 w = n * n; return w.x * cubeAt(t, k, n.x > 0.0 ? 0.0 : 1.0) + w.y * cubeAt(t, k, n.y > 0.0 ? 2.0 : 3.0) + w.z * cubeAt(t, k, n.z > 0.0 ? 4.0 : 5.0); }
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
float edge(vec3 a, vec3 b, vec3 n) { vec3 c = cross(a, b); float l = length(c); return l < 1e-6 ? 0.0 : dot(n, c / l) * acos(clamp(dot(a, b), -1.0, 1.0)); }
float side(vec3 c, vec3 u, vec3 v, vec3 n) {      // one side of a box, cut off where it dips under the surface
  vec3 k[4]; k[0] = c - u - v; k[1] = c + u - v; k[2] = c + u + v; k[3] = c - u + v; float s = 0.0; vec3 go = vec3(0.0), back = vec3(0.0); bool cut = false;
  for (int i = 0; i < 4; i++) { vec3 a = k[i], b = k[(i + 1) & 3]; float p = dot(a, n), q = dot(b, n); if (p <= 0.0 && q <= 0.0) continue; vec3 m = mix(a, b, clamp(p / (p - q), 0.0, 1.0)); if (p < 0.0) { a = m; back = m; cut = true; } else if (q < 0.0) { b = m; go = m; cut = true; } s += edge(normalize(a), normalize(b), n); }
  if (cut) s += edge(normalize(go + 1e-9), normalize(back + 1e-9), n); return abs(s) / 6.2831853;
}
float boxCover(vec3 q, vec3 n, vec3 h) {
  vec3 a = abs(q) - h; if (max(a.x, max(a.y, a.z)) < 0.0005) return 1.0; float f = 0.0; vec3 s = sign(q) * h;
  if (a.x > 0.0) f += side(vec3(s.x, 0.0, 0.0) - q, vec3(0.0, h.y, 0.0), vec3(0.0, 0.0, h.z), n);
  if (a.y > 0.0) f += side(vec3(0.0, s.y, 0.0) - q, vec3(h.x, 0.0, 0.0), vec3(0.0, 0.0, h.z), n);
  if (a.z > 0.0) f += side(vec3(0.0, 0.0, s.z) - q, vec3(h.x, 0.0, 0.0), vec3(0.0, h.y, 0.0), n);
  return min(f, 1.0);
}
// what is left of the light at a spot (there: how bright it is without furniture; under a light strip little of that comes from where a sofa stands): x behind the changed pieces where they stood, y behind the changed pieces where they stand now, z behind every piece that stands there now
float touched;      // 1 on the ground a changed piece stood over, fading out beside it: nothing of the old light is kept there (a piece has thin feet and rails that are not among its boxes)
vec3 left(vec3 p, vec3 n, float group, vec3 k, float there, float hold) {
  vec3 plus = vec3(dot(cubeAt(uAir, k, 0.0), LUM), dot(cubeAt(uAir, k, 2.0), LUM), dot(cubeAt(uAir, k, 4.0), LUM)), minus = vec3(dot(cubeAt(uAir, k, 1.0), LUM), dot(cubeAt(uAir, k, 3.0), LUM), dot(cubeAt(uAir, k, 5.0), LUM));
  float mean = dot(plus + minus, vec3(1.0 / 6.0)); vec3 lean = (plus - minus) * 0.75, w = n * n; float e = max(1e-6, dot(w, mix(minus, plus, step(0.0, n)))); e = max(LEAST * e, there); if (there > 0.0 && abs(n.y) < 0.5) p -= n * OFF; vec3 o = vec3(1.0), z = vec3(0.0); float most = 0.0, rest = 0.0; touched = 0.0;
  for (int i = 0; i <= uCount; i++) {
    vec4 a, b, c; if (i < uCount) { a = texelFetch(uBoxes, ivec2(0, i), 0); b = texelFetch(uBoxes, ivec2(1, i), 0); c = texelFetch(uBoxes, ivec2(2, i), 0); }
    if (i == uCount || c.w > 1.5) { float f = 1.0 - min(most + MORE * rest, 0.96); if (z.y > 0.5) { if (z.x > 0.5) o.x *= f; else o.y *= f; } if (z.x < 0.5) o.z *= f; most = rest = 0.0; if (i == uCount) break; z = vec3(c.z, mod(c.w, 2.0), 0.0); }      // the boxes of one piece hide each other: the largest counts whole, the others in part
    if (abs(a.w - group) < 0.5) continue;
    vec3 d = a.xyz - p; if (c.z > 0.5 && mod(c.w, 2.0) > 0.5 && n.y > 0.7 && d.y > 0.0 && d.y - b.y < 0.7) { vec2 q2 = abs(vec2(-d.x * c.x + d.z * c.y, -d.x * c.y - d.z * c.x)) - b.xz; touched = max(touched, 1.0 - smoothstep(0.08, 0.5, length(max(q2, 0.0)))); }
    float r2 = dot(d, d), big = 4.0 * (b.x * b.y + b.y * b.z + b.x * b.z); if (big < r2 * 0.012) continue;
    vec3 q = vec3(-d.x * c.x + d.z * c.y, -d.y, -d.x * c.y - d.z * c.x), m = vec3(n.x * c.x - n.z * c.y, n.y, n.x * c.y + n.z * c.x);
    float f = boxCover(q, m, b.xyz); if (f <= 0.0) continue; vec3 to = d / sqrt(max(r2, 1e-6)); to = normalize(to + n * max(0.0, 0.15 - dot(to, n)));
    f *= b.w * hold * clamp(max(0.12 * mean, mean + dot(lean, to)) / e, 0.0, 2.5); if (f > most) { rest += most; most = f; } else rest += f;
  }
  return o;
}
// a lamp that was moved, where it stands now: bright through the openings of its shade above and below, dim through the cloth. xyz, radius of the shade; colour times strength, half its height
vec3 lampLight(vec3 p, vec3 n) { vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) { if (uLampBy[i].w <= 0.0) continue; vec3 d = uLamp[i].xyz - p; float r2 = max(0.02, dot(d, d)), r = sqrt(r2); d /= r; float open = uLampBy[i].w / length(vec2(uLamp[i].w, uLampBy[i].w)), k = mix(0.22, 1.0, smoothstep(open - 0.06, open + 0.10, abs(d.y))); s += uLampBy[i].rgb * (max(0.0, dot(n, d)) * k / r2 + 0.035); } return s; }
`;      // furniture gives some light back; see tools/relight_check.mjs for the numbers

/**
 * o: { url, doc, renderer, quiet, meshes: [{ geometry }], lit, lean, small, image(file) }. The meshes' geometry has aWho: which kind of surface (0 the building, 1 a loose piece in its
 * place, 2 a changed one, 3 a lamp) and which group of pieces it belongs to.
 */
export async function createRelight({ url, doc, renderer, quiet, meshes, size, leanSize, small, image }) {
  const B = doc.bare, names = B.layers.map((l) => l.name), HF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const get = async (f) => { const r = await fetch(new URL(f, url)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  const [air, own, ...maps] = await Promise.all([get(B.air.file).then(async (r) => new Uint16Array(await new Response((await r.blob()).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())),
    B.own ? image(B.own.file) : null, ...B.layers.map((l) => image(l.file))]);
  for (const t of [own, ...maps]) if (t) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  const [nx, ny, nz] = B.air.dims, dots = nx * ny * nz, grid = () => { const t = new THREE.Data3DTexture(new Uint16Array(dots * 6 * 4), nx, ny, nz * 6); t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; return t; };
  const now = grid(), was = grid(), px = B.size;
  // stored [layer][z][y][x][side][colour], square roots; as a picture [side][z][y][x]
  const blend = (t, w) => { const d = t.image.data, H = THREE.DataUtils.toHalfFloat, k = B.layers.map((l, i) => { const c = w[l.name]; return c && c.some((x) => x > 1e-6) ? { at: i * dots * 18, c: c.map((x) => (x * l.air) / 65535 / 65535) } : null; }).filter(Boolean);
    for (let i = 0; i < dots; i++) for (let s = 0; s < 6; s++) { const o = (s * dots + i) * 4; for (let q = 0; q < 3; q++) { let v = 0; for (const l of k) { const a = air[l.at + i * 18 + s * 3 + q]; v += a * a * l.c[q]; } d[o + q] = H(v); } d[o + 3] = 15360; } t.needsUpdate = true; };
  const bare = new THREE.WebGLRenderTarget(px, px, HF), bareWas = new THREE.WebGLRenderTarget(px, px, HF), work = new THREE.WebGLRenderTarget(size, size, HF), out = new THREE.WebGLRenderTarget(size, size, HF), leanOut = small ? null : new THREE.WebGLRenderTarget(leanSize, leanSize, HF);
  const boxes = new THREE.DataTexture(new Float32Array(BOX * 4), BOX, 1, THREE.RGBAFormat, THREE.FloatType);
  const u = { uFull: { value: null }, uBare: { value: bare.texture }, uBareWas: { value: bareWas.texture }, uOwn: { value: own }, uOwnMax: { value: B.own?.max ?? 1 }, uOwnPlain: { value: 0 }, uAir: { value: now }, uAirWas: { value: was }, uLo: { value: new THREE.Vector3(...B.air.lo) }, uHi: { value: new THREE.Vector3(...B.air.hi) }, uDims: { value: new THREE.Vector3(nx, ny, nz) },
    uBoxes: { value: boxes }, uCount: { value: 0 }, uAll: { value: 0 }, uLeanPass: { value: 0 }, uShift: { value: new THREE.Vector2() }, uFullLean: { value: null }, uLamp: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uLampBy: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) } };
  const mat = new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: 'uniform vec2 uShift; attribute vec2 aLight, aWho; varying vec3 vP, vN; varying vec2 vL; varying vec2 vWho; void main() { vP = position; vN = normal; vL = aLight; vWho = aWho; gl_Position = vec4(aLight * 2.0 - 1.0 + uShift, 0.0, 1.0); }',
    fragmentShader: put(`uniform sampler2D uFull, uBare, uBareWas, uOwn, uFullLean; uniform float uOwnMax, uOwnPlain, uAll, uLeanPass; varying vec3 vP, vN; varying vec2 vL, vWho; ${GLSL}
      void main() {
        vec3 n = normalize(vN), k = place(vP); float kind = floor(vWho.x + 0.5);
        if (uLeanPass > 0.5) { if (kind != 2.0 && uAll < 0.5) { gl_FragColor = texture2D(uFullLean, vL); return; } vec3 T = normalize(dFdx(vP) + 1e-9), Q = normalize(dFdy(vP) + 1e-9); float S = 0.5299, C = 0.8480; float e = max(1e-6, dot(airAt(uAir, k, n), LUM)); vec2 g = clamp((vec2(dot(airAt(uAir, k, normalize(n * C + T * S)), LUM), dot(airAt(uAir, k, normalize(n * C + Q * S)), LUM)) / e - C) / S, -1.6, 1.6); gl_FragColor = vec4(g * e, e, 1.0); return; }
        vec3 full = texture2D(uFull, vL).rgb; if (kind == 3.0) { gl_FragColor = vec4(full, 1.0); return; }
        vec3 lamp = lampLight(vP, n), base, before; if (kind < 0.5) { base = texture2D(uBare, vL).rgb + lamp; before = texture2D(uBareWas, vL).rgb; } else { float a = texture2D(uOwn, vL).r; a *= mix(a, 1.0, uOwnPlain) * uOwnMax; base = (airAt(uAir, k, n) + lamp) * a; before = airAt(uAirWas, k, n) * a; }
        vec3 o = left(vP, n, vWho.y, k, kind < 0.5 ? dot(base, LUM) : 0.0, kind < 0.5 ? HOLD : SOFTER); vec3 made = base * max(o.z, 0.03);
        if (kind == 2.0 || uAll > 0.5) { gl_FragColor = vec4(made, 1.0); return; }
        float now = dot(base, LUM) / max(dot(before, LUM), 1e-6); vec3 kept = full * clamp(base / max(before, vec3(1e-6)), 0.0, 6.0) * o.y / max(o.x, 0.3); gl_FragColor = vec4(mix(kept, made, max(smoothstep(0.10, 0.45, 1.0 - o.x), max(smoothstep(0.75, 0.4, now), touched))), 1.0);
      }`) });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); scene.matrixWorldAutoUpdate = false;
  for (const m of meshes) { const o = new THREE.Mesh(m.geometry, mat); o.frustumCulled = false; scene.add(o); }
  // the narrow gaps between the islands of the picture take the colour of the nearest dot
  const grow = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D t; uniform vec2 d; varying vec2 v; void main() { vec4 c = texture2D(t, v); if (c.a > 0.5) { gl_FragColor = c; return; } vec4 s = vec4(0.0); for (int r = 1; r <= 2; r++) { for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 q = texture2D(t, v + vec2(float(x), float(y)) * d * float(r)); s += q * step(0.5, q.a); } if (s.a > 0.0) break; } gl_FragColor = s.a > 0.0 ? s / s.a : vec4(0.0); }' });
  const flat = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, w: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: grow.vertexShader, fragmentShader: 'uniform sampler2D t; uniform vec3 w; varying vec2 v; void main() { vec3 c = texture2D(t, v).rgb; c *= c; c *= c; gl_FragColor = vec4(c * w, 1.0); }' });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flat), qs = new THREE.Scene(); quad.frustumCulled = false; qs.add(quad);
  const clear = (rt) => { const c = renderer.getClearColor(new THREE.Color()), a = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.setClearColor(c, a); };
  const sum = (rt, w) => { clear(rt); renderer.autoClear = false; quad.material = flat; B.layers.forEach((l, i) => { const c = w[l.name]; if (!c || Math.max(...c) < 1e-6) return; flat.uniforms.t.value = maps[i]; flat.uniforms.w.value.set(...c.map((x) => x * l.max)); renderer.render(qs, cam); }); };
  const spreadTo = (rt, px2) => { renderer.setRenderTarget(rt); renderer.autoClear = true; quad.material = grow; grow.uniforms.t.value = work.texture; grow.uniforms.d.value.set(1 / px2, 1 / px2); renderer.render(qs, cam); };
  const workLean = small ? null : new THREE.WebGLRenderTarget(leanSize, leanSize, HF);
  let sprout = null; const draw = (sc, px2) => { for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { u.uShift.value.set((x * 1.1) / px2, (y * 1.1) / px2); renderer.render(sc, cam); } };      // narrow surfaces fall between the dots: a little to every side first, then in place
  const setBoxes = (list) => { const rows = boxRows(list), n = Math.max(1, rows.length); if (boxes.image.height !== n) { boxes.dispose(); boxes.image = { data: new Float32Array(n * BOX * 4), width: BOX, height: n }; } rows.forEach((r, i) => boxes.image.data.set(r, i * BOX * 4)); boxes.needsUpdate = true; u.uCount.value = rows.length; };
  const api = {
    names, out, leanOut, uniforms: u, runs: 0,
    /** Every layer's strength now (w), and how it was made (the same, with the lamps in their old places: wWas). filled: how much furniture there is still (1 = as approved; it takes a little light from the whole room). */
    light(w, wWas, filled = 1) { const dim = (o) => Object.fromEntries(B.layers.map((l) => [l.name, o[l.name]?.map((x) => x * (1 - (1 - (l.dim ?? 1)) * filled))])); w = dim(w); wWas = dim(wWas); blend(now, w); blend(was, wWas); quiet(() => { sum(bare, w); sum(bareWas, wWas); }); },
    /** full: the picture of the approved room; list: every loose piece where it stands (and, for the changed ones, where it stood). all: only this method, to compare. */
    run({ full, lean, list, lamps = [], all = false }) {
      setBoxes(list); u.uFull.value = full; u.uAll.value = all ? 1 : 0; for (let i = 0; i < 4; i++) { const l = lamps[i]; if (l) { u.uLamp.value[i].set(...l.at, l.radius); u.uLampBy.value[i].set(...l.color, l.half); } else u.uLampBy.value[i].set(0, 0, 0, 0); }
      quiet(() => { clear(work); renderer.autoClear = false; u.uLeanPass.value = 0; draw(scene, size); spreadTo(out, size);
        if (leanOut) { clear(workLean); renderer.autoClear = false; u.uFullLean.value = lean; u.uLeanPass.value = 1; draw(scene, leanSize); renderer.setRenderTarget(leanOut); renderer.autoClear = true; quad.material = grow; grow.uniforms.t.value = workLean.texture; grow.uniforms.d.value.set(1 / leanSize, 1 / leanSize); renderer.render(qs, cam); } });
      api.runs++;
    },
    /** Shade other meshes (a chosen piece, ADR 0122) into a picture of their own, with the light of the last run. Its own map holds plain values, not square roots. */
    shade({ geometry, own: ownMap, ownMax, target, list }) {
      if (list) setBoxes(list); const keep = [u.uOwn.value, u.uOwnMax.value], o = scene.children, mine = (Array.isArray(geometry) ? geometry : [geometry]).map((g) => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m; }); u.uOwn.value = ownMap; u.uOwnMax.value = ownMax; u.uOwnPlain.value = 1; u.uLeanPass.value = 0;
      const s = new THREE.Scene(); s.matrixWorldAutoUpdate = false; s.add(...mine); const w = target.width, half = (small ? 512 : 1024) === w ? (sprout ??= new THREE.WebGLRenderTarget(w, w, HF)) : new THREE.WebGLRenderTarget(w, w, HF);
      // drawn beside, then grown over the seams: a dark dot between two patches would be a black speck on a cushion
      quiet(() => { clear(half); renderer.autoClear = false; draw(s, w); for (const [to, from] of Array.from({ length: 11 }, (_, k) => (k % 2 ? [half, target] : [target, half]))) { renderer.setRenderTarget(to); renderer.autoClear = true; quad.material = grow; grow.uniforms.t.value = from.texture; grow.uniforms.d.value.set(1 / w, 1 / w); renderer.render(qs, cam); } }); if (half !== sprout) half.dispose(); [u.uOwn.value, u.uOwnMax.value] = keep; u.uOwnPlain.value = 0; return o.length;
    },
    dispose() { for (const t of [own, ...maps, now, was, boxes]) t?.dispose(); for (const t of [bare, bareWas, work, out, leanOut, workLean, sprout]) t?.dispose(); mat.dispose(); grow.dispose(); flat.dispose(); },
  };
  return api;
}

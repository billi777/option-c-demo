// Finer surfaces for the Realistic setting (ADR 0084): woven cloth, rolled paint, wool, brushed metal, all drawn in code once and laid on in world space, so a
// chair and a sofa in the same cloth match and nothing needs texture coordinates. Colours stay the finish's own.
import * as THREE from 'three';
import { rng, tilingNoise } from './noise.js';

const pack = (S, h, tone, rough) => {                                     // height -> slope (rg), tone (b), roughness (a)
  const px = new Uint8Array(S * S * 4), at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4, dx = (at(x + 1, y) - at(x - 1, y)) * 0.5, dy = (at(x, y + 1) - at(x, y - 1)) * 0.5, q = (v) => Math.max(0, Math.min(255, Math.round(v))); px[o] = q(127.5 - dx * 255); px[o + 1] = q(127.5 - dy * 255); px[o + 2] = q(tone[y * S + x] * 127.5); px[o + 3] = q(rough[y * S + x] * 127.5); }
  const t = new THREE.DataTexture(px, S, S); Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true }); return t;
};
/** Plain weave: threads over and under, each a little different, with slubs. `n` threads across the tile. */
function weave(S, n, seed, slub = 0.3, heather = 0.05) {
  const r = rng(seed), h = new Float32Array(S * S), tone = new Float32Array(S * S), rough = new Float32Array(S * S).fill(1), warp = Array.from({ length: n }, () => [r(), r()]), weft = Array.from({ length: n }, () => [r(), r()]), nz = tilingNoise(S, 8, 4, seed + 1), fine = tilingNoise(S, 64, 2, seed + 2), blot = tilingNoise(S, 30, 2, seed + 3);      // heather: yarns dyed a little differently, what makes cloth look like cloth from across the room
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S * n, v = y / S * n, a = Math.floor(u) % n, b = Math.floor(v) % n, fu = u % 1 - 0.5, fv = v % 1 - 0.5, over = (a + b) % 2 === 0, wa = 0.40 + 0.10 * slub * (warp[a][0] + nz[i] - 1), wb = 0.40 + 0.10 * slub * (weft[b][0] + nz[(i + S * 31) % (S * S)] - 1);
    const bow = Math.cos(fv * Math.PI) * 0.45 + 0.55, bow2 = Math.cos(fu * Math.PI) * 0.45 + 0.55, ha = Math.sqrt(Math.max(0, 1 - (fu / wa) ** 2)) * (over ? bow : 0.45), hb = Math.sqrt(Math.max(0, 1 - (fv / wb) ** 2)) * (over ? 0.45 : bow2), up = ha > hb;
    h[i] = Math.max(ha, hb) + (fine[i] - 0.5) * 0.25; const th = up ? warp[a][1] : weft[b][1];
    tone[i] = (0.62 + 0.42 * Math.max(ha, hb)) * (1 - heather * 0.2 + heather * 0.4 * th) * (1 - heather * 0.3 + heather * 0.6 * nz[i]) * (1 + heather * 1.5 * (blot[i] - 0.5)); rough[i] = 1.0;
  }
  return pack(S, h, tone, rough);
}
function grainy(S, base, oct, seed, amp, toneAmp) { const a = tilingNoise(S, base, oct, seed), b = tilingNoise(S, 4, 3, seed + 5), h = a.map((v) => v * amp), tone = a.map((v, i) => 1 + (v - 0.5) * toneAmp + (b[i] - 0.5) * toneAmp * 0.6), rough = a.map((v) => 1 + (v - 0.5) * 0.25); return pack(S, h, tone, rough); }

// kind: which picture, its size in metres, how deep, how much its tone shows, and the sheen of cloth at a grazing angle
const KINDS = {
  sofa: { map: 'coarse', size: 0.30, bump: 2.4, tone: 1, sheen: 0.22 }, cloth: { map: 'fine', size: 0.11, bump: 1.0, tone: 0.8, sheen: 0.30 }, linen: { map: 'fine', size: 0.15, bump: 1.2, tone: 1, sheen: 0.12 }, shade: { map: 'fine', size: 0.12, bump: 0.6, tone: 0.9, sheen: 0 },
  wool: { map: 'wool', size: 0.22, bump: 2.2, tone: 1, sheen: 0.25 }, paint: { map: 'paint', size: 0.55, bump: 0.10, tone: 0.10, sheen: 0 }, plain: { map: 'paint', size: 0.4, bump: 0.035, tone: 0.06, sheen: 0 }, render: { map: 'sand', size: 0.34, bump: 3.4, tone: 0.34, sheen: 0 },
};
export function detailKind(id, f) {
  if (!f) return null;
  if (/lamp_shade/.test(id)) return 'shade'; if (/sofa|headboard|upholster|charcoal|cushion_sage|cushion_rust/.test(id)) return 'sofa'; if (/linen|curtain/.test(id)) return 'linen'; if (/rug|wool|carpet/.test(id)) return 'wool';
  if (f.family === 'render') return 'render';
  if (f.family === 'fabric') return 'cloth'; if (f.family === 'paint') return /trim|door/.test(id) ? 'plain' : 'paint'; if (f.family === 'door' || f.family === 'cabinet') return 'plain';
  return null;
}
let maps = null;
export function detailFor(id, f) {
  const kind = detailKind(id, f), k = KINDS[kind]; if (!k) return null;
  maps ??= { coarse: weave(1024, 60, 11, 1, 0.52), fine: weave(512, 72, 12, 0.5), wool: grainy(256, 40, 2, 13, 1.6, 0.7), paint: grainy(512, 60, 3, 14, 1.2, 0.5), sand: grainy(512, 84, 3, 15, 2.0, 0.6) };
  return { kind, tint: new THREE.Color(f.color), flat: f.family === 'paint' || f.family === 'render', uniforms: { uRdMap: { value: maps[k.map] }, uRd: { value: new THREE.Vector4(1 / k.size, k.bump, k.tone, k.sheen) } } };
}
export const DETAIL_PARS = `
uniform sampler2D uRdMap; uniform vec4 uRd;
vec4 rdAt(vec3 p, vec3 n, out vec3 bend) {                            // laid on from three sides, the nearest side wins with a short cross-fade
  vec3 w = pow(abs(n), vec3(8.0)); w /= w.x + w.y + w.z; vec4 s = vec4(0.0); bend = vec3(0.0);
  if (w.x > 0.02) { vec4 t = texture2D(uRdMap, p.zy * uRd.x); s += t * w.x; bend += vec3(0.0, t.g - 0.5, t.r - 0.5) * w.x; }
  if (w.y > 0.02) { vec4 t = texture2D(uRdMap, p.xz * uRd.x); s += t * w.y; bend += vec3(t.r - 0.5, 0.0, t.g - 0.5) * w.y; }
  if (w.z > 0.02) { vec4 t = texture2D(uRdMap, p.xy * uRd.x); s += t * w.z; bend += vec3(t.r - 0.5, t.g - 0.5, 0.0) * w.z; }
  return s;
}`;

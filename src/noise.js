// Seeded random numbers and one small tiling noise texture shared by the sky, the lawn and the water-stained ground (nothing is downloaded).
import * as THREE from 'three';

export const rng = (seed) => () => {                       // mulberry32: deterministic
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Tiling fractal noise, S x S, values 0..1 (gradient noise, so no blocky lattice shows). `base` = features across the tile. */
export function tilingNoise(S, base, octaves, seed) {
  const out = new Float32Array(S * S), r = rng(seed);
  let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++) {
    const n = base << o, gx = new Float32Array(n * n), gy = new Float32Array(n * n), k = n / S;
    for (let i = 0; i < n * n; i++) { const a = r() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    for (let y = 0; y < S; y++) {
      const v = y * k, y0 = Math.floor(v), fy = v - y0, sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10), ya = (y0 % n) * n, yb = ((y0 + 1) % n) * n;
      for (let x = 0; x < S; x++) {
        const u = x * k, x0 = Math.floor(u), fx = u - x0, sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), xa = x0 % n, xb = (x0 + 1) % n;
        const a = gx[ya + xa] * fx + gy[ya + xa] * fy, b = gx[ya + xb] * (fx - 1) + gy[ya + xb] * fy;
        const c = gx[yb + xa] * fx + gy[yb + xa] * (fy - 1), d = gx[yb + xb] * (fx - 1) + gy[yb + xb] * (fy - 1);
        out[y * S + x] += amp * ((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy);
      }
    }
    sum += amp; amp *= 0.5;
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}

let shared = null;
/** RGBA tiling noise: r = broad shapes, g = finer shapes, b = fine grain, a = billows (cloud tops). One texture for the whole viewer. */
export function noiseTexture() {
  if (shared) return shared;
  const S = 256, a = tilingNoise(S, 4, 5, 11), b = tilingNoise(S, 8, 5, 23), c = tilingNoise(S, 32, 3, 37), d = tilingNoise(S, 6, 5, 53), px = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { px[i * 4] = a[i] * 255; px[i * 4 + 1] = b[i] * 255; px[i * 4 + 2] = c[i] * 255; px[i * 4 + 3] = (1 - Math.abs(d[i] * 2 - 1)) * 255; }
  shared = new THREE.DataTexture(px, S, S);
  Object.assign(shared, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return shared;
}

/** Seconds for everything outside that moves gently (clouds, leaves, grass). Stands still with "Less motion" and whenever nothing has been touched for a while. */
export const sway = { value: 0 };

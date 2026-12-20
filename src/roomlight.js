// How bright a room's own bounced light is, and how much of it may be used (ADR 0060). Pure maths (no DOM, no Three.js): unit-tested in Node.
/** The most bounced room light (average luminance x intensity x exposure) before pale walls wash out to white. Ordinary rooms measure 0.08 to 0.31. */
export const ROOM_LIGHT_MAX = 0.33;

const half = (h) => { const e = (h >> 10) & 31, f = h & 1023; return e === 0 ? f * 2 ** -24 : e === 31 ? 65504 : (1 + f / 1024) * 2 ** (e - 15); };
/** Average luminance of half-float RGBA faces (every 7th pixel is plenty; very bright lamps count as at most 4). */
export function meanLuminance(faces) {
  let sum = 0, n = 0;
  for (const b of faces) for (let i = 0; i < b.length; i += 28) { sum += Math.min(4, 0.2126 * half(b[i]) + 0.7152 * half(b[i + 1]) + 0.0722 * half(b[i + 2])); n++; }
  return n ? sum / n : 0;
}
/** 1 while the bounced light stays below the limit (normal rooms are unchanged), smaller in proportion above it. */
export const roomLightLimit = (lum, intensity, exposure, max = ROOM_LIGHT_MAX) => Math.min(1, max / Math.max(lum * intensity * exposure, 1e-6));

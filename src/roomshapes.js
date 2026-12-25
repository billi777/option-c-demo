// The shape file of a detailed room (ADR 0110), written by engine/dsg/blender/room_set.py. Pure arrays, no three.js.

/** The numbers of one shape file, unpacked: every column was stored as the difference from the one before, low bytes first. */
export function unpack(bytes, head) {
  let at = 0; const out = [];
  for (const m of head.meshes) {
    const n = m.n, col = [];
    for (let k = 0; k < 9; k++) { const a = new Uint16Array(n); let v = 0; for (let i = 0; i < n; i++) { v = (v + bytes[at + i] + (bytes[at + n + i] << 8)) & 0xffff; a[i] = v; } at += 2 * n; col.push(a); }
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), uv = new Float32Array(n * 2), uv1 = new Uint16Array(n * 2), s = m.hi.map((h, i) => (h - m.lo[i]) / 65535), us = [(m.uv[2] - m.uv[0]) / 65535, (m.uv[3] - m.uv[1]) / 65535];
    for (let i = 0; i < n; i++) {
      for (let q = 0; q < 3; q++) pos[i * 3 + q] = m.lo[q] + col[q][i] * s[q];
      let x = (col[3][i] - 127) / 127, z = (col[4][i] - 127) / 127; const y = 1 - Math.abs(x) - Math.abs(z); if (y < 0) { const x0 = x; x = (1 - Math.abs(z)) * (x >= 0 ? 1 : -1); z = (1 - Math.abs(x0)) * (z >= 0 ? 1 : -1); }
      const l = 127 / Math.hypot(x, y, z); nor[i * 4] = Math.round(x * l); nor[i * 4 + 1] = Math.round(y * l); nor[i * 4 + 2] = Math.round(z * l);
      uv[i * 2] = m.uv[0] + col[5][i] * us[0]; uv[i * 2 + 1] = m.uv[1] + col[6][i] * us[1]; uv1[i * 2] = col[7][i]; uv1[i * 2 + 1] = col[8][i];
    }
    const ix = new Uint32Array(m.i); let v = 0; for (let i = 0; i < m.i; i++) { const z = bytes[at + i] | (bytes[at + m.i + i] << 8) | (bytes[at + 2 * m.i + i] << 16); v += (z >>> 1) ^ -(z & 1); ix[i] = v; } at += 3 * m.i;
    out.push({ material: m.material, thin: m.thin, pos, nor, uv, light: uv1, ix });
  }
  if (at !== bytes.length) throw new Error('the shapes do not belong to this list');      // a file of another version would give a page that never ends
  return out;
}

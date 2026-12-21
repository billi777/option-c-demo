// Solar panels preview (ADR 0078): labels and panel geometry. Pure (no DOM, no Three.js): runs in Node.
export const LABEL = 'Rough estimate - get a survey';
const n0 = (v) => Math.round(v).toLocaleString('en-GB');

/** The choice's name in the Design panel and the brochure. */
export function choiceLabel(c, solar) {
  if (!c || c === 'none') return 'None';
  const o = solar?.options?.[c];
  return o ? `${c} panels (about ${n0(o.kwh_year)} kWh a year)` : `${c} panels`;
}

/** The note shown while panels are on (null when off). */
export function noteText(c, solar) {
  const o = c && c !== 'none' ? solar?.options?.[c] : null;
  if (!o) return null;
  return `Solar: ${c} panels, about ${o.kwp.toFixed(2).replace(/\.?0+$/, '')} kWp, roughly ${n0(o.kwh_year)} kWh a year. ${LABEL}.`;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/**
 * Triangles for the panels: each a thin slab (THICK below its corners) whose top is a dark cell area inside a light frame.
 * Returns { pos: number[], col: number[] } (3 per vertex), CCW seen from outside.
 */
export function panelArrays(panels, { thick = 0.035, frame = 0.03, dark = [0.07, 0.1, 0.16], light = [0.72, 0.74, 0.76] } = {}) {
  const pos = [], col = [];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // a quad facing `out` (its corners are turned round if they run the other way)
  const quad = (q, k, out) => {
    const [a, b, c, d] = dot(cross(sub(q[1], q[0]), sub(q[2], q[0])), out) >= 0 ? q : [q[3], q[2], q[1], q[0]];
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) col.push(...k);
  };
  for (const p of panels) {
    const [A, B, C, D] = p.corners;
    let n = unit(cross(sub(B, A), sub(D, A)));
    if (n[1] < 0) n = n.map((v) => -v);                    // the top faces the sky
    const dn = (q) => q.map((v, i) => v - n[i] * thick);
    const w = Math.hypot(...sub(B, A)), h = Math.hypot(...sub(D, A));
    const at = (u, v) => lerp(lerp(A, B, u), lerp(D, C, u), v);
    const fu = frame / w, fv = frame / h;
    const inner = [at(fu, fv), at(1 - fu, fv), at(1 - fu, 1 - fv), at(fu, 1 - fv)];
    const top = [A, B, C, D], mid = lerp(A, C, 0.5);
    quad(inner, dark, n);                                   // the cells
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad([top[i], top[j], inner[j], inner[i]], light, n); // the frame
      const side = [dn(top[i]), dn(top[j]), top[j], top[i]];
      quad(side, light, sub(lerp(top[i], top[j], 0.5), mid));   // the edges
    }
  }
  return { pos, col };
}

// Where the street seen from a detailed room stands (roomview.js, ADR 0110). Pure numbers, tested without a browser.
const RAD = Math.PI / 180, FAR = 46;                                        // metres: how far away the ends of the street are drawn

/** The far kerb as a bent sheet round the eye: [distance] for a direction (degrees to the right of straight across). */
export const reach = (deg, kerb, far = FAR) => Math.min(far, kerb / Math.max(0.05, Math.cos(deg * RAD)));
/** Which of these places lie beyond the far kerb, where the street stands: x, z in metres. */
export const beyond = (v, x, z, margin = 0.5) => (x - v.eye[0]) * v.out[0] + (z - v.eye[2]) * v.out[1] > v.kerb_m - margin;

/** The road, its kerb and its pavement run on past the ends of the plot: two more pieces for each, in the plan's own form. */
export function runOn(surfaces, out, length = 90) {
  const t = [-out[1], out[0]], list = [];
  for (const s of surfaces ?? []) {
    if (!['road', 'kerb', 'pavement'].includes(s.kind)) continue;
    const at = s.polygon.map((p) => ({ p, u: p[0] * t[0] + p[2] * t[1], v: p[0] * out[0] + p[2] * out[1] }));
    for (const way of [-1, 1]) {
      const end = [...at].sort((a, b) => way * (b.u - a.u)).slice(0, 2).sort((a, b) => a.v - b.v), off = way * length, go = (e) => [e.p[0] + t[0] * off, 0, e.p[2] + t[1] * off];
      list.push({ kind: s.kind, top_m: s.top_m - 0.004, polygon: [end[0].p, end[1].p, go(end[1]), go(end[0])] });
    }
  }
  return list;
}

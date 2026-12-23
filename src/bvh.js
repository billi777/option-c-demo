// The search tree of the still picture (ADR 0101): the house's triangles sorted into boxes in boxes, so a ray finds what it hits after a few dozen looks instead of
// two million. Made in a worker (this file is the worker as well), so the picture never stops for it. No other module is needed here.
const B = 16;

/** corners: nine numbers a triangle. Gives { nodes: 8 numbers a box [lo, first, hi, count] (count 0: two boxes from `first` on), order: which triangle stands where }. */
export function buildTree(corners, n = corners.length / 9) {
  const lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), mid = new Float32Array(n * 3), order = new Uint32Array(n), nodes = new Float32Array(Math.max(1, n * 2) * 8); let used = 1;
  for (let i = 0; i < n; i++) { order[i] = i; for (let k = 0; k < 3; k++) { const a = corners[i * 9 + k], b = corners[i * 9 + 3 + k], c = corners[i * 9 + 6 + k], l = Math.min(a, b, c), h = Math.max(a, b, c); lo[i * 3 + k] = l; hi[i * 3 + k] = h; mid[i * 3 + k] = (l + h) / 2; } }
  const cnt = new Uint32Array(B * 3), bl = new Float32Array(B * 9), bh = new Float32Array(B * 9), L = new Float32Array(B), cl = [0, 0, 0], ch = [0, 0, 0], sc = [0, 0, 0], work = [0, 0, n];
  const area = (l0, l1, l2, h0, h1, h2) => { const x = Math.max(0, h0 - l0), y = Math.max(0, h1 - l1), z = Math.max(0, h2 - l2); return x * y + y * z + z * x; };
  while (work.length) {
    const c = work.pop(), f = work.pop(), at = work.pop() * 8, e = f + c; let a0 = Infinity, a1 = Infinity, a2 = Infinity, b0 = -Infinity, b1 = -Infinity, b2 = -Infinity; for (let k = 0; k < 3; k++) { cl[k] = Infinity; ch[k] = -Infinity; }
    for (let i = f; i < e; i++) { const t = order[i] * 3; if (lo[t] < a0) a0 = lo[t]; if (lo[t + 1] < a1) a1 = lo[t + 1]; if (lo[t + 2] < a2) a2 = lo[t + 2]; if (hi[t] > b0) b0 = hi[t]; if (hi[t + 1] > b1) b1 = hi[t + 1]; if (hi[t + 2] > b2) b2 = hi[t + 2]; for (let k = 0; k < 3; k++) { const x = mid[t + k]; if (x < cl[k]) cl[k] = x; if (x > ch[k]) ch[k] = x; } }
    nodes[at] = a0 - 1e-5; nodes[at + 1] = a1 - 1e-5; nodes[at + 2] = a2 - 1e-5; nodes[at + 4] = b0 + 1e-5; nodes[at + 5] = b1 + 1e-5; nodes[at + 6] = b2 + 1e-5;
    let best = Infinity, ax = -1, cut = 0;
    if (c > 2) {
      cnt.fill(0); bl.fill(Infinity); bh.fill(-Infinity); for (let k = 0; k < 3; k++) sc[k] = ch[k] - cl[k] > 1e-6 ? B / (ch[k] - cl[k]) : 0;
      for (let i = f; i < e; i++) { const t = order[i] * 3; for (let k = 0; k < 3; k++) { if (!sc[k]) continue; let b = ((mid[t + k] - cl[k]) * sc[k]) | 0; if (b >= B) b = B - 1; const q = k * B + b, o = q * 3; cnt[q]++; if (lo[t] < bl[o]) bl[o] = lo[t]; if (lo[t + 1] < bl[o + 1]) bl[o + 1] = lo[t + 1]; if (lo[t + 2] < bl[o + 2]) bl[o + 2] = lo[t + 2]; if (hi[t] > bh[o]) bh[o] = hi[t]; if (hi[t + 1] > bh[o + 1]) bh[o + 1] = hi[t + 1]; if (hi[t + 2] > bh[o + 2]) bh[o + 2] = hi[t + 2]; } }
      for (let k = 0; k < 3; k++) if (sc[k]) for (const dir of [1, -1]) {
        let l0 = Infinity, l1 = Infinity, l2 = Infinity, h0 = -Infinity, h1 = -Infinity, h2 = -Infinity, m = 0;
        for (let s = 0; s < B - 1; s++) { const i = dir > 0 ? s : B - 1 - s, q = k * B + i, o = q * 3; m += cnt[q]; if (bl[o] < l0) l0 = bl[o]; if (bl[o + 1] < l1) l1 = bl[o + 1]; if (bl[o + 2] < l2) l2 = bl[o + 2]; if (bh[o] > h0) h0 = bh[o]; if (bh[o + 1] > h1) h1 = bh[o + 1]; if (bh[o + 2] > h2) h2 = bh[o + 2]; const cost = m ? m * area(l0, l1, l2, h0, h1, h2) : 0; if (dir > 0) L[i] = cost; else if (m > 0 && m < c && L[i - 1] + cost < best) { best = L[i - 1] + cost; ax = k; cut = i; } }
      }
    }
    let m = f; if (ax >= 0) { let i = f, j = e - 1; while (i <= j) { let b = ((mid[order[i] * 3 + ax] - cl[ax]) * sc[ax]) | 0; if (b >= B) b = B - 1; if (b < cut) i++; else { const t = order[i]; order[i] = order[j]; order[j--] = t; } } m = i; }
    if (m === f || m === e || (c <= 4 && best >= c * area(a0, a1, a2, b0, b1, b2))) { if (c <= 6) { nodes[at + 3] = f; nodes[at + 7] = c; continue; } if (m === f || m === e) m = f + (c >> 1); }
    nodes[at + 3] = used; nodes[at + 7] = 0; work.push(used, f, m - f, used + 1, m, e - m); used += 2;
  }
  return { nodes: nodes.slice(0, used * 8), order, count: n };
}

/** The triangles in the tree's order as a picture's rows: corner, two edges, and beside them what each belongs to. */
export function layOut(corners, tags, order, width = 4096) {
  const n = order.length, rows = Math.max(1, Math.ceil((n * 3) / width)), out = new Float32Array(rows * width * 4);
  for (let i = 0; i < n; i++) { const t = order[i], a = t * 9, q = i * 12; for (let k = 0; k < 3; k++) { out[q + k] = corners[a + k]; out[q + 4 + k] = corners[a + 3 + k] - corners[a + k]; out[q + 8 + k] = corners[a + 6 + k] - corners[a + k]; out[q + 3 + k * 4] = tags[t * 3 + k]; } }
  return { tris: out, rows };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = ({ data: { corners, tags } }) => {
  const t = buildTree(corners), { tris, rows } = layOut(corners, tags, t.order), w = 4096, nr = Math.ceil(t.nodes.length / 4 / w), nodes = new Float32Array(nr * w * 4); nodes.set(t.nodes); self.postMessage({ tris, rows, nodes, nodeRows: nr, count: t.count }, [tris.buffer, nodes.buffer]);
};

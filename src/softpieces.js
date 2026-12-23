// Which parts of the furniture library the Realistic setting shows as properly made soft pieces (ADR 0100): cushions, padded frames, hanging covers and curtains.
// The pieces are made once in Blender (engine/dsg/blender/soft_models.py) from the list below and shipped beside the baked light; a part without one keeps its
// ordinary shape. Pure, no three.js: the same list is asked for by the tool that makes them and by the viewer that shows them.
const r = Math.round, SOFT = (finishes, id) => finishes?.[id]?.family === 'fabric' && !/lamp_shade|rug_/.test(id);
const boxy = (p) => (p.sections ?? []).length > 2 && !p.outline && !p.open && p.sections.every((s) => (s[5] ?? 2) > 5) && p.sections.filter((s) => s[0] > 0 && s[0] < p.size[2] * 0.85).every((s) => s[1] > p.size[0] * 0.88 && s[2] > p.size[1] * 0.88);

/** The piece a part is made as: { key, job } or null. `nth`: how many of its kind the piece of furniture had before it (neighbours never look the same). */
export function pieceFor(p, finishes, nth = 0, asset = '') {
  const s = p.size, seed = 1 + (nth % 2), mirror = nth % 4 > 1 && !/book/.test(asset), flat = p.shape === 'rounded_box' && !p.rot?.some(Boolean); let job = null;
  if (flat && /^rug_/.test(p.material) && s[2] < 40 && Math.min(s[0], s[1]) > 400) job = { kind: 'rug', size: s, seed };
  else if (flat && /book/.test(asset) && s[2] >= 14 && s[2] <= 60 && s[0] >= 110 && s[0] <= 340 && s[1] >= 90 && s[1] <= 340) job = { kind: 'book', size: s, seed: 1 };
  else if (p.shape === 'cylinder' && !p.rot?.some(Boolean) && (p.axis ?? 'z') === 'z' && p.taper >= 1.2 && p.taper < 2.5 && s[0] === s[1] && s[2] < 260 && /ceramic|glass|metal_brass/.test(p.material)) job = { kind: 'bowl', size: s, taper: p.taper, seed: 1 };
  else if (!SOFT(finishes, p.material)) return null;
  else if (p.shape === 'cushion') { const f = (p.axis ?? 'z') === 'z' ? [s[0], s[1], s[2]] : [s[0], s[2], s[1]]; if (Math.min(...f) < 60 || Math.min(f[0], f[1]) < 120) return null; job = { kind: 'cushion', size: f, edge: p.edge ?? 0, ear: p.ear ?? 0, seed }; }
  else if (p.shape === 'rounded_box' || (p.shape === 'loft' && boxy(p))) { if (Math.min(...s) < 60 || p.rot?.some(Boolean)) return null; job = { kind: 'padded', size: s, radius: p.shape === 'loft' ? 34 : Math.max(16, Math.min(60, p.radius ?? 20)), seed }; }
  else if (p.shape === 'drape') { const h = p.hang ?? [0, 0, 0], throwOver = h[0] > 0 && !h[1] && !h[2] && s[0] < 420; job = { kind: 'drape', size: s, hang: h, thick: throwOver ? 6 : s[1] > 1000 ? 22 : s[1] < 400 ? 9 : 7, throw: throwOver, seed }; }
  else if (p.shape === 'curtain') job = { kind: 'curtain', size: s, folds: p.folds, seed };
  if (!job) return null;
  const key = [job.kind, ...job.size.map((x) => r(x)), job.edge !== undefined ? `e${r(job.edge * 100)}` : '', job.radius ? `r${r(job.radius)}` : '', job.hang ? `h${job.hang.map(r).join('_')}` : '', job.folds ? `f${job.folds}` : '', job.taper ? `t${r(job.taper * 100)}` : '', `s${seed}`].filter(Boolean).join('_');
  return { key, job, mirror };
}
/** Every part of a piece of furniture with the soft piece it is shown as, if any. */
export function dress(parts, finishes, asset = '') { const seen = {}; return parts.map((p) => { const k = `${p.shape}|${p.axis ?? 'z'}`, piece = pieceFor(p, finishes, seen[k] ?? 0, asset); if (piece) seen[k] = (seen[k] ?? 0) + 1; return piece; }); }
/** All the pieces the furniture of a house needs, in a fixed order. */
export function piecesOf(manifest) {
  const F = manifest.visual?.furniture ?? {}, fin = manifest.visual?.finishes ?? {}, out = {}; for (const id of new Set((F.items ?? []).map((i) => i.asset))) for (const d of dress(F.assets?.[id]?.parts ?? [], fin, id)) if (d) out[d.key] = d.job;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// ---- putting the pieces in place (asset frame in millimetres and z up, as in partmesh.js -> glTF metres)
const turn = (p, rot, c) => {                                          // the same turn as softmesh.js gives a part, about its base centre
  if (!rot?.some(Boolean)) return p; const [ax, ay, az] = rot.map((v) => v * Math.PI / 180); let [x, y, z] = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)]; [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)]; [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
  return [x + c[0], y + c[1], z + c[2]];
};
/** One finish of a piece of furniture with its soft parts in place: { position, normal, index, soft } or null when it has none. `pieces`: key -> { position, normal, index } in metres; `plain(parts)`: the ordinary shape of the other parts. */
export function dressed(asset, finish, finishes, pieces, plain) {
  const all = dress(asset.parts, finishes, asset.id), own = asset.parts.map((p, i) => [p, all[i]]).filter(([p]) => p.material === finish), soft = own.filter(([, d]) => d && pieces[d.key]); if (!soft.length) return null;
  const rest = own.filter((x) => !soft.includes(x)).map(([p]) => p), base = rest.length ? plain(rest) : null, nv = soft.reduce((s, [, d]) => s + pieces[d.key].position.length / 3, 0), n = nv + (base ? base.position.length / 3 : 0);
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), index = []; let at = 0, paper = null;
  for (const [p, d] of soft) {
    const g = pieces[d.key], c = p.at, m = d.mirror || (d.job.throw && c[0] < 0) ? -1 : 1, up = p.shape === 'cushion' && (p.axis ?? 'z') !== 'z', half = d.job.size[2] / 2, book = d.job.kind === 'book' ? d.job.size.map((x, i) => (i < 2 ? x / 2 : x)) : null, high = d.job.size[1] / 2, O = [0, 0, 0];
    for (let i = 0; i < g.position.length; i += 3) {
      const [x, y, z] = [g.position[i] * 1000 * m, g.position[i + 1] * 1000, g.position[i + 2] * 1000], [a, b, e] = [g.normal[i] * m, g.normal[i + 1], g.normal[i + 2]];
      const q = turn(up ? [c[0] + x, c[1] - (z - half), c[2] + y + high] : [c[0] + x, c[1] + y, c[2] + z], p.rot, c), w = turn(up ? [a, -e, b] : [a, b, e], p.rot, O), o = at * 3 + i;
      position[o] = q[0] / 1000; position[o + 1] = q[2] / 1000; position[o + 2] = -q[1] / 1000; normal[o] = w[0]; normal[o + 1] = w[2]; normal[o + 2] = -w[1];
      if (book && x * m > 4.6 - book[0] && x * m < book[0] - 3.2 && Math.abs(y) < book[1] - 3.2) { const t = Math.min(3, book[2] * 0.12) * 0.85; if (z > t && z < book[2] - t) (paper ??= new Uint8Array(n))[at + i / 3] = 255; }      // the block of pages between the boards
    }
    for (let i = 0; i < g.index.length; i += 3) index.push(at + g.index[i], at + g.index[i + (m < 0 ? 2 : 1)], at + g.index[i + (m < 0 ? 1 : 2)]); at += g.position.length / 3;
  }
  if (base) { position.set(base.position, nv * 3); normal.set(base.normal, nv * 3); for (const i of base.index) index.push(nv + i); }
  return { position, normal, index: new Uint32Array(index), soft: nv, paper };
}
/** The shipped file: the pieces of a house, small whole numbers in a glTF binary (KHR_mesh_quantization). Read here without a loader: the baker needs them too. */
export function readPieces(buf) {
  const dv = new DataView(buf), n = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = 28 + n, out = {};
  const read = (i, k) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], o = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), T = { 5120: Int8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType], st = (v.byteStride ?? k * T.BYTES_PER_ELEMENT) / T.BYTES_PER_ELEMENT, raw = new T(buf, o, (a.count - 1) * st + k); if (st === k) return raw; const r2 = new T(a.count * k); for (let q = 0; q < a.count; q++) for (let c = 0; c < k; c++) r2[q * k + c] = raw[q * st + c]; return r2; };
  for (const nd of j.nodes) { const p = j.meshes[nd.mesh].primitives[0], P = read(p.attributes.POSITION, 3), N = read(p.attributes.NORMAL, 3), s = nd.scale ?? [1, 1, 1], t = nd.translation ?? [0, 0, 0], q = P instanceof Float32Array ? 1 : 32767, w = N instanceof Float32Array ? 1 : 127; out[nd.name] = { position: Float32Array.from(P, (v, i) => v / q * s[i % 3] + t[i % 3]), normal: Float32Array.from(N, (v) => v / w), index: read(p.indices, 1) }; }
  return out;
}

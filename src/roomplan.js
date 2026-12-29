// Which detailed rooms to fetch and which to let go (ADR 0121). Pure, tested without a browser.
import { pointInPoly, roomOn } from './layout-math.js';

/** Every flight of stairs: { below, above, places, start, end, lo, hi }. below and above: the rooms at its foot and its head. */
export function flightsOf(manifest) {
  const out = [], levels = manifest.minimap?.levels ?? {}, order = manifest.levels ?? [];
  for (let i = 0; i + 1 < order.length; i++) for (const s of levels[order[i].id]?.stairs ?? []) {
    const f = (manifest.stairs ?? []).find((q) => q.id && q.id === s.id), low = levels[order[i].id].rooms, up = levels[order[i + 1].id]?.rooms ?? [], c = [0, 1].map((k) => s.rect.reduce((a, p) => a + p[k], 0) / s.rect.length), off = (p, d, k) => [p[0] + (d?.[0] ?? 0) * k, p[2] + (d?.[2] ?? 0) * k];
    const round = roomOn(up, ...c) ?? s.rect.map((p) => roomOn(up, ...p)).find(Boolean), below = (f && roomOn(low, ...off(f.start, f.start_dir, -0.3))) ?? roomOn(low, ...c), above = (f && roomOn(up, ...off(f.end, f.end_dir, 0.3))) ?? round; if (!below || !above) continue;
    out.push({ below, above, places: [c, ...s.rect, ...s.rect.map((p, i) => [0, 1].map((k) => (p[k] + s.rect[(i + 1) % s.rect.length][k]) / 2))], start: f?.start ?? null, end: f?.end ?? null, lo: order[i].ffl_m, hi: order[i + 1].ffl_m, rect: s.rect });
  }
  return out;
}
/** The room of someone on the stairs, whose eye is at p: over a flight there is no floor of a room. { room: the one at the nearer end, other: the one at the far end } or null. eye: how high above the tread. */
export function roomOnStairs(flights, p, eye = 1.6) {
  let best = null; for (const f of flights) { if (!f.start || !f.end) continue; const x = f.rect.map((q) => q[0]), z = f.rect.map((q) => q[1]), e = 0.12; if (p.x < Math.min(...x) - e || p.x > Math.max(...x) + e || p.z < Math.min(...z) - e || p.z > Math.max(...z) + e) continue;
    const dx = f.end[0] - f.start[0], dz = f.end[2] - f.start[2], t = Math.min(1, Math.max(0, ((p.x - f.start[0]) * dx + (p.z - f.start[2]) * dz) / (dx * dx + dz * dz || 1))), off = Math.abs(p.y - eye - f.lo - t * (f.hi - f.lo)); if (off < 0.9 && (!best || off < best.off)) best = { off, room: t < 0.5 ? f.below : f.above, other: t < 0.5 ? f.above : f.below }; }
  return best && { room: best.room, other: best.other };
}
/** Which rooms the stairs join: [[below, above, places on them]]. */
const stairsOf = (manifest) => flightsOf(manifest).map((f) => [f.below, f.above, f.places]);
/** Every door and opening from the side of each room it joins: { id: [{ to, x, z, nx, nz, half }] }; stairs are { to, stairs: places on them }. */
export function doorsOf(manifest, ids) {
  const out = Object.fromEntries(ids.map((id) => [id, []])), levels = manifest.minimap?.levels ?? {};
  for (const o of manifest.openings ?? []) { if (o.type !== 'door' && o.type !== 'opening') continue; const rooms = levels[o.level]?.rooms ?? [], n = o.normal ?? [0, 0, 1], at = (d) => { for (const k of [0.25, 0.45]) { const r = roomOn(rooms, o.center[0] + n[0] * d * k, o.center[2] + n[2] * d * k); if (r) return r; } return null; }, a = at(1), b = at(-1), d = { x: o.center[0], z: o.center[2], nx: n[0], nz: n[2], half: (o.width_m ?? 0.8) / 2 }; if (a && b && a !== b) { out[a]?.push({ ...d, to: b }); out[b]?.push({ ...d, to: a }); } }
  for (const { a, b, x, z, nx, nz, half } of gapsOf(manifest)) if (!(out[a] ?? out[b] ?? []).some((d) => d.to === (out[a] ? b : a))) { const d = { x, z, nx, nz, half }; out[a]?.push({ ...d, to: b }); out[b]?.push({ ...d, to: a }); }
  for (const [a, b, stairs] of stairsOf(manifest)) { out[a]?.push({ to: b, stairs }); out[b]?.push({ to: a, stairs }); }
  return out;
}
/** The rooms two doors away that can be seen from (x, z) in `here`, through a door of this room and a door or the stairwell of the next. Doors count as open. */
export function seenFrom(doors, here, x, z) {
  const out = []; for (const a of doors[here] ?? []) if (!a.stairs) for (const b of doors[a.to] ?? []) { if (b.to === here || out.includes(b.to) || (doors[here] ?? []).some((q) => q.to === b.to)) continue;
    for (const [px, pz] of b.stairs ?? [-0.9, 0, 0.9].map((k) => [b.x - b.nz * b.half * k, b.z + b.nx * b.half * k])) { const dx = px - x, dz = pz - z, e = (a.x - x) * a.nx + (a.z - z) * a.nz, f = dx * a.nx + dz * a.nz, t = e / f; if (!(t > 0 && t < 1)) continue; const off = (x + dx * t - a.x) * -a.nz + (z + dz * t - a.z) * a.nx; if (Math.abs(off) < a.half) { out.push(b.to); break; } } }
  return out;
}
/**
 * Where two rooms run into each other: no wall stands between them, and the plan draws no opening there either (ADR 0128). [{ level, a, b, x, z, nx, nz, half }], the widest place of each pair.
 * Only on a level whose walls are known. gap: how far apart the edges of two such rooms may lie; least: narrower than this nobody looks through.
 */
export function gapsOf(manifest, { gap = 0.4, least = 0.6, step = 0.1 } = {}) {
  const best = new Map(), levels = manifest.minimap?.levels ?? {};
  for (const [level, L] of Object.entries(levels)) { if (!L.walls?.length) continue; const solid = (x, z) => L.walls.some((w) => pointInPoly([x, z], w));
    for (const r of L.rooms ?? []) for (const t of r.polys ?? []) for (let i = 0; i < t.length; i++) { const p = t[i], q = t[(i + 1) % t.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < least) continue; const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len, m = t.reduce((a, c) => [a[0] + c[0] / t.length, a[1] + c[1] / t.length], [0, 0]), side = (m[0] - p[0]) * -dz + (m[1] - p[1]) * dx > 0 ? -1 : 1, nx = -dz * side, nz = dx * side;
      let run = null; const n = Math.floor(len / step), done = () => { if (run) { const wide = (run.to - run.from + 1) * step, key = [level, ...[r.id, run.b].sort()].join('|'), mid = (run.from + run.to + 1) / 2 * step; if (wide >= least - 1e-6 && wide / 2 > (best.get(key)?.half ?? 0)) best.set(key, { level, a: r.id, b: run.b, x: p[0] + dx * mid + nx * run.off / 2, z: p[1] + dz * mid + nz * run.off / 2, nx, nz, half: wide / 2 }); } run = null; };
      for (let k = 0; k < n; k++) { const x = p[0] + dx * (k + 0.5) * step, z = p[1] + dz * (k + 0.5) * step; let b = null, off = 0; for (let d = 0.02; d <= gap && !b; d += 0.04) { const u = x + nx * d, v = z + nz * d; if (solid(u, v)) break; b = roomOn(L.rooms, u, v); off = d; } if (!b || b === r.id) { done(); continue; } if (run && run.b === b) run.to = k; else { done(); run = { b, from: k, to: k, off }; } } done(); } }
  return [...best.values()];
}
/** Windows between two rooms: { id: [ids] }. What lies behind one is fetched last, after the rooms one can walk into. panes: every sheet of glass, { level, x, z, nx, nz }. */
export function windowsOf(manifest, ids, panes) {
  const out = Object.fromEntries(ids.map((id) => [id, []])), levels = manifest.minimap?.levels ?? {};
  for (const o of panes) { const at = (d) => { for (const k of [0.25, 0.45]) { const r = roomOn(levels[o.level]?.rooms, o.x + o.nx * d * k, o.z + o.nz * d * k); if (r) return r; } return null; }, a = at(1), b = at(-1); if (a && b && a !== b && out[a] && out[b] && !out[a].includes(b)) { out[a].push(b); out[b].push(a); } }
  return out;
}
/** Which rooms open into which: through every door and opening of the plan, and up and down the stairs. { id: [ids] } */
export function nextTo(manifest, ids) {
  const out = Object.fromEntries(ids.map((id) => [id, new Set()])), levels = manifest.minimap?.levels ?? {}, link = (a, b) => { if (a && b && a !== b) { out[a]?.add(b); out[b]?.add(a); } };
  for (const o of manifest.openings ?? []) { if (o.type !== 'door' && o.type !== 'opening') continue; const rooms = levels[o.level]?.rooms ?? [], n = o.normal ?? [0, 0, 1], at = (d) => { for (const k of [0.25, 0.45]) { const r = roomOn(rooms, o.center[0] + n[0] * d * k, o.center[2] + n[2] * d * k); if (r) return r; } return null; }; link(at(1), at(-1)); }
  for (const { a, b } of gapsOf(manifest)) link(a, b);
  for (const [a, b] of stairsOf(manifest)) link(a, b);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].filter((x) => x in out)]));
}
/**
 * What to do next: { load, drop }, one of each at most. The room the visitor is in comes first, then, on the stairs, the one they lead to (`ahead`), then the rooms next to it, nearest neighbours in the order of the plan, and last what can be seen (`seen`) through two doors.
 * Only rooms the house has made finely (`all`): one that is seen but has only its ordinary form, a landing up the stairs, is never asked for.
 * A room is let go when more than `keep` are held, the one longest out of reach first; never the room of the visitor or one next to it (unless there are too many of those).
 */
export function plan({ here, loaded, used, next, all, seen = [], ahead = null, failed = new Set(), keep = 6, now = 0, rest = 4000 }) {
  const known = here && all.includes(here), want = known ? [...new Set([here, ...(ahead && all.includes(ahead) ? [ahead] : []), ...(next[here] ?? []), ...seen.filter((id) => all.includes(id))])].slice(0, keep) : [], load = want.find((id) => !loaded.includes(id) && !failed.has(id)) ?? null;
  const spare = loaded.filter((id) => !want.includes(id)).sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0)), over = loaded.length + (load ? 1 : 0) > keep;
  return { load, drop: over && spare.length && now - (used.get(spare[0]) ?? 0) > (load ? 0 : rest) ? spare[0] : null };
}

/** What stands on a piece goes where the piece goes. pieces: Map id -> { at, turn, on }; changes: { id: { at, turn } | { gone, stand? } }. -> the same list with everything that is carried along.
 * stand: another piece in its place (ADR 0122): what stood on the old one stands on it, higher or lower by dy, when it holds things and there is still something under them. */
export function carry(pieces, changes) {
  const out = { ...changes }, find = (id) => { if (id in out) return out[id]; const p = pieces.get(id), under = p?.on && pieces.get(p.on), to = under ? find(p.on) : null; if (!to) return null; const n = to.stand ?? to; if (to.gone && !to.stand?.holds) return (out[id] = { gone: true });
    const x = p.at[0] - under.at[0], z = p.at[2] - under.at[2]; if (to.stand) { const q = (under.turn * Math.PI) / 180, a = x * Math.cos(q) - z * Math.sin(q), b = x * Math.sin(q) + z * Math.cos(q); if (Math.abs(a) > n.half[0] - 0.04 || Math.abs(b) > n.half[1] - 0.04) return (out[id] = { gone: true }); }
    const t = ((n.turn - under.turn) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); return (out[id] = { at: [n.at[0] + x * c + z * s, p.at[1] + n.at[1] - under.at[1] + (to.stand ? n.dy : 0), n.at[2] + z * c - x * s], turn: p.turn + n.turn - under.turn }); };
  for (const id of pieces.keys()) find(id); return out;
}
/** The first piece a line of sight meets: { id, distance } or null. from, dir: [x, y, z]; list: [{ id, at, turn, sx, boxes }], a box = its middle and half sizes in the piece's own frame. */
export function firstHit(from, dir, list) {
  let best = null; for (const p of list) { const t = (p.turn * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), into = (x, y, z) => [x * c - z * s, y, x * s + z * c], o = into(from[0] - p.at[0], from[1] - p.at[1], from[2] - p.at[2]), d = into(...dir);
    for (const b of p.boxes) { let near = 0, far = Infinity; for (let i = 0; i < 3 && near <= far; i++) { const mid = i ? b[i] : b[0] * (p.sx ?? 1), half = i ? b[i + 3] : b[3] * Math.abs(p.sx ?? 1); if (Math.abs(d[i]) < 1e-9) { if (Math.abs(o[i] - mid) > half) far = -1; continue; } const u = (mid - half - o[i]) / d[i], v = (mid + half - o[i]) / d[i]; near = Math.max(near, Math.min(u, v)); far = Math.min(far, Math.max(u, v)); }
      if (near <= far && (!best || near < best.distance)) best = { id: p.id, distance: near }; } } return best;
}

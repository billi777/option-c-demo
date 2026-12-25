// Which detailed rooms to fetch and which to let go (ADR 0121). Pure, tested without a browser.
import { roomOn } from './layout-math.js';

/** Which room below and which above every flight of stairs joins: [[below, above, places on it]]. */
function stairsOf(manifest) {
  const out = [], levels = manifest.minimap?.levels ?? {}, order = (manifest.levels ?? []).map((l) => l.id); for (let i = 0; i + 1 < order.length; i++) for (const s of levels[order[i]]?.stairs ?? []) { const c = [0, 1].map((k) => s.rect.reduce((a, p) => a + p[k], 0) / s.rect.length), a = roomOn(levels[order[i]].rooms, ...c), up = levels[order[i + 1]]?.rooms ?? []; const b = roomOn(up, ...c) ?? s.rect.map((p) => roomOn(up, ...p)).find(Boolean); if (a && b) out.push([a, b, [c, ...s.rect, ...s.rect.map((p, i) => [0, 1].map((k) => (p[k] + s.rect[(i + 1) % s.rect.length][k]) / 2))]]); }
  return out;
}
/** Every door and opening from the side of each room it joins: { id: [{ to, x, z, nx, nz, half }] }; stairs are { to, stairs: places on them }. */
export function doorsOf(manifest, ids) {
  const out = Object.fromEntries(ids.map((id) => [id, []])), levels = manifest.minimap?.levels ?? {};
  for (const o of manifest.openings ?? []) { if (o.type !== 'door' && o.type !== 'opening') continue; const rooms = levels[o.level]?.rooms ?? [], n = o.normal ?? [0, 0, 1], at = (d) => { for (const k of [0.25, 0.45]) { const r = roomOn(rooms, o.center[0] + n[0] * d * k, o.center[2] + n[2] * d * k); if (r) return r; } return null; }, a = at(1), b = at(-1), d = { x: o.center[0], z: o.center[2], nx: n[0], nz: n[2], half: (o.width_m ?? 0.8) / 2 }; if (a && b && a !== b) { out[a]?.push({ ...d, to: b }); out[b]?.push({ ...d, to: a }); } }
  for (const [a, b, stairs] of stairsOf(manifest)) { out[a]?.push({ to: b, stairs }); out[b]?.push({ to: a, stairs }); }
  return out;
}
/** The rooms two doors away that can be seen from (x, z) in `here`, through a door of this room and a door or the stairwell of the next. Doors count as open. */
export function seenFrom(doors, here, x, z) {
  const out = []; for (const a of doors[here] ?? []) if (!a.stairs) for (const b of doors[a.to] ?? []) { if (b.to === here || out.includes(b.to) || (doors[here] ?? []).some((q) => q.to === b.to)) continue;
    for (const [px, pz] of b.stairs ?? [-0.9, 0, 0.9].map((k) => [b.x - b.nz * b.half * k, b.z + b.nx * b.half * k])) { const dx = px - x, dz = pz - z, e = (a.x - x) * a.nx + (a.z - z) * a.nz, f = dx * a.nx + dz * a.nz, t = e / f; if (!(t > 0 && t < 1)) continue; const off = (x + dx * t - a.x) * -a.nz + (z + dz * t - a.z) * a.nx; if (Math.abs(off) < a.half) { out.push(b.to); break; } } }
  return out;
}
/** Which rooms open into which: through every door and opening of the plan, and up and down the stairs. { id: [ids] } */
export function nextTo(manifest, ids) {
  const out = Object.fromEntries(ids.map((id) => [id, new Set()])), levels = manifest.minimap?.levels ?? {}, link = (a, b) => { if (a && b && a !== b) { out[a]?.add(b); out[b]?.add(a); } };
  for (const o of manifest.openings ?? []) { if (o.type !== 'door' && o.type !== 'opening') continue; const rooms = levels[o.level]?.rooms ?? [], n = o.normal ?? [0, 0, 1], at = (d) => { for (const k of [0.25, 0.45]) { const r = roomOn(rooms, o.center[0] + n[0] * d * k, o.center[2] + n[2] * d * k); if (r) return r; } return null; }; link(at(1), at(-1)); }
  for (const [a, b] of stairsOf(manifest)) link(a, b);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].filter((x) => x in out)]));
}
/**
 * What to do next: { load, drop }, one of each at most. The room the visitor is in comes first, then the rooms next to it, nearest neighbours in the order of the plan, and last what can be seen (`seen`) through two doors.
 * A room is let go when more than `keep` are held, the one longest out of reach first; never the room of the visitor or one next to it (unless there are too many of those).
 */
export function plan({ here, loaded, used, next, all, seen = [], failed = new Set(), keep = 6, now = 0, rest = 4000 }) {
  const known = here && all.includes(here), want = known ? [here, ...(next[here] ?? []), ...seen].slice(0, keep) : [], load = want.find((id) => !loaded.includes(id) && !failed.has(id)) ?? null;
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

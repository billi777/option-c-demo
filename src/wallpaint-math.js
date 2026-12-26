// Wall colours (ADR 0123), the part without a screen: which sides of walls a house has, which one was tapped, the colours, and how choices are kept, shared and said.
// A side of a wall is a straight stretch of a room's outline: { key, room, level, deg, off, runs }. deg: where it faces (the way into the room, degrees round from +x to +z), off: how far that line is from the
// origin (metres, along that direction), runs: [[from, to]] along the wall. The key holds the room, deg and off in centimetres, so a link still fits after the house was built anew.

/** Our own colours, with plain names. dark: the tick and the edge of the swatch are drawn light. */
import { acesFilmic } from './film.js';
export const PAINTS = [
  { group: 'Whites', list: [['white', 'Plain white', '#f4f3ef'], ['cream', 'Cream', '#ede3cf'], ['shell', 'Shell white', '#ecdfd5']] },
  { group: 'Greiges', list: [['stone', 'Pale stone', '#d8cdbc'], ['mushroom', 'Mushroom', '#b8aa99'], ['sand', 'Sand brown', '#a18c74']] },
  { group: 'Greens', list: [['seagreen', 'Sea green', '#a8c2b5'], ['sage', 'Sage green', '#a9b396'], ['olive', 'Olive green', '#7a7e5e'], ['forest', 'Dark green', '#3b5144']] },
  { group: 'Blues', list: [['sky', 'Sky blue', '#bdd0db'], ['dusty', 'Dusty blue', '#88a1b2'], ['harbour', 'Harbour blue', '#4d6b83'], ['navy', 'Dark blue', '#26374a']] },
  { group: 'Warm colours', list: [['ochre', 'Ochre yellow', '#c99c50'], ['apricot', 'Apricot', '#dca580'], ['terracotta', 'Terracotta', '#b5674a']] },
  { group: 'Pinks', list: [['blush', 'Pale pink', '#e5cbc2'], ['rose', 'Rose pink', '#c1938a'], ['plum', 'Dark plum', '#4c3341']] },
  { group: 'Greys', list: [['cloud', 'Pale grey', '#cececb'], ['pebble', 'Pebble grey', '#9b9b97'], ['slate', 'Slate grey', '#5c6266'], ['charcoal', 'Charcoal', '#333539']] },
];
export const SLATS = 'slats', SLATS_NAME = 'Timber slats', AS_IS = '-';
export const COLOURS = PAINTS.flatMap((g) => g.list.map(([id, name, hex]) => ({ id, name, hex, group: g.group })));
const BY_ID = new Map(COLOURS.map((c) => [c.id, c]));
export const colourOf = (id) => BY_ID.get(id) ?? null;
export const nameOf = (id) => (id === SLATS ? SLATS_NAME : id === AS_IS ? 'As approved' : BY_ID.get(id)?.name ?? null);
/** The number a colour has in the picture the graphics card reads: 0 as approved, 1.. the colours, 255 slats. */
export const codeOf = (id) => (id === SLATS ? 255 : COLOURS.findIndex((c) => c.id === id) + 1);

const linear = (hex) => [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const LIT = 0.256, PALE = 0.8;         // the light on a wall in an ordinary lit room, measured, and how much of it a pale approved wall gives back
/** A colour as it has to be painted to look like its swatch on a wall: the picture's film curve makes dark colours darker and stronger, the more so in a house with a low exposure. So the curve is worked backwards: the
 *  paint that comes out as much darker than a pale wall as the swatch is. exposure: of the picture; null: Realistic (a curve and a meter of its own) and the detailed rooms (brighter light): there dark colours are lifted a little. Linear [r, g, b]. */
export function asSeen(hex, exposure = null) {
  if (exposure === null) return [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255, v = c + 0.12 * (1 - c) ** 3; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const film = (c) => acesFilmic(c.map((x) => x * LIT), exposure), pale = film([PALE, PALE, PALE])[1] / PALE, want = linear(hex).map((x) => x * pale); let a = linear(hex);
  for (let n = 0; n < 60; n++) { const out = film(a); a = a.map((x, i) => Math.min(1, Math.max(0.0005, x * (want[i] / Math.max(1e-5, out[i])) ** 0.6))); } return a;
}

const near = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };
const LINE = { deg: 1.5, off: 0.015 };
/** Two lists of stretches: what is in a and not in b, and joined where they touch. */
const joined = (list) => { const out = []; for (const [a, b] of list.filter((r) => r[1] - r[0] > 1e-6).sort((p, q) => p[0] - q[0])) { const l = out[out.length - 1]; if (l && a <= l[1] + 0.012) l[1] = Math.max(l[1], b); else out.push([a, b]); } return out; };
const without = (list, cut) => { let out = list; for (const [c, d] of cut) out = out.flatMap(([a, b]) => (d <= a || c >= b ? [[a, b]] : [[a, Math.min(b, c)], [Math.max(a, d), b]].filter((r) => r[1] - r[0] > 0.012))); return out; };
/** How far along a wall that faces deg a point is. */
export const along = (deg, x, z) => { const t = (deg * Math.PI) / 180; return -x * Math.sin(t) + z * Math.cos(t); };

const flat = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
/** rooms: [{ id, polys: [[[x, z], ...]] }] of one floor (metres; polys fill the room) -> the sides of its walls. */
export function sidesOf(rooms, level) {
  const sides = [];
  for (const r of rooms ?? []) {
    const lines = [];                                                            // every edge of every piece, with the way into the piece
    for (const p of (r.polys ?? []).filter((q) => flat(q) > 1e-6)) for (let i = 0; i < p.length; i++) {      // a slice without an area lies on a wall and has no inside
      const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 0.004) continue;
      const mx = p.reduce((s, q) => s + q[0], 0) / p.length - a[0], mz = p.reduce((s, q) => s + q[1], 0) / p.length - a[1]; let nx = -dz / len, nz = dx / len; if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      const deg = ((Math.atan2(nz, nx) * 180) / Math.PI + 360) % 360, off = (nx * (a[0] + b[0]) + nz * (a[1] + b[1])) / 2, s = [along(deg, ...a), along(deg, ...b)].sort((x, y) => x - y);
      let l = lines.find((q) => near(q.deg, deg) < LINE.deg && Math.abs(q.off - off) < LINE.off); if (!l) lines.push((l = { deg, off, len: 0, runs: [] })); if (len > l.len) Object.assign(l, { deg, off, len }); l.runs.push(s);
    }
    for (const l of lines) {
      const back = lines.filter((q) => near(q.deg, l.deg + 180) < LINE.deg && Math.abs(q.off + l.off) < LINE.off).flatMap((q) => q.runs.map(([a, b]) => [-b, -a])), runs = without(joined(l.runs), joined(back)); if (!runs.length) continue;
      const deg = Math.round(l.deg) % 360; sides.push({ key: `${r.id}/${deg}/${Math.round(l.off * 100)}`, room: r.id, level, deg: l.deg, off: l.off, runs, length: runs.reduce((s, q) => s + q[1] - q[0], 0) });
    }
  }
  return sides;
}
/** The side a point on a wall belongs to; n: the way the wall faces there, towards whoever looks. */
export function sideAt(sides, level, x, z, nx, nz) {
  const deg = (Math.atan2(nz, nx) * 180) / Math.PI; let best = null, least = Infinity;
  for (const s of sides) { if (s.level !== level || near(s.deg, deg) > 10) continue; const t = (s.deg * Math.PI) / 180, away = Math.abs(x * Math.cos(t) + z * Math.sin(t) - s.off); if (away > 0.07) continue; const at = along(s.deg, x, z), out = Math.min(...s.runs.map(([a, b]) => Math.max(0, a - at, at - b))); if (out > 0.06) continue; if (away + out < least) { least = away + out; best = s; } }
  return best;
}

// ---- choices: { 'GF-R05': 'sage', 'GF-R05/90/466': 'navy' } - a room's colour, and single walls that differ from it ('-': as approved, in a room that has a colour)
const ROOM = /^[\w.-]{1,40}$/, KEY = /^([\w.-]{1,40})\/(\d{1,3})\/(-?\d{1,6})$/;
export const roomOf = (key) => key.split('/')[0];
export const MOST = 80;
/** Only what is well formed. sides: also only walls that exist, with the key they have now. */
export function cleanWalls(w, sides = null) {
  const out = {}; let n = 0, slats = new Set();
  for (const [k, v] of Object.entries(w && typeof w === 'object' && !Array.isArray(w) ? w : {})) {
    if (n >= MOST || typeof v !== 'string') continue; const m = KEY.exec(k), one = !!m; if (!one && !ROOM.test(k)) continue; if (!(BY_ID.has(v) || (one && (v === SLATS || v === AS_IS)))) continue;
    let key = k; if (sides) { if (one) { const s = sides.filter((q) => q.room === m[1] && near(q.deg, Number(m[2])) <= 3 && Math.abs(q.off * 100 - Number(m[3])) <= 6).sort((a, b) => Math.abs(a.off * 100 - Number(m[3])) - Math.abs(b.off * 100 - Number(m[3])))[0]; if (!s) continue; key = s.key; } else if (!sides.some((q) => q.room === k)) continue; }
    if (v === SLATS) { if (slats.has(roomOf(key))) continue; slats.add(roomOf(key)); } out[key] = v; n++;
  }
  for (const [k, v] of Object.entries(out)) if (v === AS_IS && !(roomOf(k) in out)) delete out[k];
  return out;
}
/** What a wall shows: a colour's id, slats, or null (as approved). */
export const shownOn = (walls, side) => { const v = walls[side.key] ?? walls[side.room] ?? AS_IS; return v === AS_IS ? null : v; };
/** walls after choosing `what` (a colour, slats or null: approved) for one wall or the whole room. One wall in a room may have slats. */
export function choose(walls, side, whole, what) {
  const out = { ...walls };
  if (whole) { for (const k of Object.keys(out)) if (roomOf(k) === side.room) delete out[k]; if (what && what !== SLATS) out[side.room] = what; return out; }
  if (what === SLATS) for (const k of Object.keys(out)) if (k !== side.key && roomOf(k) === side.room && out[k] === SLATS) delete out[k];
  if (what) out[side.key] = what; else if (out[side.room]) out[side.key] = AS_IS; else delete out[side.key];
  if (what && what === out[side.room]) delete out[side.key]; return out;
}
/** For the link: room~colour;room~deg~off~colour */
export const encodeWalls = (walls) => Object.entries(cleanWalls(walls)).map(([k, v]) => `${k.replaceAll('/', '~')}~${v === AS_IS ? 'as' : v}`).join(';');
export function decodeWalls(s) {
  const out = {}; for (const t of String(s ?? '').slice(0, 6000).split(';')) { const p = t.split('~'), v = p.pop(); if (p.length === 1 || p.length === 3) out[p.join('/')] = v === 'as' ? AS_IS : v; } return cleanWalls(out);
}
/** What a wall is called in a sentence: by the window or the door in it. openings: [{ level, type, center: [x, y, z] }] */
export function wallName(side, openings) {
  const t = (side.deg * Math.PI) / 180, has = (type) => (openings ?? []).some((o) => o.level === side.level && (type === 'window' ? o.type === 'window' : o.type !== 'window') && Math.abs(o.center[0] * Math.cos(t) + o.center[2] * Math.sin(t) - side.off) < 0.45 && side.runs.some(([a, b]) => { const at = along(side.deg, o.center[0], o.center[2]); return at > a && at < b; }));
  return has('window') ? 'window wall' : has('door') ? 'door wall' : 'one wall';
}
/** The lines for a message: ['Walls in Living room 1: Sage green, window wall Dark blue']. */
export function sayWalls(walls, sides, openings, roomName = (id) => id) {
  const w = cleanWalls(walls), rooms = [...new Set(Object.keys(w).map(roomOf))];
  return rooms.map((r) => { const own = Object.entries(w).filter(([k]) => k !== r && roomOf(k) === r).map(([k, v]) => { const s = sides.find((q) => q.key === k); return s ? `${wallName(s, openings)} ${nameOf(v).toLowerCase()}` : null; }).filter(Boolean); return `Walls in ${roomName(r) ?? r}: ${[...(w[r] ? [`all ${nameOf(w[r]).toLowerCase()}`] : []), ...own].join(', ')}`; });
}

// ---- the picture the graphics card reads: for each floor and each of eight ways to face, a plan of the house in which the strip just in front of a wall holds its colour's number
export const CELL = 0.025, REACH = 0.04, WAYS = 8, FROM = -0.06, TO = 0.12;      // a wall may stand a few centimetres before or behind the room's outline
/** The ways (0..7) a side is drawn for: the nearest, and the next one too when it is close to the middle between them. */
export const waysOf = (deg) => { const w = deg / 45, a = Math.round(w), f = w - a; return [...new Set([a, ...(Math.abs(Math.abs(f) - 0.5) < 0.12 ? [a + Math.sign(f)] : [])].map((k) => (k + WAYS) % WAYS))]; };
export function planOf(sides, levels) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; const ends = (s) => s.runs.flatMap((r) => r.map((a) => { const t = (s.deg * Math.PI) / 180; return [s.off * Math.cos(t) - a * Math.sin(t), s.off * Math.sin(t) + a * Math.cos(t)]; }));
  for (const s of sides) for (const [x, z] of ends(s)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const at = [x0 - 0.2, z0 - 0.2], w = Math.ceil((x1 - x0 + 0.4) / CELL), h = Math.ceil((z1 - z0 + 0.4) / CELL), layers = [], layerOf = new Int8Array(levels.length * WAYS).fill(-1);
  for (const s of sides) for (const k of waysOf(s.deg)) { const i = levels.indexOf(s.level) * WAYS + k; if (i >= 0 && layerOf[i] < 0) { layerOf[i] = layers.length; layers.push(i); } }
  return { at, w, h, layers: layers.length, layerOf, data: new Uint8Array(w * h * layers.length), levels };
}
/** Put a number in front of one wall. Returns the layers that were touched. */
export function stamp(plan, side, code) {
  const t = (side.deg * Math.PI) / 180, nx = Math.cos(t), nz = Math.sin(t), out = [];
  for (const way of waysOf(side.deg)) {
    const layer = plan.layerOf[plan.levels.indexOf(side.level) * WAYS + way]; if (!(layer >= 0)) continue; out.push(layer); const base = layer * plan.w * plan.h;
    for (const [a, b] of side.runs) {
      const c = [[a - CELL, FROM], [b + CELL, FROM], [a - CELL, TO], [b + CELL, TO]].map(([s, d]) => [(side.off + d) * nx - s * nz, (side.off + d) * nz + s * nx]), i0 = Math.max(0, Math.floor((Math.min(...c.map((p) => p[0])) - plan.at[0]) / CELL)), i1 = Math.min(plan.w - 1, Math.ceil((Math.max(...c.map((p) => p[0])) - plan.at[0]) / CELL)), j0 = Math.max(0, Math.floor((Math.min(...c.map((p) => p[1])) - plan.at[1]) / CELL)), j1 = Math.min(plan.h - 1, Math.ceil((Math.max(...c.map((p) => p[1])) - plan.at[1]) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = plan.at[0] + (i + 0.5) * CELL, z = plan.at[1] + (j + 0.5) * CELL, d = x * nx + z * nz - side.off, s = -x * nz + z * nx; if (d > FROM && d < TO && s > a - CELL && s < b + CELL) plan.data[base + j * plan.w + i] = code; }
    }
  }
  return out;
}
/** The number the graphics card finds for a point of a wall (the same steps as in the shader; for tests). */
export function readAt(plan, level, x, z, nx, nz) { const way = ((Math.round((Math.atan2(nz, nx) * 180) / Math.PI / 45) % WAYS) + WAYS) % WAYS, layer = plan.layerOf[plan.levels.indexOf(level) * WAYS + way]; if (!(layer >= 0)) return 0; const i = Math.floor((x + nx * REACH - plan.at[0]) / CELL), j = Math.floor((z + nz * REACH - plan.at[1]) / CELL); return i < 0 || j < 0 || i >= plan.w || j >= plan.h ? 0 : plan.data[layer * plan.w * plan.h + j * plan.w + i]; }

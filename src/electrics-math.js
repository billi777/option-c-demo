// Socket and lighting planner maths (ADR 0088). Pure (no DOM, no Three.js): the items, where they snap to, what is wrong with a place, a suggested start for a room, the
// share-link form and the schedule. Viewer frame: x, z in metres on the floor; heights in millimetres above that floor's finished level. A planning aid only.
import { pointInPoly, distToSeg, overlapDepth } from './layout-math.js';

export const LABEL = 'Planning aid only. A qualified electrician must design and certify the work.';
export const SOURCE = 'Heights: Approved Document M (England), new homes: sockets and switches between 450 and 1200 mm above the floor.';
export const RANGE = [450, 1200];
export const MAX_ITEMS = 400;
/** code: one letter in the link. on: 'wall' | 'ceiling'. w: width (m), h: height (m). mm: usual height of the middle (radiator: its bottom edge). group: power, switch, light, data, heat. */
export const TYPES = {
  single: { code: 'a', label: 'Single socket', on: 'wall', group: 'power', w: 0.086, h: 0.086, mm: 450 },
  double: { code: 'b', label: 'Double socket', on: 'wall', group: 'power', w: 0.146, h: 0.086, mm: 450 },
  usb: { code: 'c', label: 'Double socket with USB', on: 'wall', group: 'power', w: 0.146, h: 0.086, mm: 450 },
  switch: { code: 'd', label: 'Light switch', on: 'wall', group: 'switch', w: 0.086, h: 0.086, mm: 1200 },
  dimmer: { code: 'e', label: 'Dimmer switch', on: 'wall', group: 'switch', w: 0.086, h: 0.086, mm: 1200 },
  ceiling: { code: 'f', label: 'Ceiling light', on: 'ceiling', group: 'light', w: 0.4, h: 0.09 },
  spot: { code: 'g', label: 'Spotlight', on: 'ceiling', group: 'light', w: 0.09, h: 0.02 },
  wall_light: { code: 'h', label: 'Wall light', on: 'wall', group: 'light', w: 0.12, h: 0.2, mm: 1800 },
  step_light: { code: 'l', label: 'Step light', on: 'wall', group: 'light', w: 0.1, h: 0.012, mm: 100, fixed: true },
  tv_light: { code: 'm', label: 'TV backlight', on: 'wall', group: 'light', w: 1.2, h: 0.02, mm: 1500, fixed: true },
  tv: { code: 'i', label: 'TV point', on: 'wall', group: 'data', w: 0.086, h: 0.086, mm: 450 },
  network: { code: 'j', label: 'Network point', on: 'wall', group: 'data', w: 0.086, h: 0.086, mm: 450 },
  radiator: { code: 'k', label: 'Radiator', on: 'wall', group: 'heat', w: 1.0, h: 0.6, mm: 150 },
};
const BY_CODE = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [t.code, k]));
export const isLight = (it) => TYPES[it?.type]?.group === 'light';
export const isSwitch = (it) => TYPES[it?.type]?.group === 'switch';
/** The spotlights, step lights and TV backlights the design has, as planner items (ADR 0102): [{ type, level, room, x, z, h, rot, suggested }]. ffl: { level: height of its floor in metres }. */
export function designLights(lighting, ffl) {
  const out = [], seen = new Set();
  for (const e of lighting?.elements ?? []) {
    if (e.exterior || (e.attached && e.style === 'backlight' && seen.has(e.attached))) continue; const type = e.kind === 'disc' ? 'spot' : e.style === 'step_light' ? 'step_light' : e.style === 'backlight' ? 'tv_light' : null; if (!type) continue; seen.add(e.attached);
    const at = e.frame ? [e.frame.c[0], e.p0[1], e.frame.c[2]] : [0, 1, 2].map((k) => (e.p0[k] + e.p1[k]) / 2), n = e.frame ? [-e.frame.side[2], e.frame.side[0]] : [e.n[0], e.n[2]];
    out.push({ type, level: e.level, room: e.room, x: r2(at[0]), z: r2(at[2]), h: type === 'spot' ? 0 : Math.max(50, Math.round((at[1] - (ffl[e.level] ?? 0)) * 1000)), rot: type === 'spot' ? 0 : angleOf(n), suggested: !!e.suggested });
  }
  return out;
}
const r2 = (v) => Math.round(v * 100) / 100, dot = (a, b) => a[0] * b[0] + a[1] * b[1], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const angleOf = (n) => ((Math.round(Math.atan2(n[0], n[1]) * 180 / Math.PI) % 360) + 360) % 360;
export const normalOf = (deg) => { const a = deg * Math.PI / 180; return [Math.sin(a), Math.cos(a)]; };

/** A room's walls from its floor pieces: the edges only one piece has, joined where they run straight on. [{ a, b, n (into the room), len }] */
export function roomWalls(polys) {
  const area = (p) => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0);
  const ps = polys.filter((p) => Math.abs(area(p)) > 1e-6).map((p) => (area(p) < 0 ? [...p].reverse() : p)), verts = ps.flat(), key = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`, bits = new Map();
  for (const p of ps) for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], L = dist(a, b); if (L < 1e-4) continue;
    const d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], on = verts.filter((v) => { const t = dot(sub(v, a), d); return t > 1e-3 && t < L - 1e-3 && distToSeg(v, a, b) < 2e-3; }).sort((u, v) => dot(sub(u, a), d) - dot(sub(v, a), d));
    const pts = [a, ...on, b].filter((v, k, all) => !k || key(v) !== key(all[k - 1]));
    for (let k = 0; k + 1 < pts.length; k++) { const s = key(pts[k]), e = key(pts[k + 1]), id = s < e ? `${s}|${e}` : `${e}|${s}`; bits.set(id, bits.has(id) ? null : [pts[k], pts[k + 1]]); }
  }
  let segs = [...bits.values()].filter(Boolean).map(([a, b]) => { const L = dist(a, b); return { a, b, d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] }; });
  for (let again = true; again;) {
    again = false;
    for (const s of segs) { const t = segs.find((o) => o !== s && key(o.a) === key(s.b) && dot(o.d, s.d) > 0.9999); if (t) { s.b = t.b; segs = segs.filter((o) => o !== t); again = true; break; } }
  }
  return segs.map(({ a, b }) => { const len = dist(a, b), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]; return { a, b, n: [-d[1], d[0]], len }; }).filter((s) => s.len > 0.05);
}

/**
 * What the planner knows about one floor. level: the minimap's data of the floor; openings: the manifest's; windows: [{ x0, z0, x1, z1, y0, y1 }] (y above the floor);
 * furniture: [{ name, quad, y0, y1, category }] (y above the floor). Rooms: [{ id, name, polys, walls: only edges that really have a wall behind them }].
 */
export function floorContext({ id, level, rooms = [], openings = [], windows = [], furniture = [], lights = [] }) {
  const names = Object.fromEntries(rooms.map((r) => [r.id, r.name])), solid = (p) => (level?.walls ?? []).some((w) => pointInPoly(p, w));
  const list = (level?.rooms ?? []).map((r) => ({ id: r.id, name: names[r.id] ?? r.id, polys: r.polys, label: r.label,
    walls: roomWalls(r.polys).filter((s) => Array.from({ length: 12 }, (_, i) => (i + 0.5) / 12).filter((t) => solid([s.a[0] + (s.b[0] - s.a[0]) * t - s.n[0] * 0.03, s.a[1] + (s.b[1] - s.a[1]) * t - s.n[1] * 0.03])).length >= 3) }));
  return { id, rooms: list, windows, furniture, lights, stairs: (level?.stairs ?? []).map((s) => s.rect),
    doors: openings.filter((o) => o.level === id).map((o) => ({ id: o.id, type: o.type, c: [o.center[0], o.center[2]], n: [o.normal[0], o.normal[2]], w: o.width_m ?? 0.8, t: o.thickness_m ?? 0.2 })) };
}
export const roomOf = (ctx, p) => ctx?.rooms.find((r) => r.polys.some((q) => pointInPoly(p, q))) ?? null;
/** The room an item belongs to: a wall item is asked from just in front of it. */
export const itemRoom = (ctx, it) => { const n = TYPES[it.type].on === 'wall' ? normalOf(it.rot) : [0, 0]; return roomOf(ctx, [it.x + n[0] * 0.06, it.z + n[1] * 0.06]) ?? roomOf(ctx, [it.x + n[0] * 0.2, it.z + n[1] * 0.2]); };
const at = (s, t) => [s.a[0] + ((s.b[0] - s.a[0]) * t) / s.len, s.a[1] + ((s.b[1] - s.a[1]) * t) / s.len];
const along = (s, p) => ((p[0] - s.a[0]) * (s.b[0] - s.a[0]) + (p[1] - s.a[1]) * (s.b[1] - s.a[1])) / s.len;
const onWall = (s, t, type) => { const w = TYPES[type].w / 2 + 0.01, p = at(s, s.len > 2 * w ? Math.min(s.len - w, Math.max(w, t)) : s.len / 2); return { x: r2(p[0]), z: r2(p[1]), rot: angleOf(s.n) }; };

/** Where an item dropped at p goes: on the nearest wall of that room, or on the ceiling above it. null: not in a room. */
export function snap(ctx, type, p) {
  let room = roomOf(ctx, p);
  if (!room) { let best = 0.4; for (const r of ctx.rooms) for (const s of r.walls) { const d = distToSeg(p, s.a, s.b); if (d < best) { best = d; room = r; } } }
  if (!room) return null;
  if (TYPES[type].on === 'ceiling') return roomOf(ctx, p) ? { x: r2(p[0]), z: r2(p[1]), rot: 0 } : null;
  let seg = null, best = Infinity;
  for (const s of room.walls) { const d = distToSeg(p, s.a, s.b); if (d < best - 1e-6 && s.len >= Math.min(0.3, TYPES[type].w)) { best = d; seg = s; } }
  return seg ? onWall(seg, along(seg, p), type) : null;
}
const wallOf = (ctx, it) => { const r = itemRoom(ctx, it); let seg = null, best = 0.12; for (const s of r?.walls ?? []) { const d = distToSeg([it.x, it.z], s.a, s.b); if (d < best && dot(s.n, normalOf(it.rot)) > 0.9) { best = d; seg = s; } } return { room: r, seg }; };
/** The next wall of the room (Turn): the same share of the way along it. */
export function nextWall(ctx, it) {
  if (TYPES[it.type].on === 'ceiling') return { x: it.x, z: it.z, rot: (it.rot + 45) % 360 };
  const { room, seg } = wallOf(ctx, it), list = (room?.walls ?? []).filter((s) => s.len >= TYPES[it.type].w + 0.02); if (!list.length) return null;
  const cx = room.label ?? [it.x, it.z], ang = (s) => Math.atan2((s.a[0] + s.b[0]) / 2 - cx[0], (s.a[1] + s.b[1]) / 2 - cx[1]), ring = [...list].sort((a, b) => ang(a) - ang(b)), next = ring[(ring.indexOf(seg) + 1) % ring.length];
  return onWall(next, next.len / 2, it.type);
}

const BATH = /\b(bath|shower|wc|toilet|en-?suite|cloak)/i, WET = /sink|basin/i, HOB = /hob|cooker/i, TV = /\btv\b|television|media|screen/i;
export const isBathroom = (room) => BATH.test(room?.name ?? '');
const heightOf = (it) => { const t = TYPES[it.type]; return it.type === 'radiator' ? [it.h / 1000, it.h / 1000 + t.h] : [it.h / 1000 - t.h / 2, it.h / 1000 + t.h / 2]; };
const front = (it, depth, w) => { const n = normalOf(it.rot), t = [-n[1], n[0]], p = [it.x, it.z]; return [[p[0] - t[0] * w, p[1] - t[1] * w], [p[0] + t[0] * w, p[1] + t[1] * w], [p[0] + t[0] * w + n[0] * depth, p[1] + t[1] * w + n[1] * depth], [p[0] - t[0] * w + n[0] * depth, p[1] - t[1] * w + n[1] * depth]]; };

/** Plain words for what is wrong with where an item is; [] = nothing found. */
export function warnings(ctx, it) {
  const t = TYPES[it.type], out = [], p = [it.x, it.z], room = itemRoom(ctx, it);
  if (!room) return ['This is not in a room.'];
  if (t.fixed) return out;                                                                        // part of a stair or a television: it stands where that stands
  if (t.on === 'ceiling') { if (ctx.stairs.some((s) => pointInPoly(p, s))) out.push('This is over the stairs: hard to reach to change a lamp.'); return out; }
  const n = normalOf(it.rot), dir = [-n[1], n[0]], [y0, y1] = heightOf(it), w = t.w / 2;
  const middle = (f) => f.quad.reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4], [0, 0]), things = ctx.furniture.filter((f) => { const c = middle(f), r = roomOf(ctx, c); return dot(sub(c, p), n) > 0 && (!r || r === room); });      // only what stands in this room, on this side of the wall
  for (const d of ctx.doors) {
    const v = sub(p, d.c), off = Math.abs(dot(v, d.n)); if (Math.abs(dot(d.n, n)) < 0.7 || off > d.t / 2 + 0.12) continue;
    const s = Math.abs(dot(v, [-d.n[1], d.n[0]]));
    if (s < d.w / 2 + w && y0 < 2.05) out.push('This is in a doorway.');
    else if (d.type === 'door' && t.group !== 'switch' && s < d.w / 2 + w + 0.45 && y0 < 2.05) out.push('This may end up behind the open door. Which way the door swings is not in the drawings.');
  }
  for (const g of ctx.windows) {
    const c = [(g.x0 + g.x1) / 2, (g.z0 + g.z1) / 2], half = (Math.abs(dir[0]) * (g.x1 - g.x0) + Math.abs(dir[1]) * (g.z1 - g.z0)) / 2, v = sub(p, c);
    const back = dot(v, n), behind = roomOf(ctx, [p[0] - n[0] * back * 0.5, p[1] - n[1] * back * 0.5]); if (back < -0.1 || (behind && behind !== room)) continue;      // a window of the room behind the wall is not this one's
    if (back < 0.45 && Math.abs(dot(v, dir)) < half + w && y1 > (g.y0 ?? 0) && y0 < (g.y1 ?? 9)) { out.push('This is over a window.'); break; }
  }
  const strip = front(it, 0.12, w);
  for (const f of things) {
    if (f.y1 <= y0 + 0.01 || f.y0 >= y1 - 0.01 || overlapDepth(strip, f.quad) < 0.005) continue;
    if ((t.group === 'data' || t.group === 'power') && TV.test(f.name)) continue;                  // behind the television is where these belong
    out.push(`This is behind furniture (${f.name.toLowerCase()}).`); break;
  }
  if (t.group === 'power' || t.group === 'switch') {
    if (it.h < RANGE[0] || it.h > RANGE[1]) out.push(`Outside the usual height for new homes (${RANGE[0]} to ${RANGE[1]} mm).`);
    if (isBathroom(room)) out.push(t.group === 'power' ? 'Sockets are not normally allowed in a room with a bath or shower (guidance: at least 3 m away). Ask an electrician.' : 'In a bathroom the switch is normally a pull cord, or outside the door.');
  }
  if (t.group === 'power') for (const f of things) {
    const lim = WET.test(f.name) ? 0.3 : HOB.test(f.name) ? 0.1 : 0; if (!lim || f.y1 < 0.5) continue;
    const near = Math.min(...f.quad.map((a, i) => distToSeg(p, a, f.quad[(i + 1) % 4])), pointInPoly(p, f.quad) ? 0 : 9), c = middle(f);
    const side = Math.max(0, Math.abs(dot(sub(p, c), dir)) - Math.max(...f.quad.map((q) => Math.abs(dot(sub(q, c), dir)))));
    if (near < 0.35 && side < lim) { out.push(lim === 0.3 ? 'Too close to the sink: keep at least 300 mm to the side.' : 'Too close to the hob: keep at least 100 mm to the side, never above it.'); break; }
  }
  return [...new Set(out)];
}

/** Metres along the wall to the nearer corner (wall items), or to the two nearest walls (ceiling items). */
export function measures(ctx, it) {
  if (TYPES[it.type].on === 'wall') { const { seg } = wallOf(ctx, it); if (!seg) return null; const t = along(seg, [it.x, it.z]); return { corner: r2(Math.max(0, Math.min(t, seg.len - t))) }; }
  const r = itemRoom(ctx, it), ds = (r?.walls ?? []).filter((s) => { const t = along(s, [it.x, it.z]); return t >= 0 && t <= s.len; }).map((s) => ({ d: Math.abs(dot(sub([it.x, it.z], s.a), s.n)), x: Math.abs(s.n[0]) > 0.7 })).sort((a, b) => a.d - b.d);
  const a = ds.find((q) => q.x), b = ds.find((q) => !q.x); return { walls: [a, b].filter(Boolean).map((q) => r2(q.d)).sort((x, y) => x - y) };
}

const KINDS = [['bath', BATH], ['hall', /\b(hall|landing|lobby|porch|passage|stair)/i], ['store', /wardrobe|cupboard|store|boiler|plant|loft space/i], ['kitchen', /kitchen/i], ['utility', /utility|laundry/i], ['bed', /bed|suite|nursery/i]];
/** What kind of room its name says (words in brackets are notes, not the name). */
export const kindOf = (room, area) => { const n = room.name.replace(/\(.*?\)/g, ''); return KINDS.find(([, re]) => re.test(n))?.[0] ?? (area < 3 ? 'store' : 'living'); };
const areaOf = (room) => room.polys.reduce((s, p) => s + Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2, 0);

/** A sensible start for one room: a ceiling light or spotlights with a switch by the door, sockets where nothing stands in front, a TV point, a radiator. Items without ids; `to` = the lights (by place in the list) a switch controls. */
export function suggest(ctx, roomId, mm = {}) {
  const room = ctx.rooms.find((r) => r.id === roomId); if (!room) return [];
  const area = areaOf(room), kind = kindOf(room, area), out = [], H = (type) => mm[type] ?? TYPES[type].mm; if (area < 0.8) return [];
  const make = (type, pos, h) => ({ type, level: ctx.id, ...pos, h: TYPES[type].on === 'ceiling' ? 0 : h ?? H(type), to: [] }), clear = (it) => !warnings(ctx, it).length && out.every((o) => dist([o.x, o.z], [it.x, it.z]) > (TYPES[o.type].w + TYPES[it.type].w) / 2 + 0.06 || (TYPES[o.type].on !== TYPES[it.type].on));
  // ---- lights
  const xs = room.polys.flat().map((p) => p[0]), zs = room.polys.flat().map((p) => p[1]), box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], ok = (p) => roomOf(ctx, p) === room && room.walls.every((s) => distToSeg(p, s.a, s.b) > 0.3) && !ctx.stairs.some((s) => pointInPoly(p, s));
  const built = (ctx.lights ?? []).filter((l) => l.room === roomId), item = (l) => ({ type: l.type, level: ctx.id, x: l.x, z: l.z, rot: l.rot, h: l.h, to: [] });       // what the design has already comes first, where the design has it
  for (const l of built) if (l.type === 'spot') out.push(item(l));
  if (!out.length && ['kitchen', 'bath', 'hall', 'utility'].includes(kind)) {
    const step = kind !== 'kitchen' ? 1.5 : area > 30 ? 2 : 1.6, nx = Math.max(1, Math.round((box[2] - box[0]) / step)), nz = Math.max(1, Math.round((box[3] - box[1]) / step));
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { const p = [box[0] + ((box[2] - box[0]) * (i + 0.5)) / nx, box[1] + ((box[3] - box[1]) * (k + 0.5)) / nz]; if (ok(p)) out.push(make('spot', { x: r2(p[0]), z: r2(p[1]), rot: 0 })); }
  }
  if (!out.length) {
    const c = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], spots = [c, room.label, ...room.polys.map((q) => q.reduce((s, p) => [s[0] + p[0] / q.length, s[1] + p[1] / q.length], [0, 0]))].filter(Boolean), p = spots.find(ok) ?? spots.find((q) => roomOf(ctx, q) === room);
    if (p) out.push(make('ceiling', { x: r2(p[0]), z: r2(p[1]), rot: 0 }));
  }
  for (const l of built) if (l.type !== 'spot') out.push(item(l));
  const lights = out.map((_, i) => i);
  // ---- switches beside the doors (a bathroom's outside it)
  const doors = ctx.doors.filter((d) => room.walls.some((s) => Math.abs(dot(s.n, d.n)) > 0.7 && distToSeg(d.c, s.a, s.b) < d.t / 2 + 0.12));
  const beside = (d) => {
    const cands = [];
    for (const r of kind === 'bath' ? ctx.rooms.filter((q) => q !== room) : [room]) for (const s of r.walls) {
      if (Math.abs(dot(s.n, d.n)) < 0.7 || distToSeg(d.c, s.a, s.b) > d.t / 2 + 0.12) continue;
      const c = along(s, d.c); for (const t of [c - d.w / 2 - 0.18, c + d.w / 2 + 0.18]) if (t > 0.06 && t < s.len - 0.06) cands.push({ room: Math.max(t, s.len - t), it: make('switch', onWall(s, t, 'switch')) });
    }
    return cands.sort((a, b) => b.room - a.room).map((c) => c.it).find(clear);
  };
  let used = 0; const ways = [...doors].sort((a, b) => a.id < b.id ? -1 : 1);
  if (ways.length > 1) ways.sort((a, b) => dist(b.c, ways[0].c) - dist(a.c, ways[0].c)); // the two doors furthest apart first
  for (const d of ways.length > 1 ? [ways.at(-1), ways[0]] : ways) { const s = beside(d); if (s && used < (kind === 'hall' || area > 25 ? 2 : 1)) { s.to = lights; out.push(s); used++; } }
  if (!used) { const s = room.walls.flatMap((w) => [0.2, w.len / 2, w.len - 0.2].map((t) => make('switch', onWall(w, t, 'switch')))).find(clear); if (s && kind !== 'bath') { s.to = lights; out.push(s); } }
  // ---- sockets: where nothing is in the way, spread out
  const free = (type, h, extra = () => true) => room.walls.filter((s) => s.len > 0.4).flatMap((s) => Array.from({ length: Math.max(1, Math.floor((s.len - 0.3) / 0.1)) }, (_, i) => make(type, onWall(s, 0.15 + i * 0.1, type), h))).filter((it) => extra(it) && clear(it));
  const spread = (list, count) => { for (let k = 0; k < count && list.length; k++) { const near = (it) => Math.min(9, ...out.filter((o) => TYPES[o.type].group === 'power').map((o) => dist([o.x, o.z], [it.x, it.z]))); let best = null, bd = 0.6; for (const it of list) { const d = near(it); if (d > bd + 1e-6) { bd = d; best = it; } } if (!best) break; out.push(best); } };
  const inRoom = ctx.furniture.filter((f) => roomOf(ctx, f.quad.reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4], [0, 0])) === room), mid = (f) => f.quad.reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4], [0, 0]);
  if (kind === 'bed') for (const bed of inRoom.filter((f) => /\bbed\b/i.test(f.name) && f.y1 > 0.3)) {
    const c = mid(bed), s = [...room.walls].sort((a, b) => Math.min(...bed.quad.map((q) => distToSeg(q, a.a, a.b))) + distToSeg(c, a.a, a.b) * 0.01 - Math.min(...bed.quad.map((q) => distToSeg(q, b.a, b.b))) - distToSeg(c, b.a, b.b) * 0.01)[0]; if (!s) continue;
    const ts = bed.quad.map((q) => along(s, q)); for (const t of [Math.min(...ts) - 0.2, Math.max(...ts) + 0.2]) if (t > 0.08 && t < s.len - 0.08) for (const h of [H('usb'), 700, 900]) { const it = make('usb', onWall(s, t, 'usb'), h); if (clear(it)) { out.push(it); break; } }
  }
  const telly = kind === 'bed' || kind === 'living' || kind === 'kitchen' ? inRoom.find((f) => TV.test(f.name)) : null;
  if (telly) { const s = [...room.walls].sort((a, b) => distToSeg(mid(telly), a.a, a.b) - distToSeg(mid(telly), b.a, b.b))[0], t = s && along(s, mid(telly)); if (s) for (const [type, d] of [['tv', -0.15], ['network', 0.15], ['double', 0.45]]) for (const h of [H(type), 1000]) { const it = make(type, onWall(s, t + d, type), h); if (clear(it)) { out.push(it); break; } } }
  if (kind === 'kitchen') { const units = inRoom.filter((f) => f.category === 'kitchen' && f.y1 > 0.7 && f.y1 < 1.05); spread(free('double', 1100, (it) => units.some((u) => overlapDepth(front(it, 0.3, 0.07), u.quad) > 0.01)), 4); spread(free('double', H('double')), area > 25 ? 3 : 1); }
  if (kind === 'living') spread(free('double', H('double')), area > 18 ? 4 : 3);
  if (kind === 'bed') spread(free('double', H('double')), area > 14 ? 3 : 2);
  if (kind === 'utility') spread(free('double', 1100), 2);
  if (kind === 'hall' && area > 3) spread(free('double', H('double')), 1);
  // ---- a radiator: under a window, else on the clearest wall
  if (area > 2.5 && kind !== 'store' && !inRoom.some((f) => /radiator|towel rail/i.test(f.name))) {
    const all = room.walls.filter((s) => s.len > 1.05).flatMap((s) => Array.from({ length: Math.floor((s.len - 1.02) / 0.1) + 1 }, (_, i) => ({ s, it: make('radiator', onWall(s, 0.51 + i * 0.1, 'radiator')) }))).filter(({ it }) => clear(it));
    const under = (it) => ctx.windows.reduce((b, g) => Math.min(b, dist([it.x, it.z], [(g.x0 + g.x1) / 2, (g.z0 + g.z1) / 2])), 9), pick = all.filter((q) => under(q.it) < 0.6).sort((a, b) => under(a.it) - under(b.it))[0] ?? all.sort((a, b) => b.s.len - a.s.len)[0]; if (pick) out.push(pick.it);
  }
  return out;
}

// ---- the plan: { items: [{ id, type, level, x, z, h, rot, to: [ids of lights] }] }
/** A checked item, or null. */
export function cleanItem(o, levels) {
  if (!o || !Object.hasOwn(TYPES, o.type) || !levels.includes(o.level)) return null;
  const x = Number(o.x), z = Number(o.z), h = Math.round(Number(o.h)), rot = Math.round(Number(o.rot));
  if (![x, z, h, rot].every(Number.isFinite) || Math.abs(x) > 400 || Math.abs(z) > 400) return null;
  return { id: o.id, type: o.type, level: o.level, x: r2(x), z: r2(z), h: TYPES[o.type].on === 'ceiling' ? 0 : Math.min(3000, Math.max(50, h)), rot: ((rot % 360) + 360) % 360, to: Array.isArray(o.to) ? o.to : [] };
}
const e36 = (v) => Math.round(v).toString(36), d36 = (s) => (/^-?[0-9a-z]{1,5}$/.test(s ?? '') ? parseInt(s, 36) : NaN);
/** Link form: <type letter><floor>.<x cm>.<z cm>.<height mm / 10>.<turn>[.<light>~<light>...], items joined by '_'. */
export const encodePlan = (items, levels) => items.map((it) => [TYPES[it.type].code + levels.indexOf(it.level).toString(36), e36(it.x * 100), e36(it.z * 100), e36(it.h / 10), e36(it.rot), ...(it.to?.length ? [it.to.map((id) => items.findIndex((o) => o.id === id)).filter((i) => i >= 0).map(e36).join('~')] : [])].join('.')).join('_');
/** The reverse; anything malformed is dropped. */
export function decodePlan(s, levels) {
  const raw = String(s ?? '').split('_').filter(Boolean).slice(0, MAX_ITEMS).map((t, i) => {
    const f = t.split('.'); if (f.length < 5 || f.length > 6 || !/^[a-z][0-9a-z]$/.test(f[0])) return null;
    return cleanItem({ id: i + 1, type: BY_CODE[f[0][0]], level: levels[parseInt(f[0][1], 36)], x: d36(f[1]) / 100, z: d36(f[2]) / 100, h: d36(f[3]) * 10, rot: d36(f[4]), to: f[5] ? f[5].split('~').map(d36) : [] }, levels);
  });
  const out = raw.filter(Boolean); for (const it of out) it.to = isSwitch(it) ? [...new Set(it.to.map((i) => raw[i]).filter((o) => o && isLight(o)).map((o) => o.id))] : []; return out;
}
/** { type: how many } in the order of TYPES. */
export const counts = (items) => Object.fromEntries(Object.keys(TYPES).map((t) => [t, items.filter((i) => i.type === t).length]).filter(([, n]) => n));
/** '1 TV point', '3 double sockets with USB'. */
export const howMany = (type, n) => { const l = TYPES[type].label, s = l.startsWith('TV') ? l : l[0].toLowerCase() + l.slice(1); return `${n} ${n === 1 ? s : /switch/.test(s) ? s.replace('switch', 'switches') : s.replace(/(socket|light|point|radiator)(?!.*(?:socket|light|point))/, '$1s')}`; };
/** Lights no switch controls. */
export const unswitched = (items) => { const on = new Set(items.filter(isSwitch).flatMap((s) => s.to)); return items.filter((i) => isLight(i) && !on.has(i.id)); };
/** The rows of the schedule, numbered in order: floor, room, item, height, distances, what it controls. */
export function schedule(items, contexts) {
  const no = new Map(items.map((it, i) => [it.id, i + 1]));
  return items.map((it) => {
    const ctx = contexts[it.level], m = ctx ? measures(ctx, it) : null, t = TYPES[it.type];
    return { no: no.get(it.id), type: it.type, level: it.level, item: t.label, room: (ctx && itemRoom(ctx, it)?.name) ?? '', height: t.on === 'ceiling' ? 'ceiling' : `${it.h} mm${it.type === 'radiator' ? ' (bottom)' : ''}`,
      place: m?.corner !== undefined ? `${m.corner.toFixed(2)} m from corner` : m?.walls?.length ? `${m.walls.map((v) => v.toFixed(2)).join(' and ')} m from walls` : '', controls: (it.to ?? []).map((id) => no.get(id)).filter(Boolean).sort((a, b) => a - b).join(', '), warn: ctx ? warnings(ctx, it) : [] };
  });
}
export const storageKey = (model) => `dsg-electrics:${model?.title ?? 'house'}:${model?.state ?? 'proposed'}`;

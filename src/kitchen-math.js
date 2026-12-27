// The kitchen in other colours (ADR 0130), the part without a screen: which pieces are cupboards, worktop, splashback and handles, the colours to choose from, and how choices are kept, shared and said.
// Nothing here changes a size or a place. Choices: { wall, base, top, splash, grip }: ids from the lists below; '-': as approved although a style of the whole house has another colour.
export const FRONTS = [
  { group: 'Whites and creams', list: [['white', 'Soft white', '#ecebe6'], ['cream', 'Cream', '#ede3cf'], ['beige', 'Warm beige', '#cbbca9']] },
  { group: 'Greys', list: [['cloud', 'Pale grey', '#c9cac7'], ['charcoal', 'Charcoal', '#3d4044']] },
  { group: 'Greens', list: [['sage', 'Sage green', '#9aa58f'], ['olive', 'Olive green', '#70755a'], ['forest', 'Dark green', '#3b5144']] },
  { group: 'Blues', list: [['sky', 'Sky blue', '#b4c8d4'], ['harbour', 'Harbour blue', '#4d6b83'], ['navy', 'Dark blue', '#33425a']] },
  { group: 'Pinks', list: [['blush', 'Pale pink', '#dfc4bb'], ['rose', 'Rose pink', '#b98a82']] },
  { group: 'Black', list: [['black', 'Black', '#232426']] },
  { group: 'Wood', list: [['oak', 'Oak', '#b68c5e', 'wood'], ['walnut', 'Walnut', '#6f4f38', 'wood']] },
];
export const TOPS = [
  { group: 'Stone', list: [['white', 'White', '#f1f0ec'], ['marble', 'Light marble', '#dcdad5', 'marble'], ['nero', 'Dark marble', '#34363a', 'marble'], ['stone', 'Grey stone', '#8e8d88', 'stone'], ['black', 'Black', '#232426'], ['concrete', 'Concrete', '#a6a39d', 'concrete']] },
  { group: 'Wood', list: [['oak', 'Oak', '#b68c5e', 'wood'], ['walnut', 'Walnut', '#6f4f38', 'wood']] },
];
const plain = (...ids) => ids.map((id) => FRONTS.flatMap((g) => g.list).find((c) => c[0] === id));
export const SPLASHES = [
  { group: 'Tiles', list: [['brickwhite', 'White brick tiles', '#e9e8e3', 'brick'], ['brickgreen', 'Green brick tiles', '#7f917c', 'brick'], ['brickblue', 'Blue brick tiles', '#4a6480', 'brick'], ['squaregrey', 'Grey square tiles', '#b7b6b1', 'square']] },
  { group: 'Plain', list: plain('white', 'cream', 'cloud', 'charcoal', 'sage', 'forest', 'navy', 'blush', 'black') },
];
export const GRIPS = [{ group: 'Handles', list: [['steel', 'Steel', '#b9bcbf', 'metal'], ['black', 'Black', '#2a2b2d', 'metal'], ['brass', 'Brass', '#c0984f', 'metal']] }];
export const AS_IS = '-', MATCH = 'top', KEYS = ['wall', 'base', 'top', 'splash', 'grip'];
export const LISTS = { fronts: FRONTS, top: TOPS, splash: SPLASHES, grip: GRIPS }, listOf = (key) => LISTS[key === 'wall' || key === 'base' ? 'fronts' : key];
const BY = Object.fromEntries(Object.entries(LISTS).map(([k, l]) => [k, new Map(l.flatMap((g) => g.list).map(([id, name, hex, kind = 'plain']) => [id, { id, name, hex, kind }]))]));
export const lookOf = (key, id) => BY[key === 'wall' || key === 'base' ? 'fronts' : key]?.get(id) ?? null;
export const nameOf = (key, id) => (key === 'splash' && id === MATCH ? 'Same as the worktop' : lookOf(key, id)?.name ?? null);
/** What the older list of kitchen fronts (still used by the styles of the whole house and by older links) is called here. */
export const OLD = { kitchen_white: 'white', kitchen_cashmere: 'beige', kitchen_charcoal: 'charcoal', kitchen_navy: 'navy' };

/** Only what is known. */
export function cleanKitchen(k) { const out = {}; if (k && typeof k === 'object' && !Array.isArray(k)) for (const key of KEYS) { const v = k[key]; if (typeof v === 'string' && (v === AS_IS || (key === 'splash' && v === MATCH) || lookOf(key, v))) out[key] = v; } return out; }
/** What is shown: an id, or null (as approved). style: the colour of the fronts in the style of the whole house, or null. */
export const shown = (k, key, style = null) => { const v = k[key] ?? (key === 'wall' || key === 'base' ? style : null); return v === AS_IS ? null : v ?? null; };
/** part: fronts | top | splash | grip; scope (fronts): all | wall | base; what: an id, or null: as approved. */
export function choose(k, part, scope, what, style = null) {
  const out = { ...k }; for (const key of part !== 'fronts' ? [part] : scope === 'all' ? ['wall', 'base'] : [scope]) { if (what) out[key] = what; else if (style && part === 'fronts') out[key] = AS_IS; else delete out[key]; } return cleanKitchen(out);
}
/** The whole kitchen as approved. */
export const approved = (style = null) => (style ? { wall: AS_IS, base: AS_IS } : {});
/** For the link: w~navy;b~cream;t~oak;s~top;g~brass */
export const encodeKitchen = (k) => Object.entries(cleanKitchen(k)).map(([key, v]) => `${key[0]}~${v === AS_IS ? 'as' : v}`).join(';');
export const decodeKitchen = (s) => cleanKitchen(Object.fromEntries(String(s ?? '').slice(0, 200).split(';').map((t) => t.split('~')).filter((p) => p.length === 2).map(([c, v]) => [KEYS.find((key) => key[0] === c), v === 'as' ? AS_IS : v])));
/** The lines for a message: ['Kitchen cupboards: all units dark blue', 'Worktop: oak']. */
export function sayKitchen(k, style = null) {
  const is = Object.fromEntries(KEYS.map((key) => [key, shown(cleanKitchen(k), key, style)])), n = (key) => nameOf(key, is[key])?.toLowerCase(), out = [];
  if (is.wall && is.wall === is.base) out.push(`Kitchen cupboards: all units ${n('wall')}`); else if (is.wall || is.base) out.push(`Kitchen cupboards: ${[is.wall && `wall units ${n('wall')}`, is.base && `base units ${n('base')}`].filter(Boolean).join(', ')}`);
  if (is.top) out.push(`Worktop: ${n('top')}`); if (is.splash) out.push(`Splashback: ${n('splash')}`); if (is.grip) out.push(`Handles: ${n('grip')}`); return out;
}
/** The same as rows of a table, one short value each: [{ label: 'Kitchen cupboards', value: 'dark blue' }]; one row 'As designed' when nothing was changed. */
export function kitchenRows(k, style = null) {
  const is = (key) => nameOf(key, shown(cleanKitchen(k), key, style)), units = is('wall') === is('base') ? [['Kitchen cupboards', is('wall')]] : [['Kitchen wall units', is('wall') ?? 'As designed'], ['Kitchen base units', is('base') ?? 'As designed']];
  const rows = [...units, ['Kitchen worktop', is('top')], ['Kitchen splashback', is('splash')], ['Kitchen handles', is('grip')]].filter(([, v]) => v).map(([label, value]) => ({ label, value }));
  return rows.length ? rows : [{ label: 'Kitchen', value: 'As designed' }];
}

// ---- where the parts are
const UNITS = new Set(['base', 'wall', 'tall', 'sink', 'hob', 'corner', 'end_panel', 'filler', 'appliance']);
/** Which part a piece of the kitchen is, or null (an oven, the sink, the hob, the fridge). */
export const partOf = (item) => { const r = item?.kitchen?.role; return !r ? null : UNITS.has(r) ? 'fronts' : r === 'worktop' || r === 'upstand' ? 'top' : /splashback/.test(item.asset) ? 'splash' : null; };
const mm = (v) => v / 1000;
/** A box round some parts of a piece, as it stands: { at: [x, z], way: [x, z] (along the run), half: [along, out], y: [from, to] }. */
export function boxOf(item, parts, whole = null) {
  if (!parts.length) return null; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], sx = item.scale_x || 1; for (const p of parts) { const a = [p.at[0] - p.size[0] / 2, p.at[1] - p.size[1] / 2, p.at[2]], b = [p.at[0] + p.size[0] / 2, p.at[1] + p.size[1] / 2, p.at[2] + p.size[2]]; for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], a[i]); hi[i] = Math.max(hi[i], b[i]); } }
  if (whole) { lo[0] = Math.min(lo[0], -whole / 2); hi[0] = Math.max(hi[0], whole / 2); }
  const t = ((item.rotation_deg || 0) * Math.PI) / 180, way = [Math.cos(t), -Math.sin(t)], out = [Math.sin(t), Math.cos(t)], a = mm((lo[0] + hi[0]) / 2) * sx, o = -mm((lo[1] + hi[1]) / 2);
  return { at: [item.position[0] + way[0] * a + out[0] * o, item.position[2] + way[1] * a + out[1] * o], way, half: [mm((hi[0] - lo[0]) / 2) * sx, mm((hi[1] - lo[1]) / 2)], y: [item.position[1] + mm(lo[2]), item.position[1] + mm(hi[2])] };
}
// ---- where to stand to choose its colours
const crosses = (p, q, a, b) => { const s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); return s(p, q, a) * s(p, q, b) < 0 && s(a, b, p) * s(a, b, q) < 0; };
const within = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c; } return c; };
const awayFrom = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t); };
const edges = (poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);
/** The cupboards seen from p, looking along dir ([x, z], length 1) with this much to either side (radians): [{ at, worth }]; near and from the front counts most, behind a wall not at all. */
export function cupboardsSeen(p, dir, side, fronts, walls) {
  const out = []; for (const f of fronts) { const d = [f.at[0] - p[0], f.at[1] - p[1]], far = Math.hypot(...d); if (far < 0.5 || (d[0] * dir[0] + d[1] * dir[1]) / far < Math.cos(side)) continue; const flat = -(d[0] * f.out[0] + d[1] * f.out[1]) / far; if (flat <= 0.05 || walls.some((w) => edges(w).some(([a, b]) => crosses(p, f.at, a, b)))) continue; out.push({ at: f.at, worth: flat * Math.min(1, 2.4 / far) }); } return out;
}
/** Everything needed to look for a place: the middle of every cupboard's front, the floor of the room, its walls, and what stands on the floor. */
export function kitchenPlan(furniture, minimap, level, room) {
  const A = furniture.assets, here = furniture.items.filter((i) => i.room === room), fronts = here.filter((i) => partOf(i) === 'fronts' && !['end_panel', 'filler'].includes(i.kitchen.role) && A[i.asset]?.dims).map((i) => { const t = ((i.rotation_deg || 0) * Math.PI) / 180, out = [Math.sin(t), Math.cos(t)], deep = mm(A[i.asset].dims[1] / 2); return { at: [i.position[0] + out[0] * deep, i.position[2] + out[1] * deep], out }; });
  const things = here.filter((i) => A[i.asset]?.dims?.[2] > 60 && !['wall', 'light'].includes(i.kitchen?.role) && i.position[1] >= 0 && !(A[i.asset].parts ?? []).every((p) => p.at[2] > 1200)).map((i) => boxOf(i, [{ at: [0, 0, 0], size: A[i.asset].dims }])), plan = minimap?.levels?.[level];
  return { fronts, things, floor: plan?.rooms.find((r) => r.id === room)?.polys ?? [], walls: plan?.walls ?? [] };
}
/** The place in the room, and the way to look, with the most of the kitchen in view; null when there is none. Free floor only: 0.4 m from walls, 0.35 m from furniture. */
export function placeFor({ fronts, things, floor, walls }, side = 0.5, step = 0.25) {
  const pts = floor.flat(); if (!fronts.length || !pts.length) return null; const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]), mid = [0, 1].map((k) => fronts.reduce((s, f) => s + f.at[k], 0) / fronts.length); let best = null;
  const free = (p) => floor.some((q) => within(p, q)) && !walls.some((w) => within(p, w) || edges(w).some(([a, b]) => awayFrom(p, a, b) < 0.4)) && !things.some((b) => { const d = [p[0] - b.at[0], p[1] - b.at[1]], a = Math.abs(d[0] * b.way[0] + d[1] * b.way[1]) - b.half[0], o = Math.abs(-d[0] * b.way[1] + d[1] * b.way[0]) - b.half[1]; return Math.hypot(Math.max(a, 0), Math.max(o, 0)) < 0.35; });
  for (let x = Math.min(...xs) + step; x < Math.max(...xs); x += step) for (let z = Math.min(...zs) + step; z < Math.max(...zs); z += step) {
    const p = [x, z]; if (Math.hypot(x - mid[0], z - mid[1]) > 6 || !free(p)) continue; const all = cupboardsSeen(p, [1, 0], Math.PI, fronts, walls); if (!all.length) continue;
    for (const { at } of all) { const d = [at[0] - x, at[1] - z], l = Math.hypot(...d), dir = [d[0] / l, d[1] / l], seen = all.filter((f) => { const e = [f.at[0] - x, f.at[1] - z]; return (e[0] * dir[0] + e[1] * dir[1]) / Math.hypot(...e) >= Math.cos(side); }), worth = seen.reduce((s, f) => s + f.worth, 0); if (!best || worth > best.worth + 1e-6) best = { at: p, dir, worth, seen: seen.length }; }
  }
  return best && { ...best, of: fronts.length };
}
/** Boxes that continue each other become one. */
export function joined(boxes, gap = 0.12) {
  const list = boxes.map((b) => ({ ...b }));
  for (let again = true; again;) { again = false; for (let i = 0; i < list.length && !again; i++) for (let j = i + 1; j < list.length && !again; j++) {
    const p = list[i], q = list[j], d = [q.at[0] - p.at[0], q.at[1] - p.at[1]], a = d[0] * p.way[0] + d[1] * p.way[1], o = d[0] * -p.way[1] + d[1] * p.way[0]; if (p.way[0] * q.way[0] + p.way[1] * q.way[1] < 0.999 || Math.abs(o) > 0.02 || Math.abs(p.half[1] - q.half[1]) > 0.02 || Math.abs(a) - p.half[0] - q.half[0] > gap || p.y[0] > q.y[1] || q.y[0] > p.y[1]) continue;
    const from = Math.min(-p.half[0], a - q.half[0]), to = Math.max(p.half[0], a + q.half[0]), m = (from + to) / 2; list[i] = { at: [p.at[0] + p.way[0] * m, p.at[1] + p.way[1] * m], way: p.way, half: [(to - from) / 2, Math.max(p.half[1], q.half[1])], y: [Math.min(p.y[0], q.y[0]), Math.max(p.y[1], q.y[1])] }; list.splice(j, 1); again = true;
  } } return list;
}
/** furniture: the manifest's; finishes: its finishes. null: a house without a kitchen made of units. */
export function kitchenOf(furniture, finishes) {
  const items = (furniture?.items ?? []).filter((i) => i.kitchen), A = furniture?.assets ?? {}, family = (p) => finishes?.[p.material]?.family, use = { fronts: new Set(), top: new Set(), splash: new Set(), grip: new Set() }, walls = [], grips = [], tops = [], all = [];
  for (const it of items) {
    const parts = A[it.asset]?.parts ?? [], part = partOf(it), dims = A[it.asset]?.dims; if (!part || !dims) continue; const whole = boxOf(it, [{ at: [0, 0, 0], size: dims }]); all.push(whole);
    if (part === 'splash') { for (const p of parts) use.splash.add(p.material); continue; } if (part === 'top') { for (const p of parts) if (family(p) === 'worktop') use.top.add(p.material); if (it.kitchen.role === 'worktop') tops.push(whole); continue; }
    const fronts = parts.filter((p) => family(p) === 'cabinet'); if (!fronts.length) continue; for (const p of fronts) use.fronts.add(p.material); if (it.kitchen.role === 'wall') walls.push(boxOf(it, fronts, dims[0]));
    const face = Math.min(...fronts.map((p) => p.at[1] - p.size[1] / 2)), mine = parts.filter((p) => family(p) === 'metal' && p.at[1] < face); if (mine.length) { for (const p of mine) use.grip.add(p.material); grips.push(boxOf(it, mine, dims[0])); }
  }
  if (!use.fronts.size) return null; const e = (b, k) => Math.abs(b.way[k]) * b.half[0] + Math.abs(b.way[1 - k]) * b.half[1], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of all) { lo[0] = Math.min(lo[0], b.at[0] - e(b, 0)); hi[0] = Math.max(hi[0], b.at[0] + e(b, 0)); lo[2] = Math.min(lo[2], b.at[1] - e(b, 1)); hi[2] = Math.max(hi[2], b.at[1] + e(b, 1)); lo[1] = Math.min(lo[1], b.y[0]); hi[1] = Math.max(hi[1], b.y[1]); }
  return { items, use, room: items[0].room, walls: joined(walls), grips: joined(grips), tops: joined(tops), lo: lo.map((x) => x - 0.06), hi: hi.map((x) => x + 0.06), top: Math.max(...tops.map((b) => b.y[1]), lo[1]) };
}
export const inside = (b, x, y, z, more = 0.006) => { const d = [x - b.at[0], z - b.at[1]], a = d[0] * b.way[0] + d[1] * b.way[1], o = -d[0] * b.way[1] + d[1] * b.way[0]; return Math.abs(a) <= b.half[0] + more && Math.abs(o) <= b.half[1] + more && y >= b.y[0] - more && y <= b.y[1] + more; };

// ---- patterns: around 1, so that a surface is on average as dark as its sample. The same steps as in the shader (kitchenpaint.js); here they draw the samples.
export const KIND = { plain: 1, wood: 2, marble: 3, stone: 4, concrete: 5, brick: 6, square: 7, metal: 1 };
const fract = (x) => x - Math.floor(x), mix = (a, b, t) => a + (b - a) * t, step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031); const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fract((a + b) * c); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return mix(mix(hash(i, j), hash(i + 1, j), f), mix(hash(i, j + 1), hash(i + 1, j + 1), f), g); };
const cloud = (x, y) => noise(x, y) * 0.5 + noise(x * 2.03 + 7.1, y * 2.03 + 3.7) * 0.27 + noise(x * 4.1 + 1.3, y * 4.1 + 9.2) * 0.15 + noise(x * 8.3 + 5.5, y * 8.3 + 2.9) * 0.08;
/** a: along the grain or the run, b: across it (metres). light: is the sample a pale one? -> [how much of the colour, how much grey (0.5 linear) goes in] */
export function pattern(kind, a, b, light) {
  if (kind === 'wood') { const w = noise(a * 1.1, b * 7) - 0.5, ring = Math.sin((b * 46 + w * 7 + noise(a * 0.7 + 3, b * 2.2) * 9) * 2); return [1 + ring * 0.055 + (noise(a * 5, b * 420) - 0.5) * 0.26 + (noise(a * 1.6 + 9, b * 95) - 0.5) * 0.24, 0]; }
  if (kind === 'marble') { const x = a * 2.1, y = b * 2.1, q = cloud(x + 3.1, y + 1.7), v = 1 - step(0, 0.055, Math.abs(cloud(x * 1.3 + q * 2.4, y * 1.3 - q * 1.9) - 0.5)), t = 1 - step(0, 0.03, Math.abs(cloud(x * 3 - q, y * 3 + q * 2) - 0.5)); return light ? [1.03 + (q - 0.5) * 0.16 - v * 0.20 - t * 0.09, 0] : [0.7 + (q - 0.5) * 0.5, v * 0.16 + t * 0.05]; }
  if (kind === 'stone') return [1 + (cloud(a * 9, b * 9) - 0.5) * 0.22 + (noise(a * 310, b * 310) - 0.5) * 0.34, 0];
  if (kind === 'concrete') return [1 + (cloud(a * 3.2, b * 3.2) - 0.5) * 0.30 + (noise(a * 140, b * 140) - 0.5) * 0.06, 0];
  return [1, 0];
}
export const TILE = { brick: [0.15, 0.075], square: [0.1, 0.1] }, JOINT = 0.003;
/** A sample as dots: size w x h, wide: how many metres it shows. -> Uint8ClampedArray RGBA */
export function sample(look, w, h, wide = 0.45) {
  const lin = [1, 3, 5].map((i) => { const v = parseInt(look.hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }), light = lin[1] > 0.3, out = new Uint8ClampedArray(w * h * 4), put = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), t = TILE[look.kind];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = ((i + 0.5) / w) * wide, b = ((j + 0.5) / w) * wide; let c = lin; if (t) { const row = Math.floor(b / t[1]), x = a / t[0] + (look.kind === 'brick' ? 0.5 * (((row % 2) + 2) % 2) : 0), e = Math.min(fract(x), 1 - fract(x)) * t[0], f = Math.min(fract(b / t[1]), 1 - fract(b / t[1])) * t[1]; const gap = Math.min(e, f) < JOINT / 2 + wide / w / 4, tone = 0.95 + 0.1 * hash(Math.floor(x), row); c = gap ? (light ? [0.45, 0.44, 0.42] : [0.5, 0.49, 0.47]) : lin.map((q) => q * tone); }
    else if (look.kind === 'metal') { const s = 0.75 + 0.5 * step(0, 1, Math.abs(j / h - 0.35) < 0.18 ? 1 : 0.3); c = lin.map((q) => q * s); } else { const [m, g] = pattern(look.kind, look.kind === 'wood' ? b * 1.4 + 0.3 : a, look.kind === 'wood' ? a : b, light); c = lin.map((q) => q * m + g * 0.5); }
    out.set([put(c[0]), put(c[1]), put(c[2]), 255], (j * w + i) * 4);
  }
  return out;
}

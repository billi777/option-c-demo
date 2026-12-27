// Furniture layout maths (ADR 0052). Pure (no DOM, no Three.js): footprints, collisions, placement rules and the Option 2 file format.
// Everything is in the viewer's frame: x, z in metres on the floor plane, rotation about the vertical axis in degrees (as Three.js rotation.y).
import { cleanWalls } from './wallpaint-math.js';
import { cleanKitchen } from './kitchen-math.js';
export const FORMAT = 'dsg-layout/1';
export const STEP_DEG = 15;
const DEG = Math.PI / 180;
/** Local (x, z) rotated as Three.js rotation.y does. */
export const rotXZ = (x, z, deg) => { const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG); return [x * c + z * s, -x * s + z * c]; };
/** The 4 corners of a local bounding box {minX,maxX,minZ,maxZ} placed at pos [x, z] with a rotation (and an x scale). */
export function corners(bb, pos, rotDeg = 0, sx = 1) {
  return [[bb.minX * sx, bb.minZ], [bb.maxX * sx, bb.minZ], [bb.maxX * sx, bb.maxZ], [bb.minX * sx, bb.maxZ]]
    .map(([x, z]) => { const [rx, rz] = rotXZ(x, z, rotDeg); return [pos[0] + rx, pos[1] + rz]; });
}
export const centroid = (q) => [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length];
/** The same shape pulled in towards its centre by `m` metres on every side (tolerance for things that touch). */
export function inset(q, m) {
  const c = centroid(q);
  return q.map((p) => { const dx = p[0] - c[0], dz = p[1] - c[1], l = Math.hypot(dx, dz) || 1; return [p[0] - (dx / l) * m, p[1] - (dz / l) * m]; });
}
const axes = (q) => [[q[1][0] - q[0][0], q[1][1] - q[0][1]], [q[3][0] - q[0][0], q[3][1] - q[0][1]]].map(([x, z]) => { const l = Math.hypot(x, z) || 1; return [-z / l, x / l]; });
const project = (q, a) => { let lo = Infinity, hi = -Infinity; for (const p of q) { const d = p[0] * a[0] + p[1] * a[1]; lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
/** Separating-axis overlap of two rectangles: 0 when apart, else the smallest push-out distance (metres). */
export function overlapDepth(a, b) {
  let min = Infinity;
  for (const ax of [...axes(a), ...axes(b)]) {
    const [a0, a1] = project(a, ax), [b0, b1] = project(b, ax);
    const o = Math.min(a1, b1) - Math.max(a0, b0);
    if (o <= 0) return 0;
    min = Math.min(min, o);
  }
  return min;
}
export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}
export const nearPoly = (p, poly, tol) => poly.some((a, i) => distToSeg(p, a, poly[(i + 1) % poly.length]) <= tol);
const ccw = (a, b, c) => (c[1] - a[1]) * (b[0] - a[0]) > (b[1] - a[1]) * (c[0] - a[0]);
export const segCross = (a, b, c, d) => ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
/** Does a rectangle overlap a polygon (edges cross, or one is inside the other)? */
export function quadHitsPoly(q, poly) {
  for (let i = 0; i < 4; i++) for (let j = 0; j < poly.length; j++) if (segCross(q[i], q[(i + 1) % 4], poly[j], poly[(j + 1) % poly.length])) return true;
  return q.some((p) => pointInPoly(p, poly)) || poly.some((p) => pointInPoly(p, q));
}
const inAnyRoom = (p, rooms, tol) => rooms.some((poly) => pointInPoly(p, poly) || nearPoly(p, poly, tol));

/**
 * Can this footprint stand here? `lv` = { rooms: [polygon], walls: [polygon], stairs: [polygon], doors: [rectangle] } of the item's floor;
 * `others` = [{ id, quad }] other furniture footprints on that floor. Returns { ok: true } or { ok: false, reason, with }.
 * tol: the slack for surfaces that touch (a chair against a wall); slack: the overlap a tucked-in chair or a rug is allowed.
 */
export function checkPlacement(quad, lv, others = [], { tol = 0.03, slack = 0.06 } = {}) {
  const mids = quad.map((p, i) => [(p[0] + quad[(i + 1) % 4][0]) / 2, (p[1] + quad[(i + 1) % 4][1]) / 2]);
  if (lv.rooms.length && ![...quad, ...mids, centroid(quad)].every((p) => inAnyRoom(p, lv.rooms, tol))) return { ok: false, reason: 'outside the rooms' };
  const core = inset(quad, tol);
  for (const w of lv.walls ?? []) if (quadHitsPoly(core, w)) return { ok: false, reason: 'in a wall' };
  for (const s of lv.stairs ?? []) if (quadHitsPoly(core, s)) return { ok: false, reason: 'on the stairs' };
  for (const d of lv.doors ?? []) if (overlapDepth(core, d) > 0) return { ok: false, reason: 'blocking a doorway' };
  for (const o of others) { const d = overlapDepth(quad, o.quad); if (d > slack) return { ok: false, reason: 'overlapping other furniture', with: o.id }; }
  return { ok: true };
}
/** Doorway clearance rectangles from the manifest's openings: the opening's width, 0.45 m each side of its plane. */
export function doorRects(openings, levelId, half = 0.45) {
  return (openings ?? []).filter((o) => o.level === levelId && (o.type === 'door' || o.type === 'opening')).map((o) => {
    const n = o.normal ?? [0, 0, 1], t = [-n[2], n[0]], w = (o.width_m ?? 0.8) / 2, c = [o.center[0], o.center[2]];
    return [[c[0] - t[0] * w - n[0] * half, c[1] - t[1] * w - n[2] * half], [c[0] + t[0] * w - n[0] * half, c[1] + t[1] * w - n[2] * half],
      [c[0] + t[0] * w + n[0] * half, c[1] + t[1] * w + n[2] * half], [c[0] - t[0] * w + n[0] * half, c[1] - t[1] * w + n[2] * half]];
  });
}

// ---- what can be moved
const MOVABLE_CATEGORIES = new Set(['bedroom', 'living', 'dining', 'storage', 'decor', 'utility']);
/** A catalogue asset the visitor may move or swap in: free-standing furniture, not fitted, not wall or ceiling mounted. */
export const assetMovable = (a) => !!a?.choice || !!a && !a.fixed && !a.mount && MOVABLE_CATEGORIES.has(a.category);
/** A placed item may be moved when its asset is movable and it stands on the floor of its own level, `floorY` high (so pendants, curtains and artwork stay put). */
export const itemMovable = (it, assets, floorY = 0) => assetMovable(assets?.[it.asset]) && (it.position?.[1] ?? 0) - floorY < 0.25 && !it.external?.fixed;

// ---- Option 2 file
/** layout: { format, name, model: {title, state}, items: { id: { x, z, rot, asset?, deleted? } }, own: [own item] (ADR 0079) } */
export function newLayout(name, model) { return { format: FORMAT, name, model, items: {}, own: [], walls: {}, kitchen: {} }; }
export function parseLayout(text, knownIds = null, knownAssets = null) {
  let doc; try { doc = JSON.parse(text); } catch { return { error: 'This is not a layout file (it is not valid JSON).' }; }
  if (!doc || doc.format !== FORMAT || typeof doc.items !== 'object' || doc.items === null) return { error: 'This is not a Digital Showhome layout file.' };
  const items = {}, ignored = [];
  for (const [id, v] of Object.entries(doc.items)) {
    const bad = !v || typeof v !== 'object' || (v.deleted !== true && !(Number.isFinite(v.x) && Number.isFinite(v.z) && Number.isFinite(v.rot)))
      || (v.asset != null && typeof v.asset !== 'string') || (knownIds && !knownIds.has(id)) || (v.asset && knownAssets && !knownAssets.has(v.asset));
    if (bad) { ignored.push(id); continue; }
    items[id] = v.deleted === true ? { deleted: true } : { x: Math.round(v.x * 1000) / 1000, z: Math.round(v.z * 1000) / 1000, rot: ((Math.round(v.rot) % 360) + 360) % 360, ...(v.asset ? { asset: v.asset } : {}), ...(tintOf(v.tint) ?? {}) };
  }
  return { layout: { format: FORMAT, name: typeof doc.name === 'string' && doc.name ? doc.name.slice(0, 60) : 'Option 2', model: doc.model ?? null, items, own: ownList(doc.own), walls: cleanWalls(doc.walls), kitchen: cleanKitchen(doc.kitchen) }, ignored };
}
/** Colours chosen for a piece (ADR 0122): { finish: '#rrggbb' }, only well-formed ones. */
const tintOf = (t) => { const e = t && typeof t === 'object' ? Object.entries(t).filter(([k, v]) => /^\w{1,40}$/.test(k) && /^#[0-9a-f]{6}$/i.test(v)).slice(0, 6) : []; return e.length ? { tint: Object.fromEntries(e) } : null; };
export const layoutChanges = (layout) => Object.keys(layout?.items ?? {}).length + Object.keys(layout?.walls ?? {}).length + Object.keys(layout?.kitchen ?? {}).length;
export const stepRot = (deg, dir) => ((Math.round(deg / STEP_DEG) * STEP_DEG + dir * STEP_DEG) % 360 + 360) % 360;
/** The storage key for a property's saved layout: its title and state only (no address or personal data). */
export const storageKey = (model) => `dsg-layout:${model?.title ?? 'house'}:${model?.state ?? 'proposed'}`;

// ---- "Will my furniture fit?" (ADR 0079): the visitor's own items, plain labelled boxes. { name, w, d, h (cm), level, x, z (m), rot (deg) }
export const OWN_MAX = 12;
const OWN_LEVEL = /^[\w.-]{1,32}$/;
/** A short plain name: letters, digits, spaces and . , ' ( ) & - only; at most 30 characters. */
export const ownName = (s) => (String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N} .,'()&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim() || 'My item');
const cm = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 5 && n <= 600 ? n : null; };
/** A checked own item, or null. Sizes are whole centimetres from 5 to 600; position to the centimetre; rotation 0-359. */
export function ownItem(o) {
  if (!o || typeof o !== 'object') return null;
  const w = cm(o.w), d = cm(o.d), h = cm(o.h), x = Number(o.x), z = Number(o.z), rot = Number(o.rot ?? 0);
  if (w === null || d === null || h === null || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(rot) || !OWN_LEVEL.test(o.level ?? '')) return null;
  return { name: ownName(o.name), w, d, h, level: o.level, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, rot: ((Math.round(rot) % 360) + 360) % 360 };
}
export const ownList = (list) => (Array.isArray(list) ? list.map(ownItem).filter(Boolean).slice(0, OWN_MAX) : []);
/** The local box of an own item (metres), in the same shape as a furniture asset's. */
export const ownBox = (o) => ({ minX: -o.w / 200, maxX: o.w / 200, minZ: -o.d / 200, maxZ: o.d / 200, h: o.h / 100, y0: 0 });
/** Share link form: name~w~d~h~level~x~z~rot, items joined by ';' (the name cannot hold either separator). */
export const encodeOwn = (list) => ownList(list).map((o) => [o.name, o.w, o.d, o.h, o.level, o.x, o.z, o.rot].join('~')).join(';');
export const decodeOwn = (s) => ownList(String(s ?? '').split(';').filter(Boolean).map((t) => {
  const [name, w, d, h, level, x, z, rot, extra] = t.split('~');
  return extra === undefined ? { name, w, d, h, level, x, z, rot } : null;
}));

/** The room (of [{ id, polys }]) a point on the plan is in, or null. */
export const roomOn = (rooms, x, z) => (rooms ?? []).find((r) => (r.polys ?? []).some((p) => pointInPoly([x, z], p)))?.id ?? null;
/** Someone walking moves a piece about in its own room or into the one they stand in, never through a wall into another (ADR 0108). */
export const mayGo = (rooms, from, to, here) => { const r = roomOn(rooms, ...to); return !!r && (r === roomOn(rooms, ...from) || r === here); };

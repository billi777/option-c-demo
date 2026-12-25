// "Tap a piece, choose another" (ADR 0122), the part without a browser: which pieces are offered, where they stand, what stands on them, and the short form for a link.
import { rotXZ, pointInPoly } from './layout-math.js';

export const PREFIX = 'choice:', INDEX = 'dsg-choices/1';
const HEX = /^#[0-9a-f]{6}$/i, NAME = /^[a-z0-9_]{1,40}$/i, ID = /^[\w.-]{1,64}$/, ASSET = /^(?:choice:)?[\w.-]{1,64}$/;
const CATEGORY = { sofa: 'living', armchair: 'living', coffee_table: 'living', rug: 'decor', art: 'decor', lamp: 'lighting', floor_lamp: 'lighting', dining_chair: 'dining', bed: 'bedroom', bedside: 'bedroom' };
/** Kinds that carry on holding what stood on the piece before (a lamp, a tray); on the others it goes. */
export const HOLDS = new Set(['coffee_table', 'bedside']);
/** Kinds with a back that belongs at the wall: they are lined up by it, not by their middle. */
export const BACKED = new Set(['sofa', 'armchair', 'bed', 'bedside', 'art']);

/** What a kind is called in a sentence ("55 cm between the sofa and the coffee table"). */
const CALLED = { sofa: 'sofa', armchair: 'armchair', coffee_table: 'coffee table', rug: 'rug', art: 'picture', lamp: 'lamp', floor_lamp: 'floor lamp', plant: 'plant', dining_chair: 'dining chair', bed: 'bed', bedside: 'bedside table' };

/** A choice as a piece of the viewer's furniture list: its boxes stand for it where a shape is needed at once. */
export function assetOf(id, p) {
  const parts = p.boxes.map(([x, y, z, w, h, d]) => ({ shape: 'box', material: 'fabric_light_grey', at: [x * 1000, -z * 1000, (y - h) * 1000], size: [w * 2000, d * 2000, h * 2000] })), [w, d, h] = p.size_mm.map((v) => v / 1000);
  return { id: PREFIX + id, label: p.name, called: CALLED[p.kind.replace(/^plant_.*/, 'plant')] ?? null, category: CATEGORY[p.kind] ?? 'decor', kind: p.kind, choice: id, dims: p.size_mm, parts, bb: { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, h, y0: 0 } };
}
/** The kinds a visitor may choose from instead of an approved piece: [{ id, label, pieces }]. */
export const offered = (index, asset) => (index?.kinds ?? []).filter((k) => k.for.includes(asset));
/** Where a new piece's middle goes when the old one stood at [x, z]: its back stays where the old back was. */
export function lineUp(from, to, [x, z], rot, backed) { const [dx, dz] = backed ? rotXZ(0, from.minZ - to.minZ, rot) : [0, 0]; return [Math.round((x + dx) * 1000) / 1000, Math.round((z + dz) * 1000) / 1000]; }
/** Places to try, nearest first: in place, then a little to the front, the sides and the back. */
export function tries([x, z], rot, far = 0.3, step = 0.05) {
  const out = []; for (let a = -far; a <= far + 1e-9; a += step) for (let b = -far; b <= far + 1e-9; b += step) { const l = Math.hypot(a, b); if (l <= far + 1e-9) out.push([l, a, b]); }
  return out.sort((p, q) => p[0] - q[0] || q[2] - p[2] || p[1] - q[1]).map(([, a, b]) => { const [dx, dz] = rotXZ(a, b, rot); return [Math.round((x + dx) * 1000) / 1000, Math.round((z + dz) * 1000) / 1000]; });
}
/**
 * What stands on a piece goes along with it. base: { was: { x, z, rot, y, bb }, now: null (gone) or { x, z, rot, bb, holds } }; rider: { x, y, z, rot, foot } (foot: its lowest point above the floor of the base).
 * -> null (it does not stand on it), { deleted: true } or { x, y, z, rot }
 */
export function ride({ was, now, quad }, rider) {
  const top = was.bb.y0 + was.bb.h; if (!pointInPoly([rider.x, rider.z], quad) || rider.foot < 0.15 || rider.foot > top + 0.06) return null; if (!now) return { deleted: true };
  const back = rotXZ(rider.x - was.x, rider.z - was.z, -was.rot), same = now.bb === was.bb; let dy = 0;
  if (!same) { if (!now.holds || rider.foot < top - 0.08) return { deleted: true }; const b = now.bb; if (back[0] < b.minX + 0.04 || back[0] > b.maxX - 0.04 || back[1] < b.minZ + 0.04 || back[1] > b.maxZ - 0.04) return { deleted: true }; dy = b.y0 + b.h - top; }
  const [dx, dz] = rotXZ(back[0], back[1], now.rot), r = (v) => Math.round(v * 1000) / 1000; return { x: r(now.x + dx), y: r(rider.y + dy), z: r(now.z + dz), rot: (((rider.rot + now.rot - was.rot) % 360) + 360) % 360 };
}
/** Chosen colours: { finish: '#rrggbb' }, checked; null when there is nothing. */
export function cleanTint(t) { const e = t && typeof t === 'object' ? Object.entries(t).filter(([k, v]) => NAME.test(k) && HEX.test(v)).slice(0, 6) : []; return e.length ? Object.fromEntries(e.map(([k, v]) => [k, v.toLowerCase()])) : null; }

// ---- the short form in a link: id~x~z~turn~piece~finish.rrggbb.finish.rrggbb, or id~- for a piece that was taken away; joined by ';'
export const encodeFurniture = (items) => Object.entries(items ?? {}).filter(([id]) => ID.test(id)).map(([id, v]) => (v.deleted ? `${id}~-` : [id, v.x, v.z, v.rot, v.asset ?? '', Object.entries(cleanTint(v.tint) ?? {}).map(([k, c]) => `${k}.${c.slice(1)}`).join('.')].join('~').replace(/~+$/, ''))).join(';');
export function decodeFurniture(s) {
  const out = {}; for (const t of String(s ?? '').slice(0, 9000).split(';').filter(Boolean).slice(0, 200)) {
    const [id, x, z, rot, asset, tint, extra] = t.split('~'); if (!ID.test(id ?? '') || extra !== undefined) continue; if (x === '-' && z === undefined) { out[id] = { deleted: true }; continue; }
    const n = [x, z, rot].map((v) => (v === undefined || v === '' ? NaN : Number(v))); if (!n.every((v) => Number.isFinite(v) && Math.abs(v) < 1000) || (asset && !ASSET.test(asset))) continue;
    const c = (tint ?? '').split('.'), pairs = {}; for (let i = 0; i + 1 < c.length; i += 2) pairs[c[i]] = `#${c[i + 1]}`; const clean = cleanTint(pairs);
    out[id] = { x: n[0], z: n[1], rot: ((Math.round(n[2]) % 360) + 360) % 360, ...(asset ? { asset } : {}), ...(clean ? { tint: clean } : {}) };
  } return out;
}
/** What the pointer's piece is called in a message: 'Sofa in Living room 1: Slim arms, 3 seats (Sage)'. rows: [{ kind, room, name, colours, gone, moved }] */
export const sayFurniture = (rows) => rows.map((r) => `${r.what}${r.room ? ` in ${r.room}` : ''}: ${r.gone ? 'taken away' : r.name ? `${r.name}${r.colours?.length ? ` (${r.colours.join(', ')})` : ''}` : 'moved'}`);

// Comment pins (ADR 0054). Pure (no DOM, no Three.js): the pin record, the file format and merging. Pins live in this browser; export / import moves them
// between people. A backend for shared comments is only proposed (docs/proposals/shared-comments-backend.md), not built.
export const FORMAT = 'dsg-comments/1';
export const MAX_TEXT = 500;
export const storageKey = (model) => `dsg-comments:${model?.title ?? 'house'}:${model?.state ?? 'proposed'}`;
const finite3 = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

/** A new pin: `view` is the share-link view state at the moment of placing (camera, floor, lighting); `point` the 3D point clicked. */
export function newPin({ text, author = '', point, level = null, view = null, now = new Date().toISOString(), seq = 1 }) {
  return { id: `c${now.replace(/\D/g, '').slice(0, 14)}-${seq}`, text: clean(text, MAX_TEXT), author: clean(author, 40), created: now, resolved: false,
    level, point: point.map((v) => Math.round(v * 1000) / 1000), view };
}
export const validPin = (p) => !!p && typeof p.id === 'string' && p.id.length > 0 && p.id.length < 64 && clean(p.text, MAX_TEXT).length > 0 && finite3(p.point);

/** Read a comments file. Returns { pins, ignored } or { error }. Unknown or malformed pins are ignored and counted, never repaired. */
export function parseComments(text) {
  let doc; try { doc = JSON.parse(text); } catch { return { error: 'This is not a comments file (it is not valid JSON).' }; }
  if (!doc || doc.format !== FORMAT || !Array.isArray(doc.pins)) return { error: 'This is not a Digital Showhome comments file.' };
  const pins = []; let ignored = 0;
  for (const p of doc.pins) {
    if (!validPin(p)) { ignored++; continue; }
    pins.push({ id: p.id, text: clean(p.text, MAX_TEXT), author: clean(p.author, 40), created: typeof p.created === 'string' ? p.created.slice(0, 32) : '', resolved: p.resolved === true,
      level: typeof p.level === 'string' ? p.level.slice(0, 20) : null, point: p.point.map(Number), view: p.view && typeof p.view === 'object' ? p.view : null });
  }
  return { pins, ignored };
}
/** Merge imported pins into the current ones by id (an existing pin is kept as it is). */
export function mergePins(current, incoming) {
  const have = new Set(current.map((p) => p.id)); let added = 0, skipped = 0;
  const out = [...current];
  for (const p of incoming) { if (have.has(p.id)) skipped++; else { out.push(p); have.add(p.id); added++; } }
  return { pins: out, added, skipped };
}
export const toDoc = (model, pins) => ({ format: FORMAT, model: { title: model?.title ?? 'house', state: model?.state ?? 'proposed' }, pins });
export const fmtWhen = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

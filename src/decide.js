// The decisions checklist (ADR 0091): what the client has to choose, by part of the house, made from the Design choices the house offers. Each is not decided, chosen (it differs from
// the approved design) or "happy as designed". Kept in this browser only; without storage it works until the page closes. The top half is pure (runs in Node).
import { kindOf } from './electrics-math.js';
import { deviceStorage } from './store.js';

const PLACES = [['living', 'Living areas'], ['kitchen', 'Kitchen'], ['bath', 'Bathrooms and utility'], ['outside', 'Outside']];
/** Where a choice belongs: 'living' | 'kitchen' | 'bath' | 'outside', or null when it is not a decision (quality, how much furniture shows). */
export function placeOf(opt) {
  const [kind, v] = Object.entries(opt.target ?? {})[0] ?? [];
  if (kind === 'furniture' || kind === 'quality') return null;
  if (kind === 'exterior' || kind === 'site' || kind === 'solar' || (kind === 'surface' && v === 'window_frame')) return 'outside';
  return kind === 'recolour' && v === 'kitchen' ? 'kitchen' : kind === 'floor_family' && v === 'tile' ? 'bath' : 'living';
}
/** The room to fly to for a place: the largest of that kind; null = outside. */
export function roomFor(place, rooms) {
  const of = (k) => rooms.filter((r) => kindOf(r, r.area_m2 ?? 9) === k).sort((a, b) => (b.area_m2 ?? 0) - (a.area_m2 ?? 0))[0];
  return place === 'outside' ? null : (of(place) ?? of('living') ?? of('kitchen') ?? rooms[0])?.id ?? null;
}
/** [{ place, title, items: [{ id, label, state, value }] }]; rows: designRows() of the viewer ({ id, label, value, designed }); happy: Set of ids. */
export function checklist(options, rows, happy) {
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  return PLACES.map(([place, title]) => ({ place, title, items: options.filter((o) => placeOf(o) === place && by[o.id]).map((o) => { const r = by[o.id], own = r.value !== r.designed; return { id: o.id, label: o.label, state: own ? 'chosen' : happy.has(o.id) ? 'happy' : 'open', value: own ? r.value : r.designed }; }) })).filter((g) => g.items.length);
}
export const progress = (groups) => { const all = groups.flatMap((g) => g.items); return { done: all.filter((i) => i.state !== 'open').length, of: all.length }; };
export const STATE = { open: 'Not decided', chosen: 'Chosen', happy: 'Happy as designed' };
/** What was kept: only known choices and values survive. */
export function readKept(text, options) {
  let d; try { d = JSON.parse(text); } catch { return null; } if (!d || d.v !== 1) return null;
  const known = new Map(options.filter(placeOf).map((o) => [o.id, o])), chosen = {}; for (const [k, v] of Object.entries(d.chosen ?? {})) if (known.has(k) && (v === null || known.get(k).choices.includes(v))) chosen[k] = v;
  return { happy: (Array.isArray(d.happy) ? d.happy : []).filter((k) => known.has(k)), chosen };
}

/** deps: options, rows(), choices() (id -> value), manifest, visit(place, roomId), openDesign(id), send(), closePanels(), keep (false: a shared screen), storage */
export function setupDecide(deps) {
  const $ = (id) => document.getElementById(id), btn = $('decide-btn'), card = $('decide-card'), list = $('decide-list'), { options, manifest, storage = deviceStorage(), keep = true } = deps;
  if (!btn || !card || !options.some(placeOf)) return null;
  const key = `dsg-decide:${manifest.property?.id ?? 'house'}:${manifest.state ?? 'proposed'}`, happy = new Set(), listeners = []; let kept = null, touched = false;
  try { kept = keep ? readKept(storage?.getItem(key) ?? '', options) : null; } catch { /* storage blocked */ } for (const k of kept?.happy ?? []) happy.add(k); touched = !!kept;
  const groups = () => checklist(options, deps.rows(), happy), now = () => progress(groups());
  const save = () => { if (!keep || !touched) return; const rows = Object.fromEntries(deps.rows().map((r) => [r.id, r])), all = deps.choices(), chosen = {}; for (const o of options) if (placeOf(o) && rows[o.id] && rows[o.id].value !== rows[o.id].designed) chosen[o.id] = all[o.id] ?? null; try { storage?.setItem(key, JSON.stringify({ v: 1, happy: [...happy], chosen })); } catch { /* storage blocked */ } };
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
  const render = () => {
    const gs = groups(), p = progress(gs), left = p.of - p.done, at = document.activeElement?.dataset?.decide, kind = document.activeElement?.className;
    btn.textContent = p.done ? `Checklist (${p.done} of ${p.of})` : 'Checklist'; $('decide-progress').textContent = left ? `${p.done} of ${p.of} decided` : `All ${p.of} decided`; const bar = $('decide-bar'); bar.setAttribute('aria-valuemax', String(p.of)); bar.setAttribute('aria-valuenow', String(p.done)); bar.firstElementChild.style.width = `${(100 * p.done) / p.of}%`;
    $('decide-send').hidden = !!left; $('decide-all').hidden = !left;
    if (!card.hidden) {
      list.replaceChildren(...gs.map((g) => { const s = el('div', 'dc-group'); s.append(el('h4', '', g.title)); for (const i of g.items) {
        const row = el('div', `dc-row ${i.state}`), go = el('button', 'dc-go'), ok = el('button', 'dc-ok', i.state === 'happy' ? 'Undo' : 'Happy as designed'); go.type = ok.type = 'button'; go.dataset.decide = ok.dataset.decide = i.id;
        go.append(el('b', '', i.label), el('span', '', i.state === 'chosen' ? `Chosen: ${i.value}` : `${STATE[i.state]}${i.value === 'As designed' ? '' : i.state === 'happy' ? `: ${i.value}` : `. As designed: ${i.value}`}`)); go.title = 'Go there and choose'; go.onclick = () => { card.hidden = true; deps.visit(g.place, roomFor(g.place, manifest.rooms), i.id); };
        ok.hidden = i.state === 'chosen'; ok.setAttribute('aria-label', `${ok.textContent}: ${i.label}`); ok.onclick = () => { touched = true; if (happy.has(i.id)) happy.delete(i.id); else happy.add(i.id); changed(); }; row.append(go, ok); s.append(row); } return s; }));
      if (at) [...list.querySelectorAll('[data-decide]')].find((b) => b.dataset.decide === at && b.className === kind && !b.hidden)?.focus({ preventScroll: true });
    }
    for (const f of listeners) f(p);
  };
  const changed = () => { save(); render(); };
  const toggle = (on = card.hidden) => { if (on) deps.closePanels?.(); card.hidden = !on; render(); };
  btn.hidden = false; btn.onclick = () => toggle(); $('decide-close').onclick = () => toggle(false); $('decide-all').onclick = () => { touched = true; for (const i of groups().flatMap((g) => g.items)) if (i.state === 'open') happy.add(i.id); changed(); $('decide-send').focus(); }; $('decide-send').onclick = () => { toggle(false); deps.send(); };
  render();
  return { toggle, groups, progress: now, listeners, /** the visitor changed a choice */ chose: () => { touched = true; changed(); }, /** everything was put back */ refresh: changed, kept, get open() { return !card.hidden; } };
}

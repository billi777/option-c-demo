// "What's new" (ADR 0092): a small card for somebody who comes back after an update, once per update, and always under More. The lines come from the house's own list
// (manifest.whats_new, newest first). The top half is pure (runs in Node).
import { deviceStorage } from './store.js';

/** Lines of the newest update, and the older ones. */
export const updates = (items) => ({ now: items.filter((i) => i.date === items[0]?.date), before: items.filter((i) => i.date !== items[0]?.date) });
/** Show by itself? seen: the date last seen here (null: never kept); been: this browser has been here before; newest: the newest date. */
export const shows = ({ seen, been, newest, plain }) => !!plain && !!newest && (seen ? newest > seen : !!been);
export const whenOf = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** deps: manifest, base (URL of the build folder), plain, been, can(see) -> bool, go(see), closePanels() */
export function setupNews(deps) {
  const $ = (id) => document.getElementById(id), btn = $('news-btn'), card = $('news-card'), items = deps.manifest.whats_new?.items ?? []; if (!btn || !card || !items.length) return null;
  const storage = deviceStorage(), key = `dsg-news:${deps.manifest.property?.id ?? 'house'}`, newest = items[0].date, el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
  let seen = null, old = false, off = false; try { seen = storage?.getItem(key) ?? null; } catch { /* blocked */ } try { off = sessionStorage.getItem('dsg-news') === 'off'; } catch { /* blocked */ }
  const mark = () => { try { storage?.setItem(key, newest); } catch { /* blocked: it stays under More */ } };
  const line = (i) => { const d = el('div', 'nw-line'); d.append(el('p', '', i.text)); if (i.before) { const p = el('div', 'nw-pair'); for (const [k, t] of [['before', 'Before'], ['after', 'Now']]) { const f = el('figure'), m = el('img'); m.src = new URL(i[k], deps.base).href; m.alt = `${t}: ${i.text}`; m.loading = 'lazy'; f.append(m, el('figcaption', '', t)); p.append(f); } d.append(p); }
    if (i.see && deps.can(i.see)) { const b = el('button', 'nw-see', 'Go and see'); b.type = 'button'; b.setAttribute('aria-label', `Go and see: ${i.text}`); b.onclick = () => { toggle(false); deps.go(i.see); }; d.append(b); } return d; };
  const render = () => { const u = updates(items), body = $('news-list'); body.replaceChildren(el('h4', '', whenOf(newest)), ...u.now.map(line)); if (!u.before.length) return;
    if (!old) { const b = el('button', 'nw-old', 'Earlier changes'); b.type = 'button'; b.onclick = () => { old = true; render(); }; body.append(b); return; } let d = ''; for (const i of u.before) { if (i.date !== d) body.append(el('h4', '', whenOf(d = i.date))); body.append(line(i)); } };
  const toggle = (on = card.hidden) => { if (on) { deps.closePanels?.(); render(); mark(); } card.hidden = !on; };
  btn.hidden = false; btn.onclick = () => toggle(); $('news-close').onclick = $('news-ok').onclick = () => toggle(false);
  const show = shows({ seen, been: deps.been, newest, plain: deps.plain && !off }); if (!show && deps.plain) mark();          // a first visit: nothing is new, and the next update is
  return { toggle, first: () => { if (show && card.hidden && btn.isConnected && !card.dataset.shown) { card.dataset.shown = '1'; toggle(true); } }, get open() { return !card.hidden; }, willShow: show };
}

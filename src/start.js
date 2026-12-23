// The start menu (ADR 0087): a full-screen page over the viewer with one picture of the house and the ways in. It is its own small script, loaded before the
// viewer, so the picture and the buttons are there at once while the 3D model loads behind them. A button pressed early waits here with the loading progress.
// It is shown on every visit, except when the link already says where to go (a saved view, the QR handoff, the way back from augmented reality, ?kiosk=1).
// It needs <meta name="dsg-start" content="model/start/"> (added by the local server and the packager when the build has one); otherwise nothing happens.
import { readWelcome, greeting } from './welcome.js';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Links that already say where to go, or that are made for a machine. Pure. */
export function skipsStart(search) {
  const q = new URLSearchParams(search);
  if (q.get('start') === '1') return false;
  return q.get('start') === '0' || q.get('kiosk') === '1' || q.get('ui') === '0' || q.get('selftest') === '1' || q.get('capture') === '1'
    || ['m', 'c', 'camera', 'mode', 'room', 'ar', 'manifest', 'photo', 'pvid', 'design', 'finish', 'touch', 'hl'].some((k) => q.has(k));
}

const okFile = (f) => /^[a-z0-9_]+\.webp$/.test(f ?? '');

async function setup() {
  const meta = document.querySelector('meta[name="dsg-start"]'), box = $('start');
  if (!meta || !box || window.top !== window) return null;
  let fromAr = false;
  try { const t = Number(sessionStorage.getItem('dsg-ar-return')); sessionStorage.removeItem('dsg-ar-return'); fromAr = Date.now() - t < 600000; if (sessionStorage.getItem('dsg-start') === 'off') return null; } catch { /* private mode */ }
  const base = new URL(meta.content, location.href), skip = fromAr || skipsStart(location.search), index = fetch(new URL('index.json', base)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return idle(index, base, !skip);
}

/** index: promise of start/index.json. show: open it now (else only Home opens it). */
function idle(index, base = null, show = false) {
  const box = $('start'), rest = () => [...document.body.children].filter((e) => e !== box && !['SCRIPT', 'STYLE'].includes(e.tagName));
  let open = false, api = null, wish = null, style = null, back = null, first = true, timer = 0;
  const page = (id) => { for (const p of box.querySelectorAll('.start-page')) p.hidden = p.id !== id; box.dataset.page = id; };
  const focus = (e) => e?.focus({ preventScroll: true });
  const fill = async () => {
    const ix = await index; if (ix?.format !== 'dsg-start/1') return null;
    $('start-title').textContent = ix.title; $('start-badge').textContent = ix.label ?? 'PRELIMINARY';
    if (okFile(ix.picture?.wide)) {
      const at = (f) => new URL(okFile(f) ? f : ix.picture.wide, base).href;
      $('start-picture').innerHTML = `<source media="(max-aspect-ratio: 4/5)" srcset="${esc(at(ix.picture.phone))}"><img src="${esc(at(ix.picture.wide))}" alt="${esc(ix.picture.alt)}">`;
    }
    const w = readWelcome(location.hash); $('start-hello').textContent = greeting(w.name); $('start-note').textContent = w.note; $('start-note').hidden = !w.note;       // text only: a link can never add code (ADR 0090)
    $('start-ai').hidden = !ix.picture?.ai;
    $('start-cards').innerHTML = (ix.styles ?? []).map((s) => `<button type="button" class="start-card" data-style="${esc(s.id)}" aria-pressed="false">${okFile(s.picture) ? `<img src="${esc(new URL(s.picture, base).href)}" alt="" loading="lazy">` : ''}<b>${esc(s.label)}</b><span>${esc(s.summary)}</span></button>`).join('');
    $('start-design').hidden = $('start-decide').hidden = !(ix.styles ?? []).length; $('start-photos').hidden = !ix.photos;
    for (const b of $('start-cards').children) b.onclick = () => pick(b.dataset.style);
    return ix;
  };
  const filled = index ? fill() : Promise.resolve(null);
  const pick = (id) => {
    style = id; for (const b of $('start-cards').children) { const on = b.dataset.style === id; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on); }
    $('start-next').hidden = false; $('start-said').textContent = `${$('start-cards').querySelector('.active b')?.textContent ?? ''} chosen`;
  };
  const progress = () => {
    const v = Number($('load-bar')?.getAttribute('aria-valuenow') ?? 0), err = $('overlay')?.classList.contains('error');
    $('start-bar').firstElementChild.style.width = `${v}%`; $('start-bar').setAttribute('aria-valuenow', String(v));
    if (err) { clearInterval(timer); close(); }                                   // the page behind says what went wrong
  };
  const run = async () => {                                                        // the viewer is there and somebody has chosen
    const w = wish; wish = null; clearInterval(timer);
    if (w.style) await api.applyStyle(w.style);
    close(); await api.go(w.where); if (first) { first = false; if (w.where !== 'tour' && w.where !== 'photos' && w.where !== 'decide') api.help(); }
  };
  const go = (where) => {
    wish = { where, style }; if (api) { run(); return; }
    page('start-wait'); progress(); clearInterval(timer); timer = setInterval(progress, 200); focus($('start-wait'));
  };
  const show_ = async (fromViewer) => {
    if (open || !(await filled)) return false;
    back = fromViewer ? document.activeElement : null; open = true; box.hidden = false; box.classList.remove('leaving'); page('start-main');
    $('start-back').hidden = !fromViewer; for (const e of rest()) e.inert = true;
    style = null; if (fromViewer) { const now = api?.styleNow(); for (const b of $('start-cards').children) { const on = b.dataset.style === now; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); } $('start-next').hidden = true; }
    focus($('start-design').hidden ? $('start-drone') : $('start-design')); document.dispatchEvent(new CustomEvent('dsg-start', { detail: { open: true } })); return true;
  };
  const close = () => {
    if (!open) return; open = false; for (const e of rest()) e.inert = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('calm');
    box.classList.add('leaving'); setTimeout(() => { if (!open) box.hidden = true; }, calm ? 0 : 450);
    document.dispatchEvent(new CustomEvent('dsg-start', { detail: { open: false } })); if (back?.isConnected) focus(back); else focus($('view'));
  };
  $('start-design').onclick = () => { page('start-styles'); focus($('start-cards').querySelector('.active') ?? $('start-cards').firstElementChild); };
  $('start-to-main').onclick = () => { page('start-main'); focus($('start-design')); };
  for (const [id, where] of [['start-drone', 'drone'], ['start-walk', 'walk'], ['start-photos', 'photos'], ['start-tour', 'tour'], ['start-look', 'walk'], ['start-change', 'design'], ['start-decide', 'decide']]) $(id).onclick = () => go(where);
  $('start-back').onclick = close;
  window.addEventListener('keydown', (e) => {                                      // keys belong to this page while it is open, not to the viewer behind it
    if (!open) return; e.stopImmediatePropagation();
    if (e.key === 'Escape') { if (box.dataset.page === 'start-styles') $('start-to-main').click(); else if (box.dataset.page === 'start-main' && !$('start-back').hidden) close(); }
  }, true);
  if (show) show_(false); else first = false;
  return {
    get open() { return open; }, get waiting() { return wish?.where ?? null; }, filled, close, home: () => show_(true), available: async () => !!(await filled),
    /** The viewer is ready: { go(where), applyStyle(id), styleNow(), help() } */
    ready(x) { api = x; if (wish) run(); },
    /** 'Decisions checklist (4 of 9)' */
    decisions(p) { $('start-decide').textContent = p.done ? `Decisions checklist (${p.done} of ${p.of})` : 'Decisions checklist'; },
    get showed() { return show; },
  };
}
if (typeof document !== 'undefined') window.__dsgStart = setup();

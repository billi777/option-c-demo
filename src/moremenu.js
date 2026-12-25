// The More menu (ADR 0119): five big tiles, each with a short page of its own, and one Floors button where the toolbar has no room for every floor.
// The buttons keep their ids and their own modules; this file only decides where they stand and when they show.
export const PAGES = [['change', 'Change it'], ['see', 'See it differently'], ['plans', 'Plans and sizes'], ['share', 'Save and share'], ['settings', 'Settings and help']];
const EDGE = 6, GAP = 8, WIDE = 420, NARROW = 270, LOW = 250;

/**
 * Pure rule, unit-tested: where the menu stands. It never lies over the corner things (map, FPS) when there is room beside or above them.
 * All in CSS px of the window: tb = the toolbar, to = the right edge to line up with, things = what must stay free. -> { right, bottom, width, height } (edges in window px, height = the most it may take)
 */
export function placeMenu({ w, h, tb, to, things = [] }) {
  const over = 10, bottom = tb.top - over;
  let right = Math.min(w - EDGE, Math.max(to, EDGE + Math.min(WIDE, w - 2 * EDGE)));
  let width = Math.min(WIDE, right - EDGE);
  const room = (b) => Math.max(120, b - EDGE);
  const hit = things.filter((t) => t.right > right - width && t.left < right && t.top < bottom);
  if (!hit.length) return { right, bottom, width, height: room(bottom) };
  const beside = Math.min(...hit.map((t) => t.left)) - GAP;
  if (beside - EDGE >= NARROW) return { right: beside, bottom, width: Math.min(WIDE, beside - EDGE), height: room(bottom) };
  const above = Math.min(...hit.map((t) => t.top)) - GAP;
  return room(above) >= LOW ? { right, bottom: above, width, height: room(above) } : { right, bottom, width, height: room(bottom) };
}

/** Pure: does everything in the toolbar fit side by side? sizes = the natural widths. */
export const fits = (sizes, gap, avail) => sizes.reduce((a, b) => a + b, 0) + gap * Math.max(0, sizes.length - 1) <= avail + 0.5;

/** Pure: which pages have something to show. counts = { page: number of things that can be used now } */
export const pagesWith = (counts) => PAGES.map(([id]) => id).filter((id) => counts[id] > 0);

const usable = (b) => !b.disabled && !b.closest('.more-page [hidden]') && !b.hidden;

export function setupMoreMenu({ canvas, onOpen = () => {} }) {
  const $ = (id) => document.getElementById(id);
  const btn = $('more-btn'), menu = $('more-menu'), home = $('more-home'), head = $('more-head'), tb = $('toolbar'), hud = $('hud-br');
  const pages = [...menu.querySelectorAll('.more-page')], tiles = [...home.querySelectorAll('[data-page]')];
  let byKey = false;
  window.addEventListener('keydown', () => { byKey = true; }, true);
  window.addEventListener('pointerdown', () => { byKey = false; }, true);

  const place = () => {
    if (menu.hidden) return;
    const r = tb.getBoundingClientRect(), things = [...(hud?.children ?? [])].map((e) => e.getBoundingClientRect()).filter((q) => q.width > 0 && q.height > 0);
    const p = placeMenu({ w: document.documentElement.clientWidth, h: innerHeight, tb: r, to: btn.getBoundingClientRect().right, things });
    Object.assign(menu.style, { left: `${Math.round(p.right - p.width - r.left)}px`, bottom: `${Math.round(r.bottom - p.bottom)}px`, width: `${Math.round(p.width)}px`, maxHeight: `${Math.round(Math.min(p.height, 620))}px` });
  };
  const show = (id) => {
    const from = pages.find((p) => !p.hidden)?.dataset.page;
    for (const p of pages) p.hidden = p.dataset.page !== id;
    home.hidden = !!id; head.hidden = !id;
    if (id) $('more-title').textContent = PAGES.find((p) => p[0] === id)[1];
    else { const has = pagesWith(Object.fromEntries(pages.map((p) => [p.dataset.page, [...p.querySelectorAll('button')].filter(usable).length]))); for (const t of tiles) t.hidden = !has.includes(t.dataset.page); }
    menu.scrollTop = 0; place();
    if (byKey && !menu.hidden) (id ? $('more-back') : tiles.find((t) => t.dataset.page === from) ?? tiles[0])?.focus({ preventScroll: true });
  };
  const setMore = (on) => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); btn.classList.toggle('active', on); if (on) { setFloors(false); show(null); onOpen(); } };
  btn.addEventListener('click', (e) => { e.stopPropagation(); setMore(menu.hidden); });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.page) show(b.dataset.page); else if (b.id === 'more-back') show(null);
    else setTimeout(() => setMore(false), b.classList.contains('sw') || b.closest('.seg') ? 220 : 0);      // a switch is seen to move first; then the house is in view
  });
  document.addEventListener('pointerdown', (e) => { if (e.target !== canvas) { if (!menu.hidden && !e.target.closest('#more-wrap')) setMore(false); if (!e.target.closest('#floors-wrap')) setFloors(false); } else setFloors(false); });      // a touch on the 3D view closes the menu with a fade (panels.js)
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!menu.hidden) { setMore(false); if (btn.offsetParent) btn.focus({ preventScroll: true }); } setFloors(false); } });

  // ---- one Floors button instead of All, GF, FF, LF, where they do not all fit
  const fbtn = $('floors-btn'), levels = $('levels');
  const setFloors = (on) => { document.body.classList.toggle('floors-open', on); fbtn.setAttribute('aria-expanded', String(on)); };
  fbtn.addEventListener('click', () => setFloors(!document.body.classList.contains('floors-open')));
  levels.addEventListener('click', (e) => { if (e.target.closest('button')) setFloors(false); });
  const sayFloor = () => { const b = levels.querySelector('button.active'), t = b ? b.textContent : 'Floors'; fbtn.querySelector('span').textContent = t === 'All' ? 'Floors' : t; fbtn.classList.toggle('active', !!b && t !== 'All'); };
  new MutationObserver(sayFloor).observe(levels, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

  const fit = () => {
    const was = document.body.classList.contains('tb-compact'), free = document.documentElement.clientWidth;
    document.body.classList.remove('tb-compact');
    const st = getComputedStyle(tb), kids = [...tb.children].filter((e) => getComputedStyle(e).position !== 'absolute' && e.getBoundingClientRect().width > 0);
    const small = innerWidth <= 640 || (kids.length > 0 && !fits(kids.map((e) => e.getBoundingClientRect().width), parseFloat(st.columnGap) || 0, Math.min(free - 2 * EDGE, parseFloat(st.maxWidth) || Infinity) - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)));
    document.body.classList.toggle('tb-compact', small);
    if (was && !small) setFloors(false);
    place();
  };
  window.addEventListener('resize', fit);
  new MutationObserver(fit).observe(tb, { childList: true });                       // Photos and the floors arrive later
  new MutationObserver(fit).observe(levels, { childList: true });
  for (const id of ['lights-btn', 'tour-btn']) if ($(id)) new MutationObserver(fit).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  document.fonts?.ready.then(fit);
  sayFloor(); fit(); setMore(false);
  return { setMore, show, fit, place, get open() { return !menu.hidden; }, get page() { return pages.find((p) => !p.hidden)?.dataset.page ?? null; } };
}

/** A row of choices (picture quality) for the Settings page. */
export function segment(host, label, choices, pick) {
  host.replaceChildren(); const name = document.createElement('span'); name.className = 'seg-name'; name.textContent = label; host.append(name);
  const row = document.createElement('span'); row.className = 'seg-row'; host.append(row); host.setAttribute('aria-label', label);
  const bs = choices.map(([id, text, title]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.choice = id; b.textContent = text; if (title) b.title = title; b.onclick = () => pick(id); row.append(b); return b; });
  host.hidden = choices.length < 2;
  return (now) => { for (const b of bs) { b.classList.toggle('active', b.dataset.choice === now); b.setAttribute('aria-pressed', String(b.dataset.choice === now)); } };
}

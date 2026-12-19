// Toolbar space-savers (ADR 0058): a collapse tab (remembered), and fading while walking or on the tour.
const KEY = 'dsg-toolbar-collapsed';
export const IDLE_MS = 4000;

/** Pure rule, unit-tested: should the toolbar be faded out now? */
export function shouldFade({ auto, collapsed, menuOpen, hovering, idleMs }) {
  return !!auto && !collapsed && !menuOpen && !hovering && idleMs >= IDLE_MS;
}

/**
 * deps.isAuto(): true in Walk mode or while the tour runs (the only times the toolbar may fade).
 * Any tap, click or mouse move (not while the pointer is locked for looking around, not while a finger or button is held) brings it back.
 */
export function setupToolbar(deps) {
  const $ = (id) => document.getElementById(id);
  const tb = $('toolbar'), tab = $('tb-collapse'), back = $('tb-restore'), menu = $('more-menu');
  if (!tb || !tab || !back) return null;
  let collapsed = false, faded = false, last = performance.now(), wasAuto = false;
  try { collapsed = localStorage.getItem(KEY) === '1'; } catch { /* private mode: not remembered */ }
  const setCollapsed = (v, save = true) => {
    collapsed = v;
    document.body.classList.toggle('tb-collapsed', v);
    if (save) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ } }
    deps.onChange?.();
  };
  const setFaded = (v) => { if (v !== faded) { faded = v; tb.classList.toggle('tb-faded', v); } };
  const touch = () => { last = performance.now(); setFaded(false); };
  tab.addEventListener('click', () => setCollapsed(true));
  back.addEventListener('click', () => { setCollapsed(false); touch(); });
  window.addEventListener('pointerdown', touch, true);
  window.addEventListener('pointerup', touch, true);
  window.addEventListener('pointermove', (e) => { if (e.buttons === 0 && !document.pointerLockElement) touch(); }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Tab') touch(); }, true);
  document.addEventListener('pointerlockchange', touch);
  setInterval(() => {
    const auto = !!deps.isAuto();
    if (auto && !wasAuto) last = performance.now();        // the 4 seconds start when Walk / the tour starts
    wasAuto = auto;
    if (!auto) { setFaded(false); return; }
    setFaded(shouldFade({ auto, collapsed, menuOpen: !!menu && !menu.hidden, hovering: tb.matches(':hover'), idleMs: performance.now() - last }));
  }, 250);
  setCollapsed(collapsed, false);
  return { get collapsed() { return collapsed; }, get faded() { return faded; }, setCollapsed, touch };
}

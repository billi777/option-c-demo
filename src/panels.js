// Panels close with a quick fade when the 3D view is touched outside them (ADR 0059). The touch itself is never consumed:
// this only listens (capture phase, no preventDefault, no stopPropagation), so Walk's left-side move stick, looking around and
// Drone orbiting work exactly as before and the panel also closes.
export const FADE_MS = 160;

/** Pure rule, unit-tested: should a panel with these properties be closed by a touch on the 3D view? */
export function shouldClosePanel({ visible, busy }) {
  return !!visible && !busy;
}

/**
 * deps.closeMore(): close the More menu (returns nothing); deps.busy(id): true while that panel is mid-task (placing a pin, editing the layout,
 * measuring), when a tap on the view is part of using the panel and closing it would break the task.
 */
export function setupPanelDismiss(deps = {}) {
  const $ = (id) => document.getElementById(id);
  const canvas = $('view');
  if (!canvas) return null;
  // [panel id, how it closes]. Cards with their own close button use it, so each module keeps its own state in step.
  const panels = [
    ['design', () => { $('design').hidden = true; }],
    ['lt-card', () => $('lt-close')?.click()],
    ['cost-card', () => $('cost-close')?.click()],
    ['about-card', () => $('about-close')?.click()],
    ['comment-card', () => $('cm-close')?.click()],
    ['rs-card', () => $('rs-close')?.click()],
    ['sun-card', () => $('sun-close')?.click()],
    ['pvw-card', () => $('pvw-close')?.click()],
    ['help-card', () => $('help-close')?.click()],
    ['hs-card', () => $('hs-close')?.click()],
    ['snap-card', () => $('snap-close')?.click()],
    ['qr-card', () => $('qr-close')?.click()],
    ['ar-card', () => $('ar-close')?.click()],
    ['news-card', () => $('news-close')?.click()],
    ['decide-card', () => $('decide-close')?.click()],
    ['send-card', () => $('send-close')?.click()],
  ];
  // the info (i) panel is open by default on desktop; only phones and tablets (where it starts collapsed) auto-close it
  const small = () => innerWidth <= 1100 || matchMedia('(pointer: coarse)').matches;
  const fadeThen = (el, done) => {
    if (el.classList.contains('panel-fading')) return;     // already closing
    el.classList.add('panel-fading');
    setTimeout(() => { done(); el.classList.remove('panel-fading'); }, FADE_MS);
  };
  const isBusy = (id) => !!deps.busy?.(id) || (id === 'comment-card' && ($('cm-add')?.classList.contains('active') || ($('cm-draft') && !$('cm-draft').hidden)));
  const onDown = (e) => {
    if (e.target !== canvas) return;                       // buttons, cards and the toolbar are "inside"; only the 3D view dismisses
    for (const [id, close] of panels) {
      const el = $(id);
      if (el && shouldClosePanel({ visible: !el.hidden, busy: isBusy(id) })) fadeThen(el, close);
    }
    const menu = $('more-menu');
    if (menu && !menu.hidden) fadeThen(menu, () => deps.closeMore?.());
    const body = $('panel-body'), tog = $('panel-toggle');
    if (small() && body && tog && tog.getAttribute('aria-expanded') === 'true') fadeThen($('panel'), () => tog.click());
  };
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  /** Escape, or another card opening (ADR 0063): close every open panel at once; returns how many were open. */
  const closeAll = () => {
    let n = 0;
    for (const [id, close] of [...panels, /* used by touching the view, so only Escape or another card closes these */ ['layout-card', () => $('lo-close')?.click()], ['stages-card', () => $('stages-close')?.click()], ['space-card', () => $('space-close')?.click()], ['el-card', () => $('el-close')?.click()]]) {
      const el = $(id);
      const writing = id === 'comment-card' && !$('cm-draft')?.hidden && $('cm-text')?.value.trim();      // never throw away a comment that is being written
      if (el && shouldClosePanel({ visible: !el.hidden, busy: !!deps.busy?.(id) || writing })) { close(); n++; }
    }
    return n;
  };
  return { panels: panels.map(([id]) => id), closeAll };
}

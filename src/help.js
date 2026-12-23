// The "?" help card (ADR 0063): how to move with touch, mouse and keyboard. It opens by itself on the first visit only; after that, only from its button or the ? key.
export const SEEN_KEY = 'dsg-help-seen';

/** Pure: open by itself? Only for a first visitor who gets the normal page (not a picture being taken, a test run or a link to one exact view). */
export const opensByItself = ({ seen, plain }) => !seen && !!plain;

/** Pure: the sections in the order that helps most on this device: touch first on a phone or tablet, mouse and keyboard first elsewhere. */
export const helpOrder = (touch) => (touch ? ['touch', 'mouse', 'keys'] : ['mouse', 'keys', 'touch']);

export function setupHelp({ plain, touch, closeOthers = () => {}, levels = [] }) {
  const $ = (id) => document.getElementById(id), btn = $('help-btn'), card = $('help-card');
  if (!btn || !card) return null;
  const floors = [...levels].sort((a, b) => a.order - b.order);
  $('help-floors').textContent = floors.map((l) => l.name).join(', ');
  $('help-floor-keys').replaceChildren(...floors.flatMap((_, i) => { const k = document.createElement('kbd'); k.textContent = String(i + 1); return i ? [' ', k] : [k]; }));
  const order = helpOrder(touch), body = $('help-body');
  for (const id of order) body.append($(`help-${id}`));
  for (const id of order) $(`help-${id}`).open = touch ? id === 'touch' : id !== 'touch';      // the rest is one tap away
  let back = null;
  const toggle = (on = card.hidden) => {
    if (on === !card.hidden) return;
    if (on) { closeOthers(); back = document.activeElement; }
    card.hidden = !on; btn.setAttribute('aria-expanded', String(on)); btn.classList.toggle('active', on);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: it will open again next time */ }
    if (on) $('help-go').focus({ preventScroll: true }); else if (card.contains(document.activeElement) || document.activeElement === document.body) (back?.isConnected && back !== document.body ? back : btn).focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => toggle());
  // Escape closes the help card and nothing else (the tour keeps playing)
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) { e.stopImmediatePropagation(); toggle(false); } }, true);
  for (const id of ['help-close', 'help-go']) $(id).addEventListener('click', () => toggle(false));
  let seen = true;
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch { /* treat as seen: never a card on every single visit */ }
  return { toggle, been: seen, get open() { return !card.hidden; }, first: () => { if (opensByItself({ seen, plain })) toggle(true); } };
}

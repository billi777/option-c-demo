// Screen readers and keyboard focus (ADR 0063): every button says what it is and whether it is on, cards take the focus when they are opened with the keyboard and
// give it back when they close, and the things a sighted visitor sees happen (another floor, a room, Walk or Drone) are said out loud.
const MOTION_KEY = 'dsg-less-motion';
/** Pure: less motion? The visitor's own choice in the help card ('1' / '0') wins; without one, the setting of their device. */
export const lessMotion = (choice, device) => (choice === '1' || choice === '0' ? choice === '1' : !!device);
const device = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const choice = () => { try { return localStorage.getItem(MOTION_KEY); } catch { return null; } };
/** Reduced motion: cuts instead of flights. Read each time, so a change applies at once. */
export const calm = () => lessMotion(choice(), device());
const showMotion = () => document.documentElement.classList.toggle('calm', calm());
/** The help card's tick box; onChange() lets the viewer take it over (damping). */
export function setupMotion(onChange = () => {}) {
  const box = document.getElementById('help-calm');
  showMotion();
  if (!box) return;
  box.checked = calm();
  box.addEventListener('change', () => { try { localStorage.setItem(MOTION_KEY, box.checked ? '1' : '0'); } catch { /* private mode */ } showMotion(); onChange(); });
}

/** card -> the button that opens it. These say "expanded / collapsed"; every other button that can light up says "pressed / not pressed". */
export const OPENERS = { 'lt-card': 'lights-btn', 'about-card': 'about-btn', 'cost-card': 'cost-btn', 'sun-card': 'sun-btn', 'comment-card': 'comment-btn', design: 'design-toggle', 'layout-card': 'layout-btn',
  'measure-card': 'measure-btn', 'help-card': 'help-btn', 'ar-card': 'ar-btn', 'el-card': 'el-btn', 'send-card': 'send-btn', 'decide-card': 'decide-btn', 'news-card': 'news-btn', 'stages-card': 'stages-btn', 'rs-card': 'sun-btn', 'space-card': 'space-btn' };
/** Buttons whose light only says "busy" or that open something else: no pressed state. */
const PLAIN = new Set([...Object.values(OPENERS), 'more-btn', 'floors-btn', 'panel-toggle', 'pvw-close']);

/** Pure: what to say after a change of mode, floor or room; '' when nothing a visitor would notice has changed. */
export function sayChange(was, now) {
  const out = [];
  if (now.mode !== was.mode) out.push(now.mode === 'walk' ? 'Walk' : 'Drone');
  if (now.room && (now.room !== was.room || now.mode !== was.mode)) out.push(now.room);
  else if (now.mode === 'orbit' && now.floor !== was.floor) out.push(now.floor ?? 'Whole house');
  return out.join(', ');
}

export function setupA11y({ state }) {
  const $ = (id) => document.getElementById(id), live = $('sr-live');
  const pressed = (b) => { if (b.tagName === 'BUTTON' && !PLAIN.has(b.id) && (b.classList.contains('active') || b.hasAttribute('aria-pressed'))) b.setAttribute('aria-pressed', String(b.classList.contains('active'))); };
  const areas = [$('toolbar'), ...document.querySelectorAll('.card')];
  // a button that has ever been lit is a switch: from then on it always says on or off
  for (const id of ['mode-orbit', 'mode-walk', 'roomsize-btn', 'state-existing', 'state-proposed', 'newwork-btn', 'ob-toggle', 'partition-toggle', 'doors-toggle']) $(id)?.setAttribute('aria-pressed', 'false');
  $('levels')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  for (const a of areas) { a.querySelectorAll('button').forEach(pressed); new MutationObserver((ms) => ms.forEach((m) => pressed(m.target))).observe(a, { subtree: true, attributes: true, attributeFilter: ['class'] }); }

  // cards: opened with the keyboard -> the focus goes in; closed -> it goes back
  let byKey = false;
  window.addEventListener('keydown', () => { byKey = true; }, true);
  window.addEventListener('pointerdown', () => { byKey = false; }, true);
  for (const [cardId, btnId] of Object.entries(OPENERS)) {
    const card = $(cardId), btn = $(btnId);
    if (!card || !btn) continue;
    btn.setAttribute('aria-controls', cardId); btn.setAttribute('aria-expanded', String(!card.hidden));
    if (cardId === 'help-card') continue;                                  // looks after its own focus (help.js)
    card.tabIndex = -1;
    let inside = false;
    card.addEventListener('focusin', () => { inside = true; });
    card.addEventListener('focusout', (e) => { if (e.relatedTarget) inside = card.contains(e.relatedTarget); });
    new MutationObserver(() => {
      btn.setAttribute('aria-expanded', String(!card.hidden));
      if (!card.hidden) { if (byKey) setTimeout(() => { if (!card.hidden && !card.contains(document.activeElement)) card.focus({ preventScroll: true }); }, 0); }
      else if (inside && byKey) { inside = false; (btn.offsetParent ? btn : $('more-btn'))?.focus({ preventScroll: true }); }
    }).observe(card, { attributes: true, attributeFilter: ['hidden'] });
  }

  let was = { mode: 'orbit', floor: null, room: null }, timer = 0;
  const say = (text) => { if (live && text) { live.textContent = ''; setTimeout(() => { live.textContent = text; }, 30); } };
  // looked at twice a second, so any way of getting there is covered: buttons, keys, the map, the tour, a click on the model
  timer = setInterval(() => { const now = state(); if (!now.quiet) { say(sayChange(was, now)); was = now; } }, 500);
  return { say, stop: () => clearInterval(timer) };
}

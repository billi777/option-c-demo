// A game controller for walking (ADR 0160), with the browser's own Gamepad API. Left stick: the same movement as the stick on the screen (walk.js), so walls,
// ledges and stairs are the same. Right stick: look round. Right trigger: faster. Y: day or night, where the house has that button. LB / RB: the room before / after.
// Nothing is asked of the browser until a controller has said that it is there, and nothing happens while a menu, a card or a text box is open.
export const DEAD = 0.2, TURN = 2.4, TILT = 1.5;      // the middle of a stick that counts as still; radians a second at full tilt, sideways and up / down
const LB = 4, RB = 5, RT = 7, Y = 3;

/** A stick without its drift: 0 in the middle, 1 at the rim, no jump at the edge of the dead zone. bend > 1: finer near the middle. Pure. */
export function stickOf(x = 0, y = 0, bend = 1) {
  const l = Math.hypot(x, y); if (!(l > DEAD)) return { x: 0, y: 0 };
  const k = Math.min(1, (l - DEAD) / (0.95 - DEAD)) ** bend / l; return { x: x * k, y: y * k };      // a worn stick does not quite reach its rim
}

/** What a controller asks for: { move: { x, y }, look: { x, y }, run 1..2, down: [buttons held] }. Pure. */
export function readPad(pad) {
  const a = pad.axes ?? [], b = pad.buttons ?? [], on = (i) => !!b[i]?.pressed, v = b[RT]?.value ?? 0, m = stickOf(a[0], a[1]), l = stickOf(a[2], a[3], 1.7);
  return { move: { x: m.x, y: -m.y || 0 }, look: l, run: 1 + (v > 0.1 ? Math.min(1, v) : 0), down: [Y, LB, RB].filter(on) };
}

/** The room before or after this one in the list; from nowhere: the first or the last. Pure. */
export function roomBeside(ids, now, step) {
  if (!ids.length) return null; const i = ids.indexOf(now); if (i < 0) return step > 0 ? ids[0] : ids[ids.length - 1];
  return ids[(i + step + ids.length) % ids.length];
}

/** Menus, cards, dialogs, tools in use and text boxes: while one of these is there, the controller rests. The information panel and a chosen room in the toolbar are none. */
const OPEN = ['#more-menu', '#pick-strip', '#start', '#tool-bar', '#el-bar', '#overlay', '[role="dialog"]', '[aria-modal="true"]', 'section.card:not(#panel)'].map((s) => `${s}:not([hidden])`).join(',');
const FIELD = 'textarea, [contenteditable=true], input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=range]):not([type=color])';
const seen = (el) => el.getClientRects().length > 0;
export function busyPage(doc = document) {
  if (doc.activeElement?.matches?.(FIELD)) return true;
  try { if (doc.querySelector('select:open')) return true; } catch { /* an older browser does not know :open */ }
  return [...doc.querySelectorAll(OPEN)].some(seen);
}

/** deps: walk; walking(): the visitor steers; free(): nobody else moves the view (tour, flight, headset, still picture); rooms() -> [ids]; room() -> id; go(id); note(text); wake() */
export function setupGamepad({ walk, walking, free, rooms, room, go, note, wake = () => {} }) {
  const pads = () => [...(navigator.getGamepads?.() ?? [])].filter((p) => p?.connected && p.mapping === 'standard');
  let live = false, told = false, held = [];
  const still = () => { walk.pad.x = walk.pad.y = 0; walk.pad.run = 1; };
  addEventListener('gamepadconnected', (e) => { if (e.gamepad?.mapping === 'standard') live = true; });
  addEventListener('gamepaddisconnected', () => { live = pads().length > 0; still(); });
  return {
    get live() { return live; },
    /** Once a frame, dt in seconds since the last one. */
    update(dt) {
      if (!live) return;
      still(); const all = pads().map(readPad); if (!all.length) return;
      const size = (p) => Math.hypot(p.move.x, p.move.y) + Math.hypot(p.look.x, p.look.y) + p.down.length + p.run - 1, p = all.reduce((a, b) => (size(b) > size(a) ? b : a));      // the one in somebody's hands
      const fresh = p.down.filter((b) => !held.includes(b)); held = p.down;      // also while a menu is open: a button held since then is no new press
      if (!document.hasFocus() || busyPage() || !free()) return;
      if (!told) { told = true; note('Controller connected'); }
      if (size(p) > 0) wake();
      if (fresh.includes(Y)) document.getElementById('day-night')?.click();
      const step = (fresh.includes(RB) ? 1 : 0) - (fresh.includes(LB) ? 1 : 0);
      if (step) { const id = roomBeside(rooms(), room(), step); if (id) { go(id); return; } }
      if (!walking() || walk.carrying) return;
      Object.assign(walk.pad, p.move, { run: p.run }); const t = Math.min(dt, 0.1);
      if (p.look.x || p.look.y) walk.turn(-p.look.x * TURN * t, -p.look.y * TILT * t);
    },
  };
}

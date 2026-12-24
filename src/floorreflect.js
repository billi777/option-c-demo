// How the polished floor of a detailed room mirrors it (ADR 0117): Full, Light or Off. The choice is remembered on this device. If the page dies while it runs on Full (a phone that
// runs out of memory loads the page again by itself), it opens on Light the next time. No three.js here.
import { deviceStorage } from './store.js';

export const LEVELS = ['full', 'light', 'off'], KEY = 'dsg.floor', RUN = 'dsg.floor.run', TAB = 'dsg.floor.tab', BEAT_MS = 5000, DEAD_MS = 3 * BEAT_MS;
const read = (s, k) => { try { return s?.getItem(k) ?? null; } catch { return null; } }, write = (s, k, v) => { try { if (v === null) s?.removeItem(k); else s?.setItem(k, v); } catch { /* storage blocked: not remembered */ } };

/** Pure: the level to open with. `run` = the mark a page leaves while it is on Full and in view, and takes away when it is left in the ordinary way. A mark that is still there
 *  belongs to a page that died: this very tab's, or one that has not been heard of for a while (another window that is alive keeps its mark fresh). */
export function opening({ saved, run, tab, now }) {
  const level = LEVELS.includes(saved) ? saved : 'full'; let mark = null; try { mark = JSON.parse(run); } catch { /* not ours */ }
  const died = level === 'full' && !!mark && ((!!tab && mark.tab === tab) || !(now - mark.t < DEAD_MS));
  return { level: died ? 'light' : level, died };
}

/** The choice of this device, and the watch over Full. `ask` = a level asked for in the address (tests): used, not remembered. */
export function createFloorChoice({ ask = null, store = deviceStorage(), session = (() => { try { return globalThis.sessionStorage ?? null; } catch { return null; } })(), win = window, doc = document, clock = Date.now, onChange = () => {} } = {}) {
  let tab = read(session, TAB); const first = opening({ saved: read(store, KEY), run: read(store, RUN), tab, now: clock() });
  if (!tab) { tab = `${clock().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; write(session, TAB, tab); }
  if (first.died) { write(store, KEY, 'light'); write(store, RUN, null); }
  let level = LEVELS.includes(ask) ? ask : first.level, watching = false, shown = true, timer = 0;
  const mark = () => write(store, RUN, JSON.stringify({ tab, t: clock() }));
  const sync = () => { const on = watching && shown && level === 'full'; if (on && !timer) { mark(); timer = win.setInterval(mark, BEAT_MS); } else if (!on && timer) { win.clearInterval(timer); timer = 0; write(store, RUN, null); } };
  const seen = (v) => { shown = v; sync(); };
  win.addEventListener('pagehide', () => seen(false)); win.addEventListener('pageshow', () => seen(doc.visibilityState !== 'hidden')); doc.addEventListener('visibilitychange', () => seen(doc.visibilityState !== 'hidden'));
  const set = (v, keep = true) => { if (!LEVELS.includes(v)) return; level = v; if (keep) write(store, KEY, v); sync(); onChange(v); };
  return {
    get level() { return level; }, died: first.died, set,
    /** The room is there now: from here on the page is watched. */
    start() { watching = true; shown = doc.visibilityState !== 'hidden'; sync(); },
    /** The graphics card gave up while Full was on. */
    lost() { if (level === 'full') set('light'); },
  };
}

/** Pure: the middles of the lamps in a cloud of points: points closer than `gap` belong to one lamp. */
export function lampCentres(pos, gap = 0.5) {
  const c = []; for (let i = 0; i < pos.length; i += 3) { const p = [pos[i], pos[i + 1], pos[i + 2]]; let b = c.find((q) => q.lo.every((v, k) => p[k] > v - gap && p[k] < q.hi[k] + gap)); if (!b) c.push(b = { lo: [...p], hi: [...p] }); for (let k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], p[k]); b.hi[k] = Math.max(b.hi[k], p[k]); } }
  return c.map((b) => b.lo.map((v, k) => (v + b.hi[k]) / 2));
}

/** Pure: how bright each point of a lamp shade glows, 1 = as the shade does on average: the nearer the bulb, the brighter, never dazzling and never dark. */
export function shadeGlow(pos, bulbs, power = 3) {
  const n = pos.length / 3, a = new Float32Array(n); let sum = 0;
  for (let i = 0; i < n; i++) { let d = 1; for (const b of bulbs) d = Math.min(d, Math.hypot(pos[3 * i] - b[0], pos[3 * i + 1] - b[1], pos[3 * i + 2] - b[2])); sum += a[i] = 1 / (0.02 + d * d); }
  for (let i = 0; i < n; i++) a[i] = Math.min(1.2, Math.max(0.45, 0.95 * (a[i] * n / sum) ** power));
  return a;
}

// Live FPS counter: driven by the viewer's single render loop (no extra loop, no per-frame work beyond pushing
// a number). Rolling average over the last ~1 s, label refreshed every 500 ms. Green 60+, amber 30-59, red <30.
import { deviceStorage } from './store.js';

/** Pure: frames per second from a list of frame times in ms (rolling window). */
export function fpsFrom(frameMs) {
  if (!frameMs.length) return 0;
  const total = frameMs.reduce((a, b) => a + b, 0);
  return total > 0 ? (frameMs.length * 1000) / total : 0;
}
export const fpsColour = (fps) => (fps >= 60 ? 'green' : fps >= 30 ? 'amber' : 'red');

/** On the PC that makes the house, or its own network: not a visitor of the public site. */
export const atHome = (loc = window.location) => { const h = loc.hostname; return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h); };

/** Visible by default during development, and there the choice is remembered. A visitor of a public site never meets it: only ?fps=1 or Shift+F shows it, for that visit. */
export function defaultVisible(loc = window.location, store = deviceStorage()) {
  const q = new URLSearchParams(loc.search).get('fps');
  if (q === '1' || q === '0') return q === '1';
  if (!atHome(loc)) return false;
  try { const s = store.getItem('dsg.fps'); if (s === '1' || s === '0') return s === '1'; } catch { /* storage blocked */ }
  return true;
}

export class FpsCounter {
  constructor({ host, button, visible = defaultVisible() }) {
    this.el = document.createElement('div');
    this.el.id = 'fps';
    this.el.title = 'Frames per second (click to hide)';
    host.appendChild(this.el);
    this.button = button;
    this.window = [];        // last ~60 frame times (ms)
    this.last = 0;
    this.sinceLabel = 0;
    this.fps = 0;
    this.visible = visible;
    this.el.onclick = () => this.setVisible(false);
    if (button) button.onchange = () => this.setVisible(button.checked);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyF' && e.shiftKey && !e.ctrlKey && !e.metaKey && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) this.setVisible(!this.visible);
    });
    const label = button?.closest('label'); if (label && !visible && !atHome()) label.hidden = true;
    this.setVisible(visible, false);
  }

  setVisible(v, remember = true) {
    this.visible = v;
    this.el.hidden = !v;
    if (this.button) this.button.checked = v;
    if (remember && atHome()) { try { window.localStorage.setItem('dsg.fps', v ? '1' : '0'); } catch { /* ignore */ } }
  }

  /** Call once per rendered frame with the rAF timestamp (ms). */
  tick(now) {
    if (this.last) {
      const dt = now - this.last;
      if (dt > 0 && dt < 5000) {                 // a tab sleeping for many seconds must not drag the average (slow frames still count)
        this.window.push(dt);
        if (this.window.length > 60) this.window.shift();
        this.sinceLabel += dt;
      }
    }
    this.last = now;
    if (this.sinceLabel >= 500) {
      this.sinceLabel = 0;
      this.fps = fpsFrom(this.window);
      if (this.visible) {
        this.el.textContent = `${Math.round(this.fps)} FPS`;
        this.el.dataset.level = fpsColour(this.fps);
      }
    }
  }
}

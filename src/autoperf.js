// Automatic safety net (ADR 0059): every device starts in High Quality at full resolution. If the frame rate stays under 40 FPS for 5 seconds the
// viewer drops to Performance once and says so (with a button to switch back). Pure (no DOM): fed one frame gap at a time, unit-tested in Node.
export const LIMIT_FPS = 40;
export const HOLD_MS = 5000;
export const GRACE_MS = 8000;       // start-up (shader compiles, texture uploads) and the moments after any quality change do not count
const WINDOW = 30;                  // frames averaged (about half a second at 60 FPS)

export class AutoPerf {
  constructor({ limitFps = LIMIT_FPS, holdMs = HOLD_MS, graceMs = GRACE_MS } = {}) {
    Object.assign(this, { limitFps, holdMs, graceMs });
    this.win = []; this.slowSince = null; this.armed = true; this.fired = false; this.graceUntil = null;
  }
  /** Start the grace period again (after a quality change). */
  restart(now) { this.win = []; this.slowSince = null; this.graceUntil = now + this.graceMs; }
  /** The user chose High again: never switch automatically again this visit. */
  disarm() { this.armed = false; this.slowSince = null; }
  /** One animation frame at time `now` (ms) that took `dt` ms since the previous one. Returns true exactly once, when it is time to drop to Performance. */
  push(now, dt) {
    if (this.graceUntil === null) this.graceUntil = now + this.graceMs;
    if (!this.armed || this.fired) return false;
    if (!(dt > 0) || dt > 250) { this.win = []; this.slowSince = null; return false; }      // a sleeping tab or an idle gap is not slowness
    this.win.push(dt); if (this.win.length > WINDOW) this.win.shift();
    if (now < this.graceUntil || this.win.length < WINDOW) return false;
    const fps = (this.win.length * 1000) / this.win.reduce((a, b) => a + b, 0);
    if (fps >= this.limitFps) { this.slowSince = null; return false; }
    if (this.slowSince === null) this.slowSince = now;
    if (now - this.slowSince >= this.holdMs) { this.fired = true; return true; }
    return false;
  }
}

// Staged loading (ADR 0062). Everything the viewer downloads after the building model goes through one queue: first what the opening view needs
// (stage 0), then the floor being looked at, then the other floors, nearest first. The order is decided when a slot becomes free, so turning to
// another floor while things are still loading brings that floor forward. Pure logic (no DOM, no Three.js): it runs in Node.
export class LoadPlan {
  constructor({ slots = 4, onChange = () => {} } = {}) {
    this.slots = slots; this.onChange = onChange;
    this.waiting = []; this.running = new Set(); this.seq = 0;
    this.weight = 0; this.loaded = 0; this.failed = [];
    this.focus = null; this.order = {};
    this.open = false; this.waiters = [];
  }

  /** order: { levelId: number } (0 = ground): how far apart two floors are. */
  setOrder(order) { this.order = { ...order }; }

  /** The floor being looked at (null: the whole house from outside). */
  setFocus(level) { this.focus = level ?? null; }

  /** One download. stage: 0 = the opening view needs it, 1 = detail (a value or a function). levels: the floors that show it (a list or a function; empty =
   *  everywhere). run: () => promise. Resolves like run(); a failure counts as finished, so one missing file can never hold up the rest. */
  add({ run, stage = 1, levels = [], weight = 1, name = '' }) {
    const t = { run, stage, levels, weight, name, seq: this.seq++ };
    this.weight += weight;
    const p = new Promise((resolve, reject) => { t.resolve = resolve; t.reject = reject; });
    this.waiting.push(t);
    this.pump();
    return p;
  }

  /** Nothing is fetched before start(): by then every task knows which floors use it. */
  start() { this.open = true; this.pump(); this.settle(); }

  stageOf(t) { return typeof t.stage === 'function' ? t.stage() : t.stage; }

  rank(t) {
    const lv = (typeof t.levels === 'function' ? t.levels() : t.levels) ?? [], o = this.order;
    const near = !lv.length || this.focus === null ? 0 : Math.min(...lv.map((l) => (l === this.focus ? 0 : 1 + Math.abs((o[l] ?? 9) - (o[this.focus] ?? 0)))));
    const low = lv.length ? Math.min(...lv.map((l) => o[l] ?? 9)) : -1;      // from outside: the ground floor first
    return [this.stageOf(t), near, low, t.seq];
  }

  next() {
    let best = null, br = null;
    for (const t of this.waiting) {
      const r = this.rank(t);
      const i = br === null ? -1 : r.findIndex((v, k) => v !== br[k]);
      if (br === null || (i >= 0 && r[i] < br[i])) { best = t; br = r; }
    }
    return best;
  }

  pump() {
    while (this.open && this.running.size < this.slots && this.waiting.length) {
      const t = this.next();
      this.waiting.splice(this.waiting.indexOf(t), 1);
      this.running.add(t);
      Promise.resolve().then(t.run).then((v) => { t.resolve(v); }, (e) => { this.failed.push(t.name); t.reject(e); }).finally(() => {
        this.running.delete(t);
        this.loaded += t.weight;
        this.onChange(this);
        this.pump();
        this.settle();
      });
    }
  }

  /** Share of the whole plan that has arrived, 0..1. */
  get progress() { return this.weight ? this.loaded / this.weight : 1; }

  left(stage = Infinity) { return [...this.running, ...this.waiting].filter((t) => this.stageOf(t) <= stage).length; }

  /** Resolves when nothing up to this stage is left (default: nothing at all). */
  whenDone(stage = Infinity) {
    return new Promise((resolve) => { this.waiters.push({ stage, resolve }); if (this.open) this.settle(); });
  }

  settle() {
    if (!this.open) return;
    this.waiters = this.waiters.filter((w) => { if (this.left(w.stage)) return true; w.resolve(); return false; });
  }
}

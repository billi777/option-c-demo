// Interactive minimap (generic). Drawn with the 2D canvas from `manifest.minimap` (resolved geometry, glTF metres):
// no second 3D pass. One linear transform maps world (x, z) to map pixels; the marker uses the real camera.
//
// Pure helpers (exported for tests): makeTransform, roomAt, levelAt, dirAngle, fitBox, pointInPolygon.

/** World (x, z) <-> canvas px for a w x h box with padding; north (plan +y = glTF -z) is up. */
export function makeTransform(bounds, w, h, pad = 8) {
  const [x0, z0, x1, z1] = bounds;
  const bw = Math.max(x1 - x0, 1e-6), bh = Math.max(z1 - z0, 1e-6);
  const k = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh);
  const ox = (w - bw * k) / 2 - x0 * k, oz = (h - bh * k) / 2 - z0 * k;
  return {
    k, ox, oz,
    toMap: (x, z) => [x * k + ox, z * k + oz],
    fromMap: (px, py) => [(px - ox) / k, (py - oz) / k],
  };
}

/** Largest w x h that fits the world bounds' aspect inside maxW x maxH (so the panel hugs the plan). */
export function fitBox(bounds, maxW, maxH, pad = 8) {
  const bw = bounds[2] - bounds[0], bh = bounds[3] - bounds[1];
  const k = Math.min((maxW - 2 * pad) / bw, (maxH - 2 * pad) / bh);
  return [Math.round(bw * k + 2 * pad), Math.round(bh * k + 2 * pad)];
}

export function pointInPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The room (id) whose floor contains world (x, z) on a level, else null (outside the property: no guess). */
export function roomAt(minimap, levelId, x, z) {
  const lv = minimap.levels[levelId];
  if (!lv) return null;
  for (const r of lv.rooms) if (r.polys.some((p) => pointInPolygon(x, z, p))) return r.id;
  return null;
}

/** The level a walker standing at feet height y is on: the highest level whose floor is within `tol` above y. */
export function levelAt(levels, y, tol = 0.25) {
  let best = levels[0];
  for (const l of levels) if (l.ffl_m <= y + tol && l.ffl_m >= best.ffl_m) best = l;
  return best;
}

/** Heading on the map (canvas radians, 0 = east, +y down) from a world direction (x, z). */
export const dirAngle = (fx, fz) => Math.atan2(fz, fx);

const COMPACT = { desktop: [210, 210], tablet: [150, 150], mobile: [100, 100] };      // phones and tablets: smaller so the house fills the screen (ADR 0058)

export class Minimap {
  /**
   * @param {object} o
   * @param {object} o.manifest viewer manifest (needs .minimap, .levels, .rooms)
   * @param {() => ({x:number,z:number,y:number,fx:number,fz:number,levelId:string|null})} o.getState camera state
   * @param {(roomId:string) => void} o.onPick fly the camera to this room (existing fly-in)
   * @param {(roomId:string) => boolean} o.canGo true if the room has a validated safe spawn
   * @param {HTMLElement} o.host container (bottom-right HUD)
   * @param {boolean} o.touch
   */
  constructor({ manifest, getState, onPick, canGo, host, touch }) {
    this.m = manifest;
    this.map = manifest.minimap;
    this.getState = getState;
    this.onPick = onPick;
    this.canGo = canGo;
    this.touch = touch;
    this.names = Object.fromEntries(manifest.rooms.map((r) => [r.id, r.name]));
    this.levels = manifest.levels;
    this.expanded = false;
    this.collapsed = touch;          // mobile starts collapsed to a small "Map" pill: the walkthrough stays unobstructed
    this.override = null;            // level chosen with the expanded map's tabs (until the walker changes level)
    this.lastFollow = null;
    this.lastKey = '';
    this.cache = null;
    this.current = { levelId: null, roomId: null, px: 0, py: 0, angle: 0 };

    const el = (tag, cls, parent, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; parent?.appendChild(e); return e; };
    this.root = el('div', 'mm', host);
    this.root.id = 'minimap';
    const head = el('div', 'mm-head', this.root);
    this.title = el('span', 'mm-title', head);
    this.tabs = el('span', 'mm-tabs', head);
    this.btnExpand = el('button', 'mm-btn', head, '⤢');
    this.btnExpand.title = 'Expand the map';
    this.btnExpand.setAttribute('aria-label', 'Expand map');
    this.btnCollapse = el('button', 'mm-btn', head, '–');
    this.btnCollapse.title = 'Collapse the map';
    this.btnCollapse.setAttribute('aria-label', 'Collapse map');
    this.canvas = el('canvas', 'mm-canvas', this.root);
    this.ctx = this.canvas.getContext('2d');
    this.pill = el('button', 'mm-pill', host, 'Map');
    this.pill.title = 'Show the map';
    this.btnExpand.onclick = () => this.setExpanded(!this.expanded);
    this.btnCollapse.onclick = () => (this.expanded ? this.setExpanded(false) : this.setCollapsed(true));
    this.pill.onclick = () => this.setCollapsed(false);
    this.canvas.addEventListener('click', (e) => this._click(e));
    this.canvas.addEventListener('pointermove', (e) => { this.canvas.style.cursor = this._roomAtEvent(e) ? 'pointer' : 'default'; });
    window.addEventListener('resize', () => { this.lastKey = ''; this.cache = null; });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.expanded) this.setExpanded(false); });
    this._applyLayout();
  }

  setCollapsed(v) { this.collapsed = v; if (!v) this.lastKey = ''; this._applyLayout(); }
  setExpanded(v) { this.expanded = v; if (v) this.collapsed = false; this.lastKey = ''; this.cache = null; this._applyLayout(); }
  setVisible(v) { this.root.parentElement.classList.toggle('mm-off', !v); }

  _boxMax() {
    if (this.expanded) return [Math.min(window.innerWidth - 24, 680), Math.min(window.innerHeight - 140, 560)];
    if (window.innerHeight < 520) return [112, 112];        // landscape phones: keep the walkthrough viewport
    if (this.touch || window.innerWidth <= 640) return window.innerWidth <= 640 ? COMPACT.mobile : COMPACT.tablet;
    return window.innerWidth <= 1100 ? COMPACT.tablet : COMPACT.desktop;
  }

  _applyLayout() {
    const [w, h] = fitBox(this.map.bounds, ...this._boxMax(), 8);
    this.size = [w, h];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.dpr = dpr;
    this.root.classList.toggle('expanded', this.expanded);
    this.root.hidden = this.collapsed;
    this.pill.hidden = !this.collapsed;
    this.tabs.hidden = !this.expanded;
    this.btnExpand.textContent = this.expanded ? '✕' : '⤢';
    this.btnExpand.title = this.expanded ? 'Close the expanded map' : 'Expand the map';
    this.btnCollapse.hidden = this.expanded;
    this.cache = null;
    this.lastKey = '';
  }

  _viewLevel(state) {
    const follow = state.levelId ?? this.levels[0].id;
    if (follow !== this.lastFollow) { this.lastFollow = follow; this.override = null; }
    return this.override ?? follow;
  }

  _roomAtEvent(e) {
    const r = this.canvas.getBoundingClientRect();
    const t = makeTransform(this.map.bounds, this.size[0], this.size[1], 8);
    const [x, z] = t.fromMap(e.clientX - r.left, e.clientY - r.top);
    const id = roomAt(this.map, this.current.levelId, x, z);
    return id && this.canGo(id) ? id : null;
  }

  _click(e) {
    const id = this._roomAtEvent(e);
    if (!id) return;
    this.onPick(id);
    if (this.expanded) this.setExpanded(false);
  }

  _tabs(view) {
    this.tabs.textContent = '';
    for (const l of this.levels) {
      const b = document.createElement('button');
      b.className = `mm-tab${l.id === view ? ' on' : ''}`;
      b.textContent = l.id;
      b.title = l.name;
      b.setAttribute('aria-label', `Map of ${l.name}`);
      b.setAttribute('aria-pressed', String(l.id === view));
      b.onclick = () => { this.override = l.id; this.lastKey = ''; this.cache = null; };
      this.tabs.appendChild(b);
    }
  }

  _static(view, hl) {
    const [w, h] = this.size, dpr = this.dpr;
    const c = document.createElement('canvas');
    c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t = makeTransform(this.map.bounds, w, h, 8);
    const lv = this.map.levels[view];
    const poly = (p) => { g.beginPath(); p.forEach(([x, z], i) => { const [px, py] = t.toMap(x, z); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.closePath(); };
    for (const r of lv.rooms) {
      g.fillStyle = r.id === hl ? 'rgba(240,166,58,0.42)' : 'rgba(255,255,255,0.09)';
      r.polys.forEach((p) => { poly(p); g.fill(); });
    }
    g.fillStyle = 'rgba(190,150,100,0.55)';
    for (const s of lv.stairs) { poly(s.rect); g.fill(); }
    g.fillStyle = 'rgba(236,240,243,0.92)';
    g.strokeStyle = 'rgba(236,240,243,0.92)';
    g.lineWidth = 0.5;
    for (const p of lv.walls) { poly(p); g.fill(); g.stroke(); }
    // names only where they fit inside their room
    const size = this.expanded ? 12 : 9;
    g.font = `600 ${size}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const r of lv.rooms) {
      if (!r.label) continue;
      const xs = r.polys.flat().map((p) => p[0]), zs = r.polys.flat().map((p) => p[1]);
      const bw = (Math.max(...xs) - Math.min(...xs)) * t.k, bh = (Math.max(...zs) - Math.min(...zs)) * t.k;
      const name = (this.names[r.id] ?? r.id).replace(/\s*\/\s*/g, ' / ');
      const words = name.split(' ');
      const lines = [name];
      if (words.length > 1) { const mid = Math.ceil(words.length / 2); lines.push(words.slice(0, mid).join(' '), words.slice(mid).join(' ')); }
      const fits = (ls) => size * 1.25 * ls.length < bh - 2 && ls.every((s) => g.measureText(s).width < bw - 4);
      const use = fits([lines[0]]) ? [lines[0]] : lines.length > 1 && fits(lines.slice(1)) ? lines.slice(1) : null;
      if (!use) continue;
      const [px, py] = t.toMap(r.label[0], r.label[1]);
      g.fillStyle = r.id === hl ? '#fff' : 'rgba(255,255,255,0.78)';
      use.forEach((s, i) => g.fillText(s, px, py + (i - (use.length - 1) / 2) * size * 1.25));
    }
    return c;
  }

  /** Call every frame: redraws only when the marker, level, room or layout changed. */
  update() {
    if (this.collapsed) return;
    const s = this.getState();
    const view = this._viewLevel(s);
    const t = makeTransform(this.map.bounds, this.size[0], this.size[1], 8);
    const [px, py] = t.toMap(s.x, s.z);
    const angle = s.fx || s.fz ? dirAngle(s.fx, s.fz) : null;
    const onView = (s.levelId ?? this.levels[0].id) === view;
    const room = onView ? roomAt(this.map, view, s.x, s.z) : null;
    const key = `${view}|${room}|${Math.round(px * 2)}|${Math.round(py * 2)}|${angle === null ? 'n' : Math.round(angle * 40)}|${onView}|${this.size}`;
    this.current = { levelId: view, roomId: room, px, py, angle, onView };
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.title.textContent = this.levels.find((l) => l.id === view)?.name ?? view;
    if (this.expanded) this._tabs(view);
    const ck = `${view}|${room}|${this.size}|${this.expanded}`;
    if (!this.cache || this.cache.key !== ck) this.cache = { key: ck, img: this._static(view, room) };
    const g = this.ctx, [w, h] = this.size;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.cache.img, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (onView && px >= -2 && py >= -2 && px <= w + 2 && py <= h + 2) {
      const len = this.expanded ? 46 : 28;
      if (angle !== null) {
        const grad = g.createRadialGradient(px, py, 0, px, py, len);
        grad.addColorStop(0, 'rgba(240,166,58,0.85)');
        grad.addColorStop(1, 'rgba(240,166,58,0)');
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(px, py); g.arc(px, py, len, angle - 0.62, angle + 0.62); g.closePath(); g.fill();
      }
      g.fillStyle = '#f0a63a'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(px, py, this.expanded ? 5 : 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }
}

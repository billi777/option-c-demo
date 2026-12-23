// First-person walk controls: mouse/touch look, keyboard + on-screen stick movement,
// wall collision (horizontal rays) and floor/stair following (downward ray).
// Generic: it only knows "collider" meshes and "ground" meshes, supplied by the caller.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

const SIDE = 0.7;   // lateral probe offset as a fraction of the walker radius (doors are 0.7+ m wide: the walker is 0.5 m)

export class WalkControls {
  constructor(camera, dom, { colliders, grounds, highColliders = () => [], eyeHeight = 1.5, radius = 0.25, speed = 1.4 } = {}) {
    this.camera = camera;
    this.dom = dom;
    this.colliders = colliders;   // () => Mesh[]
    this.grounds = grounds;       // () => Mesh[]
    // Obstacles only above knee height (stairs: you climb them from the treads, but cannot walk
    // into the side or underside of a flight).
    this.highColliders = highColliders;
    this.eyeHeight = eyeHeight;
    this.radius = radius;
    this.speed = speed;
    this.stepHeight = 0.45;       // max rise climbed without a stair stop (stair risers are ~0.2)
    this.bodyHeights = [0.3, 0.95, 1.5];
    this.feet = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.vy = 0;
    this.enabled = false;
    this.mouseFree = () => false;      // a tool that needs the pointer says true: a click then never locks it, a drag still looks round
    this.carrying = false;             // something is being dragged along: the view stays still
    this.keys = new Set();
    this.stick = { x: 0, y: 0 };
    this.ray = new THREE.Raycaster();
    this.ray.layers.enableAll();   // element meshes are on the render batcher's source layer
    this.touches = new Map();     // touch id -> {kind: 'move'|'look', x0, y0, x, y}
    this.onPinch = null;          // (ratio) => void: two 'look' fingers spreading (>1) or closing (<1)
    this.pinchDist = null;
    this._bind();
  }

  setPose(position, yaw = 0) {
    this.feet.copy(position);
    this.yaw = yaw;
    this.pitch = 0;
    this.vy = 0;
    this._settle();
    this._apply();
  }

  _bind() {
    const look = (dx, dy, k) => {
      this.yaw -= dx * k;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -1.45, 1.45);
    };
    // Desktop: pointer lock when available, else drag to look.
    this.dom.addEventListener('click', () => {
      if (this.enabled && !this.isTouch && !this.mouseFree() && this.dom.requestPointerLock) this.dom.requestPointerLock()?.catch?.(() => { /* refused by the browser: dragging still looks round */ });
    });
    let drag = null;
    this.dom.addEventListener('mousedown', (e) => { if (this.enabled) drag = { x: e.clientX, y: e.clientY }; });
    window.addEventListener('mouseup', () => { drag = null; });
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || this.carrying) return;
      if (document.pointerLockElement === this.dom) look(e.movementX, e.movementY, 0.0022);
      else if (drag) { look(e.clientX - drag.x, e.clientY - drag.y, 0.005); drag = { x: e.clientX, y: e.clientY }; }
    });
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.target.closest?.('select, input:not([type=checkbox]), textarea')) return;      // typing a comment or moving a slider must not walk
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || (e.code === 'Space' && !e.target.closest?.('button, summary, input, a'))) e.preventDefault();      // Space still presses a button that has the focus
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    // Touch: a touch starting in the left 40 % drives a virtual stick; elsewhere it looks around.
    const stickEl = document.getElementById('stick');
    const knob = document.getElementById('stick-knob');
    const R = 50;
    this.dom.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      this.isTouch = true;
      for (const t of e.changedTouches) {
        const kind = t.clientX < window.innerWidth * 0.4 && ![...this.touches.values()].some((v) => v.kind === 'move')
          ? 'move' : 'look';
        this.touches.set(t.identifier, { kind, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY });
        const looking = [...this.touches.values()].filter((v) => v.kind === 'look');
        if (looking.length === 2) this.pinchDist = Math.hypot(looking[0].x - looking[1].x, looking[0].y - looking[1].y);
        if (kind === 'move') {
          stickEl.style.left = `${t.clientX}px`; stickEl.style.top = `${t.clientY}px`;
          knob.style.transform = 'translate(0,0)'; stickEl.hidden = false;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const lookTouches = () => [...this.touches.values()].filter((v) => v.kind === 'look');
    this.dom.addEventListener('touchmove', (e) => {
      if (!this.enabled || this.carrying) return;
      // Two look fingers = pinch (field of view); one look finger = look around.
      for (const t of e.changedTouches) {
        const s = this.touches.get(t.identifier);
        if (s) { s.nx = t.clientX; s.ny = t.clientY; }
      }
      const looks = lookTouches();
      if (looks.length >= 2) {
        const [a, b] = looks;
        const d = Math.hypot((a.nx ?? a.x) - (b.nx ?? b.x), (a.ny ?? a.y) - (b.ny ?? b.y));
        if (this.pinchDist && d > 0) this.pinch(d / this.pinchDist);
        this.pinchDist = d;
        for (const v of looks) { v.x = v.nx ?? v.x; v.y = v.ny ?? v.y; }
      } else {
        this.pinchDist = null;
      }
      for (const t of e.changedTouches) {
        const s = this.touches.get(t.identifier);
        if (!s) continue;
        if (s.kind === 'look') { if (looks.length < 2) look(t.clientX - s.x, t.clientY - s.y, 0.006); }
        else {
          let dx = t.clientX - s.x0, dy = t.clientY - s.y0;
          const len = Math.hypot(dx, dy);
          if (len > R) { dx *= R / len; dy *= R / len; }
          knob.style.transform = `translate(${dx}px, ${dy}px)`;
          this.stick = { x: dx / R, y: -dy / R };
        }
        s.x = t.clientX; s.y = t.clientY;
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        const s = this.touches.get(t.identifier);
        if (s?.kind === 'move') { this.stick = { x: 0, y: 0 }; stickEl.hidden = true; }
        this.touches.delete(t.identifier);
      }
      if (lookTouches().length < 2) this.pinchDist = null;
    };
    this.dom.addEventListener('touchend', end);
    this.dom.addEventListener('touchcancel', end);
  }

  /** Pinch gesture by `ratio` (current / previous finger distance). */
  pinch(ratio) {
    if (this.enabled && this.onPinch && Number.isFinite(ratio) && ratio > 0) this.onPinch(ratio);
  }

  _input() {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const turn = (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    f += this.stick.y;
    r += this.stick.x;
    const run = k.has('ShiftLeft') || k.has('ShiftRight') ? 2 : 1;
    return { f: THREE.MathUtils.clamp(f, -1, 1), r: THREE.MathUtils.clamp(r, -1, 1), turn, run };
  }

  _blocked(dir, dist) {
    const cols = this.colliders();
    const high = this.highColliders();
    for (const h of this.bodyHeights) {
      // Stairs block at waist height only: head clearance is the engine's check (V055), not the walker's.
      const list = h >= 0.9 && h <= 1.2 ? cols.concat(high) : cols;
      if (!list.length) continue;
      // three rays (centre and +-SIDE of the walker's radius to each side) so the body, not a point, meets a wall: a single centre ray
      // slipped past the END of a wall and let a diagonal walk clip into it (loft landing, self-test "wall crossings")
      for (const off of [0, SIDE * this.radius, -SIDE * this.radius]) {
        this.ray.set(new THREE.Vector3(this.feet.x - dir.z * off, this.feet.y + h, this.feet.z + dir.x * off), dir);
        this.ray.near = 0;
        this.ray.far = dist + this.radius;
        if (this.ray.intersectObjects(list, false).length) return true;
      }
    }
    return false;
  }

  /** True if something solid is directly overhead within head height at the current position. */
  headBlocked() {
    this.ray.set(new THREE.Vector3(this.feet.x, this.feet.y + 0.05, this.feet.z), UP);
    this.ray.near = 0;
    this.ray.far = this.eyeHeight + 0.3;
    return this.ray.intersectObjects(this.colliders().concat(this.highColliders()), false).length > 0;
  }

  _groundBelow() {
    const origin = new THREE.Vector3(this.feet.x, this.feet.y + this.stepHeight, this.feet.z);
    this.ray.set(origin, DOWN);
    this.ray.near = 0;
    this.ray.far = 200;
    const hit = this.ray.intersectObjects(this.grounds(), false)[0];
    return hit ? hit.point.y : null;
  }

  _settle() {
    const g = this._groundBelow();
    if (g !== null) this.feet.y = g;
  }

  update(dt) {
    if (!this.enabled) return;
    dt = Math.min(dt, 0.1);
    const { f, r, turn, run } = this._input();
    this.yaw += turn * 1.8 * dt;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3().crossVectors(fwd, UP);
    const move = fwd.multiplyScalar(f).add(right.multiplyScalar(r));
    if (move.lengthSq() > 1) move.normalize();
    move.multiplyScalar(this.speed * run * dt);
    // Slide along walls: try each horizontal axis separately.
    for (const axis of ['x', 'z']) {
      const d = move[axis];
      if (Math.abs(d) < 1e-6) continue;
      const dir = new THREE.Vector3(axis === 'x' ? Math.sign(d) : 0, 0, axis === 'z' ? Math.sign(d) : 0);
      if (!this._blocked(dir, Math.abs(d))) this.feet[axis] += d;
    }
    // Follow floors and stairs: step up small rises, fall under gravity otherwise.
    const g = this._groundBelow();
    if (g !== null && g >= this.feet.y - 0.06) { this.feet.y = g; this.vy = 0; }
    else {
      this.vy -= 9.8 * dt;
      this.feet.y += this.vy * dt;
      const floor = g ?? -50;
      if (this.feet.y <= floor) { this.feet.y = floor; this.vy = 0; }
    }
    this._apply();
  }

  _apply() {
    this.camera.position.set(this.feet.x, this.feet.y + this.eyeHeight, this.feet.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}

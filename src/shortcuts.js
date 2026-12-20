// Keyboard shortcuts (ADR 0063). keyAction is a pure rule, unit-tested in Node; setupShortcuts only wires it to the page. Every shortcut does what its button does.
/** What a key press asks for, or null. e: { key, ctrl, alt, meta, shift, repeat }; ctx: { typing: the focus is in a field, modal: a full-screen photo is open, editing: furniture is being moved }. */
export function keyAction(e, { typing = false, modal = false, editing = false } = {}) {
  if (e.key === 'Escape') return modal ? null : { do: 'close' };                  // also from inside a field; a full-screen photo closes itself
  if (e.ctrl || e.alt || e.meta || typing || modal || e.repeat) return null;
  if (e.key === '?') return { do: 'help' };
  if (e.shift) return null;
  if (/^\d$/.test(e.key)) return { do: 'floor', n: Number(e.key) };               // 1 = the lowest floor, 0 = the whole house
  if (editing) return null;
  return { l: { do: 'lights' }, t: { do: 'tour' } }[e.key.toLowerCase()] ?? null;
}

const TURN = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
const ZOOM = { Equal: -1, NumpadAdd: -1, Minus: 1, NumpadSubtract: 1 };

/** Pure: the drone's next position as [azimuth, polar angle, distance] after dt seconds with these keys held. */
export function droneStep([az, polar, dist], codes, dt, { minPolar = 0.05, maxPolar = Math.PI * 0.495, minDist = 0.5, maxDist = 1e9 } = {}) {
  let x = 0, y = 0, z = 0;
  for (const c of codes) { x += TURN[c]?.[0] ?? 0; y += TURN[c]?.[1] ?? 0; z += ZOOM[c] ?? 0; }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), one = (v) => clamp(v, -1, 1);
  return [az + one(x) * 1.1 * dt, clamp(polar + one(y) * 0.7 * dt, minPolar, maxPolar), clamp(dist * Math.exp(one(z) * 0.9 * dt), minDist, maxDist)];
}

const FIELD = 'input:not([type=checkbox]):not([type=button]), select, textarea, [contenteditable=true]';

/** act: { close(), help(), floor(n), lights(), tour() }; drone: { active(): may the keys turn the view now?, start(): a hand on the controls, orbit, camera, limits() }. */
export function setupShortcuts({ act, drone, isModal = () => false, isEditing = () => false }) {
  const held = new Set();
  let last = 0, running = false;
  const step = (now) => {
    if (!held.size || !drone.active()) { running = false; held.clear(); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const { orbit, camera } = drone, v = camera.position.clone().sub(orbit.target), r = v.length();
    const [az, polar, dist] = droneStep([Math.atan2(v.x, v.z), Math.acos(Math.max(-1, Math.min(1, v.y / r))), r], held, dt, drone.limits());
    camera.position.copy(orbit.target).add(v.set(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az)).multiplyScalar(dist));
    orbit.update();
    requestAnimationFrame(step);
  };
  window.addEventListener('keydown', (e) => {
    const typing = !!e.target.closest?.(FIELD);
    const a = keyAction({ key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, shift: e.shiftKey, repeat: e.repeat }, { typing, modal: isModal(), editing: isEditing() });
    if (a) { if (act[a.do](a.n) !== false && a.do !== 'close') e.preventDefault(); return; }
    if (typing || e.ctrlKey || e.altKey || e.metaKey || isModal() || isEditing() || !(e.code in TURN || e.code in ZOOM) || !drone.active()) return;
    e.preventDefault(); held.add(e.code);
    if (!running) { running = true; drone.start?.(); last = performance.now(); requestAnimationFrame(step); }
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
}

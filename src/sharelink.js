// Share link to an exact view (ADR 0046): the mode, floor, lighting preset, brightness sliders and camera in short, readable
// URL parameters. Pure functions (no DOM, no Three.js) so they run in Node tests; main.js reads and applies the state.
//   m=o|w   mode (Drone / Walk)          fl=<level id>   floor cut           dh=1   dollhouse view of that floor
//   lt=<preset>  lighting preset         led=0..100  rl=0..100  the LED lights / Room lights sliders
//   c=x,y,z  camera (Drone) or feet (Walk), metres     t=x,y,z  Drone target       y= p=  Walk yaw / pitch (deg)   f= Walk FOV (deg)
// Everything is rounded to centimetres / tenths of a degree; no address or coordinates of the site are ever included.
export const SHARE_KEYS = ['m', 'fl', 'dh', 'lt', 'led', 'rl', 'c', 't', 'y', 'p', 'f'];
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
const vec = (a) => a.map((v) => r2(v)).join(',');
const parseVec = (s) => { const v = (s || '').split(',').map(Number); return v.length === 3 && v.every(Number.isFinite) ? v : null; };
const num = (s, lo, hi) => { if (s === null || s === '' || s === undefined) return null; const n = Number(s); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };

/** state: { mode:'orbit'|'walk', level?:id, dollhouse?:bool, scene?, led?:0..1, room?:0..1, pos:[x,y,z], target?:[x,y,z], yaw?:deg, pitch?:deg, fov?:deg }
 *  -> URLSearchParams string without a leading '?'. `base` keeps any other parameters of the current address. */
export function encodeView(state, base = '') {
  const p = new URLSearchParams(base);
  for (const k of SHARE_KEYS) p.delete(k);
  p.set('m', state.mode === 'walk' ? 'w' : 'o');
  if (state.level) { p.set('fl', state.level); if (state.dollhouse) p.set('dh', '1'); }
  if (state.scene) p.set('lt', state.scene);
  if (state.led != null) p.set('led', String(Math.round(state.led * 100)));
  if (state.room != null) p.set('rl', String(Math.round(state.room * 100)));
  if (state.pos) p.set('c', vec(state.pos));
  if (state.mode === 'walk') {
    if (state.yaw != null) p.set('y', String(r1(state.yaw)));
    if (state.pitch != null) p.set('p', String(r1(state.pitch)));
    if (state.fov != null) p.set('f', String(r1(state.fov)));
  } else if (state.target) p.set('t', vec(state.target));
  return p.toString().replace(/%2C/g, ',');
}

/** Parse a location.search string. Returns null when it carries no share parameters; unknown / invalid values are dropped. */
export function decodeView(search) {
  const p = new URLSearchParams(search);
  if (!p.has('m') && !p.has('c')) return null;
  const out = { mode: p.get('m') === 'w' ? 'walk' : 'orbit' };
  if (p.get('fl')) { out.level = p.get('fl'); out.dollhouse = p.get('dh') === '1'; }
  if (p.get('lt')) out.scene = p.get('lt');
  const led = num(p.get('led'), 0, 100), rl = num(p.get('rl'), 0, 100);
  if (led !== null) out.led = led / 100;
  if (rl !== null) out.room = rl / 100;
  const c = parseVec(p.get('c')), t = parseVec(p.get('t'));
  if (c) out.pos = c;
  if (t) out.target = t;
  const y = num(p.get('y'), -3600, 3600), pi = num(p.get('p'), -89, 89), f = num(p.get('f'), 20, 140);
  if (y !== null) out.yaw = y;
  if (pi !== null) out.pitch = pi;
  if (f !== null) out.fov = f;
  return out;
}

// Tap a piece of furniture, choose another (ADR 0122): a strip at the bottom with pictures of what fits in its place, colours, and Undo, Turn, Move, Remove, Back to approved. Everything that is changed goes
// through the furniture editor (layout.js), so it is saved, shared and checked like a piece that was moved.
import { offered } from './choices-math.js';

const cm = (mm) => `${Math.round(mm[0] / 10)} \u00d7 ${Math.round(mm[1] / 10)} cm`;
const PLAIN = { 'in a wall': 'it would stand in the wall', 'outside the rooms': 'it is too big for this place', 'on the stairs': 'it would stand on the stairs', 'blocking a doorway': 'it would block a doorway', 'overlapping other furniture': 'it would touch other furniture' };
const say = (why) => PLAIN[why] ?? why;

/** deps: THREE, scene, layout (setupLayout), choices, options(room, id) -> [{ label, choices: [{ id, label, color, picture }], value, set(id) }], tight(level) -> findings, thumb(id) -> data URL, requestRender, touch */
export function setupPick({ THREE, scene, layout, choices, options = () => [], tight = null, thumb = async () => null, requestRender, warm = async () => {}, prepare = () => {}, touch = false }) {
  const $ = (id) => document.getElementById(id), box = $('pick-strip'), row = $('ps-row'), dots = $('ps-dots'), note = $('ps-note'); if (!box) return null;
  let id = null, rows = '', busy = null, message = '', look = 0; const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  // ---- a soft light on the floor (or the wall) round the picked piece
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false, uniforms: { size: { value: new THREE.Vector2(1, 1) }, all: { value: new THREE.Vector2(1, 1) }, col: { value: new THREE.Color('#ffc46b') }, on: { value: 1 } },
    vertexShader: 'varying vec2 v; uniform vec2 all; void main() { v = position.xy * all; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * all, 0.0, 1.0); }',
    fragmentShader: 'varying vec2 v; uniform vec2 size; uniform vec3 col; uniform float on; void main() { float r = 0.06; vec2 q = abs(v) - size + r; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; float line = 1.0 - smoothstep(0.004, 0.012, abs(d - 0.012)), glow = d > 0.0 ? 0.55 * exp(-d * 22.0) : 0.10 * exp(d * 12.0); float a = max(line * 0.9, glow); if (a < 0.01) discard; gl_FragColor = vec4(col, a * on); }' });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); halo.visible = false; halo.raycast = () => {}; halo.frustumCulled = false; halo.renderOrder = 5; halo.name = 'pick-halo'; halo.userData.noCollide = true; scene.add(halo); const turn = new THREE.Quaternion(), down = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), up = new THREE.Vector3(0, 1, 0);
  const ring = () => {
    const f = id && layout.editing ? layout.stateOf(id) : null; halo.visible = !!f && !f.own; if (!halo.visible) return; const s = f, a = layout.assets[s.asset], bb = layout.box(s.asset), w = ((bb.maxX - bb.minX) / 2) * s.sx, d = (bb.maxZ - bb.minZ) / 2, t = (s.rot * Math.PI) / 180, c = [((bb.minX + bb.maxX) / 2) * s.sx, (bb.minZ + bb.maxZ) / 2], hung = layout.hangs(id); turn.setFromAxisAngle(up, t);
    if (hung) { mat.uniforms.size.value.set(w, bb.h / 2); halo.quaternion.copy(turn); halo.position.set(s.x, s.y + bb.y0 + bb.h / 2, s.z); } else { mat.uniforms.size.value.set(w, d); halo.quaternion.copy(turn).multiply(down); halo.position.set(s.x + c[0] * Math.cos(t) + c[1] * Math.sin(t), s.y + 0.016 + (a.category === 'decor' && bb.h < 0.05 ? bb.h : 0), s.z - c[0] * Math.sin(t) + c[1] * Math.cos(t)); }
    mat.uniforms.all.value.copy(mat.uniforms.size.value).addScalar(0.22); mat.uniforms.col.value.set(layout.message() ? '#ff6a5e' : '#ffc46b'); halo.updateMatrixWorld(true); requestRender(100);
  };

  // ---- the strip
  const tile = (key, name, size, picture, on, go) => { const b = make('button', `ps-tile${on ? ' on' : ''}`); b.type = 'button'; b.dataset.choice = key; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(on)); const im = make('span', 'ps-pic'); if (picture) im.style.backgroundImage = `url("${picture}")`; b.append(im, make('b', '', name), make('small', '', size)); b.onclick = () => go(b); return b; };
  const now = () => { const v = layout.edits()[id]; return v?.deleted ? '-' : v?.asset?.startsWith('choice:') ? v.asset.slice(7) : null; };
  const choose = async (key, b) => {
    if (busy) return; busy = key; b.classList.add('wait'); try { if (key) { const m = await choices.load(key); await warm(id, m); } const r = await layout.choose(id, key || null); message = r.ok ? '' : `That does not fit here: ${say(r.reason)}.`; if (r.ok && key) check(); } catch { message = 'That piece could not be fetched. Check the connection and try again.'; } busy = null; b.classList.remove('wait'); refresh();
  };
  /** A walkway that has become narrow is said in plain words. */
  const check = () => { if (!tight) return; const n = ++look, at = layout.approvedOf(id); setTimeout(() => { if (n !== look || !layout.editing) return; const was = new Set(tight(at.level, true).filter((f) => f.width === null || f.width < 0.6).map((f) => f.text)), f = tight(at.level, false).find((x) => x.room === at.room && (x.width === null || x.width < 0.6) && !was.has(x.text)); if (f) { message = `It fits, but it is tight: ${f.text.replace(/\.+$/, '')}.`; say2(); } }, 60); };
  const say2 = () => { const m = layout.message(); note.textContent = m ? `Not there: ${say(m)}.` : message || (layout.hold ? 'Drag anywhere to move it. Tap Move again when it is right.' : ''); note.hidden = !note.textContent; };
  const buttons = () => { const s = id && layout.stateOf(id), can = !!s && layout.mayMove(id), v = id && layout.edits()[id]; $('ps-undo').disabled = !layout.steps(); $('ps-turn').disabled = !can; $('ps-move').disabled = !can; $('ps-move').classList.toggle('on', layout.hold); $('ps-move').setAttribute('aria-pressed', String(layout.hold)); $('ps-remove').disabled = !s || layout.isFixed(id); $('ps-back').disabled = !v; };
  const list = () => {
    const kinds = offered(choices.index, layout.approvedOf(id)?.asset), key = `${id}|${kinds.map((k) => k.id)}`; if (rows === key) { const at = now(); for (const b of row.querySelectorAll('.ps-tile')) { const on = (b.dataset.choice || null) === at; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); } return; }
    rows = key; row.replaceChildren(); let no = 0; const own = layout.approvedOf(id), first = tile('', 'Approved', cm(layout.assets[own.asset].dims ?? [0, 0]), null, now() === null, (b) => choose(null, b)); row.append(first); thumb(id).then((u) => { if (u) first.firstChild.style.backgroundImage = `url("${u}")`; });
    for (const k of kinds) { if (kinds.length > 1) row.append(make('span', 'ps-kind', k.label)); for (const p of k.pieces) { const e = choices.index.pieces[p]; if (!layout.fit(id, p).ok) { no++; continue; } row.append(tile(p, e.name, cm(e.size_mm), choices.picture(p), now() === p, (b) => choose(p, b))); } }
    if (no) row.append(make('span', 'ps-no', `${no} more ${no === 1 ? 'is' : 'are'} too big for this place`)); row.scrollLeft = 0; const on = row.querySelector('.on'); if (on && on !== first) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const colours = () => {
    dots.replaceChildren(); const at = now(), e = at && at !== '-' && choices.index.pieces[at], swatch = (name, colour, on, go, picture) => { const b = make('button', `ps-dot${on ? ' on' : ''}`); b.type = 'button'; b.title = name; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', String(on)); b.style.background = picture ? `center / cover url("${picture}")` : colour; b.onclick = go; return b; };
    if (e) for (const t of e.tones) { const g = make('span', 'ps-tones'), have = layout.edits()[id].tint ?? {}, put = (c) => { const next = { ...have }; if (c) next[t.finish] = c; else delete next[t.finish]; layout.tint(id, next); }; g.append(swatch('As shown', t.is, !have[t.finish], () => put(null))); for (const [n, c] of t.tones) if (c.toLowerCase() !== t.is.toLowerCase()) g.append(swatch(n, c, have[t.finish] === c.toLowerCase(), () => put(c))); dots.append(g); }
    else if (id && layout.isFixed(id)) for (const o of options(layout.approvedOf(id))) { const g = make('span', 'ps-tones'); g.append(make('small', '', o.label)); for (const c of o.choices) g.append(swatch(c.label, c.color, o.value === c.id, async () => { await o.set(c.id); refresh(); }, c.picture)); dots.append(g); }
    dots.hidden = !dots.childElementCount;
  };
  const refresh = () => {
    const on = layout.editing; if (layout.selected && !String(layout.selected).startsWith('own:') && layout.selected !== id) { id = layout.selected; message = ''; rows = ''; } if (!on) { id = null; rows = ''; message = ''; look++; }
    box.classList.toggle('up', on); box.hidden = !on; document.body.classList.toggle('picking', on); if (!on) { ring(); return; } prepare();
    const it = id && layout.approvedOf(id), s = it && layout.stateOf(id), room = it && layout.roomName(it.room); $('ps-name').textContent = !it ? `${touch ? 'Tap' : 'Click'} a piece of furniture to change it` : `${s ? `${layout.assets[s.asset]?.called ? `${layout.assets[s.asset].called[0].toUpperCase()}${layout.assets[s.asset].called.slice(1)}: ${layout.labelOf(s.asset).replace(/^./, (c) => c.toLowerCase())}` : layout.labelOf(s.asset)}` : `${layout.labelOf(it.asset)}: taken away`}`; $('ps-room').textContent = room ?? '';
    const some = it && layout.offers(id); row.hidden = !some; if (some) list(); else { rows = ''; row.replaceChildren(); } colours(); buttons(); say2(); ring(); requestRender(100);
  };
  $('ps-undo').onclick = () => { layout.undo(); message = ''; refresh(); }; $('ps-turn').onclick = () => { layout.turn(); refresh(); }; $('ps-move').onclick = () => { layout.hold = !layout.hold; refresh(); }; $('ps-remove').onclick = () => { layout.remove(); refresh(); };
  $('ps-back').onclick = async () => { message = ''; const r = await layout.choose(id, null); if (!r.ok) message = `${r.reason}.`; refresh(); }; $('ps-done').onclick = () => layout.leaveEdit();
  $('ps-approved').onclick = () => { layout.leaveEdit(); layout.api.show('approved'); };
  for (const type of ['pointerdown', 'wheel', 'touchmove']) box.addEventListener(type, (e) => e.stopPropagation(), { passive: true }); row.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) row.scrollLeft += e.deltaY; }, { passive: true });
  layout.listeners.add(refresh); refresh(); return { refresh, get id() { return id; }, choose: (key) => choose(key, row.querySelector(`[data-choice="${key ?? ''}"]`) ?? row), halo };
}

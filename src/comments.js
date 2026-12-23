// Comment pins (ADR 0054): drop a numbered pin on the model with a note, keep it in this browser, jump back to its view, resolve or delete it, and
// export / import the pins as a file to share. Pins are DOM badges projected from their 3D point (nothing in the scene, nothing when none exist).
import { deviceStorage } from './store.js';
import { newPin, parseComments, mergePins, toDoc, storageKey, fmtWhen, MAX_TEXT } from './comment-math.js';

const $ = (id) => document.getElementById(id);

/** deps: THREE, camera, canvas, manifest, getMode, getCut, levelOrder (id -> order), pickables(), clipY(), getView(), applyView(view), setToolActive(bool), requestRender(ms), storage */
export function setupComments(deps) {
  const { THREE, camera, canvas, manifest, storage = deviceStorage() } = deps;
  const btn = $('comment-btn'), card = $('comment-card');
  if (!btn || !card) return null;
  const meta = { title: manifest.title ?? manifest.property?.name ?? 'house', state: manifest.state ?? 'proposed' };
  const key = storageKey(meta);
  let pins = [], adding = false, draft = null, seq = 0;
  try { const r = parseComments(storage?.getItem(key) ?? ''); if (r.pins) pins = r.pins; } catch { /* storage blocked: pins just are not remembered */ }
  const save = () => { try { storage?.setItem(key, JSON.stringify(toDoc(meta, pins))); } catch { /* private mode */ } };

  const layer = document.createElement('div'); layer.id = 'comment-layer'; layer.hidden = true; document.body.appendChild(layer);
  const els = new Map();
  const levelOrderOf = (id) => deps.levelOrder[id];
  const q = (s) => card.querySelector(s);
  const note = q('#cm-text'), msg = q('#cm-msg'), list = q('#cm-list');

  const ray = new THREE.Raycaster(); ray.layers.enableAll();
  const ndc = new THREE.Vector2();
  const hitAt = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const cap = deps.clipY();
    for (const h of ray.intersectObjects(deps.pickables(), false)) { if (cap !== null && h.point.y > cap + 0.002) continue; return h.point.toArray(); }
    return null;
  };
  const levelAtY = (y) => { let best = manifest.levels[0]?.id ?? null; for (const l of manifest.levels) if (y >= (l.ffl_m ?? 0) - 0.3) best = l.id; return best; };

  const render = () => {
    const open = pins.filter((p) => !p.resolved).length;
    btn.textContent = pins.length ? `Comments (${open})` : 'Comments';
    btn.classList.toggle('active', !card.hidden);
    for (const [id, e] of els) if (!pins.some((p) => p.id === id)) { e.remove(); els.delete(id); }
    pins.forEach((p, i) => {
      let e = els.get(p.id);
      if (!e) { e = document.createElement('button'); e.className = 'cm-pin'; e.type = 'button'; layer.appendChild(e); els.set(p.id, e); e.onclick = () => go(p.id); }
      e.textContent = String(i + 1); e.title = p.text; e.classList.toggle('done', p.resolved);
    });
    layer.hidden = !pins.length;
    list.textContent = '';
    pins.forEach((p, i) => {
      const row = document.createElement('div'); row.className = `cm-row${p.resolved ? ' done' : ''}`;
      const head = document.createElement('div'); head.className = 'cm-head';
      const n = document.createElement('b'); n.textContent = `${i + 1}`;
      const meta2 = document.createElement('span'); meta2.className = 'muted'; meta2.textContent = [p.level, p.author, fmtWhen(p.created)].filter(Boolean).join(' \u00b7 ');
      head.append(n, meta2);
      const t = document.createElement('div'); t.className = 'cm-text'; t.textContent = p.text;
      const act = document.createElement('div'); act.className = 'cm-act';
      const mk = (label, fn, title) => { const b = document.createElement('button'); b.textContent = label; b.title = title; b.onclick = fn; act.appendChild(b); };
      mk('Go to', () => go(p.id), 'Fly back to this pin\u2019s view');
      mk(p.resolved ? 'Reopen' : 'Resolve', () => { p.resolved = !p.resolved; save(); render(); }, 'Mark as done or open again');
      mk('Delete', () => { pins = pins.filter((x) => x.id !== p.id); save(); render(); }, 'Delete this pin');
      row.append(head, t, act);
      list.appendChild(row);
    });
    q('#cm-state').textContent = pins.length ? `${pins.length} pin${pins.length === 1 ? '' : 's'}, saved in this browser. Export to share them.` : 'No pins yet. Press Add pin, then tap the model.';
    q('#cm-add').classList.toggle('active', adding);
    q('#cm-add').textContent = adding ? 'Cancel' : 'Add pin';
    q('#cm-draft').hidden = !draft;
    deps.requestRender(100);
  };
  const go = (id) => { const p = pins.find((x) => x.id === id); if (p?.view) deps.applyView(p.view); deps.requestRender(300); };
  const setAdding = (on) => {
    adding = !!on && deps.getMode() === 'orbit'; deps.setToolActive(adding); if (!adding) { draft = null; note.value = ''; }
    msg.textContent = adding ? 'Tap the model where the comment belongs.' : (on && deps.getMode() !== 'orbit' ? 'Adding pins works in the Drone view; Go to still works anywhere.' : '');
    render();
  };

  let down = null;
  canvas.addEventListener('pointerdown', (e) => { if (adding && !draft && e.button === 0) down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!adding || draft || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), held = performance.now() - down.t; down = null;
    if (moved > 6 || held > 600) return;
    const p = hitAt(e);
    if (!p) { msg.textContent = 'That is not on the model. Try again.'; return; }
    draft = { point: p, level: levelAtY(p[1]), view: deps.getView() };
    msg.textContent = 'Write the comment, then Save pin.'; render(); note.focus();
  });
  q('#cm-save').onclick = () => {
    const text = note.value.trim();
    if (!text || !draft) { msg.textContent = 'Write a comment first.'; return; }
    pins.push(newPin({ text, author: q('#cm-author').value, ...draft, seq: ++seq + pins.length }));
    try { storage?.setItem('dsg-comment-author', q('#cm-author').value.trim().slice(0, 40)); } catch { /* private mode */ }
    draft = null; note.value = ''; adding = false; deps.setToolActive(false); msg.textContent = ''; save(); render();
  };
  q('#cm-cancel').onclick = () => { draft = null; note.value = ''; msg.textContent = 'Tap the model where the comment belongs.'; render(); };
  q('#cm-add').onclick = () => setAdding(!adding);
  q('#cm-close').onclick = () => { card.hidden = true; setAdding(false); render(); };
  btn.onclick = () => { card.hidden = !card.hidden; if (card.hidden) setAdding(false); render(); };
  try { q('#cm-author').value = storage?.getItem('dsg-comment-author') ?? ''; } catch { /* private mode */ }
  note.maxLength = MAX_TEXT;

  const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };
  q('#cm-export').onclick = () => download(`${meta.title.replace(/[^\w]+/g, '-').toLowerCase()}-comments.json`, JSON.stringify(toDoc(meta, pins), null, 1));
  const file = q('#cm-file');
  q('#cm-import').onclick = () => file.click();
  const importText = (text) => {
    const r = parseComments(text);
    if (r.error) { msg.textContent = r.error; return r; }
    const m = mergePins(pins, r.pins); pins = m.pins; save(); render();
    msg.textContent = `Imported ${m.added} pin${m.added === 1 ? '' : 's'}${m.skipped ? `, ${m.skipped} already here` : ''}${r.ignored ? `, ${r.ignored} ignored (not valid)` : ''}.`;
    return { ...r, ...m };
  };
  file.onchange = async () => { const f = file.files?.[0]; file.value = ''; if (f) importText(await f.text()); };

  // pin positions follow the camera: projected each frame, only while pins exist and are visible
  const v = new THREE.Vector3();
  const update = () => {
    if (layer.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight, cut = deps.getCut();
    const r = canvas.getBoundingClientRect();
    for (const p of pins) {
      const e = els.get(p.id); if (!e) continue;
      v.set(...p.point).project(camera);
      const lo = p.level ? levelOrderOf(p.level) : null;
      const hidden = v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05 || (cut !== null && lo !== null && lo > cut);
      e.style.display = hidden ? 'none' : '';
      if (!hidden) e.style.transform = `translate(${r.left + ((v.x + 1) / 2) * w - 12}px, ${r.top + ((1 - v.y) / 2) * h - 28}px)`;
    }
  };
  render();
  return { update, get pins() { return pins; }, importText, exportText: () => JSON.stringify(toDoc(meta, pins)), key, add: (text, point, level) => { pins.push(newPin({ text, point, level: level ?? levelAtY(point[1]), view: deps.getView(), seq: ++seq + pins.length })); save(); render(); }, go, remove: (id) => { pins = pins.filter((p) => p.id !== id); save(); render(); }, clear: () => { pins = []; save(); render(); } };
}

// Info points (ADR 0071): small dots in the model that open a card with a title, a few lines and an optional photo or link. The data is the
// property's hotspots.json, compiled into manifest.hotspots. Dots are buttons over the canvas (nothing is drawn in 3D, so no draw calls);
// a dot hides when a wall is between it and the camera, when its floor is cut away, and while the info points are switched off (More > Info points).

const $ = (id) => document.getElementById(id);

/** Which dots may show for the floor cut: every floor for the whole house, else the picked floor only (pure; tested in Node). */
export function shownOnCut(items, cut, levelOrder) {
  return items.filter((h) => cut === null || levelOrder[h.level] === cut);
}

/** deps: THREE, camera, canvas, manifest, getCut, levelOrder, occluders(), clipY(), requestRender(ms), base (model folder URL), onToggle(on) */
export function setupHotspots(deps) {
  const { THREE, camera, canvas, manifest } = deps;
  const items = manifest.hotspots?.items ?? [];
  const btn = $('hs-toggle'), card = $('hs-card');
  if (!items.length || !btn || !card) return null;
  btn.hidden = false;
  const layer = document.createElement('div'); layer.id = 'hs-layer'; layer.hidden = true; document.body.appendChild(layer);
  const dots = new Map();
  for (const h of items) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'hs-dot'; b.dataset.id = h.id;
    b.setAttribute('aria-label', `Info: ${h.title}`); b.title = h.title;
    b.onclick = (e) => { e.stopPropagation(); open(h.id); };
    layer.appendChild(b); dots.set(h.id, b);
  }
  let on = false, current = null;
  const set = (v) => {
    on = !!v; layer.hidden = !on; btn.classList.toggle('active', on); btn.setAttribute('aria-pressed', String(on));
    btn.textContent = 'Info points';
    btn.title = `Info points: ${on ? 'shown (click to hide)' : 'hidden (click to show small dots with notes about the house)'}`;
    if (!on) close();
    last = 0; deps.onToggle?.(on); deps.requestRender(200);
  };
  const close = () => { card.hidden = true; current = null; for (const d of dots.values()) d.classList.remove('open'); };
  const open = (id) => {
    const h = items.find((x) => x.id === id);
    if (!h) return;
    current = id;
    for (const [k, d] of dots) d.classList.toggle('open', k === id);
    $('hs-title').textContent = h.title;
    $('hs-text').textContent = h.text;
    $('hs-example').hidden = !h.example;
    const img = $('hs-photo');
    img.hidden = !h.photo;
    if (h.photo) { img.src = new URL(h.photo, deps.base).href; img.alt = h.title; } else img.removeAttribute('src');
    const a = $('hs-link');
    a.hidden = !h.link;
    if (h.link) { a.href = h.link; a.textContent = (() => { try { return `More: ${new URL(h.link).hostname}`; } catch { return 'More'; } })(); }
    card.hidden = false;
  };
  btn.onclick = () => set(!on);
  $('hs-close').onclick = close;

  // positions follow the camera every frame; the wall test (a ray from the camera to each dot) runs at most every 150 ms and only after a move
  const v = new THREE.Vector3(), ray = new THREE.Raycaster(), dir = new THREE.Vector3();
  ray.layers.enableAll();
  const hiddenBy = new Map();
  let last = 0, lastKey = '';
  const update = () => {
    if (!on) return;
    const cut = deps.getCut(), shown = new Set(shownOnCut(items, cut, deps.levelOrder).map((h) => h.id));
    const r = canvas.getBoundingClientRect(), w = r.width, hgt = r.height;
    const now = performance.now();
    const key = camera.matrixWorld.elements.map((x) => x.toFixed(3)).join() + cut;
    if (key !== lastKey && now - last > 150) {
      last = now; lastKey = key;
      const occ = deps.occluders(), cap = deps.clipY();
      for (const h of items) {
        if (!shown.has(h.id)) continue;
        v.set(...h.position);
        dir.copy(v).sub(camera.position);
        const dist = dir.length();
        ray.set(camera.position, dir.normalize()); ray.far = Math.max(0, dist - 0.08);
        hiddenBy.set(h.id, ray.intersectObjects(occ, false).some((x) => cap === null || x.point.y <= cap + 0.002));
      }
    }
    for (const h of items) {
      const d = dots.get(h.id);
      v.set(...h.position).project(camera);
      const hide = !shown.has(h.id) || hiddenBy.get(h.id) || v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02;
      d.style.display = hide ? 'none' : '';
      if (!hide) d.style.transform = `translate(${r.left + ((v.x + 1) / 2) * w - 14}px, ${r.top + ((1 - v.y) / 2) * hgt - 14}px)`;
    }
  };
  set(new URLSearchParams(location.search).get('info') === '1');
  return { update, set, open, close, get on() { return on; }, get current() { return current; }, items, hiddenBy };
}

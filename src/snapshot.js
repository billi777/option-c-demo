// Snapshot camera (ADR 0073): saves the current view as a PNG of up to 3840 x 2160 in the screen's shape, drawn once at full quality (every pixel
// rendered, ambient occlusion on), with a small "Preliminary visualisation" label and the date in the corner. On a phone that can share files it
// offers Share as well as Save. `renderStill` is also what the brochure uses for its pictures (ADR 0074).

const $ = (id) => document.getElementById(id);

/** Picture size: the screen's shape, as large as fits in max (3840 x 2160) and the graphics card's limit (pure; tested in Node). */
export function snapshotSize(cw, ch, maxW = 3840, maxH = 2160, limit = 16384) {
  const aspect = cw > 0 && ch > 0 ? cw / ch : 16 / 9;
  let w = maxW, h = Math.round(maxW / aspect);
  if (h > maxH) { h = maxH; w = Math.round(maxH * aspect); }
  const s = Math.min(1, limit / Math.max(w, h));
  return { w: Math.max(2, Math.round(w * s)), h: Math.max(2, Math.round(h * s)) };
}

/** "Preliminary visualisation · 21 Dec 2026" (the corner label), with the date of the picture. */
export function cornerText(date = new Date()) {
  return `Preliminary visualisation \u00b7 ${date.getDate()} ${date.toLocaleString('en-GB', { month: 'short' })} ${date.getFullYear()}`;
}

/** File name: <house>-snapshot-2026-12-21-0314.png */
export function snapshotName(id, date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${String(id || 'house').replace(/[^\w-]+/g, '-').toLowerCase()}-snapshot-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.png`;
}

/**
 * Draw the scene once at w x h pixels (optionally another shape than the screen) and return a 2D canvas with the picture. Everything is put back
 * before returning, and the screen is drawn again at once, so nothing flickers.
 */
export function renderStill({ renderer, camera, light, before = () => {} }, w, h) {
  const pr = renderer.getPixelRatio();
  const size = renderer.getSize({ set(x, y) { this.x = x; this.y = y; return this; } });          // the canvas's own size in CSS pixels
  const cssW = size.x, cssH = size.y;
  const aspect0 = camera.aspect;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    light.resize();
    before(camera);                                  // the polished floors mirror the room in the picture's own shape
    light.render(false);
    out.getContext('2d').drawImage(renderer.domElement, 0, 0, w, h);
  } finally {
    renderer.setPixelRatio(pr);
    renderer.setSize(cssW, cssH, false);
    camera.aspect = aspect0; camera.updateProjectionMatrix();
    light.resize();
    before(camera);
    light.render(false);
  }
  return out;
}

/** Write the corner label on a picture (bottom right, scaled to its size). */
export function stampCorner(canvas, text) {
  const g = canvas.getContext('2d'), s = Math.max(12, Math.round(canvas.height * 0.018)), pad = Math.round(s * 0.6);
  g.font = `600 ${s}px "Segoe UI", system-ui, sans-serif`;
  const tw = g.measureText(text).width;
  const x = canvas.width - tw - pad * 3, y = canvas.height - s - pad * 3;
  g.fillStyle = 'rgba(20, 24, 28, 0.62)';
  g.beginPath(); g.roundRect(x, y, tw + pad * 2, s + pad * 1.4, s * 0.4); g.fill();
  g.fillStyle = '#f3c173'; g.textBaseline = 'middle';
  g.fillText(text, x + pad, y + (s + pad * 1.4) / 2);
  return canvas;
}

/** deps: renderer, camera, light, manifest, touch, toast(text) */
export function setupSnapshot(deps) {
  const btn = $('snap-btn'), card = $('snap-card');
  if (!btn || !card) return null;
  btn.hidden = false;
  let last = null;                                               // { blob, name, url }
  const canShare = (file) => !!navigator.canShare && navigator.canShare({ files: [file] });
  const save = () => { if (!last) return; const a = document.createElement('a'); a.href = last.url; a.download = last.name; document.body.appendChild(a); a.click(); a.remove(); };
  const take = async () => {
    btn.disabled = true;
    const now = new Date(), r = deps.renderer, cap = r.capabilities.maxTextureSize ?? 4096;
    const canvas = r.domElement;
    // a phone gets at most 2560 px on the long side: the full 3840 can run out of graphics memory there
    const { w, h } = deps.touch ? snapshotSize(canvas.clientWidth, canvas.clientHeight, 2560, 2560, cap) : snapshotSize(canvas.clientWidth, canvas.clientHeight, 3840, 2160, cap);
    try {
      const pic = stampCorner(renderStill(deps, w, h), cornerText(now));
      const blob = await new Promise((res) => pic.toBlob(res, 'image/png'));
      if (!blob) throw new Error('the browser could not make the picture');
      if (last) URL.revokeObjectURL(last.url);
      last = { blob, name: snapshotName(deps.manifest.property?.id, now), url: URL.createObjectURL(blob), w, h };
      const file = new File([blob], last.name, { type: 'image/png' });
      if (deps.touch && canShare(file)) {                        // a phone: Share or Save from a small card (both need a tap of their own)
        $('snap-thumb').src = last.url;
        $('snap-info').textContent = `${w} \u00d7 ${h} px`;
        card.hidden = false;
        $('snap-share').onclick = async () => { try { await navigator.share({ files: [file], title: deps.manifest.property?.name ?? 'House' }); } catch { /* cancelled */ } };
      } else {
        save();
        deps.toast(`Snapshot saved: ${w} \u00d7 ${h} px`);
      }
    } catch (e) {
      deps.toast(`No snapshot: ${e.message}`);
    } finally { btn.disabled = false; }
    return last;
  };
  btn.onclick = () => { take(); };
  $('snap-save').onclick = save;
  $('snap-close').onclick = () => { card.hidden = true; };
  return { take, get last() { return last; } };
}

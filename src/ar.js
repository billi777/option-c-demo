// "See it on your table" (ADR 0085): the house at about 1:50 in augmented reality, whole or one furnished floor. The models are made ahead of time
// (tools/make_ar.mjs) and opened by the phone's own AR viewer: Quick Look on an iPhone or iPad (USDZ), Scene Viewer on Android (GLB). The button is only
// there when the house has the models AND this device can open them; nothing is fetched until it is pressed.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Which AR viewer this device has: 'ios', 'android' or null. An iPhone says so itself; Android has no such test, so Chrome-like browsers on Android are assumed to. */
export function arKind(userAgent, supportsArLink) {
  if (supportsArLink) return 'ios';
  return /Android/i.test(userAgent) && /Chrome\/\d/i.test(userAgent) && !/; wv\)|OculusBrowser|CrKey|Android TV|SMART-TV/i.test(userAgent) ? 'android' : null;
}

/** The address that opens one model. `page` is where Android goes back to when it has no AR viewer. */
export function arLink(kind, item, base, page) {
  if (kind === 'ios') return `${new URL(item.usdz, base).href}#allowsContentScaling=1`;
  const file = new URL(item.glb, base).href, back = new URL(page); back.searchParams.set('ar', 'none');
  return `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(file)}&mode=ar_preferred&title=${encodeURIComponent(item.name)}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(back.href)};end;`;
}

const okItem = (i) => i && /^[a-z0-9]+\.glb$/.test(i.glb) && /^[a-z0-9]+\.usdz$/.test(i.usdz) && (!i.picture || /^[a-z0-9]+\.webp$/.test(i.picture));

/** deps: base (URL of the ar/ folder), modelSha, note(text) */
export function setupAr({ base, modelSha, note }) {
  const $ = (id) => document.getElementById(id), btn = $('ar-btn'), card = $('ar-card'), list = $('ar-list');
  if (!btn || !card) return null;
  const q = new URLSearchParams(location.search), kind = arKind(navigator.userAgent, !!document.createElement('a').relList?.supports?.('ar'));
  if (q.get('ar') === 'none') note?.('This phone has no augmented reality viewer');
  if (!kind) return { kind: null };
  btn.hidden = false;
  let items = null;
  const load = async () => {
    const r = await fetch(new URL('index.json', base)); if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const ix = await r.json(); if (ix.format !== 'dsg-ar/1' || ix.model !== modelSha) throw new Error('made for another version of this house');
    items = ix.items.filter(okItem); $('ar-scale').textContent = `About 1:${ix.scale}`;
    list.innerHTML = items.map((i) => `<div class="ar-item"><a ${kind === 'ios' ? 'rel="ar" ' : ''}href="${esc(arLink(kind, i, base, location.href.split('#')[0]))}"><img src="${esc(new URL(i.picture ?? '', base).href)}" width="120" height="90" alt="${esc(`${i.name}: see it on your table`)}"></a><span aria-hidden="true"><b>${esc(i.name)}</b><br>${Math.round(i.size_cm[0])} x ${Math.round(i.size_cm[2])} cm</span></div>`).join('');
  };
  btn.onclick = async () => {
    if (!card.hidden) { card.hidden = true; return; }
    if (!items) { list.textContent = 'Loading...'; }
    card.hidden = false;
    if (!items) try { await load(); } catch (e) { items = null; list.textContent = 'The table models could not be loaded. Please try again later.'; console.warn(`table models: ${e.message}`); }
  };
  list.addEventListener('click', (e) => { if (e.target.closest('a')) try { sessionStorage.setItem('dsg-ar-return', String(Date.now())); } catch { /* private mode */ } });      // the way back is not a new visit (ADR 0087)
  $('ar-close').onclick = () => { card.hidden = true; };
  return { kind, get items() { return items; } };
}

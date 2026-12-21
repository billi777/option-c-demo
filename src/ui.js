// Status panel, PRELIMINARY badge and assumption/placeholder register, all from the manifest.
const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function renderStatus(m) {
  document.title = `${m.property.name} — ${m.state_label}`;
  $('prop-name').textContent = m.property.name;
  $('state-label').textContent = `${m.state_label} (state: ${m.state})`;

  const accurate = m.label === 'ACCURATE';
  // a discreet, always-visible badge (no world-space watermark over the rooms); it opens the register
  const banner = $('status-banner');
  banner.hidden = accurate;
  banner.textContent = accurate ? '' : `${m.label} — not measured/approved`;
  banner.onclick = () => {
    $('panel').classList.remove('collapsed');
    $('panel-toggle').setAttribute('aria-expanded', 'true');
    $('register').open = true;
  };

  const r = m.readiness || {};
  const tiers = r.tiers ? Object.entries(r.tiers).map(([k, v]) => `${k} ${v}`).join(' · ') : '';
  $('readiness').innerHTML =
    `<span class="chip ${accurate ? 'ok' : 'warn'}">${esc(m.label)}</span>` +
    `<span class="chip">Readiness ${esc(r.level ?? '?')}</span>` +
    (m.profile ? `<span class="chip">profile: ${esc(m.profile)}</span>` : '') +
    (tiers ? `<div class="muted">${esc(tiers)}</div>` : '');

  const c = m.register?.counts || {};
  const rows = [['Assumed values', c.assumed], ['Placeholder fills', c.placeholders],
    ['Other unknown values', c.unknown], ['Omitted elements', c.omitted]];
  $('counts').innerHTML = rows.map(([k, v]) => `<span>${k}</span><b>${v ?? 0}</b>`).join('');

  const reg = m.register || {};
  const section = (title, items, fmt) => items?.length
    ? `<h3>${esc(title)} (${items.length})</h3><ul>${items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul>` : '';
  $('register-list').innerHTML =
    section('Outside', m.site?.front_garden ? [m.site.front_garden] : [], (x) => `<b>${esc(x.label)}</b><div class="muted">${esc([x.evidence, x.note].filter(Boolean).join(' '))}</div>`) +
    section('Assumed', reg.assumed, (x) => `<b>${esc(x.path)}</b>${x.needs ? ` — needs ${esc(x.needs)}` : ''}` +
      (x.note ? `<div class="muted">${esc(x.note)}</div>` : '')) +
    section('Placeholders (build-time only)', reg.placeholders, (x) => `<b>${esc(x.path)}</b> = ${esc(x.value)} <span class="muted">(${esc(x.key)})</span>`) +
    section('Unknown (not filled)', reg.unknown, (x) => `<b>${esc(x.path)}</b>${x.needs ? ` — needs ${esc(x.needs)}` : ''}`) +
    section('Omitted from the model', reg.omitted, (x) => `<b>${esc(x.element)}</b> — ${esc(x.reason)}`);

  const panel = $('panel');
  const toggle = $('panel-toggle');
  // phones and tablets start as the small (i) button so the house fills the screen (ADR 0058)
  if (window.innerWidth <= 1100 || window.matchMedia('(pointer: coarse)').matches) { panel.classList.add('collapsed'); toggle.setAttribute('aria-expanded', 'false'); }
  toggle.onclick = () => {
    const collapsed = panel.classList.toggle('collapsed');
    toggle.setAttribute('aria-expanded', String(!collapsed));
  };
  // the cards at the bottom left stop below this panel (style.css --panel-bottom): they scroll inside rather than cover it
  const clear = () => document.documentElement.style.setProperty('--panel-bottom', `${Math.max(0, Math.round(panel.getBoundingClientRect().bottom))}px`);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(clear).observe(panel);
  window.addEventListener('resize', clear);
  clear();
}

export function showOverlay(text, isError = false) {
  const o = $('overlay');
  o.classList.toggle('hidden', !text);
  o.classList.toggle('error', isError);
  $('overlay-text').textContent = text || '';
}

/** The loading screen's bar (0..1, never backwards). Before the page's script runs the bar creeps forward by itself (style.css). */
let shown = 0;
export function showProgress(share) {
  shown = Math.max(shown, Math.min(1, share));
  const bar = $('load-bar'), pct = Math.round(shown * 100);
  if (!bar) return;
  bar.classList.add('live');
  bar.setAttribute('aria-valuenow', String(pct));
  bar.firstElementChild.style.width = `${pct}%`;
  $('overlay-text').textContent = `Loading the 3D home… ${pct} %`;
}

/** The thin line at the top while the rest of the detail arrives (null: all here). */
export function showDetailProgress(share) {
  const el = $('load-more');
  if (!el) return;
  el.hidden = share === null;
  if (share !== null) el.firstElementChild.style.width = `${Math.round(share * 100)}%`;
}

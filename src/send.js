// "Send my choices" (ADR 0089): a plain summary of the visitor's design with a link to exactly that design, opened in the visitor's own app. Nothing is sent by the viewer and no
// outside service is used. The top half is pure (runs in Node).
import { CONTACT } from './contact.js';
import { NOT_FOR_PHONE } from './kiosk.js';
export const MAX_NOTE = 500;

/** The usable ways to send: only well-formed contact details count. */
export function contactOf(c = CONTACT) {
  const email = String(c?.email ?? '').trim(), wa = String(c?.whatsapp ?? '').replace(/[\s+()-]/g, '');
  return { email: /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email) ? email : null, whatsapp: /^[1-9]\d{8,14}$/.test(wa) ? wa : null };
}
/** One line per choice that differs from the approved design. rows: [{ label, value, designed }] */
export const changed = (rows) => rows.filter((r) => r.value !== r.designed);
/** A visitor's note as plain text: no control characters, at most MAX_NOTE. */
export const cleanNote = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[^\P{C}\n]/gu, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_NOTE);
/** The link to send: the design and view, without test and kiosk settings and without anything after the #. */
export function cleanLink(url) { const u = new URL(url); for (const k of NOT_FOR_PHONE) u.searchParams.delete(k); const q = u.searchParams.toString().replace(/%2C/g, ',').replace(/%3A/g, ':').replace(/%7E/gi, '~').replace(/%3B/gi, ';'); return u.origin + u.pathname + (q ? `?${q}` : ''); }
/** The whole message. extras: more lines, such as 'Sockets and lighting plan: 12 items'. */
export function message({ house, style, rows, extras = [], note = '', link }) {
  const diff = changed(rows), out = [`My choices for ${house}`, '', `Style: ${style ?? 'My own mix'}`];
  out.push(...(diff.length ? diff.map((r) => `${r.label}: ${r.value}`) : ['Everything as designed']), ...extras);
  const n = cleanNote(note); if (n) out.push('', `Note: ${n}`); out.push('', 'See it here:', link); return out.join('\n');
}
export const whatsappLink = (number, text) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
export const emailLink = (address, house, text) => `mailto:${address}?subject=${encodeURIComponent(`My choices for ${house}`)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`;

/** deps: house, summary() -> { style, rows, extras }, shareUrl(), toast(text), closePanels(), contact (for tests) */
export function setupSend(deps) {
  const $ = (id) => document.getElementById(id), card = $('send-card'), btn = $('send-btn'); if (!card || !btn) return null;
  const to = contactOf(deps.contact), note = $('send-note'); note.maxLength = MAX_NOTE; btn.hidden = false;
  const text = () => message({ house: deps.house, ...deps.summary(), note: note.value, link: cleanLink(deps.shareUrl()) });
  const show = () => {
    const s = deps.summary(), diff = changed(s.rows), list = $('send-list'), row = (a, b, c) => { const d = document.createElement('div'), x = document.createElement('span'), y = document.createElement('b'); x.textContent = a; y.textContent = b; d.append(x, y); if (c) { const z = document.createElement('small'); z.textContent = c; d.append(z); } return d; };
    list.replaceChildren(row('Style', s.style ?? 'My own mix'), ...diff.map((r) => row(r.label, r.value, r.designed === 'As designed' ? 'Changed from the approved design' : `As designed: ${r.designed}`)), ...s.extras.map((x) => row(...x.split(': '))));
    if (!diff.length) list.append(row('Your choices', 'Everything as designed'));
  };
  const toggle = (on = card.hidden) => { if (on) { deps.closePanels?.(); show(); } card.hidden = !on; };
  $('send-whatsapp').hidden = !to.whatsapp; $('send-email').hidden = !to.email; $('send-share').hidden = typeof navigator.share !== 'function';
  const open = (href) => { const a = document.createElement('a'); a.href = href; if (href.startsWith('http')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } document.body.append(a); a.click(); a.remove(); };
  $('send-whatsapp').onclick = () => open(whatsappLink(to.whatsapp, text())); $('send-email').onclick = () => open(emailLink(to.email, deps.house, text()));
  $('send-share').onclick = async () => { try { await navigator.share({ title: `My choices for ${deps.house}`, text: text() }); } catch (e) { if (e?.name !== 'AbortError') deps.toast('Sharing did not open. Use Copy instead.'); } };
  $('send-copy').onclick = async () => {
    const t = text(); try { await navigator.clipboard.writeText(t); deps.toast('Copied: paste it into a message'); } catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* not allowed */ } a.remove(); if (ok) deps.toast('Copied: paste it into a message'); else window.prompt('Copy this:', t); }
  };
  btn.onclick = () => toggle(); $('send-close').onclick = () => toggle(false); if ($('design-send')) { $('design-send').hidden = false; $('design-send').onclick = () => toggle(true); }
  return { text, toggle, get open() { return !card.hidden; } };
}

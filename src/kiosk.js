// Sales-suite / TV mode and "Continue on your phone" (ADR 0074).
//   ?kiosk=1   full screen (from the first touch: browsers only allow it after one), toolbar and side panel hidden, the PRELIMINARY label kept.
//              After 60 s with nobody touching it (?idle=N seconds, 5..600, for testing) the guided tour plays round and round (attract mode);
//              any touch, key or wheel stops it and hands the controls back. A large "Continue on your phone" button stays in the corner.
//   More > Continue on your phone: a QR code, drawn here in the browser (qr.js, no outside service), of the share link: the same house, view and
//              design choices. Only the view is carried, never the kiosk or test settings.
import { makeQr, drawQr } from './qr.js';
import { calm } from './a11y.js';

const $ = (id) => document.getElementById(id);

/** Parameters a phone must not inherit from the screen it scanned (kiosk, tests, forced quality / touch, review-only switches). */
export const NOT_FOR_PHONE = ['kiosk', 'idle', 'selftest', 'ui', 'autoperf', 'quality', 'touch', 'fps', 'panel', 'tune', 'bake', 'camera', 'info', 'empty', 'dollhouse', 'fly', 'flyt'];

/** The address the QR code holds (pure). */
export function phoneLink(url) {
  const u = new URL(url);
  for (const k of NOT_FOR_PHONE) u.searchParams.delete(k);
  if (u.href.length > 900) u.searchParams.delete('el');         // a long socket plan would make the code too fine to scan
  return u.origin + u.pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString().replace(/%2C/g, ',').replace(/%3A/g, ':') : '');
}

/** A link a phone cannot open: this computer only. */
export const onlyThisComputer = (hostname) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname) || hostname.endsWith('.localhost');

/** Idle seconds from ?idle= (default 60; 5..600). */
export function idleSeconds(v) {
  const n = Number(v);
  return v == null || v === '' || !Number.isFinite(n) ? 60 : Math.min(600, Math.max(5, Math.round(n)));
}

/** deps: shareUrl(), closePanels(), tour, light, toast */
export function setupHandoff(deps) {
  const btn = $('qr-btn'), card = $('qr-card'), canvas = $('qr-canvas');
  if (!btn || !card || !canvas) return null;
  btn.hidden = false;
  let link = null;
  const open = () => {
    link = phoneLink(deps.shareUrl());
    const qr = makeQr(link, 'M');
    drawQr(canvas, qr, 264);
    $('qr-url').textContent = link;
    $('qr-local').hidden = !onlyThisComputer(new URL(link).hostname);
    card.hidden = false;
    card.dataset.version = qr.version;
    return link;
  };
  const close = () => { card.hidden = true; };
  btn.onclick = () => { if (card.hidden) open(); else close(); };
  $('qr-close').onclick = close;
  return { open, close, get link() { return link; } };
}

export function setupKiosk(deps) {
  const q = new URLSearchParams(location.search);
  if (q.get('kiosk') !== '1') return null;
  const { tour, handoff, closePanels } = deps;
  document.body.classList.add('kiosk');
  const phone = $('kiosk-phone');
  if (phone && handoff) { phone.hidden = false; phone.onclick = (e) => { e.stopPropagation(); handoff.open(); }; }
  const hint = $('kiosk-hint');
  const idleMs = idleSeconds(q.get('idle')) * 1000;
  let last = performance.now(), attracting = false;
  const fullscreen = () => {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  };
  fullscreen();                                                  // works when the page was opened by a click or a kiosk browser; otherwise on the first touch
  const wake = (e) => {
    last = performance.now();
    if (e.type === 'pointerdown' || e.type === 'keydown') fullscreen();
    if (attracting) {
      attracting = false;
      if (tour?.looping) tour.end();
      if (hint) hint.hidden = true;
    }
  };
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, wake, { capture: true, passive: true });
  const start = () => {
    if (!tour || tour.active) return;
    closePanels?.();
    handoff?.close();
    attracting = true;
    tour.attract();
    if (hint) { hint.textContent = 'Touch the screen to look round yourself'; hint.classList.toggle('still', calm()); hint.hidden = false; }
  };
  const timer = setInterval(() => { if (!attracting && !tour?.active && performance.now() - last >= idleMs) start(); }, 500);
  return { get attracting() { return attracting; }, idleMs, start, stop: () => clearInterval(timer) };
}

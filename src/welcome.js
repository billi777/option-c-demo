// A personal welcome on the start menu (ADR 0090). The name and note travel after the # of the link, which browsers never send to the web server; they are not stored, not in the
// site, and not in any link the viewer makes. Shown as plain text only, with a length limit. Pure (runs in Node); the Studio's "Make a welcome link" writes the same form.
export const MAX_NAME = 40, MAX_WELCOME = 280;
const tidy = (s, n) => [...String(s ?? '').replace(/\r\n?|\n/g, ' ').replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, n).join('').trim();

/** '#to=Sarah&note=...' -> { name, note } ('' where absent). */
export function readWelcome(hash) {
  const p = new URLSearchParams(String(hash ?? '').replace(/^#/, '').slice(0, 4000));
  return { name: tidy(p.get('to'), MAX_NAME), note: tidy(p.get('note'), MAX_WELCOME) };
}
/** The link for one client. */
export function welcomeLink(url, name, note) {
  const p = new URLSearchParams(), n = tidy(name, MAX_NAME), t = tidy(note, MAX_WELCOME); if (n) p.set('to', n); if (t) p.set('note', t);
  return String(url).split('#')[0] + (p.size ? `#${p.toString().replace(/\+/g, '%20')}` : '');
}
export const greeting = (name) => (name ? `Welcome, ${name}` : 'Welcome');

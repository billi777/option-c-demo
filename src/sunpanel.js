// Sun panel (ADR 0050): a time-of-day slider, a date picker and quick dates drive the scene's sun through the lighting module's setSun().
// Approximate by design: an approximate UK latitude and the house's orientation (manifest.north); no address, postcode or coordinates.
import { UK_LAT_DEG, sunPosition, sunDirection, sunStrength, sunWarmth, ambientBySun, compass, fmtHour, parseDate, QUICK } from './sunpath.js';

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');

/** deps: light (setSun, sunSettled, night), manifest. Returns { set({date, hour}), off(), state } or null without the markup. */
export function setupSunPanel({ light, manifest, closeOthers = () => {} }) {
  const card = $('sun-card'), btn = $('sun-btn');
  if (!card || !btn) return null;
  const north = manifest.north ?? { deg: 0, known: false };
  const today = new Date();
  let date = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`, hour = 14, on = false;
  const dEl = $('sun-date'), hEl = $('sun-time');
  const compute = () => {
    const dd = parseDate(date);
    return dd ? sunPosition({ latDeg: UK_LAT_DEG, ...dd, hour }) : null;
  };
  const render = () => {
    dEl.value = date; hEl.value = hour; $('sun-time-v').textContent = fmtHour(hour);
    $('sun-toggle').textContent = on ? 'Sun path: on' : 'Sun path: off';
    $('sun-toggle').classList.toggle('active', on);
    const p = compute();
    const info = $('sun-info');
    if (!on) info.textContent = 'Move the time or pick a date to see where the sun is and the shadows it casts.';
    else if (!p) info.textContent = 'Pick a date.';
    else if (light.night) info.textContent = 'The Night preset has its own moonlight: pick a day preset to see the sun.';
    else info.textContent = p.elDeg > 0 ? `Sun ${Math.round(p.elDeg)}\u00b0 high, from the ${compass(p.azDeg)} (${Math.round(p.azDeg)}\u00b0 true bearing).`
      : `The sun is below the horizon (${Math.round(p.elDeg)}\u00b0): only skylight.`;
    $('sun-note').textContent = `Approximate: UK latitude and the house's orientation only. ${north.known ? 'North is from the drawings.' : 'North is not confirmed: plan up is assumed to be north.'}`;
  };
  const apply = () => {
    const p = compute();
    if (!on || !p) { light.setSun(null); return; }
    light.setSun({ dir: sunDirection(p, north.deg), elDeg: p.elDeg, strength: sunStrength(p.elDeg), warm: sunWarmth(p.elDeg), ambient: ambientBySun(p.elDeg) });
  };
  const update = (settle = false) => { render(); apply(); if (settle) light.sunSettled(); };
  const set = ({ date: d, hour: h } = {}) => {
    if (d) date = d;
    if (h != null) hour = Math.max(0, Math.min(24, h));
    on = true;
    update(true);
  };
  btn.onclick = () => { card.hidden = !card.hidden; btn.classList.toggle('active', !card.hidden); if (!card.hidden) closeOthers(); };
  $('sun-close').onclick = () => { card.hidden = true; btn.classList.remove('active'); };
  hEl.addEventListener('input', () => { hour = Number(hEl.value); on = true; update(false); });      // dragging: cheap, shadows ~15 Hz
  hEl.addEventListener('change', () => update(true));                                                  // released: one full refresh
  dEl.addEventListener('change', () => { if (parseDate(dEl.value)) { date = dEl.value; on = true; update(true); } });
  for (const [id, [m, d]] of [['sun-winter', QUICK.midwinter], ['sun-spring', QUICK.spring], ['sun-summer', QUICK.midsummer]]) {
    $(id).onclick = () => { date = `${today.getFullYear()}-${pad(m)}-${pad(d)}`; on = true; update(true); };
  }
  $('sun-toggle').onclick = () => { on = !on; update(true); };
  render();
  return { set, off() { on = false; update(true); }, get state() { return on ? { date, hour } : null; }, refresh: render, close() { card.hidden = true; btn.classList.remove('active'); } };
}

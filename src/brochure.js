// Brochure PDF (ADR 0075): one button makes a 4-page A4 brochure in the browser. No server, no upload.
//   1 cover: a render of the house from the start view, its name and key facts
//   2 floor plans: every floor on one page (floorplan.js)
//   3 inside: four renders from the guided tour's stops       4 two more renders and the design choices shown
// Every page carries the PRELIMINARY disclaimer and the date. The page layout is pure (buildBrochurePdf, runs in Node); setupBrochure takes the
// pictures with the snapshot camera's renderStill (ADR 0073), then puts the visitor's own view back.
import { Pdf, textWidth, wrapText } from './pdf.js';
import { drawAllFloors } from './floorplan.js';
import { fmtArea, APPROX_NOTE } from './measure-math.js';
import { counts, designLights, howMany } from './electrics-math.js';

export const PAGE = { w: 841.89, h: 595.28 };
const M = 30, INK = [0.12, 0.13, 0.15], MUTED = [0.4, 0.42, 0.45], ACCENT = [0.86, 0.5, 0.05], PAPER = [0.975, 0.97, 0.955];
export const COVER_ASPECT = (PAGE.w - 2 * M) / 400;          // the cover picture's box
export const SHOT_ASPECT = 16 / 9;

const BED = /\bbed(room)?\b/i, BATH = /\b(bath(room)?|shower( room)?|en-?suite|wc|cloakroom|toilet)\b/i;

/** Key facts from the viewer data (pure). Areas are the rooms' own (approximate) figures. */
export function brochureFacts(manifest) {
  const rooms = manifest.rooms ?? [];
  const floors = (manifest.levels ?? []).filter((l) => rooms.some((r) => r.level === l.id));
  return {
    floors: floors.length,
    rooms: rooms.length,
    bedrooms: rooms.filter((r) => BED.test(r.name ?? '')).length,
    bathrooms: rooms.filter((r) => BATH.test(r.name ?? '')).length,
    area: Math.round(rooms.reduce((a, r) => a + (r.area_m2 ?? 0), 0)),
  };
}

/**
 * Which tour stops to photograph (pure): the largest rooms (at least 6 m2), at least one per floor where a floor has one, in tour order. `n` 4-6.
 * stops: [{ id, name, level }] (tour order; id null = the arrival outside); rooms: manifest.rooms.
 */
export function pickStops(stops, rooms, n = 6) {
  const area = Object.fromEntries(rooms.map((r) => [r.id, r.area_m2 ?? 0]));
  const cand = stops.map((s, i) => ({ ...s, i, a: area[s.id] ?? 0 })).filter((s) => s.id && s.a >= 6);
  const chosen = new Set();
  for (const lv of [...new Set(cand.map((s) => s.level))]) chosen.add(cand.filter((s) => s.level === lv).sort((a, b) => b.a - a.a)[0].i);
  for (const s of [...cand].sort((a, b) => b.a - a.a || a.i - b.i)) { if (chosen.size >= n) break; chosen.add(s.i); }
  return [...chosen].sort((a, b) => a - b).slice(0, n).map((i) => cand.find((s) => s.i === i));
}

const footer = (pg, { n, of, date }) => {
  pg.rect(0, 0, PAGE.w, 24, { fill: [1, 0.96, 0.88] });
  pg.line(0, 24, PAGE.w, 24, { width: 0.8, color: ACCENT });
  pg.text('PRELIMINARY', M, 9, { size: 8.5, bold: true, color: ACCENT });
  pg.text(`visualisation \u2014 not measured or approved. ${APPROX_NOTE}. Finishes, furniture and light are illustrations.`, M + textWidth('PRELIMINARY ', 8.5, true), 9, { size: 7.5, color: INK });
  pg.text(`${date} \u00b7 page ${n} of ${of}`, PAGE.w - M, 9, { size: 7.5, color: INK, align: 'r' });
};
const heading = (pg, title, sub) => {
  pg.text(title, M, PAGE.h - M - 16, { size: 18, bold: true, color: INK });
  if (sub) pg.text(sub, PAGE.w - M, PAGE.h - M - 14, { size: 9, color: MUTED, align: 'r' });
};
const picture = (pdf, pg, img, x, y, w, h) => {
  if (img) pg.image(pdf.addJpeg(img.jpeg, img.w, img.h), x, y, w, h);
  else pg.rect(x, y, w, h, { fill: [0.85, 0.86, 0.87] });
  pg.rect(x, y, w, h, { stroke: [0.75, 0.76, 0.78], width: 0.5 });
};

/**
 * input: { manifest, date 'YYYY-MM-DD', cover: {jpeg, w, h} | null, shots: [{ name, area, jpeg, w, h }] (4-6), design: [{ label, value }],
 *          windows (as for the floor plans), lighting: preset name | null }
 * Returns { bytes, pages }.
 */
export function buildBrochurePdf({ manifest, date, cover = null, shots = [], design = [], windows = [], lighting = null, fixed = '' }) {
  const name = manifest.property?.name ?? 'House';
  const pdf = new Pdf({ title: `${name}: brochure (PRELIMINARY)`, date: `D:${date.replace(/-/g, '')}` });
  const N = 4, state = manifest.state_label ?? '';
  const cap = (s) => (s ? `${s.name}${s.area ? ` \u00b7 ${fmtArea(s.area)}` : ''}` : '');

  // ---- 1 cover
  let pg = pdf.addPage(PAGE.w, PAGE.h);
  pg.rect(0, 0, PAGE.w, PAGE.h, { fill: PAPER });
  const ch = 400, cy = PAGE.h - M - ch;
  picture(pdf, pg, cover, M, cy, PAGE.w - 2 * M, ch);
  pg.rect(M + 12, cy + ch - 34, textWidth('PRELIMINARY VISUALISATION', 9, true) + 16, 22, { fill: [1, 0.96, 0.88], stroke: ACCENT, width: 0.8 });
  pg.text('PRELIMINARY VISUALISATION', M + 20, cy + ch - 26, { size: 9, bold: true, color: ACCENT });
  let ts = 24; while (ts > 14 && textWidth(name, ts, true) > PAGE.w - 2 * M) ts -= 1;
  pg.text(name, M, cy - 30, { size: ts, bold: true, color: INK });
  const sub = state && state !== name ? `${state} \u00b7 ${date}` : date;
  pg.text(sub, M, cy - 46, { size: 10, color: MUTED });
  const f = brochureFacts(manifest);
  const facts = [['Floors', String(f.floors)], ['Rooms', String(f.rooms)], ['Bedrooms', String(f.bedrooms)], ['Bathrooms / WCs', String(f.bathrooms)], ['Room floor area', `about ${f.area} m\u00b2`]];
  const fy = cy - 112;                                        // a row of boxes under the name
  facts.forEach(([k, v], i) => {
    const x = M + i * 108;
    pg.rect(x, fy, 100, 46, { fill: [1, 1, 1], stroke: [0.82, 0.82, 0.8], width: 0.5 });
    pg.text(v, x + 50, fy + 24, { size: textWidth(v, 15, true) > 90 ? 11 : 15, bold: true, color: INK, align: 'c' });
    pg.text(k, x + 50, fy + 9, { size: 7.5, color: MUTED, align: 'c' });
  });
  footer(pg, { n: 1, of: N, date });

  // ---- 2 floor plans
  pg = pdf.addPage(PAGE.w, PAGE.h);
  heading(pg, 'Floor plans', state);
  const { ratio } = drawAllFloors(pg, { manifest, windows, box: { x: M, y: 58, w: PAGE.w - 2 * M, h: PAGE.h - M - 34 - 58 } });
  pg.text(`${ratio ? `Scale about 1:${ratio} at A4 landscape. ` : ''}Room areas from the model\u2019s room data. Doors shown without their swing.`, M, 34, { size: 7.5, color: MUTED });
  footer(pg, { n: 2, of: N, date });

  // ---- 3 inside: four pictures
  pg = pdf.addPage(PAGE.w, PAGE.h);
  heading(pg, 'Inside', 'Views from the guided tour');
  const cw = (PAGE.w - 2 * M - 14) / 2, cellH = cw / SHOT_ASPECT, top = PAGE.h - M - 34;
  const grid = [[M, top - cellH], [M + cw + 14, top - cellH], [M, top - 2 * cellH - 26], [M + cw + 14, top - 2 * cellH - 26]];
  shots.slice(0, 4).forEach((s, i) => picture(pdf, pg, s, grid[i][0], grid[i][1], cw, cellH));
  shots.slice(0, 4).forEach((s, i) => pg.text(cap(s), grid[i][0], grid[i][1] - 11, { size: 8.5, bold: true, color: INK }));
  footer(pg, { n: 3, of: N, date });

  // ---- 4 two more pictures and the design choices
  pg = pdf.addPage(PAGE.w, PAGE.h);
  heading(pg, 'More rooms and the design shown', null);
  shots.slice(4, 6).forEach((s, i) => { picture(pdf, pg, s, grid[i][0], grid[i][1], cw, cellH); pg.text(cap(s), grid[i][0], grid[i][1] - 11, { size: 8.5, bold: true, color: INK }); });
  const tableTop = (shots.length > 4 ? grid[0][1] - 30 : top) - 4;
  pg.text('Design choices shown in these pictures', M, tableTop, { size: 11, bold: true, color: INK });
  const rows = [...design, ...(lighting ? [{ label: 'Lighting', value: lighting }] : [])];
  const colW = (PAGE.w - 2 * M) / 2, rowH = 15, perCol = Math.ceil(rows.length / 2);
  rows.forEach((r, i) => {
    const x = M + Math.floor(i / perCol) * colW, y = tableTop - 20 - (i % perCol) * rowH;
    pg.text(r.label, x, y, { size: 8.5, color: MUTED });
    const v = wrapText(r.value ?? 'As designed', colW - 175, 8.5, true)[0] ?? '';
    pg.text(v, x + 165, y, { size: 8.5, bold: true, color: INK });
  });
  if (fixed) pg.text(fixed, M, tableTop - 24 - perCol * rowH, { size: 8.5, color: INK });
  const noteY = tableTop - 26 - perCol * rowH - (fixed ? 14 : 0);
  for (const [i, line] of wrapText('These are preview options in the 3D model, not a specification. Colours on screen and in print differ from real materials. ' +
    'The rooms are shown as modelled from preliminary drawings; check every size on site.', PAGE.w - 2 * M, 7.5).entries()) pg.text(line, M, noteY - i * 10, { size: 7.5, color: MUTED });
  footer(pg, { n: 4, of: N, date });

  return { bytes: pdf.save(), pages: N };
}

/** One line about the lights the design has built in: 'Built-in lights: 4 step lights, 2 TV backlights, 28 spotlights (10 in suggested places).' */
export function lightsLine(manifest) {
  const all = designLights(manifest.lighting, {}), n = counts(all), s = all.filter((l) => l.suggested).length, list = ['step_light', 'tv_light', 'spot'].filter((t) => n[t]).map((t) => howMany(t, n[t])); return list.length ? `Built-in lights: ${list.join(', ')}${s ? ` (${s} in suggested places)` : ''}.` : '';
}

const toJpeg = (canvas) => new Promise((res, rej) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a)), rej) : rej(new Error('no picture'))), 'image/jpeg', 0.86));
const frames = (n) => new Promise((res) => { const step = (k) => (k ? requestAnimationFrame(() => step(k - 1)) : res()); step(n); });

/**
 * deps: { manifest, tour, light, renderStill(w, h) -> canvas, getView(), setView(view), toStart(), windows(), designRows(), lighting(), touch, toast(text) }
 */
export function setupBrochure(deps) {
  const btn = document.getElementById('brochure-btn');
  if (!btn || !deps.tour) return null;
  btn.hidden = false;
  let busy = false, last = null;
  const make = async ({ download = true } = {}) => {
    if (busy) return null;
    busy = true; btn.disabled = true;
    const view = deps.getView();
    const W = deps.touch ? 1280 : 1600;
    try {
      deps.toast('Making the brochure: 1 of 8');
      deps.toStart();
      await frames(3); await new Promise((r) => setTimeout(r, 250));
      const cw = Math.round(W * 1.15), cvs = deps.renderStill(cw, Math.round(cw / COVER_ASPECT));
      const cover = { jpeg: await toJpeg(cvs), w: cvs.width, h: cvs.height };
      const tl = deps.tour.timeline, stops = deps.tour.stops;
      const picks = pickStops(stops, deps.manifest.rooms ?? [], 6);
      const shots = [];
      for (const [k, s] of picks.entries()) {
        deps.toast(`Making the brochure: ${k + 2} of 8`);
        deps.tour.seek(tl.starts[s.i] + 0.2);
        await frames(3); await new Promise((r) => setTimeout(r, 300));
        const c = deps.renderStill(W, Math.round(W / SHOT_ASPECT));
        shots.push({ name: s.name, area: s.a, jpeg: await toJpeg(c), w: c.width, h: c.height });
      }
      deps.tour.end();
      deps.setView(view);
      deps.toast('Making the brochure: 8 of 8');
      const date = new Date().toISOString().slice(0, 10);
      const out = buildBrochurePdf({ manifest: deps.manifest, date, cover, shots, design: deps.designRows(), windows: deps.windows(), lighting: deps.lighting(), fixed: lightsLine(deps.manifest) });
      last = { bytes: out.bytes, shots: shots.length, name: `${deps.manifest.property?.id ?? 'house'}-brochure-${date}.pdf` };
      if (download) {
        const url = URL.createObjectURL(new Blob([out.bytes], { type: 'application/pdf' }));
        const a = document.createElement('a'); a.href = url; a.download = last.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 20000);
      }
      deps.toast(`Brochure saved: 4 pages, ${(out.bytes.length / 1048576).toFixed(1)} MB`);
      return last;
    } catch (e) {
      if (deps.tour.active) deps.tour.end();
      deps.setView(view);
      deps.toast(`No brochure: ${e.message}`);
      return null;
    } finally { busy = false; btn.disabled = false; deps.light.requestRender(200); }
  };
  btn.onclick = () => { make(); };
  return { make, get busy() { return busy; }, get last() { return last; } };
}

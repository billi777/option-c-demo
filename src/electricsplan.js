// The socket and lighting plan as a PDF (ADR 0088): one A4 plan per floor with symbols and numbers, a key and a count, then the list of every item with its height and
// distances. Pure data in, bytes out (runs in Node). The planning-aid wording is on every page.
import { Pdf, wrapText } from './pdf.js';
import { drawLevel, chooseScale, PAGE } from './floorplan.js';
import { TYPES, LABEL, SOURCE, counts, schedule, normalOf } from './electrics-math.js';

const INK = [0.12, 0.13, 0.15], ACCENT = [0.86, 0.5, 0.05], C = { power: [0.75, 0.2, 0.05], switch: [0.05, 0.35, 0.7], light: [0.72, 0.5, 0], data: [0.1, 0.5, 0.3], heat: [0.55, 0.15, 0.45] };

/** A symbol at (x, y) in points; n = the direction into the room on the page. */
export function drawSymbol(pg, type, x, y, n = [0, 1]) {
  const t = TYPES[type], col = C[t.group], s = [n[1], -n[0]], at = (a, b) => [x + s[0] * a + n[0] * b, y + s[1] * a + n[1] * b], disc = (r, o, cx = x, cy = y) => pg.path(Array.from({ length: 16 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 8), cy + r * Math.sin(i * Math.PI / 8)]), o);
  const line = (a, b, w = 0.9) => pg.line(...at(...a), ...at(...b), { width: w, color: col });
  if (t.group === 'power') {                                                       // half disc on the wall; one stroke per socket; a dot = USB
    pg.path(Array.from({ length: 9 }, (_, i) => at(4 * Math.cos(i * Math.PI / 8), 1 + 4 * Math.sin(i * Math.PI / 8))), { fill: [1, 1, 1], stroke: col, width: 0.9 }); line([0, 5], [0, 8]);
    if (type !== 'single') line([-2.2, 7], [2.2, 7]); if (type === 'usb') disc(1.1, { fill: col }, ...at(0, 3));
  } else if (t.group === 'switch') { const [cx, cy] = at(0, 2.2); disc(2, { fill: type === 'dimmer' ? [1, 1, 1] : col, stroke: col, width: 0.9 }, cx, cy); line([0, 4], [3.4, 8]); line([3.4, 8], [5.2, 6.6]); }
  else if (type === 'spot') { disc(2.3, { fill: [1, 0.93, 0.6], stroke: col, width: 0.8 }); }
  else if (type === 'ceiling') { disc(4.6, { fill: [1, 0.93, 0.6], stroke: col, width: 0.9 }); const k = 3.2; pg.line(x - k, y - k, x + k, y + k, { width: 0.9, color: col }); pg.line(x - k, y + k, x + k, y - k, { width: 0.9, color: col }); }
  else if (t.fixed) { const w = type === 'tv_light' ? 8 : 3; pg.path([at(-w, 0.8), at(w, 0.8), at(w, 3), at(-w, 3)], { fill: [1, 0.93, 0.6], stroke: col, width: 0.8 }); }
  else if (type === 'wall_light') { pg.path(Array.from({ length: 9 }, (_, i) => at(4 * Math.cos(i * Math.PI / 8), 1 + 4 * Math.sin(i * Math.PI / 8))), { fill: [1, 0.93, 0.6], stroke: col, width: 0.9 }); line([-2.6, 1.4], [2.6, 4]); line([2.6, 1.4], [-2.6, 4]); }
  else if (t.group === 'data') { pg.path([at(-4.5, 1), at(4.5, 1), at(4.5, 8), at(-4.5, 8)], { fill: [1, 1, 1], stroke: col, width: 0.9 }); const c = at(0, 4.5); pg.text(type === 'tv' ? 'TV' : 'N', c[0], c[1] - 1.9, { size: 5.2, bold: true, align: 'c', color: col }); }
  else { const w = 9; pg.path([at(-w, 1), at(w, 1), at(w, 4), at(-w, 4)], { fill: [1, 1, 1], stroke: col, width: 0.9 }); for (let i = -2; i <= 2; i++) line([i * 3.4, 1], [i * 3.4, 4], 0.5); }
}

/** input: { manifest, windows, items, contexts, date } -> { bytes, pages } */
export function buildElectricsPdf({ manifest, windows = [], items, contexts, date }) {
  const pdf = new Pdf({ title: `${manifest.property.name}: sockets and lighting (planning aid only)`, date: `D:${date.replace(/-/g, '')}` });
  const levels = [...manifest.levels].sort((a, b) => a.order - b.order).filter((l) => manifest.minimap.levels[l.id]?.walls?.length), M = 30, rows = schedule(items, contexts), side = 190, pages = [];
  const frame = (title, sub) => {
    const pg = pdf.addPage(PAGE.w, PAGE.h); pages.push(title);
    pg.text(manifest.property.name, M, PAGE.h - M - 12, { size: 14, bold: true, color: INK }); pg.text(`${title} \u00b7 ${sub}`, M, PAGE.h - M - 26, { size: 9.5, color: INK });
    pg.rect(M, M, PAGE.w - 2 * M, 30, { fill: [1, 0.96, 0.88], stroke: ACCENT, width: 0.8 }); pg.text(LABEL, M + 8, M + 17, { size: 10, bold: true, color: ACCENT });
    pg.text(`${manifest.label ?? 'PRELIMINARY'} model: sizes are approximate, check on site. ${SOURCE} ${date}`, M + 8, M + 6, { size: 6.8, color: INK }); return pg;
  };
  for (const lv of levels) {
    const pts = manifest.minimap.levels[lv.id].walls.flat(), xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const area = { x: M + 6, y: M + 44, w: PAGE.w - 2 * M - side - 20, h: PAGE.h - 2 * M - 86 }, turn = (x1 - x0) < (z1 - z0) && area.w > area.h, W = turn ? z1 - z0 : x1 - x0, D = turn ? x1 - x0 : z1 - z0, sc = chooseScale(W, D, area.w, area.h), S = sc.ptPerM;
    const ox = area.x + (area.w - W * S) / 2, oy = area.y + (area.h - D * S) / 2, P = turn ? (x, z) => [ox + (z1 - z) * S, oy + (x1 - x) * S] : (x, z) => [ox + (x - x0) * S, oy + (z1 - z) * S], dirP = turn ? (n) => [-n[1], -n[0]] : (n) => [n[0], -n[1]];
    const mine = items.filter((i) => i.level === lv.id), pg = frame(`Sockets and lighting: ${lv.name}`, `scale 1:${sc.ratio} at A4${turn ? ', turned a quarter to fit' : ''}`);
    drawLevel(pg, { manifest, level: lv.id, P, S, windows, labels: false });
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const it of mine) for (const id of it.to ?? []) { const o = byId.get(id); if (o?.level === lv.id) pg.line(...P(it.x, it.z), ...P(o.x, o.z), { width: 0.35, color: C.switch, dash: [2, 2] }); }
    for (const it of mine) { const [x, y] = P(it.x, it.z), wall = TYPES[it.type].on === 'wall', n = wall ? dirP(normalOf(it.rot)) : [0, 1]; drawSymbol(pg, it.type, x, y, n); const no = rows.find((r) => r.no === items.indexOf(it) + 1).no; pg.text(String(no), x + (wall ? n[0] * 12.5 : 7), y + (wall ? n[1] * 12.5 : 3) - 1.8, { size: 5, bold: true, align: wall ? 'c' : 'l', color: INK }); }
    for (const r of contexts[lv.id]?.rooms ?? []) {                                  // room names small and grey, below the middle, clear of the lights
      const q = r.polys.flat().map((p) => P(...p)), w = Math.max(...q.map((p) => p[0])) - Math.min(...q.map((p) => p[0])), [cx, cy] = P(...r.label); wrapText(r.name.replace(/\s*\(.*?\)/g, ''), Math.max(30, w * 0.8), 6.5).forEach((s, i) => pg.text(s, cx, cy - 17 - i * 7.5, { size: 6.5, align: 'c', color: [0.42, 0.42, 0.44] }));
    }
    // ---- key and count
    let y = PAGE.h - M - 50; const kx = PAGE.w - M - side + 10, all = counts(items), here = counts(mine);
    pg.text('Key and count', kx, y, { size: 10, bold: true, color: INK }); pg.text('this floor', kx + side - 62, y, { size: 6.5, align: 'r', color: INK }); pg.text('whole house', kx + side - 14, y, { size: 6.5, align: 'r', color: INK }); y -= 20;
    for (const type of Object.keys(TYPES)) { if (!all[type]) continue; drawSymbol(pg, type, kx + 9, y - 1, [0, 1]); pg.text(TYPES[type].label, kx + 26, y, { size: 8, color: INK }); pg.text(String(here[type] ?? 0), kx + side - 68, y, { size: 8, bold: true, align: 'r', color: INK }); pg.text(String(all[type]), kx + side - 20, y, { size: 8, align: 'r', color: INK }); y -= 18; }
    if (!items.length) pg.text('Nothing has been placed yet.', kx, y, { size: 8, color: INK });
    y -= 6; for (const l of wrapText('Numbers match the list that follows. A dashed blue line joins a switch to the lights it controls. A white switch is a dimmer; a dot in a socket is USB. Door swings are not in the model.', side - 20, 7)) { pg.text(l, kx, y, { size: 7, color: INK }); y -= 9; }
    // ---- the list
    const list = rows.filter((r) => r.level === lv.id), cols = [[0, 'No'], [28, 'Item'], [150, 'Room'], [300, 'Height'], [385, 'Distance'], [530, 'Controls'], [640, 'Check']], line = 12.5; let k = 0, page = 0;
    while (k < list.length) {
      const q = frame(`List: ${lv.name}`, `${list.length} items, page ${++page}; heights are to the middle of the item above the finished floor`); let yy = PAGE.h - M - 48;
      for (const [cx, h] of cols) q.text(h, M + cx, yy, { size: 7.5, bold: true, color: INK }); q.line(M, yy - 4, PAGE.w - M, yy - 4, { width: 0.6, color: INK }); yy -= 15;
      while (k < list.length) {
        const r = list[k], ctl = wrapText(r.controls ? `light${r.controls.includes(',') ? 's' : ''} ${r.controls}` : '', 104, 6.8), chk = wrapText(r.warn.join(' '), PAGE.w - 2 * M - 642, 6), n = Math.max(1, ctl.length, Math.ceil(chk.length * 0.62)); if (yy - n * line < M + 40) break;
        const cut = (s, w) => { let v = s; while (v && wrapText(v.replace(/\s+/g, '\u00a0'), 1e9, 7.5).length && v.length * 3.7 > w) v = v.slice(0, -1); return v === s ? s : `${v.trim()}.`; };
        q.text(String(r.no), M, yy, { size: 7.5, bold: true, color: INK }); q.text(r.item, M + 28, yy, { size: 7.5, color: INK }); q.text(cut(r.room, 145), M + 150, yy, { size: 7.5, color: INK }); q.text(r.height, M + 300, yy, { size: 7.5, color: INK }); q.text(r.place, M + 385, yy, { size: 7.5, color: INK });
        ctl.forEach((s, i) => q.text(s, M + 530, yy - i * 8.5, { size: 6.8, color: INK })); chk.forEach((s, i) => q.text(s, M + 640, yy - i * 7.2, { size: 6, color: ACCENT }));
        yy -= n * line; q.line(M, yy + 8.5, PAGE.w - M, yy + 8.5, { width: 0.2, color: [0.8, 0.8, 0.8] }); k++;
      }
    }
  }
  return { bytes: pdf.save(), pages };
}

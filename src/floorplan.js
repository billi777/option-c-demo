// Floor plan PDF (ADR 0048): one A4-landscape page per floor drawn from the viewer manifest (walls, doors / openings, windows, stairs, room
// names, areas and main dimensions, a north arrow, a scale bar, the PRELIMINARY label and the date). Generated in the browser by pdf.js:
// no server, no dependency. Pure data in -> bytes out (runs in Node). Every figure is approximate, from the preliminary model.
import { Pdf, textWidth, wrapText } from './pdf.js';
import { roomDims, fmtArea, fmtDims, APPROX_NOTE } from './measure-math.js';
import { northLabel } from './sunpath.js';

const PT_PER_MM = 72 / 25.4;
const RATIOS = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];
const INK = [0.12, 0.13, 0.15], WALL = [0.17, 0.18, 0.2], ROOM = [0.965, 0.955, 0.93], ACCENT = [0.86, 0.5, 0.05], GLASS = [0.72, 0.86, 0.97];
export const PAGE = { w: 841.89, h: 595.28 };

/** Largest drawing scale (smallest ratio) at which the plan fits the drawing area. */
export function chooseScale(widthM, heightM, availW, availH) {
  for (const r of RATIOS) { const s = 1000 * PT_PER_MM / r; if (widthM * s <= availW && heightM * s <= availH) return { ratio: r, ptPerM: s }; }
  const r = RATIOS[RATIOS.length - 1]; return { ratio: r, ptPerM: 1000 * PT_PER_MM / r };
}
/** A round bar length (m) that is about 20-30 % of the drawing width. */
export function scaleBarMetres(widthM) {
  const target = widthM * 0.25;
  return [0.5, 1, 2, 5, 10, 20].reduce((best, v) => (Math.abs(v - target) < Math.abs(best - target) ? v : best), 1);
}

function levelExtent(manifest, level) {
  const lv = manifest.minimap.levels[level];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const poly of lv.walls) for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return Number.isFinite(x0) ? { x0, z0, x1, z1 } : { x0: 0, z0: 0, x1: 1, z1: 1 };
}

/** One floor's rooms, walls, stairs, doors, windows and room labels on a page; P(x, z) maps viewer metres to page points, S = points per metre. */
export function drawLevel(pg, { manifest, level, P, S, windows = [], minLabel = 4.6, labels = true }) {
  const lv = { id: level }, mm = manifest.minimap.levels[level];
  // ---- rooms
  const info = Object.fromEntries((manifest.rooms ?? []).map((r) => [r.id, r]));
  for (const r of mm.rooms) for (const poly of r.polys) pg.path(poly.map(([x, z]) => P(x, z)), { fill: ROOM });
  // ---- walls
  for (const poly of mm.walls) pg.path(poly.map(([x, z]) => P(x, z)), { fill: WALL, stroke: WALL, width: 0.3 });
  // ---- stairs: outline and treads
  for (const st of mm.stairs ?? []) {
    const q = st.rect.map(([x, z]) => P(x, z));
    pg.path(q, { fill: [1, 1, 1], stroke: INK, width: 0.6 });
    const n = 10;
    for (let i = 1; i < n; i++) { const t = i / n; pg.line(q[0][0] + (q[3][0] - q[0][0]) * t, q[0][1] + (q[3][1] - q[0][1]) * t, q[1][0] + (q[2][0] - q[1][0]) * t, q[1][1] + (q[2][1] - q[1][1]) * t, { width: 0.3, color: INK }); }
  }
  // ---- doors and openings: a white gap through the wall with jamb lines (swing direction is not in the model, so none is drawn)
  for (const o of (manifest.openings ?? []).filter((x) => x.level === lv.id)) {
    const [nx, nz] = [o.normal[0], o.normal[2]], tx = -nz, tz = nx, hw = o.width_m / 2, ht = (o.thickness_m ?? 0.2) / 2 + 0.01;
    const c = (a, b) => P(o.center[0] + tx * a + nx * b, o.center[2] + tz * a + nz * b);
    pg.path([c(-hw, -ht), c(hw, -ht), c(hw, ht), c(-hw, ht)], { fill: [1, 1, 1] });
    pg.line(...c(-hw, -ht), ...c(-hw, ht), { width: 0.6, color: INK }); pg.line(...c(hw, -ht), ...c(hw, ht), { width: 0.6, color: INK });
    pg.line(...c(-hw, 0), ...c(hw, 0), { width: 0.35, color: INK, dash: o.type === 'opening' ? [2, 2] : null });
  }
  // ---- windows: a pale pane between two frame lines
  for (const w of windows.filter((x) => x.level === lv.id)) {
    const alongX = (w.x1 - w.x0) >= (w.z1 - w.z0), cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2, hl = (alongX ? w.x1 - w.x0 : w.z1 - w.z0) / 2, ht = 0.1;
    const c = (a, b) => (alongX ? P(cx + a, cz + b) : P(cx + b, cz + a));
    pg.path([c(-hl, -ht), c(hl, -ht), c(hl, ht), c(-hl, ht)], { fill: GLASS, stroke: INK, width: 0.5 });
    pg.line(...c(-hl, 0), ...c(hl, 0), { width: 0.35, color: INK });
  }
  // ---- room names, areas, main dimensions (fitted to the room; the smallest rooms get the name and area only)
  for (const r of labels ? mm.rooms : []) {
    const ri = info[r.id]; if (!ri) continue;
    const dims = roomDims(r.polys), [cx, cy] = P(r.label[0], r.label[1]);
    // width available to horizontal text: the room's extent across the page, kept inside it
    let px0 = Infinity, px1 = -Infinity; for (const poly of r.polys) for (const [x] of poly) { px0 = Math.min(px0, x); px1 = Math.max(px1, x); }
    const maxW = Math.max(18, (px1 - px0) * S * 0.9);
    let size = 8.5, name = wrapText(ri.name, maxW, size, true);
    while (size > minLabel && (name.length > 3 || Math.max(...name.map((l) => textWidth(l, size, true))) > maxW)) { size -= 0.5; name = wrapText(ri.name, maxW, size, true); }
    const lines = name.map((s) => [s, size, true]);
    lines.push([fmtArea(ri.area_m2), size * 0.86, false]);
    const dimText = fmtDims(dims);
    if (dims.w * S > 30 && textWidth(dimText, size * 0.82) <= maxW) lines.push([dimText, size * 0.82, false]);
    let y = cy + (lines.length - 1) * size * 0.52;
    for (const [s, sz, b] of lines) { pg.text(s, cx, y - sz * 0.3, { size: sz, bold: b, color: INK, align: 'c' }); y -= size * 1.05; }
  }
}

/**
 * Every floor side by side on one page, at one scale, inside box {x, y, w, h} (points), each with its name above it (the brochure, ADR 0075).
 * Returns { ratio } (1:ratio at the page size).
 */
export function drawAllFloors(pg, { manifest, windows = [], box }) {
  const levels = [...manifest.levels].sort((a, b) => a.order - b.order).filter((l) => manifest.minimap.levels[l.id]?.walls?.length);
  if (!levels.length) return { ratio: null };
  const ext = levels.map((l) => levelExtent(manifest, l.id)), gap = 22, head = 16;
  const gz0 = Math.min(...ext.map((e) => e.z0)), gz1 = Math.max(...ext.map((e) => e.z1));     // one front-to-back frame: the floors line up as built
  const widthM = ext.reduce((a, e) => a + (e.x1 - e.x0), 0), heightM = gz1 - gz0;
  const sc = chooseScale(widthM, heightM, box.w - gap * (levels.length - 1), box.h - head);
  const S = sc.ptPerM;
  let x = box.x + (box.w - widthM * S - gap * (levels.length - 1)) / 2;
  levels.forEach((lv, i) => {
    const e = ext[i], top = box.y + box.h - head, ox = x, oy = top - heightM * S;
    const P = (px, pz) => [ox + (px - e.x0) * S, oy + (gz1 - pz) * S];
    drawLevel(pg, { manifest, level: lv.id, P, S, windows, minLabel: 3.6 });
    pg.text(lv.name ?? lv.id, ox + (e.x1 - e.x0) * S / 2, top + 4, { size: 10, bold: true, color: INK, align: 'c' });
    x += (e.x1 - e.x0) * S + gap;
  });
  return { ratio: sc.ratio };
}

/**
 * input: { manifest, windows: [{ level, x0, z0, x1, z1 }] (glTF metres, pane bounding boxes), date: 'YYYY-MM-DD' }
 * Returns { bytes, pages: [{ level, ratio }] }.
 */
export function buildFloorPlanPdf({ manifest, windows = [], date }) {
  const pdf = new Pdf({ title: `${manifest.property.name}: floor plans (PRELIMINARY)`, date: `D:${date.replace(/-/g, '')}` });
  const levels = [...manifest.levels].sort((a, b) => a.order - b.order).filter((l) => manifest.minimap.levels[l.id]?.walls?.length);
  // one scale for every page: the largest that fits the biggest floor
  const ext = Object.fromEntries(levels.map((l) => [l.id, levelExtent(manifest, l.id)]));
  const gx0 = Math.min(...levels.map((l) => ext[l.id].x0)), gx1 = Math.max(...levels.map((l) => ext[l.id].x1));
  const gz0 = Math.min(...levels.map((l) => ext[l.id].z0)), gz1 = Math.max(...levels.map((l) => ext[l.id].z1));
  const M = 30, titleH = 74, area = { x: M + 26, y: M + titleH + 22, w: PAGE.w - 2 * M - 52, h: PAGE.h - 2 * M - titleH - 44 };
  const sc = chooseScale(gx1 - gx0, gz1 - gz0, area.w, area.h);
  const S = sc.ptPerM;
  const ox = area.x + (area.w - (gx1 - gx0) * S) / 2, oy = area.y + (area.h - (gz1 - gz0) * S) / 2;
  const P = (x, z) => [ox + (x - gx0) * S, oy + (gz1 - z) * S];          // plan up (= -z in the viewer frame) is up the page
  const north = manifest.north ?? { deg: 0, known: false };

  levels.forEach((lv, pageIx) => {
    const pg = pdf.addPage(PAGE.w, PAGE.h);
    drawLevel(pg, { manifest, level: lv.id, P, S, windows });
    // ---- overall dimension lines (outside the walls)
    const e = ext[lv.id], [ax0, ay0] = P(e.x0, e.z0), [ax1] = P(e.x1, e.z0), [, ay1] = P(e.x0, e.z1);
    const dl = { width: 0.4, color: INK };
    pg.line(ax0, ay0 + 12, ax1, ay0 + 12, dl); pg.line(ax0, ay0 + 8, ax0, ay0 + 16, dl); pg.line(ax1, ay0 + 8, ax1, ay0 + 16, dl);
    pg.text(`${(e.x1 - e.x0).toFixed(2)} m`, (ax0 + ax1) / 2, ay0 + 18, { size: 7.5, align: 'c', color: INK });
    pg.line(ax0 - 12, ay0, ax0 - 12, ay1, dl); pg.line(ax0 - 8, ay0, ax0 - 16, ay0, dl); pg.line(ax0 - 8, ay1, ax0 - 16, ay1, dl);
    pg.text(`${(e.z1 - e.z0).toFixed(2)} m`, ax0 - 17, (ay0 + ay1) / 2, { size: 7.5, align: 'c', color: INK, rotate: 90 });
    // ---- north arrow (top right of the drawing area), turned by the model's north bearing
    const nxc = PAGE.w - M - 44, nyc = PAGE.h - M - 50, d = north.deg * Math.PI / 180, dir = [Math.sin(d), Math.cos(d)], side = [dir[1], -dir[0]];
    pg.path([[nxc + dir[0] * 22, nyc + dir[1] * 22], [nxc - dir[0] * 8 + side[0] * 9, nyc - dir[1] * 8 + side[1] * 9], [nxc - dir[0] * 3, nyc - dir[1] * 3]], { fill: INK });
    pg.path([[nxc + dir[0] * 22, nyc + dir[1] * 22], [nxc - dir[0] * 8 - side[0] * 9, nyc - dir[1] * 8 - side[1] * 9], [nxc - dir[0] * 3, nyc - dir[1] * 3]], { stroke: INK, width: 0.6 });
    pg.text('N', nxc + dir[0] * 31, nyc + dir[1] * 31 - 3.5, { size: 10, bold: true, align: 'c', color: INK });
    pg.text(northLabel(north) ?? 'North not confirmed (assumed)', nxc, nyc - 36, { size: 6, align: 'c', color: north.known ? INK : ACCENT });
    // ---- scale bar
    const bar = scaleBarMetres(gx1 - gx0), bx = area.x, by = M + titleH + 8;
    for (let i = 0; i < 4; i++) pg.rect(bx + (bar * S / 4) * i, by, bar * S / 4, 4, { fill: i % 2 ? [1, 1, 1] : INK, stroke: INK, width: 0.4 });
    pg.text('0', bx, by + 8, { size: 6.5, align: 'c', color: INK }); pg.text(`${bar} m`, bx + bar * S, by + 8, { size: 6.5, align: 'c', color: INK });
    pg.text(`Scale 1:${sc.ratio} at A4 landscape`, bx + bar * S + 14, by, { size: 7, color: INK });
    // ---- legend
    const lx = area.x + 200;
    pg.path([[lx, by], [lx + 14, by], [lx + 14, by + 5], [lx, by + 5]], { fill: GLASS, stroke: INK, width: 0.4 }); pg.text('Window', lx + 18, by, { size: 6.5, color: INK });
    pg.path([[lx + 62, by], [lx + 76, by], [lx + 76, by + 5], [lx + 62, by + 5]], { fill: [1, 1, 1], stroke: INK, width: 0.4 }); pg.text('Door / opening (swing not shown)', lx + 80, by, { size: 6.5, color: INK });
    // ---- title block
    pg.rect(M, M, PAGE.w - 2 * M, titleH, { stroke: INK, width: 0.8 });
    pg.text(manifest.property.name, M + 10, M + titleH - 20, { size: 15, bold: true, color: INK });
    pg.text(`${manifest.state_label} \u00b7 ${lv.name}`, M + 10, M + titleH - 36, { size: 10.5, color: INK });
    pg.text(`Floor plan ${pageIx + 1} of ${levels.length} \u00b7 ${date}`, M + 10, M + titleH - 50, { size: 8.5, color: INK });
    pg.text(`Overall ${(e.x1 - e.x0).toFixed(2)} \u00d7 ${(e.z1 - e.z0).toFixed(2)} m (outer wall faces of this floor)`, M + 10, M + 12, { size: 7.5, color: INK });
    pg.rect(M + 330, M + 8, PAGE.w - 2 * M - 340, titleH - 16, { fill: [1, 0.96, 0.88], stroke: ACCENT, width: 0.8 });
    pg.text(`${manifest.label ?? 'PRELIMINARY'} \u2014 readiness ${manifest.readiness?.level ?? '?'} model`, M + 340, M + titleH - 28, { size: 10, bold: true, color: ACCENT });
    pg.text(`${APPROX_NOTE}.`, M + 340, M + titleH - 42, { size: 8.5, bold: true, color: INK });
    pg.text('Areas are from the model\u2019s room data; width \u00d7 length is each room\u2019s bounding rectangle. Assumed and placeholder values are listed in the viewer.', M + 340, M + titleH - 55, { size: 6.5, color: INK });
  });
  return { bytes: pdf.save(), pages: levels.map((l) => ({ level: l.id, ratio: sc.ratio })) };
}

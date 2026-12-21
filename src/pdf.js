// A minimal PDF 1.4 writer (ADR 0048): vector pages with lines, polygons, arcs and standard-font text. No dependency, no server: the
// floor plans are generated in the browser. Fonts are the base-14 Helvetica pair (WinAnsi), so nothing is embedded. Pure: runs in Node.
// JPEG pictures (the brochure's renders, ADR 0075) are stored as they are (DCTDecode): no decoding, no re-compression.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];   // 32..126
const WIN = { '\u00b2': 0xb2, '\u00d7': 0xd7, '\u00b7': 0xb7, '\u00b0': 0xb0, '\u2014': 0x97, '\u2013': 0x96, '\u00bd': 0xbd, '\u2022': 0x95, '\u2019': 0x92, '\u2018': 0x91 };
const code = (ch) => { const c = ch.charCodeAt(0); return c < 256 ? c : (WIN[ch] ?? 63); };
const f2 = (v) => (Math.round(v * 100) / 100).toString();

/** Width of `s` in points at `size` (Helvetica metrics; bold is about 6 % wider). */
export function textWidth(s, size, bold = false) {
  let w = 0;
  for (const ch of s) { const c = code(ch); w += (c >= 32 && c <= 126 ? HELV[c - 32] : c === 0xb2 || c === 0xb0 ? 400 : c === 0xd7 ? 584 : c === 0xb7 ? 278 : 556); }
  return (w * size / 1000) * (bold ? 1.06 : 1);
}
const esc = (s) => { let o = ''; for (const ch of s) { const c = code(ch); o += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : String.fromCharCode(c); } return o; };
const rgb = (c) => `${f2(c[0])} ${f2(c[1])} ${f2(c[2])}`;

/** Break `s` into lines no wider than `maxW` points (words are never split). */
export function wrapText(s, maxW, size, bold = false) {
  const lines = []; let cur = '';
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const t = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(t, size, bold) > maxW) { lines.push(cur); cur = word; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

export class PdfPage {
  constructor(w, h) { this.w = w; this.h = h; this.ops = []; }
  op(s) { this.ops.push(s); return this; }
  /** Stroke style for the next paths. */
  style({ width = 0.5, color = [0, 0, 0], dash = null } = {}) { return this.op(`${f2(width)} w ${rgb(color)} RG ${dash ? `[${dash.map(f2).join(' ')}] 0 d` : '[] 0 d'}`); }
  line(x1, y1, x2, y2, st) { if (st) this.style(st); return this.op(`${f2(x1)} ${f2(y1)} m ${f2(x2)} ${f2(y2)} l S`); }
  path(points, { fill = null, stroke = null, close = true, width = 0.5 } = {}) {
    if (points.length < 2) return this;
    if (fill) this.op(`${rgb(fill)} rg`);
    if (stroke) this.op(`${f2(width)} w ${rgb(stroke)} RG [] 0 d`);
    const d = points.map((p, i) => `${f2(p[0])} ${f2(p[1])} ${i ? 'l' : 'm'}`).join(' ');
    return this.op(`${d} ${close ? 'h ' : ''}${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
  }
  rect(x, y, w, h, o) { return this.path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], o); }
  /** Circular arc approximated by a polyline from angle a0 to a1 (radians, anticlockwise). */
  arc(cx, cy, r, a0, a1, st) {
    const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 0.15));
    const pts = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    if (st) this.style(st);
    return this.path(pts, { close: false, stroke: null }) && this;
  }
  /** A picture added with Pdf.addJpeg, filling the box (x, y) - (x + w, y + h). */
  image(name, x, y, w, h) { return this.op(`q ${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(y)} cm /${name} Do Q`); }
  /** Text with its baseline origin at (x, y); align 'l' | 'c' | 'r'; `rotate` in degrees anticlockwise. */
  text(s, x, y, { size = 9, bold = false, color = [0, 0, 0], align = 'l', rotate = 0 } = {}) {
    const w = textWidth(s, size, bold), ox = align === 'c' ? -w / 2 : align === 'r' ? -w : 0;
    const a = rotate * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
    return this.op(`BT /${bold ? 'F2' : 'F1'} ${f2(size)} Tf ${rgb(color)} rg ${f2(c)} ${f2(sn)} ${f2(-sn)} ${f2(c)} ${f2(x + ox * c)} ${f2(y + ox * sn)} Tm (${esc(s)}) Tj ET`);
  }
}

export class Pdf {
  constructor(meta = {}) { this.pages = []; this.meta = meta; this.images = []; }
  /** A baseline JPEG (bytes) of w x h pixels; returns the name to draw it with (page.image). */
  addJpeg(bytes, w, h) {
    if (!(bytes?.[0] === 0xff && bytes[1] === 0xd8)) throw new Error('not a JPEG');
    this.images.push({ bytes, w, h });
    return `Im${this.images.length}`;
  }
  addPage(w = 841.89, h = 595.28) { const p = new PdfPage(w, h); this.pages.push(p); return p; }
  /** The file as bytes. */
  save() {
    const objs = [];                                   // index i -> object i+1 (string)
    const add = (s) => { objs.push(s); return objs.length; };
    const catalog = add(''), pagesId = add(''), f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
      f2id = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const latin1 = (b) => { let o = ''; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return o; };
    const imgIds = this.images.map((im) => add(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n${latin1(im.bytes)}\nendstream`));
    const xobj = imgIds.length ? ` /XObject << ${imgIds.map((id, i) => `/Im${i + 1} ${id} 0 R`).join(' ')} >>` : '';
    const kids = [];
    for (const pg of this.pages) {
      const body = pg.ops.join('\n');
      const cid = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${f2(pg.w)} ${f2(pg.h)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2id} 0 R >>${xobj} >> /Contents ${cid} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const info = add(`<< /Title (${esc(this.meta.title ?? '')}) /Producer (Digital Showhome Generator) /CreationDate (${this.meta.date ?? ''}) >>`);
    let out = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
    const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;     // every character is < 256 (text is WinAnsi-escaped)
    return bytes;
  }
}

// Rough finish costs (ADR 0053). Pure (no DOM, no Three.js): quantities from the model's own geometry and a property's price list.
// Every figure is approximate, from the preliminary model, not for construction. The rates in a price list are EXAMPLE prices (placeholders), never supplier quotes.
export const APPROX_NOTE = 'Approximate, from the preliminary model, not for construction.';
export const PRICE_FORMAT = 'dsg-price-list/1';

/** Area (m2) of the triangles of an indexed or non-indexed position array; `vertical` keeps only the near-vertical ones (|normal y| < 0.5): wall faces. */
export function triangleArea(pos, index = null, vertical = false) {
  let area = 0;
  const n = index ? index.length : pos.length / 3;
  for (let t = 0; t + 2 < n; t += 3) {
    const a = (index ? index[t] : t) * 3, b = (index ? index[t + 1] : t + 1) * 3, c = (index ? index[t + 2] : t + 2) * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (vertical && len > 0 && Math.abs(ny) / len >= 0.5) continue;
    area += len / 2;
  }
  return area;
}

/**
 * The quantity an option changes: { qty, unit, basis }. `areas` = { interior_wall, exterior_wall } vertical areas (both faces counted, as the geometry has them),
 * `windows` = number of glazed openings, `rooms` = manifest rooms, `floorCategory` = room id -> 'floor_timber' | 'floor_tile' | 'floor_carpet'.
 */
export function optionQuantity(opt, { areas, windows, rooms, floorCategory }) {
  const t = opt.target ?? {};
  if (t.floor_family) {
    const cat = `floor_${t.floor_family}`;
    const qty = rooms.filter((r) => floorCategory?.[r.id] === cat).reduce((a, r) => a + (r.area_m2 ?? 0), 0);
    return { qty, unit: 'm2', basis: `floor area of the ${t.floor_family} rooms (from the plan)` };
  }
  if (t.surface === 'interior_wall') return { qty: areas.interior_wall ?? 0, unit: 'm2', basis: 'interior wall faces in the model' };
  if (t.exterior) return { qty: (areas.exterior_wall ?? 0) / 2, unit: 'm2', basis: 'outer wall faces in the model (half of the wall surface)' };
  if (t.surface === 'window_frame') return { qty: windows, unit: 'each', basis: 'glazed openings in the model' };
  return null;
}

/** Cost of a quantity at a rate with waste: { cost, qtyWithWaste } (null when the price list has no rate for it). */
export function lineCost(qty, rate, wastePct = 0) {
  if (!Number.isFinite(rate)) return null;
  const q = qty * (1 + wastePct / 100);
  return { cost: q * rate, qtyWithWaste: q };
}
export const fmtMoney = (v, symbol = '\u00a3') => `${v < 0 ? '-' : ''}${symbol}${Math.round(Math.abs(v)).toLocaleString('en-GB')}`;
export const fmtDelta = (v, symbol = '\u00a3') => (Math.abs(v) < 0.5 ? 'no change' : `${v > 0 ? '+' : '-'}${symbol}${Math.round(Math.abs(v)).toLocaleString('en-GB')}`);
export const fmtQty = (q, unit) => (unit === 'each' ? `${Math.round(q)} openings` : `${q.toFixed(1)} m\u00b2`);

/** The rate for a finish in an option of the price list: { rate, unit } or null. */
export function rateFor(prices, optionId, finishId) {
  const r = prices?.options?.[optionId]?.rates?.[finishId];
  return Number.isFinite(r) ? { rate: r, unit: prices.options[optionId].unit } : null;
}

/** Validate a loaded price list (shape only). Returns { prices } or { error }. */
export function checkPriceList(doc) {
  if (!doc || doc.format !== PRICE_FORMAT || typeof doc.options !== 'object' || doc.options === null) return { error: 'This is not a Digital Showhome price list.' };
  const options = {};
  for (const [id, o] of Object.entries(doc.options)) {
    const rates = {};
    for (const [f, r] of Object.entries(o?.rates ?? {})) if (Number.isFinite(r) && r >= 0) rates[f] = r;
    options[id] = { unit: o?.unit === 'each' ? 'each' : 'm2', rates };
  }
  return { prices: { status: doc.status === 'supplier_prices' ? 'supplier_prices' : 'example_prices', note: String(doc.note ?? ''), symbol: String(doc.symbol ?? '\u00a3').slice(0, 3),
    wastePct: Number.isFinite(doc.waste_percent) ? Math.max(0, Math.min(50, doc.waste_percent)) : 0, options } };
}

/** Per-option report. rows: [{ opt, current, finishLabel, quantity, line, delta (vs baseline), alternatives:[{id,label,delta}] }], total and delta. */
export function buildReport({ options, choices, baseline, defaultFinish, quantities, prices, label }) {
  const rows = []; let total = 0, base = 0, priced = 0;
  for (const opt of options) {
    const q = quantities(opt); if (!q || !prices.options[opt.id]) continue;
    const cur = choices[opt.id] ?? defaultFinish(opt), was = baseline[opt.id] ?? defaultFinish(opt);
    const mk = (f) => { const r = rateFor(prices, opt.id, f); return r ? lineCost(q.qty, r.rate, prices.wastePct) : null; };
    const line = mk(cur), line0 = mk(was);
    if (line) { total += line.cost; priced++; } if (line0) base += line0.cost;
    rows.push({ opt, current: cur, finishLabel: label(cur), quantity: q, rate: rateFor(prices, opt.id, cur), line, delta: line && line0 ? line.cost - line0.cost : null,
      alternatives: opt.choices.map((f) => { const l = mk(f); return { id: f, label: label(f), cost: l?.cost ?? null, delta: l && line ? l.cost - line.cost : null }; }) });
  }
  return { rows, total, base, delta: total - base, priced };
}

export function toCsv(report, prices) {
  const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const lines = [['Item', 'Finish', 'Quantity', 'Unit', 'Waste %', 'Rate (EXAMPLE)', 'Cost (EXAMPLE)'].map(esc).join(',')];
  for (const r of report.rows) lines.push([r.opt.label, r.finishLabel, r.quantity.qty.toFixed(2), r.quantity.unit, prices.wastePct, r.rate?.rate ?? '', r.line ? r.line.cost.toFixed(2) : ''].map(esc).join(','));
  lines.push(['Total (EXAMPLE prices)', '', '', '', '', '', report.total.toFixed(2)].map(esc).join(','));
  lines.push(esc(`${prices.status === 'example_prices' ? 'EXAMPLE PRICES, not supplier quotes. ' : ''}${APPROX_NOTE}`));
  return lines.join('\r\n');
}

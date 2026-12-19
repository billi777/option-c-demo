// Finish costs panel (ADR 0053): quantities from the model, rates from the property's price-list.json (EXAMPLE prices until a real list exists).
// Choosing a finish here uses the same Design option as the Design panel. Everything is labelled approximate and preliminary.
import { APPROX_NOTE, checkPriceList, triangleArea, optionQuantity, buildReport, fmtMoney, fmtDelta, fmtQty, toCsv } from './cost-math.js';

const $ = (id) => document.getElementById(id);

/** Quantities that need the geometry: vertical wall areas by surface category and the number of glazed openings (computed once, on first use). */
export function modelQuantities(meshes) {
  const areas = { interior_wall: 0, exterior_wall: 0 }, glazed = new Set();
  for (const o of meshes) {
    const d = o.userData.dsg;
    if (!d || d.ghost || d.phase === 'removed') continue;
    if (d.kind === 'glazing') { glazed.add(d.id); continue; }
    const cat = o.userData.surface;
    if ((cat === 'interior_wall' || cat === 'exterior_wall') && o.geometry?.attributes?.position) {
      areas[cat] += triangleArea(o.geometry.attributes.position.array, o.geometry.index?.array ?? null, true);
    }
  }
  return { areas, windows: glazed.size };
}

export async function setupCosts({ manifest, meshes, options, getChoices, setChoice, defaultFinish, finishLabel, fetchFn = fetch }) {
  const btn = $('cost-btn'), card = $('cost-card');
  if (!btn || !card || !manifest.price_list) return null;
  let doc;
  try { doc = await (await fetchFn(new URL(manifest.price_list, location.href).href, { cache: 'no-store' })).json(); } catch { return null; }
  const { prices, error } = checkPriceList(doc);
  if (error) return null;
  const example = prices.status === 'example_prices';
  const baseline = { ...getChoices() };
  let q = null;
  const quantities = (opt) => { q ??= modelQuantities(meshes); return optionQuantity(opt, { ...q, rooms: manifest.rooms, floorCategory: manifest.visual?.floor_category }); };
  const priced = options.filter((o) => prices.options[o.id]);
  if (!priced.length) return null;

  card.querySelector('#cost-banner').textContent = example ? 'EXAMPLE PRICES: placeholder rates, not supplier quotes. A real price list is needed.' : 'Price list supplied by the owner.';
  card.querySelector('#cost-note').textContent = `${APPROX_NOTE} Quantities come from the model; ${prices.wastePct}% waste is added. Labour and VAT are not included.`;
  const body = card.querySelector('#cost-body');
  let report = null;
  const render = () => {
    report = buildReport({ options: priced, choices: getChoices(), baseline, defaultFinish, quantities, prices, label: finishLabel });
    body.textContent = '';
    for (const r of report.rows) {
      const row = document.createElement('div'); row.className = 'cost-row';
      const head = document.createElement('div'); head.className = 'cost-head';
      const t = document.createElement('span'); t.textContent = r.opt.label;
      const v = document.createElement('span'); v.className = 'cost-val'; v.textContent = r.line ? fmtMoney(r.line.cost, prices.symbol) : 'no price';
      head.append(t, v);
      const sel = document.createElement('select'); sel.setAttribute('aria-label', `${r.opt.label}: choose a finish`);
      for (const a of r.alternatives) {
        const o = document.createElement('option'); o.value = a.id;
        o.textContent = `${a.label}${a.delta === null ? ' (no price)' : a.id === r.current ? '' : ` (${fmtDelta(a.delta, prices.symbol)})`}`;
        if (a.id === r.current) o.selected = true;
        sel.appendChild(o);
      }
      if (!r.alternatives.some((a) => a.id === r.current)) { const o = document.createElement('option'); o.value = ''; o.textContent = `${r.finishLabel} (as designed)`; o.selected = true; sel.prepend(o); }
      sel.onchange = async () => { await setChoice(r.opt, sel.value || null); render(); };
      const sub = document.createElement('div'); sub.className = 'muted cost-sub';
      sub.textContent = `${fmtQty(r.quantity.qty, r.quantity.unit)} \u00b7 ${r.quantity.basis}${r.rate ? ` \u00b7 ${prices.symbol}${r.rate.rate}/${r.rate.unit === 'each' ? 'opening' : 'm\u00b2'} (example)` : ''}`;
      row.append(head, sel, sub);
      body.appendChild(row);
    }
    $('cost-total').textContent = `${fmtMoney(report.total, prices.symbol)}${example ? ' (example)' : ''}`;
    $('cost-delta').textContent = `${fmtDelta(report.delta, prices.symbol)} compared with the approved finishes`;
  };
  btn.hidden = false;
  btn.onclick = () => { card.hidden = !card.hidden; btn.classList.toggle('active', !card.hidden); if (!card.hidden) render(); };
  $('cost-close').onclick = () => { card.hidden = true; btn.classList.remove('active'); };
  $('cost-csv').onclick = () => {
    render();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCsv(report, prices)], { type: 'text/csv' }));
    a.download = `${(manifest.property?.name ?? 'house').replace(/[^\w]+/g, '-').toLowerCase()}-finish-costs${example ? '-EXAMPLE' : ''}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };
  return { report: () => (render(), report), prices, refresh: () => { if (!card.hidden) render(); } };
}

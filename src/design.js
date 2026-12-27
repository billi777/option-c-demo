// Design controls panel (generic): one select per option declared by the property's design data
// (viewer.json visual.options). Everything here is a visual / presentation preview, never a specification.
export const MODE_LABEL = { off: 'Off', essential: 'Essential', furnished: 'Furnished', styled: 'Styled', mobile: 'Performance',
  desktop: 'High Quality', realistic: 'Realistic' };

/** Options a style pack or "As designed" may change: everything but how much is drawn. */
export const styled = (opt) => !['furniture', 'quality', 'solar'].includes(Object.keys(opt.target || {})[0]);

/** Which pack is showing: its id, 'designed' when every choice is the house's own, or null for a mixture. Pure. */
export function styleOf(options, styles, choices, defaults) {
  const own = (o) => { const d = defaults?.[o.id]; return d && o.choices.includes(d) ? d : null; }, shows = (o) => choices[o.id] ?? null;
  const site = (o, v) => (o.target?.site ? v ?? o.choices[0] : v);
  if (options.filter(styled).every((o) => site(o, shows(o)) === site(o, own(o)))) return 'designed';
  return styles.find((s) => options.filter(styled).every((o) => site(o, shows(o)) === site(o, s.choices[o.id] ?? own(o))))?.id ?? null;
}

/** The choices of a pack for every option it may change (null / 'designed' = the house as designed). Pure. */
export function styleChoices(options, styles, id, defaults) {
  const s = styles.find((x) => x.id === id), out = {};
  for (const o of options.filter(styled)) { const d = defaults?.[o.id]; out[o.id] = s?.choices[o.id] ?? (d && o.choices.includes(d) ? d : null); }
  return out;
}

export function renderDesignPanel(body, options, mats, current, onChange, packs = null) {
  body.textContent = '';
  if (packs?.styles.length) {
    const box = document.createElement('div'); box.className = 'style-row'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Style of the whole house');
    const now = packs.now();
    for (const s of [{ id: 'designed', label: 'As designed', summary: 'The approved design' }, ...packs.styles]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = s.label; b.title = s.summary; b.dataset.style = s.id; b.setAttribute('aria-pressed', String(now === s.id)); b.classList.toggle('active', now === s.id);
      b.onclick = () => packs.apply(s.id); box.appendChild(b);
    }
    body.appendChild(box);
  }
  for (const opt of options) {
    const kind = Object.keys(opt.target || {})[0]; if (kind === 'recolour' && opt.target.recolour === 'kitchen' && packs?.kitchen) { body.appendChild(packs.kitchen(opt)); continue; }      // chosen in the kitchen itself (ADR 0130)
    const row = document.createElement('label');
    row.className = 'design-row';
    const name = document.createElement('span');
    name.textContent = opt.label;
    const sel = document.createElement('select');
    sel.dataset.option = opt.id;
    if (kind !== 'furniture' && kind !== 'quality' && kind !== 'site' && kind !== 'solar') {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = 'As designed';
      sel.appendChild(none);
    }
    for (const c of opt.choices) {
      const o = document.createElement('option');
      o.value = c;
      o.textContent = opt.labels?.[c] ?? (kind === 'furniture' || kind === 'quality' ? (MODE_LABEL[c] ?? c) : mats.finish(c).label);
      sel.appendChild(o);
    }
    sel.value = current[opt.id] ?? (kind === 'site' || kind === 'solar' ? opt.choices[0] : '');          // a site surface: the first style is the designed one
    sel.onchange = () => onChange(opt, sel.value || null);
    row.append(name, sel);
    body.appendChild(row);
  }
}

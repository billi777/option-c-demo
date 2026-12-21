// Design controls panel (generic): one select per option declared by the property's design data
// (viewer.json visual.options). Everything here is a visual / presentation preview, never a specification.
const MODE_LABEL = { off: 'Off', essential: 'Essential', furnished: 'Furnished', styled: 'Styled', mobile: 'Performance',
  desktop: 'High Quality' };

export function renderDesignPanel(body, options, mats, current, onChange) {
  body.textContent = '';
  for (const opt of options) {
    const kind = Object.keys(opt.target || {})[0];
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

// About panel (ADR 0061): what this model is, and credits for every third-party model and texture it ships.
// CC BY files must be credited where the work is shown; CC0 files are credited as a courtesy.
const LICENCE = { 'CC0-1.0': ['CC0', 'https://creativecommons.org/publicdomain/zero/1.0/'], 'CC-BY-4.0': ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'] };

/** Pure: credits in display order - the ones a licence requires first, then by title. */
export function creditRows(credits = []) {
  return [...credits].sort((a, b) => Number(!!b.required) - Number(!!a.required) || a.title.localeCompare(b.title))
    .map((c) => ({ text: `${c.title} by ${c.creator}`, url: c.source_url, licence: LICENCE[c.licence]?.[0] ?? c.licence, licenceUrl: LICENCE[c.licence]?.[1] ?? null, required: !!c.required }));
}

export function setupAbout({ manifest, preliminary = true, closeOthers = () => {} }) {
  const $ = (id) => document.getElementById(id), btn = $('about-btn'), card = $('about-card');
  if (!btn || !card) return null;
  $('about-status').textContent = preliminary ? 'PRELIMINARY: not measured on site and not approved.' : '';
  $('about-status').hidden = !preliminary;
  const list = $('about-credits'), rows = creditRows(manifest.visual?.external?.credits);
  const link = (text, href) => { const a = document.createElement('a'); a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
  for (const r of rows) {
    const p = document.createElement('p');
    p.className = 'credit';
    p.append(/^https:/.test(r.url ?? '') ? link(r.text, r.url) : r.text, ' (', r.licenceUrl ? link(r.licence, r.licenceUrl) : r.licence, ')');
    list.append(p);
  }
  if (!rows.length) list.textContent = 'This model uses no third-party models or textures.';
  if (manifest.neighbours) {                       // the neighbours' outlines and the roads (ADR 0076): ODbL
    const p = document.createElement('p');
    p.className = 'credit';
    p.append('Neighbouring buildings and roads: ', ...(/OpenStreetMap/.test(manifest.neighbours.credit) ? [link(manifest.neighbours.credit, 'https://www.openstreetmap.org/copyright'), ' (', link('ODbL', 'https://opendatacommons.org/licenses/odbl/'), '), approximate, heights assumed'] : [manifest.neighbours.credit]));
    if (!rows.length) list.textContent = '';
    list.append(p);
  }
  if (manifest.solar) {                            // the solar estimate's yield table (ADR 0078): PVGIS, reuse with acknowledgement
    const p = document.createElement('p');
    p.className = 'credit';
    p.append('Solar estimate: ', link(manifest.solar.credit, 'https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis_en'), ', regional figures; rough estimate - get a survey');
    if (!rows.length && !manifest.neighbours) list.textContent = '';
    list.append(p);
  }
  const toggle = (on = card.hidden) => { if (on) closeOthers(); card.hidden = !on; btn.classList.toggle('active', on); };
  btn.addEventListener('click', () => toggle());
  $('about-close').addEventListener('click', () => toggle(false));
  return { toggle, rows };
}

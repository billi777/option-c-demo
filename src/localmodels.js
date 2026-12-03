// Private local models (ADR 0018). The local view server may offer /local-assets/index.json: licensed models that
// stand in for named furniture items, for private review on this machine only. A public / static deployment has no
// such route (404), so this returns null and the viewer shows exactly what it always did. `?local=0` switches it off.
const PREFIX = '/local-assets/';

// ?local=-ID1,-ID2 leaves those models out (review: compare one model against the item it replaces).
export async function loadLocalModels(skip = []) {
  if (document.querySelector('meta[name="dsg-public"]')) return null;   // static public deployment (ADR 0026): never ask the host for private routes
  let idx;
  try {
    const res = await fetch(`${location.origin}${PREFIX}index.json`, { cache: 'no-store' });
    if (!res.ok) return null;
    idx = await res.json();
  } catch { return null; }
  if (!String(idx?.format ?? '').startsWith('dsg-local-') || !Array.isArray(idx.items)) return null;
  const url = (f) => (f ? new URL(`${PREFIX}${f}`, location.origin).href : null);
  const items = idx.items.filter((i) => i.used && i.tiers && i.instances?.length && !skip.includes(i.id)).map((i) => ({
    id: i.id, replaces: i.replaces ?? [], instances: i.instances, dims_m: i.dims_m, fit: i.fit,
    url_high: url(i.tiers.high?.file), url_performance: url(i.tiers.performance?.file),
  }));
  return items.length ? { items, label: idx.label, studies: idx.studies ?? [] } : null;
}

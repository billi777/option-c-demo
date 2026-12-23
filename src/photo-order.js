// The order of the photographs (ADR 0103): a walk round the house. Front, then room by room and floor by floor, then the garden and what stands in it. The arrows, the list,
// the counter and the start page all read this one order. A house may give its own order of rooms in viewer-config.json ("photos"); a room it does not name takes its
// place after the last named room of its floor, so a new picture finds its own place. No browser needed: tested in Node.
const OUT = (r) => r === 'SITE' || String(r).startsWith('OB-');
const USES = [/porch|entrance/, /hall|lobby/, /living|lounge|reception|sitting|snug/, /dining/, /kitchen/];

/** Which way the house faces, and its middle, in viewer metres: { c: [x, z], n: [x, z] }. */
export function houseFront(manifest) {
  const low = manifest.levels?.find((l) => l.order === 0)?.id, pts = (manifest.minimap?.levels?.[low]?.rooms ?? []).flatMap((r) => r.polys.flat());
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]), c = pts.length ? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2] : [0, 0];
  const n = manifest.site?.front_garden?.front?.normal, s = manifest.walk_start?.position; if (n) return { c, n: [n[0], n[2]] };
  const d = s ? [s[0] - c[0], s[2] - c[1]] : [0, 1]; return { c, n: Math.abs(d[0]) > Math.abs(d[1]) ? [Math.sign(d[0]), 0] : [0, Math.sign(d[1]) || 1] };
}

/** The group a photograph is listed under: 'front', 'garden', a room or an outbuilding. */
export function photoGroup(v, front) {
  if (v.room !== 'SITE') return v.room; const p = v.camera.position; return (p[0] - front.c[0]) * front.n[0] + (p[2] - front.c[1]) * front.n[1] >= 0 ? 'front' : 'garden';
}

/** Every group in walking order: the house's own list first, whatever it leaves out at its natural place. */
export function groupOrder(manifest) {
  const lv = Object.fromEntries((manifest.levels ?? []).map((l) => [l.id, l.order])), use = (r) => { const i = USES.findIndex((u) => u.test(r.name.toLowerCase())); return lv[r.level] === 0 ? (i < 0 ? 9 : i) : /landing/i.test(r.name) ? -1 : 0; };
  const rooms = (manifest.rooms ?? []).map((r, i) => ({ ...r, i })).sort((a, b) => lv[a.level] - lv[b.level] || use(a) - use(b) || a.i - b.i), level = new Map(rooms.map((r) => [r.id, r.level]));
  const all = ['front', ...rooms.map((r) => r.id), 'garden', ...(manifest.site?.outbuildings ?? []).map((o) => `OB-${o.id}`)], out = (manifest.photos?.rooms ?? []).filter((g) => all.includes(g));
  for (const g of all) {
    if (out.includes(g)) continue; if (g === 'front') { out.unshift(g); continue; } if (!level.has(g)) { out.push(g); continue; }
    const same = out.map((o, i) => (level.get(o) === level.get(g) ? i : -1)).filter((i) => i >= 0), under = out.map((o, i) => (o === 'front' || (level.has(o) && lv[level.get(o)] < lv[level.get(g)]) ? i : -1)).filter((i) => i >= 0);
    out.splice((same.length ? same : under).reduce((a, b) => Math.max(a, b), -1) + 1, 0, g);
  }
  return out;
}

/** How wide a view is: the share of the room's floor between the edges of the picture; outside, how far back the camera stands. */
export function wideness(v, polys, front) {
  const [px, , pz] = v.camera.position, [tx, , tz] = v.camera.target, L = Math.hypot(tx - px, tz - pz) || 1, f = [(tx - px) / L, (tz - pz) / L], half = Math.tan((v.camera.hfov_deg * Math.PI) / 360);
  if (!polys?.length) return Math.hypot(px - front.c[0], pz - front.c[1]) / 100;
  let seen = 0, all = 0; const inside = (q, x, z) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if (q[i][1] > z !== q[j][1] > z && x < ((q[j][0] - q[i][0]) * (z - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; };
  const pts = polys.flat(), x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), z0 = Math.min(...pts.map((p) => p[1])), z1 = Math.max(...pts.map((p) => p[1]));
  for (let i = 0; i < 24; i++) for (let k = 0; k < 24; k++) {
    const x = x0 + ((i + 0.5) / 24) * (x1 - x0), z = z0 + ((k + 0.5) / 24) * (z1 - z0); if (!polys.some((q) => inside(q, x, z))) continue; all++;
    const d = (x - px) * f[0] + (z - pz) * f[1], s = Math.abs((x - px) * f[1] - (z - pz) * f[0]); if (d > 0.3 && s < d * half) seen++;
  }
  return all ? seen / all : 0;
}

/** { views, groups: [{ key, room, level, name, views }] } in walking order. `photos.first` names pictures that come first in their own room, in that order; the rest follow by wideness. */
export function orderPhotos(views, manifest) {
  const front = houseFront(manifest), order = groupOrder(manifest), first = manifest.photos?.first ?? [], groups = new Map(), names = new Map((manifest.rooms ?? []).map((r) => [r.id, r.name])); for (const o of manifest.site?.outbuildings ?? []) names.set(`OB-${o.id}`, o.label);
  names.set('front', 'Front of the house').set('garden', 'Back garden');
  const floor = (v) => (OUT(v.room) ? null : manifest.minimap?.levels?.[v.level]?.rooms?.find((r) => r.id === v.room)?.polys);
  views.forEach((v, i) => { const key = photoGroup(v, front); if (!groups.has(key)) groups.set(key, { key, room: v.room, level: v.level, name: names.get(key) ?? v.room_name ?? key, rows: [] }); const at = first.indexOf(v.id); groups.get(key).rows.push({ v, at: at < 0 ? first.length : at, w: wideness(v, floor(v), front), i }); });
  const rank = (g) => { const i = order.indexOf(g.key); return i < 0 ? order.length : i; }, list = [...groups.values()].sort((a, b) => rank(a) - rank(b)).map(({ rows, ...g }) => ({ ...g, views: rows.sort((a, b) => a.at - b.at || b.w - a.w || a.i - b.i).map((r) => r.v) }));
  return { groups: list, views: list.flatMap((g) => g.views) };
}

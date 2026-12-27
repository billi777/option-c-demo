// All detailed rooms of a house (ADR 0110, 0121). One room is shown from the start; then the room the visitor stands in and the ones next to it are fetched, one after the other, and far
// ones are let go. Cloth and wood are held once for all rooms, one mirror picture serves all polished floors, one street stands outside. To the rest of the viewer it looks like one
// detailed room: the one the visitor is in, or was in last.
import * as THREE from 'three';
import { createRoomset } from './roomset.js';
import { createFloorMirror } from './roommirror.js';
import { carry, doorsOf, firstHit, nextTo, plan, seenFrom, windowsOf } from './roomplan.js';

/** ctx: what createRoomset needs, and { index, where(): the room of the camera or null, inside(p): is this point inside the house, onStairs(p): someone on the stairs: { room, other } or null, outside(): may the made-up street be shown, groundY, onFirst(house) }. */
export async function createRoomHouse(ctx) {
  const { index, renderer, scene, light, leds, furn, url, manifest, small } = ctx, shared = new Map(), rooms = new Map(), next = nextTo(manifest, index.rooms), doors = doorsOf(manifest, index.rooms), KEEP = small ? 3 : 7;
  const panes = []; for (const o of ctx.meshes) { const el = manifest.elements?.[o.userData.dsg?.id]; if (el?.kind !== 'glazing') continue; const b = new THREE.Box3().setFromObject(o), w = b.max.x - b.min.x, d = b.max.z - b.min.z; panes.push({ level: el.level, x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, nx: w < d ? 1 : 0, nz: w < d ? 0 : 1 }); } const behind = windowsOf(manifest, index.rooms, panes);
  const cc = new THREE.Color(), quiet = (fn) => { const rt = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, clear = renderer.autoClear; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; fn(); renderer.setRenderTarget(rt); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need; renderer.autoClear = clear; };
  const empty = (rt) => { renderer.getClearColor(cc); const a = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.setClearColor(cc, a); };
  const mirror = createFloorMirror({ renderer, scene, light, leds, quiet, empty });
  let cur = null, wanted = true, reflect = 'full', busy = null, street = null, streetJob = null, gain = 0, last = 0, changes = {}, bytes = 0; const failed = new Set(), used = new Map();
  // a room that did not arrive (a phone in a lift) is shown as the ordinary one, and asked for again a little later, twice
  const tries = new Map(), missed = (id, e) => { failed.add(id); console.warn('Detailed room:', id, e.message); const n = (tries.get(id) ?? 0) + 1; tries.set(id, n); if (n < 3) setTimeout(() => { failed.delete(id); light.requestRender(300); }, 15000 * n); };
  let indoors = true, eye = null, easing = false, white = [1, 1, 1], mark = ''; const shown = () => { const ids = [...rooms.values()].filter((r) => r.state.on).flatMap((r) => r.doc.items), k = ids.join(); if (k !== mark) { mark = k; furn.setReplaced(ids.length ? ids : null); } };
  // the first room is there before the ones next to it: what it saw through its doors for its reflections were the ordinary rooms. Once they have arrived it looks round again
  const met = new WeakMap(), greet = (r) => { const by = (next[r.room] ?? []).filter((id) => rooms.get(id)?.state.on), known = met.get(r); if (by.some((id) => !known?.has(id))) { met.set(r, new Set(by)); r.relook(2); } };      // twice, as after a change of light: polish shows in polish
  const mineOf = (r) => Object.fromEntries(Object.entries(changes).filter(([i]) => r.pieces.has(i)));
  const load = async (id) => {
    const r = await createRoomset({ ...ctx, room: id, shared, onShown: shown, fits: () => ctx.fits(house, r) && (indoors || !r.roofed), leavesHidden: ctx.leavesHidden }); r.wanted = wanted; r.reflect = reflect; bytes += r.bytes; rooms.set(id, r); used.set(id, performance.now());
    const view = index.view ?? r.doc.view; if (view && !streetJob) streetJob = import('./roomview.js').then((V) => V.createRoomView({ url, view, scene, light, site: manifest.site, groundY: ctx.groundY ?? 0, small })).then((v) => { street = v; bytes += v?.bytes ?? 0; }, (e) => console.warn('the street outside is left out', e));
    if (Object.keys(changes).some((i) => r.pieces.has(i))) await r.change(carry(r.pieces, mineOf(r))); if (streetJob && !street) await streetJob; return r;
  };
  const drop = (id) => { const r = rooms.get(id); rooms.delete(id); used.delete(id); r.dispose(); shown(); light.invalidate(); };
  const house = {
    rooms, index, next, mirror, shared, failed, get current() { return cur; }, get street() { return street; }, get bytes() { return bytes; }, get busy() { return busy; },
    // as one room
    get room() { return cur.room; }, get doc() { return cur.doc; }, get group() { return cur.group; }, get state() { return cur.state; }, get uniforms() { return cur.uniforms; }, get materials() { return cur.materials; }, get layers() { return cur.layers; }, get items() { return cur.items; }, get pieces() { return cur.pieces; }, get moved() { return cur.moved; }, get lit() { return cur.lit; }, get relight() { return cur.relight; },
    get on() { return cur.on; }, get settled() { return cur.settled && !easing && ![...rooms.values()].some((r) => r.state.waking || r.state.woke); }, get mirrorFrames() { return mirror.frames; }, weights: (...a) => cur.weights(...a), within: (p) => cur.within(p), ready: () => cur.ready(), get allow() { return cur.allow; },
    get wanted() { return wanted; }, set wanted(v) { wanted = v; for (const r of rooms.values()) r.wanted = v; },
    get reflect() { return reflect; }, set reflect(v) { reflect = v; for (const r of rooms.values()) r.reflect = v; if (v !== 'full') mirror.release(); },
    set(on) { for (const r of rooms.values()) r.set(on); },
    takes: (ids) => ids.every((id) => [...rooms.values()].some((r) => r.doc.items.includes(id) && r.takes([id]))),
    /** Furniture out of its approved place, for the whole house: { id: { at, turn } or { gone } }. */
    async change(list) { changes = list ?? {}; await Promise.all([...rooms.values()].map((r) => r.change(carry(r.pieces, mineOf(r))))); },
    /** Is this piece drawn by a detailed room now, wherever it stands? */
    draws: (id) => { for (const r of rooms.values()) if (r.state.on && r.pieces.has(id)) return r.shows(id); return false; },
    /** Make a chosen piece ready for the room it goes to, so it stands there at once (ADR 0122). */
    async warm(id, model) { await Promise.all([...rooms.values()].map((r) => r.warm(id, model))); },
    /** Is this a built-in piece (a kitchen unit, a bath) that a detailed room draws now? */
    built: (id) => { for (const r of rooms.values()) if (r.state.on && !r.pieces.has(id) && r.doc.items.includes(id)) return true; return false; },
    get stamp() { let k = ''; for (const r of rooms.values()) k += `${r.room}${r.state.on ? 1 : 0}${r.state.stamp}|`; return k; },
    /** The piece a line of sight meets first; what only decorates belongs to the piece it stands on. */
    pick(ray, known = () => true) { const list = [], by = new Map(); for (const r of rooms.values()) if (r.state.on) for (const p of r.standing()) { list.push(p); by.set(p.id, p); } const h = firstHit(ray.origin.toArray(), ray.direction.toArray(), list); while (h && !known(h.id)) { h.id = by.get(h.id)?.on ?? null; if (!h.id) return null; } return h; },
    /** Fetch a room now (a test, or a view that jumps there). */
    async open(id) { while (busy) await busy; if (!rooms.has(id) && index.rooms.includes(id)) { busy = load(id).catch((e) => missed(id, e)); await busy; busy = null; } return rooms.get(id) ?? null; },
    relook() { for (const r of rooms.values()) r.relook(); },
    get mean() { return cur.state.mean; },
    /** Before a frame: which rooms are wanted, and is each as it should be? */
    update(camera, dt = 0.016) {
      const now = performance.now(), here = ctx.where(); if (here && rooms.has(here) && cur !== rooms.get(here)) cur = rooms.get(here); if (here) used.set(here, now);
      if (now - last > 250 && !busy && wanted) { last = now; const p = plan({ here, ahead: ctx.onStairs?.(camera.position)?.other ?? null, loaded: [...rooms.keys()], used, next, seen: here ? [...seenFrom(doors, here, camera.position.x, camera.position.z), ...(behind[here] ?? [])] : [], all: index.rooms, failed, keep: KEEP, now }); if (p.drop) drop(p.drop); if (p.load) { busy = load(p.load).catch((e) => missed(p.load, e)).then(() => { busy = null; light.requestRender(400); }); }
        if (!p.load && cur?.settled && !easing) greet(cur);
        if (!p.load && cur?.settled) for (const r of rooms.values()) if (r !== cur && r.sleep()) break; }
      indoors = ctx.inside(camera.position); let lids = false; for (const r of rooms.values()) lids = r.lid(indoors) || lids; if (lids) { light.invalidate(); light.requestRender(100); }
      for (const r of rooms.values()) r.update(camera);
      // a room that slept showed the light of before until now: what was lit by it, or mirrored it, is taken anew
      for (const r of rooms.values()) if (r.state.woke) { r.state.woke = false; cur.state.owed = true; light.invalidate(); light.requestRender(400); }
      // one eye for every room in view: its brightness follows the room it is in, and settles in the time a step through a door takes
      const want = cur.state.gain, eased = easing; if (cur !== eye) { easing = !!eye && gain > 0; eye = cur; } gain = !easing || !cur.state.inside ? want : gain * Math.pow(want / gain, 1 - Math.exp(-dt * 5)); if (Math.abs(gain / want - 1) < 0.004) { gain = want; easing = false; } let any = gain !== want; const k = easing ? 1 - Math.exp(-dt * 5) : 1; white = white.map((x, i) => x + (cur.state.white[i] - x) * k); for (const r of rooms.values()) any = r.expose(cur.state.inside ? gain : 0, !cur.state.inside ? null : r === cur ? white : white.map((x, i) => x * 0.3 + r.state.white[i] * 0.7)) || any;      /* a north room seen through a door is a little cooler, not blue */ if (any) light.redrawOnly(); if (eased && !easing) cur.steady();
      if (street) { const on = [...rooms.values()].some((r) => r.state.on) && ctx.outside() && ctx.inside(camera.position); if (on !== street.on) { street.update(on); if (on) for (const r of rooms.values()) if (!r.state.seen) { r.state.seen = r.state.dirty = true; } } else if (on) street.update(true); street.refresh(); }
      light.bakedCorners = cur.state.inside;
    },
    draw(camera) { mirror.draw(camera, [...rooms.values()].filter((r) => r.state.on)); },
    dispose() { for (const id of [...rooms.keys()]) drop(id); street?.dispose(); mirror.release(); },
  };
  const first = index.rooms.includes(ctx.first) ? ctx.first : index.first && index.rooms.includes(index.first) ? index.first : index.rooms[0];
  for (const id of [first, ...(next[first] ?? []), ...index.rooms].filter((x, i, l) => x && l.indexOf(x) === i).slice(0, 4)) { try { cur = await load(id); return house; } catch (e) { missed(id, e); } }       // a room that does not arrive is shown as the ordinary one, and the others still come
  throw new Error('no detailed room arrived');
}

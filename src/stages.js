// Build stages (ADR 0093): the job in order, from the existing house to the finished one, using only what the two models of the house hold (the existing one and this one). Offered when the
// house has both. A drawing of the order, not a programme: anything that is not modelled (foundations, steels, pipes, cables) is said in words and not drawn. The top half is pure (runs in Node).
export const LABEL = 'Illustration of the order of work, not a construction programme';
export const STAGES = [
  { id: 'existing', title: 'Existing house', text: 'The house before any work starts.' },
  { id: 'demolition', title: 'Demolition', text: 'The parts in red are taken out, and openings are made for the new work.' },
  { id: 'foundations', title: 'Foundations and steels', text: 'Any foundations and steel beams go in now. They are not drawn in this model: your engineer designs them.' },
  { id: 'walls', title: 'Walls and floors', text: 'The new walls and floors go up.' },
  { id: 'roof', title: 'Roof', text: 'The new roof parts close the house in.' },
  { id: 'windows', title: 'Windows and outside doors', text: 'The new windows and outside doors make it weathertight.' },
  { id: 'firstfix', title: 'First fix', text: 'The stairs go in. Pipes and cables go in too, before the walls are plastered; they are not drawn.' },
  { id: 'finishes', title: 'Finishes', text: 'Ceilings, doors, skirting, floors, decoration and furniture: the finished house.' },
];
export const LAST = STAGES.length - 1;
const AT = { wall: 3, gable: 3, slab: 3, floor: 3, block: 3, dormer_cheek: 3, roof: 4, dormer_roof: 4, roof_edge: 4, ridge: 4, rainwater: 4, glazing: 5, window_frame: 5, sill: 5, stair: 6, stair_structure: 6, void_lining: 6 };
/** The stage at which a new part of this kind goes in. */
export const goesIn = (kind, outsideDoor = false) => (kind === 'door_leaf' && outsideDoor ? 5 : AT[kind] ?? LAST);
const SWAP = new Set(['glazing', 'window_frame', 'sill', 'door_leaf']);      // changed ones are taken out and replaced; a changed wall or roof is cut open at once

/** A part of this model: { shown, fresh } at a stage. changed: the existing model has it with another shape. */
export function partNow(stage, { kind, phase, changed = false, outsideDoor = false }) {
  const from = phase === 'new' || (changed && SWAP.has(kind)) ? goesIn(kind, outsideDoor) : changed ? 1 : 0;
  return { shown: stage >= from, fresh: stage === from && from > 1, bare: from > 1 && stage < LAST };
}
/** A part of the existing model that this one does not hold in the same shape: as it was, then red while it is taken out (removed ones only), then gone. */
export const partBefore = (stage, { phase, kind }) => (stage === 0 ? 'there' : stage === 1 && (phase === 'removed' || SWAP.has(kind)) ? 'going' : 'gone');
/** Two versions of a part are the same shape: as many corners, and the same box to 5 mm (a model packed for the web is rounded a little). a, b: { count, min: [x,y,z], max: [x,y,z] } */
export const sameShape = (a, b) => a.count === b.count && ['min', 'max'].every((k) => a[k].every((v, i) => Math.abs(v - b[k][i]) < 0.005));

/** deps: THREE, scene, manifest, base, meshes, loadModel(url) -> gltf scene, index(manifest) -> (obj) -> id, dress(mesh, id, info), cutShows(d) -> bool, refresh() (visibility, finishes and sources), onChange(on, stage), closePanels(), requestRender(ms), toast */
export function setupStages(deps) {
  const { THREE, scene, manifest: m, meshes } = deps, $ = (id) => document.getElementById(id), btn = $('stages-btn'), card = $('stages-card'), other = m.other_states?.existing;
  if (!btn || !card || !other || m.state !== 'proposed') return null;
  let stage = LAST, on = false, before = null, loading = null; const group = new THREE.Group(); group.name = 'existing-parts'; group.userData.noCollide = true; group.visible = false; scene.add(group);
  const plain = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide, ...more });
  const up = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, amber = { emissive: 0xf0a63a, emissiveIntensity: 0.18 }, red = { transparent: true, opacity: 0.45, depthWrite: false, emissive: 0xd04040, emissiveIntensity: 0.2 };      // a floor lies on its slab: drawn just in front of it
  const bare = plain(0xb9b4aa), boards = plain(0xb08d62, up), fresh = plain(0xf0a63a, amber), freshFloor = plain(0xf0a63a, { ...amber, ...up }), going = plain(0xd04040, red), goingFloor = plain(0xd04040, { ...red, ...up });
  const shape = (o) => { o.updateWorldMatrix(true, false); const b = new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position).applyMatrix4(o.matrixWorld); return { count: o.geometry.index?.count ?? o.geometry.attributes.position.count, min: b.min.toArray(), max: b.max.toArray() }; };
  /** Which corner of the house shows most of the new outside work: [x, z] signs. */
  const viewSide = () => { const all = new THREE.Box3(), c = new THREE.Vector3(), sum = new THREE.Vector3(); let n = 0; for (const o of meshes) if (o.userData.dsg && !o.userData.dsg.ghost) all.expandByObject(o); all.getCenter(c);
    for (const o of meshes) { const d = o.userData.dsg; if (d?.phase !== 'new' || !['dormer_roof', 'dormer_cheek', 'roof', 'window_frame', 'gable'].includes(d.kind) && o.userData.surface !== 'exterior_wall') continue; const b = new THREE.Box3().setFromObject(o), v = b.getSize(new THREE.Vector3()), w = v.x * v.y + v.y * v.z + v.x * v.z; sum.addScaledVector(b.getCenter(new THREE.Vector3()).sub(c), w); n += w; }
    return n ? [sum.x < 0 ? -1 : 1, sum.z < 0 ? -1 : 1] : null; };
  const keyOf = (o, id) => `${id}|${o.userData.surface}`;
  const load = () => (loading ??= (async () => {
    const url = new URL(`../${other}`, deps.base), man = await (await fetch(url)).json(), root = await deps.loadModel(new URL(man.model.file, url).href), idOf = deps.index(man), list = [];
    root.updateMatrixWorld(true); root.traverse((o) => { if (o.isMesh) list.push(o); });
    const mine = new Map(); for (const o of meshes) if (o.userData.dsg) { const k = keyOf(o, o.userData.dsg.id); mine.set(k, [...(mine.get(k) ?? []), o]); }
    const changed = new Set(), keep = [], byId = new Map();
    for (const o of list) { const id = idOf(o), info = man.elements[id]; if (!info || info.ghost) continue; deps.dress(o, id, info); byId.set(id, [...(byId.get(id) ?? []), o]); }
    for (const [id, obs] of byId) { const twins = meshes.filter((o) => o.userData.dsg?.id === id), same = twins.length === obs.length && obs.every((o) => { const s = shape(o); return (mine.get(keyOf(o, id)) ?? []).some((t) => sameShape(s, shape(t))); }); if (!same) { if (twins.length) changed.add(id); keep.push(...obs); } }
    for (const o of keep) group.attach(o); before = { parts: keep, changed, side: viewSide() }; return before;
  })().catch((e) => { loading = null; throw e; }));
  const info = (o) => { const d = o.userData.dsg; return { kind: d.kind, phase: d.phase, changed: before.changed.has(d.id), outsideDoor: o.userData.surface === 'external_door' }; };
  /** Is this part of the finished model there now? (asked by the viewer's own visibility rule) */
  const hides = (o) => on && !!o.userData.dsg && !partNow(stage, info(o)).shown;
  /** After finishes were laid: bare materials for work in progress, red for what goes. */
  const paint = () => {
    group.visible = on; if (!on) return;
    for (const o of meshes) { if (!o.userData.dsg || o.userData.dsg.ghost) continue; const p = partNow(stage, info(o)); if (!p.bare || !p.shown || o.userData.dsg.kind === 'glazing') continue; const flat = o.userData.dsg.kind === 'floor'; o.material = p.fresh ? (flat ? freshFloor : fresh) : flat ? boards : bare; if (o.userData.back) o.userData.back.material = o.material; }
    for (const o of before.parts) { const s = partBefore(stage, o.userData.dsg); o.visible = s !== 'gone' && deps.cutShows(o.userData.dsg); if (s === 'going' && o.userData.dsg.kind !== 'ceiling') { o.material = o.userData.dsg.kind === 'floor' ? goingFloor : going; o.castShadow = false; } else if (s === 'going') o.visible = false; else { deps.finish(o); o.castShadow = !['glass', 'internal_glass'].includes(o.userData.surface); } }
  };
  const say = () => { const s = STAGES[stage]; $('stages-range').value = String(stage); $('stages-range').setAttribute('aria-valuetext', `${stage + 1} of ${STAGES.length}: ${s.title}`); $('stages-step').textContent = `Step ${stage + 1} of ${STAGES.length}`; $('stages-title').textContent = s.title; $('stages-text').textContent = s.text; $('stages-prev').disabled = stage === 0; $('stages-next').disabled = stage === LAST; };
  const set = (n) => { stage = Math.max(0, Math.min(LAST, Math.round(n))); say(); if (on) { deps.onChange(true, stage); deps.refresh(); deps.requestRender(400); } };
  let want = 0;
  const open = async (at = 0) => { const mineNow = ++want; deps.closePanels(); btn.disabled = true; try { await load(); } catch { deps.toast('The existing house could not be loaded. Please try again.'); return; } finally { btn.disabled = false; } if (mineNow !== want) return; on = true; card.hidden = false; set(at); deps.look?.(before.side); };
  const close = () => { want++; card.hidden = true; if (!on) return; on = false; stage = LAST; group.visible = false; deps.onChange(false, LAST); deps.refresh(); deps.requestRender(600); };
  btn.hidden = false; btn.onclick = () => (on ? close() : open()); $('stages-close').onclick = close; $('stages-range').max = String(LAST); $('stages-label').textContent = LABEL;
  $('stages-range').oninput = (e) => set(Number(e.target.value)); $('stages-prev').onclick = () => set(stage - 1); $('stages-next').onclick = () => set(stage + 1);
  return { open, close, set, hides, paint, sources: () => (on ? before.parts : []), get on() { return on; }, get stage() { return stage; }, get before() { return before; } };
}

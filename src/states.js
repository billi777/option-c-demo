// Existing / Proposed toggle and the "New work" highlight (ADR 0049).
//   The toggle switches between two complete models of the same property (the build for each state), never between two visibilities of one
//   model: a wall that gains or loses an opening is a different mesh in each state. It navigates to the other model's page address with the
//   current view carried across (the share-link parameters), so the camera, floor and lighting stay where they were. It only appears when
//   the other model exists: the manifest says so (`other_states`, written by the local server and the publish packager), so a property with no
//   existing model shows nothing and makes no request that could fail.
//   The highlight is a soft amber tint over the parts that are new in the Proposed model, as one merged mesh per floor, built when it is switched on. It is never on by itself (a visitor did not know why the
//   walls were yellow): only its button turns it on, a label says what the yellow is and turns it off, and so does every Reset. The old address parameter hl=1 does nothing any more.
import { encodeView } from './sharelink.js';

const $ = (id) => document.getElementById(id);

/** Address of the other state's page with the current view: pure, so it is Node-testable. */
export function otherStateUrl({ origin, pathname, search, state, view, otherManifest = 'model-existing/viewer.json' }) {
  const p = new URLSearchParams(encodeView(view, search));
  p.delete('hl'); p.delete('el');                                                        // a socket plan belongs to one model
  if (state === 'proposed') { p.set('manifest', otherManifest); p.set('pv', '0'); }       // the other model: no photos that belong to this one
  else { p.delete('manifest'); p.delete('pv'); }
  return `${origin}${pathname}?${p.toString().replace(/%2C/g, ',').replace(/%2F/g, '/')}`;
}

export async function setupStateToggle({ manifest, getView, navigate = (u) => { location.href = u; } }) {
  const grp = $('state-toggle');
  const other = manifest.other_states?.[manifest.state === 'proposed' ? 'existing' : 'proposed'];
  if (!grp || !other || !['proposed', 'existing'].includes(manifest.state)) return { available: false };
  const bEx = $('state-existing'), bPr = $('state-proposed');
  grp.hidden = false;
  bEx.classList.toggle('active', manifest.state === 'existing');
  bPr.classList.toggle('active', manifest.state === 'proposed');
  const go = () => navigate(otherStateUrl({ origin: location.origin, pathname: location.pathname, search: location.search, state: manifest.state, view: getView(), otherManifest: other }));
  bEx.onclick = () => { if (manifest.state !== 'existing') go(); };
  bPr.onclick = () => { if (manifest.state !== 'proposed') go(); };
  return { available: true, go };
}

/** Soft highlight of the elements whose phase is 'new'. deps: THREE, scene, meshes, levels, getCut(), isDollhouse(), requestRender(). */
export function setupNewWork({ THREE, scene, meshes, levels, getCut, requestRender }) {
  const KINDS = new Set(['wall', 'gable', 'slab', 'floor', 'roof', 'roof_edge', 'dormer_roof', 'dormer_cheek', 'stair', 'stair_structure', 'block']);
  const TOP = new Set(['roof', 'roof_edge', 'gable', 'dormer_roof', 'dormer_cheek']);       // only when no floor is cut
  const src = meshes.filter((o) => o.userData.dsg?.phase === 'new' && !o.userData.dsg.ghost && KINDS.has(o.userData.dsg.kind));
  const order = Object.fromEntries(levels.map((l) => [l.id, l.order]));
  let root = null, on = false, lastKey = null;
  const mat = new THREE.MeshBasicMaterial({ color: 0xf0a63a, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false, fog: false });
  const build = async () => {
    const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
    root = new THREE.Group(); root.name = 'new-work-highlight'; root.userData.noCollide = true;
    const buckets = new Map();
    for (const o of src) {
      o.updateWorldMatrix(true, false);
      const g = o.geometry.clone();
      for (const n of Object.keys(g.attributes)) if (n !== 'position') g.deleteAttribute(n);
      g.applyMatrix4(o.matrixWorld);
      const key = `${o.userData.dsg.level}|${TOP.has(o.userData.dsg.kind) ? 'top' : 'body'}`;
      (buckets.get(key) ?? buckets.set(key, []).get(key)).push(g.index ? g.toNonIndexed() : g);
    }
    for (const [key, geoms] of buckets) {
      const [level, part] = key.split('|');
      const mesh = new THREE.Mesh(mergeGeometries(geoms, false), mat);
      mesh.userData.level = level; mesh.userData.part = part;
      mesh.raycast = () => {}; mesh.renderOrder = 4; mesh.frustumCulled = false;
      // a tint, not a surface: kept out of the ambient-occlusion depth pass
      mesh.onBeforeRender = (r, s, c, geometry, material) => { geometry.drawRange.count = material === mat ? Infinity : 0; };
      geoms.forEach((g) => g.dispose());
      root.add(mesh);
    }
    scene.add(root);
  };
  const sync = () => {
    if (!root) return;
    const cut = getCut(), key = `${on}|${cut}`;
    if (key === lastKey) return;
    lastKey = key;
    for (const m of root.children) {
      const lo = order[m.userData.level];
      m.visible = on && (cut === null || (lo <= cut && m.userData.part === 'body'));
    }
    requestRender(100);
  };
  return {
    count: src.length,
    get on() { return on; },
    async set(v) { on = !!v; if (on && !root) await build(); lastKey = null; sync(); requestRender(100); },
    update: sync,
    get root() { return root; },
  };
}

// Neighbours (ADR 0076): grey massing for the houses around this one and the roads, from viewer.json "neighbours" (OpenStreetMap outlines,
// assumed heights). More > Neighbours switches them on; the credit "(c) OpenStreetMap contributors" shows whenever they do. Built on first use:
// one mesh for the buildings and one for the roads (two draw calls), nothing while off.
import * as THREE from 'three';
import { massing, roadQuads } from './neighbours-math.js';

const $ = (id) => document.getElementById(id);

function buildingGeometry(list, gy) {
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (const b of list) {
    const m = massing(b), w = m.walls, top = gy + m.top_m;
    for (let i = 0; i < w.length; i++) {           // walls: each side a quad from the ground to the top
      const a = w[(i + w.length - 1) % w.length], c = w[i];
      const A = [a[0], gy, a[1]], B = [c[0], gy, c[1]], C = [c[0], top, c[1]], D = [a[0], top, a[1]];
      tri(A, B, C); tri(A, C, D);
    }
    if (m.roof) {
      const e = m.roof.eaves.map((p) => [p[0], top, p[1]]), [r0, r1] = m.roof.ridge.map((p) => [p[0], gy + m.roof.ridge_m, p[1]]);
      tri(e[0], e[1], r1); tri(e[0], r1, r0);       // long side
      tri(e[2], e[3], r0); tri(e[2], r0, r1);       // the other long side
      tri(e[1], e[2], r1); tri(e[3], e[0], r0);     // the hipped ends
    } else {
      const shape = w.map((p) => new THREE.Vector2(p[0], p[1]));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(shape, [])) tri([w[i][0], top, w[i][1]], [w[j][0], top, w[j][1]], [w[k][0], top, w[k][1]]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function roadGeometry(roads, gy) {
  const pos = [], y = gy + 0.004;                   // just above the ground; the front garden's own road and pavement sit higher
  for (const r of roads) for (const q of roadQuads(r)) {
    const [a, b, c, d] = q.map((p) => [p[0], y, p[1]]);
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/** The neighbours' building triangles (world metres, x y z per corner): what shades the garden (ADR 0077). */
export const neighbourTriangles = (nb, gy) => (nb?.buildings?.length ? buildingGeometry(nb.buildings, gy).attributes.position.array : null);

/** deps: scene, manifest, groundY, isExteriorShown(), requestRender() */
export function setupNeighbours(deps) {
  const nb = deps.manifest.neighbours, btn = $('nb-toggle'), credit = $('nb-credit');
  if (!nb || !btn) return null;
  btn.hidden = false;
  if (credit && !credit.querySelector('a') && /OpenStreetMap/.test(nb.credit)) {                  // the licence link (made here: the page itself names no outside address)
    const a = document.createElement('a');
    a.href = 'https://www.openstreetmap.org/copyright'; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Licence';
    credit.append(a);
  }
  let group = null, on = false;
  const build = () => {
    group = new THREE.Group();
    group.name = 'neighbours';
    // a double-sided material: the footprints' winding comes from the source data, and from inside a block (never reached on foot) it stays grey
    const bm = new THREE.Mesh(buildingGeometry(nb.buildings, deps.groundY), new THREE.MeshStandardMaterial({ color: 0xc4c3bf, roughness: 0.95, metalness: 0, envMapIntensity: 0.35, side: THREE.DoubleSide }));
    bm.name = 'neighbours:buildings'; bm.castShadow = true; bm.receiveShadow = true;
    const rm = new THREE.Mesh(roadGeometry(nb.roads, deps.groundY), new THREE.MeshStandardMaterial({ color: 0x55565a, roughness: 1, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }));
    rm.name = 'neighbours:roads'; rm.receiveShadow = true;
    for (const m of [bm, rm]) { m.raycast = () => {}; m.userData.neighbours = true; }
    group.add(bm, rm);
    deps.scene.add(group);
  };
  const sync = () => { if (group) group.visible = on && deps.isExteriorShown(); };
  const set = (v) => {
    on = !!v;
    if (on && !group) build();
    sync();
    btn.classList.toggle('active', on); btn.setAttribute('aria-pressed', String(on));
    if (credit) { credit.hidden = !on; credit.querySelector('span').textContent = `${nb.label} \u00b7 ${nb.credit}`; }
    deps.requestRender();
  };
  btn.onclick = () => set(!on);
  const asked = new URLSearchParams(location.search).get('nb'); set(asked !== null ? asked === '1' : deps.manifest.defaults?.neighbours === true);      // a house may show them from the start (ADR 0097)
  return { set, update: sync, get on() { return on; }, get group() { return group; }, count: nb.buildings.length };
}

// Solar panels preview (ADR 0078): the Design choice "Solar panels: none / 8 / 12" draws the engine's panel layout (viewer.json solar)
// on the roof as one mesh, with a note of the rough yearly figure. Proposed state only; a house without the option has nothing.
import * as THREE from 'three';
import { panelArrays, noteText } from './solar-math.js';

const $ = (id) => document.getElementById(id);

/** deps: scene, manifest, isHouseShown(), requestRender() */
export function setupSolar(deps) {
  const solar = deps.manifest.solar, note = $('solar-note');
  if (!solar) return null;
  const built = new Map();
  let shown = null, choice = 'none';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35, envMapIntensity: 0.8 });
  const mesh = (c) => {
    if (built.has(c)) return built.get(c);
    const { pos, col } = panelArrays(solar.options[c].panels);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.name = `solar-panels-${c}`; m.castShadow = true; m.receiveShadow = true; m.userData.solar = c;
    built.set(c, m);
    return m;
  };
  const set = (c) => {
    choice = c && solar.options[c] ? c : 'none';
    if (shown) { deps.scene.remove(shown); shown = null; }
    if (choice !== 'none') { shown = mesh(choice); deps.scene.add(shown); }
    const t = noteText(choice, solar);
    if (note) { note.hidden = !t; note.textContent = t ?? ''; }
    deps.requestRender();
  };
  const update = () => { if (shown) { const v = deps.isHouseShown(); if (shown.visible !== v) { shown.visible = v; deps.requestRender(); } } };
  return { set, update, get choice() { return choice; }, get mesh() { return shown; }, solar };
}

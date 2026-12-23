// What a window mirrors when it is seen from outside in the Realistic setting (ADR 0107): the sky, the trees, the road and the garden of this very house, taken as one round picture from where
// the house stands, with the house itself left out. Trees across the street are only in this picture and in the shade they throw: they never stand in a view.
import * as THREE from 'three';

/** What the glass of an outbuilding sees: everything that stands on the plot, the house with it, except the outbuilding itself and what is only drawn for the visitor (marks, labels, tools). Pure. */
export const seenFrom = (own) => (o) => o !== own && !/^(electrics|measure|layout-option|own-items|comments|hotspots|sun-|space|empty|labels?|helper)/i.test(o.name ?? '') && !o.isSprite && !o.isLine;

/** Where that picture is taken: a metre in front of the glass, at eye height; `box` = the glass { min, max } as [x, y, z], `mid` = the middle of the outbuilding [x, z]. Glass on more than one side: from the middle. Pure. */
export function inFrontOf(box, mid, floor) {
  const c = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2), w = box.max[0] - box.min[0], d = box.max[2] - box.min[2], ax = w < d ? 0 : 2, y = floor + 1.5; if (Math.min(w, d) > 0.4) return [mid[0], y, mid[1]];
  const s = Math.sign(c[ax] - mid[ax ? 1 : 0]) || 1, at = [c[0], y, c[2]]; at[ax] += s; return at;
}

/** Where the trees across the street stand: `n` = the way the house faces, `edge` = how far its front reaches that way, `mid` = its middle [x, z]. Pure. */
export function streetTrees(n, edge, mid) {
  const t = [-n[1], n[0]], c = mid[0] * t[0] + mid[1] * t[1];
  return [[-13, 15, 1.1], [-5.5, 17, 0.95], [2.5, 14.5, 1.15], [9.5, 18, 1.0], [16, 15, 1.1]].map(([a, d, s], i) => ({ x: n[0] * (edge + d) + t[0] * (c + a), z: n[1] * (edge + d) + t[1] * (c + a), s, rot: i * 1.9 + 0.4, tint: (i * 0.37) % 1 }));
}

export function createOutlook({ renderer, scene }) {
  const pmrem = new THREE.PMREMGenerator(renderer), cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.3, 1500, cube); let rt = null, key = null, last = -1e9;
  const api = {
    /** True while the round picture is being taken: the trees across the street show themselves only then. */
    taking: false,
    get texture() { return rt?.texture ?? null; },
    get key() { return key; },
    /** A new picture when `now` (a text naming the light and the garden) differs from the last one. `show`: what stands outside, as a list or as a rule for each thing in the scene. */
    take(now, at, show) {
      if (now === key) return false; const t = performance.now(); if (rt && t - last < 350) return true; last = t; key = now; const keep = typeof show === 'function' ? show : ((k) => (o) => k.has(o))(new Set(show.filter(Boolean))), hid = [], tone = renderer.toneMapping, seen = renderer.getRenderTarget(), auto = renderer.shadowMap.needsUpdate, xr = renderer.xr.enabled;
      for (const o of scene.children) if (o.visible && !o.isLight && !keep(o)) { o.visible = false; hid.push(o); }
      renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.needsUpdate = false; renderer.xr.enabled = false; api.taking = true; eye.position.copy(at); eye.updateMatrixWorld(true);
      try { eye.update(renderer, scene); const old = rt; rt = pmrem.fromCubemap(cube.texture); old?.dispose(); } finally { api.taking = false; for (const o of hid) o.visible = true; renderer.toneMapping = tone; renderer.setRenderTarget(seen); renderer.shadowMap.needsUpdate = auto; renderer.xr.enabled = xr; }
      return true;
    },
    dispose() { rt?.dispose(); cube.dispose(); pmrem.dispose(); },
  };
  return api;
}

/** Trees that are seen only by the outlook and by the sun. `lit` false: only their shade counts. */
export function unseen(mesh, outlook, mirrored) {
  const was = mesh.onBeforeRender; mesh.onBeforeRender = (r, s, cam, geometry, mat, group) => { was(r, s, cam, geometry, mat, group); if (!outlook.taking || !mirrored) geometry.drawRange.count = 0; }; return mesh;
}

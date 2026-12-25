// The pieces a visitor may choose (ADR 0122): the list is one small file, a piece is fetched when it is chosen and kept. Drawn here for the ordinary rooms; a detailed room draws it itself, in its own light.
import * as THREE from 'three';
import { modelLoader } from './modelloader.js';
import { INDEX, assetOf } from './choices-math.js';

const PICTURE = 0.604;                                         // the surface pictures are grey round this mean (linear): a colour is divided by it
const loose = (a) => { const n = a.count, k = a.itemSize, out = new Float32Array(n * k); for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) out[i * k + j] = a.getComponent(i, j); return new THREE.BufferAttribute(out, k); };

/** A small picture of the approved piece, for the first place in the strip. */
export async function thumbOf(renderer, object, w = 240, h = 180) {
  const s = new THREE.Scene(), box = new THREE.Box3().setFromObject(object), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2, cam = new THREE.PerspectiveCamera(24, w / h, 0.05, 50), sun = new THREE.DirectionalLight(0xffffff, 2.4), rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType });
  s.background = new THREE.Color('#cfcac1'); s.add(object, new THREE.HemisphereLight(0xffffff, 0xb0a898, 2.1), sun); sun.position.set(c.x + 2, c.y + 3, c.z + 2.5); sun.target.position.copy(c); s.add(sun.target); const flat = box.max.y - box.min.y < 0.05, far = (r * 1.04) / Math.sin((12 * Math.PI) / 180); cam.position.set(c.x + far * (flat ? 0.1 : 0.42), c.y + far * (flat ? 0.9 : 0.3), c.z + far * (flat ? 0.45 : 0.85)); cam.lookAt(c);
  await renderer.compileAsync(s, cam); const keep = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(rt); renderer.render(s, cam); const px = new Uint16Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); renderer.setRenderTarget(keep); renderer.shadowMap.autoUpdate = auto; rt.dispose(); s.remove(object);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'), im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = ((h - 1 - y) * w + x) * 4, b = (y * w + x) * 4; for (let k = 0; k < 3; k++) { const v = Math.max(0, THREE.DataUtils.fromHalfFloat(px[a + k])), t = v / (1 + v * 0.18); im.data[b + k] = 255 * Math.min(1, t <= 0.0031308 ? 12.92 * t : 1.055 * t ** (1 / 2.4) - 0.055); } im.data[b + 3] = 255; } g.putImageData(im, 0, 0); return cv.toDataURL('image/webp', 0.85);
}

export async function loadChoices({ base, small, renderer }) {
  const r = await fetch(new URL('index.json', base)); if (!r.ok) return null; const index = await r.json(); if (index.format !== INDEX) return null;
  const assets = Object.fromEntries(Object.entries(index.pieces).map(([id, p]) => { const a = assetOf(id, p); return [a.id, a]; })), jobs = new Map(), made = new Map();
  /** Fetch a piece: { id, parts: [{ name, geometry (metres, y up, its own frame), material }], shade, boxes, holds, light } */
  const load = (id) => { if (!index.pieces[id]) return Promise.reject(new Error(`no piece ${id}`)); if (!jobs.has(id)) jobs.set(id, (async () => {
    const g = await (await modelLoader(renderer)).loadAsync(new URL(`${id}${small ? '-s' : ''}.glb`, base).href), parts = []; let shade = null; g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (!o.isMesh) return; const s = o.geometry, geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', loose(s.attributes.position)); geometry.setAttribute('normal', loose(s.attributes.normal)); geometry.applyMatrix4(o.matrixWorld);
      for (const k of ['uv', 'uv1']) if (s.attributes[k]) geometry.setAttribute(k, s.attributes[k]); geometry.setIndex(s.index); geometry.computeBoundingBox(); shade ??= o.material.aoMap; o.material.dithering = true; parts.push({ name: o.material.name, geometry, material: o.material }); });
    let light = null; const bulb = parts.find((p) => p.name === 'bulb'), cloth = parts.filter((p) => p.name.startsWith('shade_') || p.name === 'linen_sand'); if (bulb) { const c = bulb.geometry.boundingBox.getCenter(new THREE.Vector3()), box = new THREE.Box3(); for (const p of cloth) box.union(p.geometry.boundingBox); const s = box.getSize(new THREE.Vector3()), m = box.getCenter(new THREE.Vector3()); light = { at: [c.x, m.y, c.z], radius: Math.min(s.x, s.z) / 2, half: s.y / 2 }; }
    const p = index.pieces[id], one = { id, parts, shade, boxes: p.boxes, holds: p.holds, light, tones: p.tones }; made.set(id, one); return one; })().catch((e) => { jobs.delete(id); throw e; })); return jobs.get(id); };
  /** The colour factor of a part: as made, or as the visitor chose. */
  const factor = (part, tint, out = new THREE.Color()) => { const c = tint?.[part.name]; if (!c) return out.copy(part.material.color); out.set(c); if (part.material.map) for (const k of ['r', 'g', 'b']) out[k] = Math.min(1.2, out[k] / PICTURE); return out; };
  return { index, assets, load, factor, base, get: (id) => made.get(id) ?? null, picture: (id) => new URL(`${id}.webp`, base).href,
    /** The piece for an ordinary room. */
    group(id, tint) { const m = made.get(id), g = new THREE.Group(); for (const p of m.parts) { const material = p.material.clone(); factor(p, tint, material.color); material.userData.choice = id; if (p.name === 'bulb') { material.emissive.set('#ffd9a0'); material.emissiveIntensity = 1; } const o = new THREE.Mesh(p.geometry, material); o.castShadow = !material.transparent; o.receiveShadow = true; o.userData.furniture = { asset: `choice:${id}`, layout: true, finish: null }; g.add(o); } return g; } };
}

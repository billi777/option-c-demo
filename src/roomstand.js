// A chosen piece in a detailed room (ADR 0122): its own shapes and cloth, lit by the room. Its light is worked out with the room's (relight.js) into a small picture of its own, on the same places as
// its own shade: how open each spot is to the room.
import * as THREE from 'three';
import { lampCentres, shadeGlow } from './floorreflect.js';

let flat = null; const plainNormal = () => { if (!flat) { flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); flat.needsUpdate = true; } return flat; };
const CLOTH = /^(fabric|boucle|linen|cotton|wool|terry|rug|choice)_/;
/** What a part of a chosen piece is, for the room's materials. */
export function kindOf(name, m) { if (name === 'bulb') return 'bulb'; if (/^shade_/.test(name)) return 'shade'; if (/^leaf_/.test(name)) return 'leaf'; if (m.transparent || m.opacity < 1) return 'glass'; if (m.metalness > 0.5) return 'metal'; if (/^velvet/.test(name)) return 'velvet'; if (/^(oak|walnut)/.test(name)) return 'wood'; if (CLOTH.test(name)) return 'cloth'; if (/^art_|^paper/.test(name)) return 'paper'; return 'paint'; }

export function createStand({ model, tint, key, group, material, small, layer }) {
  const px = Math.min(small ? 512 : 1024, Math.max(256, model.shade?.image?.width ?? 512)), target = new THREE.WebGLRenderTarget(px, px, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), materials = [], meshes = [], at = new THREE.Vector3(), turn = new THREE.Matrix4(), v = new THREE.Vector3();
  const bulb = model.parts.find((p) => p.name === 'bulb'), bulbs = bulb ? lampCentres([...bulb.geometry.attributes.position.array]) : [];
  for (const p of model.parts) {
    const kind = kindOf(p.name, p.material), s = p.geometry, n = s.attributes.position.count, g = new THREE.BufferGeometry(), who = new Uint8Array(n * 2); for (let i = 0; i < n; i++) { who[i * 2] = 2; who[i * 2 + 1] = group; }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('uv', s.attributes.uv ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aLight', s.attributes.uv1 ?? s.attributes.uv); g.setAttribute('aWho', new THREE.BufferAttribute(who, 2)); g.setIndex(s.index);
    if (kind === 'shade') g.setAttribute('aThru', new THREE.BufferAttribute(shadeGlow(s.attributes.position.array, bulbs), 1));
    const map = p.material.map ?? null, m = material(`picked:${p.name}`, { kind: kind === 'leaf' ? 'leaf' : kind, rough: p.material.roughness, picked: { light: target.texture, map, normal: map ? p.material.normalMap ?? plainNormal() : null } }, p.material.side === THREE.DoubleSide);
    const c = (() => { const t = tint?.[p.name], o = p.material.color.clone(); if (t) { o.set(t); if (map) o.multiplyScalar(1 / 0.604); } return o; })(); m.userData.own.uRsCol.value.set(c.r, c.g, c.b); materials.push(m);
    const o = new THREE.Mesh(g, m); o.name = `picked:${p.name}`; o.castShadow = kind !== 'glass'; o.receiveShadow = true; o.layers.enable(layer); o.matrixAutoUpdate = false; o.raycast = () => {}; o.userData.picked = model.id; meshes.push(o);
  }
  // a rug lies on a floor that is nudged forward itself
  if (model.boxes.every((b) => b[1] + b[4] < 0.05)) for (const m of materials) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  return {
    model, key, materials, meshes, target,
    place(to, deg) { at.set(...to); turn.makeRotationY((deg * Math.PI) / 180); model.parts.forEach((p, k) => { const P = p.geometry.attributes.position, N = p.geometry.attributes.normal, g = meshes[k].geometry, a = g.attributes.position, b = g.attributes.normal; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(turn).add(at); a.setXYZ(i, v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix4(turn); b.setXYZ(i, v.x, v.y, v.z); } a.needsUpdate = b.needsUpdate = true; g.computeBoundingSphere(); g.computeBoundingBox(); }); },
    lamp() { v.set(...model.light.at).applyMatrix4(turn).add(at); return { at: v.toArray(), radius: model.light.radius, half: model.light.half }; },
    shade(relight) { relight.shade({ geometry: meshes.map((o) => o.geometry), own: model.shade ?? white(), ownMax: 1, target }); },
    dispose() { for (const o of meshes) { o.parent?.remove(o); o.geometry.dispose(); } for (const m of materials) m.dispose(); target.dispose(); },
  };
}
let one = null; const white = () => { if (!one) { one = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); one.needsUpdate = true; } return one; };

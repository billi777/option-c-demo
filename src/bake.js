// Baked-lighting experiment (generic, ADR 0013). Opt-in with ?bake=1. A build may carry bake/index.json: per room,
// a GLB with the room's building elements (same positions as the model, plus lightmap UVs in TEXCOORD_1) and a
// lightmap of SKY + BOUNCE irradiance (no sun direct, no furniture, no colour). The viewer swaps those elements'
// geometry for the baked copy and gives their materials the lightmap; each live finish still supplies its own
// colour, so floor / wall / exterior switching keeps working, the sun stays live with its shadows and furniture modes
// are untouched. If anything is missing or fails to load, nothing changes (realtime only).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function loadBake(indexUrl) {
  const state = { loaded: false, settled: false, rooms: [], meshes: 0, bytes: 0, error: null };
  const api = { state, status: () => ({ ...state }), settled: () => state.settled, apply: () => 0 };
  let idx;
  try {
    const res = await fetch(indexUrl, { cache: 'no-store' });
    if (!res.ok) throw new Error(`no bake index (${res.status})`);
    idx = await res.json();
    if (idx.format !== 'dsg-bake/1') throw new Error(`unsupported bake format ${idx.format}`);
  } catch (err) {
    state.error = String(err.message || err);
    state.settled = true;
    return api;                                   // realtime only
  }
  const base = new URL('..', indexUrl);           // entries are relative to the build directory
  const loader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const byKey = new Map();
  try {
    for (const room of Object.values(idx.rooms)) {
      const [gltf, tex] = await Promise.all([
        loader.loadAsync(new URL(room.glb, base).href),
        texLoader.loadAsync(new URL(room.lightmap, base).href)]);
      tex.colorSpace = THREE.SRGBColorSpace;     // sRGB-encoded irradiance / scale
      tex.flipY = false;                         // glTF UV convention
      tex.channel = 1;                           // TEXCOORD_1 -> uv1
      tex.anisotropy = 4;
      const bake = { room: room.room, texture: tex, scale: room.scale, env: room.env_intensity ?? 0.3,
        hemi: room.hemi_scale ?? 0 };
      const ids = new Set(room.elements);
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        let p = o;                                  // nearest ancestor named like a baked element
        while (p && !ids.has(p.userData?.name) && !ids.has(p.name)) p = p.parent;
        if (p) byKey.set(`${ids.has(p.userData?.name) ? p.userData.name : p.name}|${o.material?.name}`, { geometry: o.geometry, bake });
      });
      state.rooms.push(room.room);
      state.bytes += (room.bytes?.glb ?? 0) + (room.bytes?.lightmap ?? 0);
    }
    state.loaded = true;
  } catch (err) {
    console.warn('baked lighting unavailable; continuing realtime only', err);
    state.error = String(err.message || err);
    byKey.clear();
  }
  state.settled = true;
  // swap the baked elements' geometry (identical positions + lightmap UVs) and mark them for lightmapped materials
  api.apply = (meshes, applyFinish) => {
    let n = 0;
    for (const o of meshes) {
      const d = o.userData.dsg;
      if (!d || d.ghost) continue;
      const hit = byKey.get(`${d.id}|dsg:${o.userData.surface}`);
      if (!hit) continue;
      o.geometry = hit.geometry;
      o.userData.bake = hit.bake;
      applyFinish(o);
      n++;
    }
    state.meshes = n;
    return n;
  };
  return api;
}

/** Give a material the baked light: lightmap irradiance in place of the uniform hemisphere fill, and a reduced
 *  environment (its specular reflection stays). Called once per (finish, room) material instance. */
export function bakeMaterial(m, bake) {
  m.lightMap = bake.texture;
  m.lightMapIntensity = bake.scale;
  m.envMapIntensity = bake.env;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer);
    shader.uniforms.uHemiScale = { value: bake.hemi };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHemiScale;')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );',
        'irradiance += uHemiScale * getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );'));
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|bake`;
  m.userData.bake = bake.room;
  m.needsUpdate = true;
  return m;
}

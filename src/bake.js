// Baked-lighting experiment (generic, ADR 0013). Opt-in with ?bake=1. A build may carry bake/index.json: per room,
// a GLB with the room's building elements (same positions as the model, plus lightmap UVs in TEXCOORD_1) and a
// lightmap of SKY + BOUNCE irradiance (no sun direct, no furniture, no colour). The viewer swaps those elements'
// geometry for the baked copy and gives their materials the lightmap; each live finish still supplies its own
// colour, so floor / wall / exterior switching keeps working, the sun stays live with its shadows and furniture modes
// are untouched. If anything is missing or fails to load, nothing changes (realtime only).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Calibration of LED-scene lightmaps against the Cycles reference (matched-camera luminance, see ADR 0021): the raw
// bake over-brightens because the viewer also adds its own tone mapping and ambient fill on top of it.
const SCENE_GAIN = 0.12;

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
  const bakes = [];
  try {
    for (const room of Object.values(idx.rooms)) {
      const prep = (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;   // sRGB-encoded irradiance / scale
        tex.flipY = false;                       // glTF UV convention
        tex.channel = 1;                         // TEXCOORD_1 -> uv1
        tex.anisotropy = 4;
        return tex;
      };
      // per-LED-scene lightmaps share one geometry and chart plan: only the texture (and its scale) differs
      const sceneEntries = Object.entries(room.scenes || {});
      const [gltf, tex, ...sceneTex] = await Promise.all([
        loader.loadAsync(new URL(room.glb, base).href),
        texLoader.loadAsync(new URL(room.lightmap, base).href),
        ...sceneEntries.map(([, s]) => texLoader.loadAsync(new URL(s.lightmap, base).href))]);
      prep(tex);
      const scenes = {};
      sceneEntries.forEach(([name, s], i) => { scenes[name] = { texture: prep(sceneTex[i]), scale: s.scale * SCENE_GAIN }; });
      const bake = { room: room.room, texture: tex, scale: room.scale, env: room.env_intensity ?? 0.3,
        hemi: room.hemi_scale ?? 0, scenes, defaultScene: room.scene ?? null };
      const ids = new Set(room.elements);
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        let p = o;                                  // nearest ancestor named like a baked element
        while (p && !ids.has(p.userData?.name) && !ids.has(p.name)) p = p.parent;
        if (p) byKey.set(`${ids.has(p.userData?.name) ? p.userData.name : p.name}|${o.material?.name}`, { geometry: o.geometry, bake });
      });
      state.rooms.push(room.room);
      state.bytes += (room.bytes?.glb ?? 0) + (room.bytes?.lightmap ?? 0)
        + sceneEntries.reduce((a, [, s]) => a + (s.bytes?.lightmap ?? 0), 0);
      state.sceneNames = [...new Set([...(state.sceneNames ?? []), ...Object.keys(scenes)])];
      bakes.push(bake);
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
  /** Switch every baked room to an LED scene's lightmap (rooms without that scene keep their default). */
  api.setScene = (meshes, name) => {
    for (const b of bakes) {
      const s = b.scenes[name];
      if (s) { b.texture = s.texture; b.scale = s.scale; }
    }
    for (const o of meshes) {
      const b = o.userData.bake;
      if (!b) continue;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m?.lightMap) { m.lightMap = b.texture; m.lightMapIntensity = b.scale * (b.gain ?? 1); m.needsUpdate = false; }
      }
    }
  };
  api.hasScenes = () => (state.sceneNames ?? []).length > 0;
  /** Night (ADR 0043): the baked light is daylight from the sky, so it is turned down to the level of a lit room. */
  api.setNight = (meshes, on) => {
    for (const b of bakes) { b.dayScale ??= b.scale; b.scale = on ? b.dayScale * 0.4 : b.dayScale; }
    for (const o of meshes) {
      const b = o.userData.bake;
      if (!b) continue;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m?.lightMap) m.lightMapIntensity = b.scale * (b.gain ?? 1);
    }
  };
  /** Brightness slider (ADR 0045): scale the baked light of every room (an intensity number only, no recompile). */
  api.setGain = (meshes, f) => {
    for (const b of bakes) b.gain = f;
    for (const o of meshes) {
      const b = o.userData.bake;
      if (!b) continue;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m?.lightMap) m.lightMapIntensity = b.scale * f;
    }
  };
  return api;
}

/** Give a material the baked light: lightmap irradiance in place of the uniform hemisphere fill, and a reduced
 *  environment (its specular reflection stays). Called once per (finish, room) material instance. */
export function bakeMaterial(m, bake) {
  m.lightMap = bake.texture;
  m.lightMapIntensity = bake.scale * (bake.gain ?? 1);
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

// Baked-lighting experiment (generic, ADR 0013). Opt-in with ?bake=1. A build may carry bake/index.json: per room,
// a GLB with the room's building elements (same positions as the model, plus lightmap UVs in TEXCOORD_1) and a
// lightmap of SKY + BOUNCE irradiance (no sun direct, no furniture, no colour). The viewer swaps those elements'
// geometry for the baked copy and gives their materials the lightmap; each live finish still supplies its own
// colour, so floor / wall / exterior switching keeps working, the sun stays live with its shadows and furniture modes
// are untouched. If anything is missing or fails to load, nothing changes (realtime only).
// Staged loading (ADR 0062): with a load plan the rooms arrive floor by floor after the house is already on screen; each room is lit in real time until its
// baked light is there. The rooms' lightmaps share ONE texture array, so surfaces with the same finish in different rooms are drawn together.
import * as THREE from 'three';
import { modelLoader } from './modelloader.js';

// Calibration of LED-scene lightmaps against the Cycles reference (matched-camera luminance, see ADR 0021): the raw
// bake over-brightens because the viewer also adds its own tone mapping and ambient fill on top of it.
const SCENE_GAIN = 0.12;
const NIGHT = 0.4;                   // the baked light is daylight from the sky, turned down to the level of a lit room (ADR 0043)

/** All rooms' lightmaps as the layers of one texture. Layers are filled as their images arrive; the images are kept for a lost graphics context. */
class LightmapArray {
  constructor(renderer, size, layers) {
    this.renderer = renderer;
    this.images = [];
    const t = new THREE.DataArrayTexture(null, size, size, layers);
    Object.assign(t, { colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, channel: 1 });
    t.source.dataReady = false;      // storage only: the layers are written below
    t.needsUpdate = true;
    this.texture = t;
    renderer.domElement.addEventListener('webglcontextrestored', () => setTimeout(() => this.images.forEach((img, i) => img && this.write(i, img)), 0));
  }

  set(layer, image) { this.images[layer] = image; this.write(layer, image); }

  write(layer, image) {
    const R = this.renderer, gl = R.getContext(), size = this.texture.image.width;
    R.initTexture(this.texture);
    R.state.activeTexture(gl.TEXTURE0);
    R.state.bindTexture(gl.TEXTURE_2D_ARRAY, R.properties.get(this.texture).__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);             // glTF UV convention
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    R.state.unbindTexture();
  }
}

/** A wall between two rooms is in both rooms' baked light: the later room in the index wins, whatever arrives first (ADR 0062). */
export const replaces = (has, layer) => !has || layer >= has.layer;

/** small: use the half-size lightmaps a package may offer for phones. onArrive(level) runs whenever another floor's light is complete. */
export async function loadBake(indexUrl, { plan = null, renderer = null, small = false, index = null, onArrive = () => {} } = {}) {
  const state = { loaded: false, settled: false, rooms: [], meshes: 0, bytes: 0, error: null };
  const api = { state, status: () => ({ ...state }), settled: () => state.settled, apply: () => 0, hasScenes: () => false, ready: Promise.resolve() };
  let idx;
  try {
    idx = await (index ?? readIndex(indexUrl));
    if (idx.format !== 'dsg-bake/1') throw new Error(`unsupported bake format ${idx.format}`);
  } catch (err) {
    state.error = String(err.message || err);
    state.settled = true;
    return api;                                   // realtime only
  }
  const base = new URL('..', indexUrl);           // entries are relative to the build directory
  const texLoader = new THREE.TextureLoader();
  const byKey = new Map();
  const bakes = [];
  const now = { night: false, gain: 1, scene: null };           // what later arrivals have to match
  const rooms = Object.values(idx.rooms), names = new Set(rooms.flatMap((r) => Object.keys(r.scenes || {})));
  state.sceneNames = [...names];
  const mapOf = (r) => (small && r.lightmap_small ? { url: r.lightmap_small, size: r.size_small, bytes: r.bytes?.lightmap_small } : { url: r.lightmap, size: r.size ?? 0, bytes: r.bytes?.lightmap });
  const size = mapOf(rooms[0] ?? {}).size;
  // per-LED-scene lightmaps swap whole textures per room, so they keep one texture each; so do rooms whose maps differ in size
  const shared = renderer && rooms.length > 1 && !names.size && size > 0 && rooms.every((r) => mapOf(r).size === size && (r.env_intensity ?? 0.3) === (rooms[0].env_intensity ?? 0.3) && (r.hemi_scale ?? 0) === (rooms[0].hemi_scale ?? 0))
    ? new LightmapArray(renderer, size, rooms.length) : null;
  const prep = (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;   // sRGB-encoded irradiance / scale
    tex.flipY = false;                       // glTF UV convention
    tex.channel = 1;                         // TEXCOORD_1 -> uv1
    tex.anisotropy = 4;
    return tex;
  };
  const strength = (b) => (b.shared ? (now.night ? NIGHT : 1) : b.scale) * (b.gain ?? 1);      // shared: each room's own scale is in its geometry
  const loadRoom = async (room, layer) => {
    const map = mapOf(room), loader = await modelLoader(renderer), sceneEntries = Object.entries(room.scenes || {});
    // per-LED-scene lightmaps share one geometry and chart plan: only the texture (and its scale) differs
    const [gltf, tex, ...sceneTex] = await Promise.all([
      loader.loadAsync(new URL(room.glb, base).href),
      texLoader.loadAsync(new URL(map.url, base).href),
      ...sceneEntries.map(([, s]) => texLoader.loadAsync(new URL(s.lightmap, base).href))]);
    const scenes = {};
    sceneEntries.forEach(([name, s], i) => { scenes[name] = { texture: prep(sceneTex[i]), scale: s.scale * SCENE_GAIN }; });
    const bake = { room: room.room, texture: prep(tex), scale: room.scale, env: room.env_intensity ?? 0.3, hemi: room.hemi_scale ?? 0, scenes, defaultScene: room.scene ?? null, gain: now.gain };
    if (shared) { shared.set(layer, tex.image); Object.assign(bake, { shared: true, room: '*', texture: shared.texture }); }
    if (scenes[now.scene]) { bake.texture = scenes[now.scene].texture; bake.scale = scenes[now.scene].scale; }
    bake.dayScale = bake.scale;
    bake.strength = strength;
    if (now.night) bake.scale *= NIGHT;
    const ids = new Set(room.elements);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      let p = o;                                  // nearest ancestor named like a baked element
      while (p && !ids.has(p.userData?.name) && !ids.has(p.name)) p = p.parent;
      if (!p) return;
      if (shared) {                               // which layer, how strong, and (floors) where the tile pattern starts: see bakeMaterial
        const n = o.geometry.attributes.position.count, v = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { v[i * 4] = layer; v[i * 4 + 1] = room.scale; }
        o.geometry.setAttribute('aLm', new THREE.BufferAttribute(v, 4));
      }
      const key = `${ids.has(p.userData?.name) ? p.userData.name : p.name}|${o.material?.name}`;
      if (replaces(byKey.get(key), layer)) byKey.set(key, { geometry: o.geometry, bake, layer });
    });
    state.rooms.push(room.room);
    state.bytes += (room.bytes?.glb ?? 0) + (map.bytes ?? 0) + sceneEntries.reduce((t, [, s]) => t + (s.bytes?.lightmap ?? 0), 0);
    bakes.push(bake);
  };
  const level = (r) => r.level ?? String(r.room).split('-')[0], left = new Map();
  for (const r of rooms) left.set(level(r), (left.get(level(r)) ?? 0) + 1);
  const all = rooms.map((room, layer) => {
    const run = () => loadRoom(room, layer);
    return (plan ? plan.add({ name: `baked light ${room.room}`, weight: 2, levels: [level(room)], run }) : run()).catch((err) => {
      console.warn(`baked light of ${room.room} unavailable; that room stays lit in real time`, err);
      state.error = String(err.message || err);
    }).then(() => { left.set(level(room), left.get(level(room)) - 1); if (!left.get(level(room)) && plan) onArrive(level(room)); });
  });
  api.ready = Promise.all(all).then(() => { state.loaded = state.rooms.length > 0; state.settled = true; });
  // swap the baked elements' geometry (identical positions + lightmap UVs) and mark them for lightmapped materials
  api.apply = (meshes, applyFinish) => {
    let n = 0;
    for (const o of meshes) {
      const d = o.userData.dsg;
      if (!d || d.ghost) continue;
      const hit = byKey.get(`${d.id}|dsg:${o.userData.surface}`);
      if (!hit) continue;
      n++;
      if (o.userData.bake === hit.bake) continue;         // arrived earlier
      o.geometry = hit.geometry;
      o.userData.bake = hit.bake;
      applyFinish(o);
    }
    state.meshes = n;
    return n;
  };
  const each = (meshes, fn) => {
    for (const o of meshes) {
      const b = o.userData.bake;
      if (!b) continue;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m?.lightMap) fn(m, b);
    }
  };
  /** Switch every baked room to an LED scene's lightmap (rooms without that scene keep their default). */
  api.setScene = (meshes, name) => {
    now.scene = name;
    for (const b of bakes) {
      const s = b.scenes[name];
      if (s) { b.texture = s.texture; b.scale = s.scale; }
    }
    each(meshes, (m, b) => { m.lightMap = b.texture; m.lightMapIntensity = strength(b); m.needsUpdate = false; });
  };
  api.hasScenes = () => names.size > 0;
  /** Night (ADR 0043): the baked light is daylight from the sky, so it is turned down to the level of a lit room. */
  api.setNight = (meshes, on) => {
    now.night = !!on;
    for (const b of bakes) { b.dayScale ??= b.scale; b.scale = on ? b.dayScale * NIGHT : b.dayScale; }
    each(meshes, (m, b) => { m.lightMapIntensity = strength(b); });
  };
  /** Brightness slider (ADR 0045): scale the baked light of every room (an intensity number only, no recompile). */
  api.setGain = (meshes, f) => {
    now.gain = f;
    for (const b of bakes) b.gain = f;
    each(meshes, (m, b) => { m.lightMapIntensity = strength(b); });
  };
  api.strength = strength;
  /** The meshes that are about to get baked light, with the material they will have: their shaders can be compiled before the surfaces change. */
  api.samples = (meshes, materialFor) => {
    const g = new THREE.Group(), seen = new Set();
    for (const o of meshes) {
      const d = o.userData.dsg, hit = d && !d.ghost && byKey.get(`${d.id}|dsg:${o.userData.surface}`);
      if (!hit || o.userData.bake === hit.bake) continue;
      const m = materialFor(o, hit.bake);
      if (seen.has(m)) continue;
      seen.add(m);
      const x = new THREE.Mesh(hit.geometry, m);
      x.castShadow = o.castShadow; x.receiveShadow = o.receiveShadow;
      g.add(x);
    }
    return g;
  };
  if (!plan) await api.ready;
  return api;
}

/** The bake index: small, so it is asked for together with the model. */
export async function readIndex(indexUrl) {
  const res = await fetch(indexUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`no bake index (${res.status})`);
  return res.json();
}

/** Floors share one material between rooms: where a room's tile or plank pattern starts travels with the geometry. */
export function setSharedOrigin(geometry, origin) {
  const a = geometry.attributes.aLm, [x, z] = origin ?? [0, 0];
  if (!a || (a.array[2] === Math.fround(x) && a.array[3] === Math.fround(z))) return;
  for (let i = 0; i < a.count; i++) { a.array[i * 4 + 2] = x; a.array[i * 4 + 3] = z; }
  a.needsUpdate = true;
}

/** Give a material the baked light: lightmap irradiance in place of the uniform hemisphere fill, and a reduced
 *  environment (its specular reflection stays). Called once per (finish, room) material instance. */
export function bakeMaterial(m, bake) {
  m.lightMap = bake.texture;
  m.lightMapIntensity = bake.strength(bake);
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
    if (!bake.shared) return;
    // all rooms' lightmaps are layers of one texture: aLm = (layer, the room's own strength, floor pattern origin x, z)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLm;\nvarying vec4 vLm;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLm = aLm;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vLm;')
      .replace('vWPos.xz - uOrigin', 'vWPos.xz - uOrigin - vLm.zw')
      .replace('#include <lightmap_pars_fragment>', THREE.ShaderChunk.lightmap_pars_fragment.replace('sampler2D lightMap', 'mediump sampler2DArray lightMap'))
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('texture2D( lightMap, vLightMapUv )', 'texture( lightMap, vec3( vLightMapUv, floor( vLm.x + 0.5 ) ) )')
        .replace('lightMapTexel.rgb * lightMapIntensity', 'lightMapTexel.rgb * lightMapIntensity * vLm.y'));
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|bake${bake.shared ? '*' : ''}`;
  m.userData.bake = bake.room;
  m.needsUpdate = true;
  return m;
}

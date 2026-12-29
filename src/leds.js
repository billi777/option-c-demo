// Architectural LED lighting (generic). Builds the visible LED surfaces from manifest.lighting (compiled, validated by
// the engine: dsg.v1.lighting) and the light they cast into the room.
//   VISIBLE LED SURFACE : slim diffuser quads in a narrow trim, merged per (group, colour): a handful of draw calls for
//                         the whole house. Emissive, never collidable, never in the element list used for walking.
//   LIGHT INTO THE ROOM : a few virtual point lights per (room, group) ("emitters" from the engine), of which only the
//                         nearest POOL are switched on for the camera's level. Never one light per segment. In the High
//                         Quality tier the room probe also captures the emissive surfaces, so they bounce.
// Scenes ("daylight", "warm_evening", "off") set a dimmer level per group and a daylight factor; they are data.
import * as THREE from 'three';

const POOL = { high: 4, performance: 2 };
const LIGHT_GAIN = 0.0004;          // candela per emitter lumen at scene level 1 (calibrated against the Cycles reference)
const TRIM = new THREE.Color(0xb9bcbe);          // anodised aluminium profile
const EXTERIOR_GAIN = 0.45;          // facade strips wash the wall gently: the strip itself is the feature (ADR 0042)
const BAKED_GAIN = 0.3;              // with a baked LED lightmap the live lights only add light to furniture

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/** Append a quad (two triangles) with the given corners and normal to the position / normal arrays. */
function pushQuad(pos, nor, a, b, c, d, n) {
  for (const p of [a, b, c, a, c, d]) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); }
}

/** Strip: trim (a frame 4 mm wider than the diffuser) and a diffuser quad; surface mounts also get shallow sides. */
export function stripGeometry(el) {
  const p0 = v3(el.p0), p1 = v3(el.p1), n = v3(el.n).normalize();
  const d = p1.clone().sub(p0);
  const L = d.length();
  d.normalize();
  const s = new THREE.Vector3().crossVectors(n, d).normalize();
  const c = p0.clone().add(p1).multiplyScalar(0.5);
  const w = el.width_m, tw = w + 0.005, h = el.protrusion_m;
  const corner = (lx, sx, off) => c.clone().addScaledVector(d, lx).addScaledVector(s, sx).addScaledVector(n, off);
  const trim = { pos: [], nor: [] }, glow = { pos: [], nor: [] };
  const eps = 0.0007;                               // recessed: trim and diffuser sit a hair proud of the surface
  const t0 = h + eps, g0 = h + 2 * eps;
  const hl = L / 2 + 0.004, gl = L / 2;
  pushQuad(trim.pos, trim.nor, corner(-hl, -tw / 2, t0), corner(hl, -tw / 2, t0), corner(hl, tw / 2, t0), corner(-hl, tw / 2, t0), n);
  pushQuad(glow.pos, glow.nor, corner(-gl, -w / 2, g0), corner(gl, -w / 2, g0), corner(gl, w / 2, g0), corner(-gl, w / 2, g0), n);
  if (h > 0) {                                      // surface mount: four shallow sides
    const sideN = (v) => v.clone();
    pushQuad(trim.pos, trim.nor, corner(-hl, tw / 2, 0), corner(hl, tw / 2, 0), corner(hl, tw / 2, t0), corner(-hl, tw / 2, t0), sideN(s));
    pushQuad(trim.pos, trim.nor, corner(hl, -tw / 2, 0), corner(-hl, -tw / 2, 0), corner(-hl, -tw / 2, t0), corner(hl, -tw / 2, t0), sideN(s).negate());
    pushQuad(trim.pos, trim.nor, corner(hl, tw / 2, 0), corner(hl, -tw / 2, 0), corner(hl, -tw / 2, t0), corner(hl, tw / 2, t0), sideN(d));
    pushQuad(trim.pos, trim.nor, corner(-hl, -tw / 2, 0), corner(-hl, tw / 2, 0), corner(-hl, tw / 2, t0), corner(-hl, -tw / 2, t0), sideN(d).negate());
  }
  return { trim, glow };
}

/** Downlight: a thin round trim ring and an emissive disc facing down (or along the element normal). */
function discGeometry(el, segments = 20) {
  const c = v3(el.p0), n = v3(el.n).normalize();
  const r = el.width_m / 2, rt = r + 0.006;
  const u = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const a = new THREE.Vector3().crossVectors(n, u).normalize(), b = new THREE.Vector3().crossVectors(n, a).normalize();
  const trim = { pos: [], nor: [] }, glow = { pos: [], nor: [] };
  const eps = 0.0007;
  const pt = (rad, ang, off) => c.clone().addScaledVector(a, Math.cos(ang) * rad).addScaledVector(b, Math.sin(ang) * rad)
    .addScaledVector(n, off + el.protrusion_m);
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2, a1 = ((i + 1) / segments) * Math.PI * 2;
    pushQuad(trim.pos, trim.nor, pt(r * 0.98, a0, eps), pt(rt, a0, eps), pt(rt, a1, eps), pt(r * 0.98, a1, eps), n);
    for (const p of [c.clone().addScaledVector(n, 2 * eps + el.protrusion_m), pt(r * 0.8, a0, 2 * eps), pt(r * 0.8, a1, 2 * eps)]) {
      glow.pos.push(p.x, p.y, p.z); glow.nor.push(n.x, n.y, n.z);
    }
  }
  return { trim, glow };
}

export function toGeometry(parts) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(parts.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(parts.nor, 3));
  return g;
}

/** The light of fittings on a stair or behind a television (ADR 0102), drawn where it falls: it multiplies what is already there, so boards and slats keep
 *  their pattern. No lamp, so no cost on any other surface. One mesh per group. Corner data: metres from the middle, and half the size of the lit line or screen. */
function glowGeometry(items) {
  const pos = [], at = [], half = [], rgb = [], seen = new Set(), Y = new THREE.Vector3(0, 1, 0);
  const quad = (c, u, v, a, b, hx, hy, k, q) => { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { const p = c.clone().addScaledVector(u, x * a).addScaledVector(v, y * b); pos.push(p.x, p.y, p.z); at.push(x * a, y * b); half.push(hx, hy); rgb.push(...q.map((s) => s * k)); } };
  for (const e of items) {
    const c = v3(e.p0).add(v3(e.p1)).multiplyScalar(0.5), k = e.brightness * (e.on ? 1 : 0);
    if (e.frame) { if (seen.has(e.attached)) continue; seen.add(e.attached); quad(v3(e.frame.c), v3(e.frame.side), Y, e.frame.half[0] + 0.55, e.frame.half[1] + 0.55, ...e.frame.half, 5 * k, e.rgb); continue; }
    const n = v3(e.n), u = v3(e.p1).sub(v3(e.p0)).normalize(), w = e.length_m / 2;
    if (e.tread_y != null) quad(c.clone().setY(e.tread_y + 0.003).addScaledVector(n, 0.112), u, n, 0.36, 0.11, w, 0.0, 6 * k, e.rgb);      // on the tread in front of it
    quad(c.clone().addScaledVector(n, 0.003).setY(((e.tread_y ?? c.y - 0.12) + c.y + 0.05) / 2), u, Y, 0.36, (c.y + 0.05 - (e.tread_y ?? c.y - 0.12)) / 2, w, 0.0, 3 * k, e.rgb);       // and on its own riser
  }
  const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', pos, 3], ['aAt', at, 2], ['aHalf', half, 2], ['aRgb', rgb, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); return g;
}
const glowMaterial = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { uK: { value: 0 } },
  vertexShader: 'attribute vec2 aAt, aHalf; attribute vec3 aRgb; varying vec2 vAt, vHalf; varying vec3 vRgb; void main() { vAt = aAt; vHalf = aHalf; vRgb = aRgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform float uK; varying vec2 vAt, vHalf; varying vec3 vRgb; void main() { float d = length(max(abs(vAt) - vHalf, 0.0)); float wide = vHalf.y > 0.0 ? 0.16 : 0.10; float a = exp(-d * d / (wide * wide)) * 0.65 + exp(-d / (wide * 1.1)) * 0.35; vec2 rim = vHalf.y > 0.0 ? smoothstep(vec2(0.55), vec2(0.3), abs(vAt) - vHalf) : vec2(smoothstep(0.36, 0.2, abs(vAt.x)), 1.0); gl_FragColor = vec4(vRgb * uK * a * rim.x * rim.y, 1.0); }' });

/**
 * @param {object} lighting manifest.lighting
 * @param {THREE.Scene} scene
 * @param {object} opts { tier: 'high'|'performance', levelOf: (y) => levelId, onDaylight: (f) => void }
 */
export function buildLeds(lighting, scene, { tier = 'high', levelOf = () => null, onDaylight = () => {}, onBloom = () => {}, indoors = () => false, onNight = () => {}, steady = false } = {}) {
  const root = new THREE.Group();
  root.name = 'led-lighting';
  root.userData.noCollide = true;
  scene.add(root);

  // ---- visible surfaces: one glow mesh per (group, colour); trim merged into a single mesh
  const buckets = new Map();
  const trimParts = new Map();                      // level -> merged trim geometry
  for (const el of lighting.elements) {
    if (el.hidden) continue;                        // behind a television: only its light is seen
    const g = el.kind === 'disc' ? discGeometry(el) : stripGeometry(el), plane = el.plane === 'riser' ? 'wall' : el.plane;       // a step light is drawn with the wall strips of its group
    const tk = `${el.level}|${plane}`;
    const tp = trimParts.get(tk) ?? trimParts.set(tk, { pos: [], nor: [] }).get(tk);
    tp.pos.push(...g.trim.pos); tp.nor.push(...g.trim.nor);
    const key = `${el.level}|${plane}|${el.group}|${el.rgb.join(',')}`;
    let b = buckets.get(key);
    if (!b) { b = { level: el.level, plane, group: el.group, rgb: el.rgb, pos: [], nor: [], items: [] }; buckets.set(key, b); }
    b.pos.push(...g.glow.pos); b.nor.push(...g.glow.nor);
    b.items.push(el);
  }
  const trimMat = new THREE.MeshStandardMaterial({ color: TRIM, roughness: 0.45, metalness: 0.5 });
  const trimMeshes = [];
  for (const [tk, parts] of trimParts) {
    const [level, plane] = tk.split('|');
    const trimMesh = new THREE.Mesh(toGeometry(parts), trimMat);
    trimMesh.name = `led-trim:${tk}`;
    trimMesh.userData.plane = plane;
    trimMesh.userData.led = true;
    trimMesh.userData.level = level;
    root.add(trimMesh);
    trimMeshes.push(trimMesh);
  }
  const glowMeshes = [];
  for (const b of buckets.values()) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd9d6cf, roughness: 0.6, metalness: 0,            // the diffuser's own (off) look: opal plastic
      emissive: new THREE.Color(...b.rgb), emissiveIntensity: 0,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(toGeometry(b), mat);
    mesh.name = `led-glow:${b.group}`;
    mesh.userData.led = true;
    mesh.userData.group = b.group;
    mesh.userData.level = b.level;
    mesh.userData.plane = b.plane;
    mesh.userData.items = b.items;
    mesh.geometry.computeBoundingBox();
    mesh.userData.shown = true; mesh.userData.top = mesh.geometry.boundingBox.max.y;
    mesh.castShadow = false;
    root.add(mesh);
    glowMeshes.push(mesh);
  }

  // ---- limited realtime lights: a small pool assigned to the nearest emitters. A light costs on every surface even at
  // intensity 0, so the pool is only in the scene (visible) while the lighting scene uses LEDs (ADR 0036). steady: a house with detailed rooms keeps it always: a light
  // that leaves the scene makes every shader anew, and with those rooms the page froze for seconds when daylight was picked (ADR 0138)
  const pool = [];
  const size = POOL[tier] ?? POOL.performance;
  for (let i = 0; i < 4; i++) {          // 4 pool lights exist; how many are visible changes only with the scene or the tier
    const l = new THREE.PointLight(0xffd9a8, 0, 4, 2);
    l.castShadow = false;
    l.userData.led = true;
    root.add(l);
    pool.push(l);
  }
  const falls = new Map();                          // where the attached lights fall, by level and group
  for (const el of lighting.elements) if (el.attached) { const k = `${el.level}|${el.group}`; (falls.get(k) ?? falls.set(k, []).get(k)).push(el); }
  const fallMeshes = [...falls].map(([k, items]) => {
    const m = new THREE.Mesh(glowGeometry(items), glowMaterial()); m.name = `led-fall:${items[0].group}`; Object.assign(m.userData, { led: true, level: items[0].level, group: items[0].group, shown: true }); m.renderOrder = 2; m.raycast = () => {}; m.visible = false;
    m.onBeforeRender = (r, s, c, geometry, material) => { geometry.drawRange.count = material === m.material ? Infinity : 0; };       // light is not a surface: out of the shading of corners
    root.add(m); return m;
  });
  let active = size, soft = tier === 'high', real = false;
  const showFall = () => { for (const m of fallMeshes) { const lv = state.levels[m.userData.group] ?? 0; m.material.uniforms.uK.value = lv * (state.night ? 1.2 : 1); m.visible = m.userData.shown && soft && !real && lv > 0.001; } };
  const emitters = lighting.emitters.map((e) => ({ ...e, pos: v3(e.position), color: new THREE.Color(...e.rgb) }));

  // ---- brightness sliders (ADR 0045). Two classes of fitting: 'room' = interior downlights (ceiling lights), everything else
  // 'led' (strips, coves, washes, all exterior fittings). Per group, the lighting scene gives a level; a slider value v scales the
  // scene's levels of its class: level = min(1, scene level * v / start), where `start` is the slider value that reproduces the
  // preset (the class's brightest level, or the caller's hint). A scene with nothing lit (Off) has start 0 and uses the
  // property's brightest levels over all scenes as the shape. Only intensity numbers change while dragging.
  const groupClass = {};
  for (const el of lighting.elements) {
    const room = el.style === 'downlight' && el.plane !== 'exterior';
    groupClass[el.group] = groupClass[el.group] === 'led' ? 'led' : (room ? 'room' : 'led');
  }
  const classOf = (g) => groupClass[g] ?? 'led';
  const reference = {};                              // group -> brightest level over all scenes
  for (const sc of Object.values(lighting.scenes)) for (const [g, v] of Object.entries(sc.levels)) reference[g] = Math.max(reference[g] ?? 0, v);
  const refPeak = { led: 0, room: 0 };
  for (const [g, v] of Object.entries(reference)) refPeak[classOf(g)] = Math.max(refPeak[classOf(g)], v);
  const state = { scene: null, base: {}, master: { led: 1, room: 1 }, starts: { led: 1, room: 1 }, levels: {}, daylight: 1, night: false, dirty: true, lastAssign: '', visibleLevels: null, baked: false, poolOn: false };
  const emissiveOf = (mesh) => {                  // brightness x scene level x style emissive, averaged over the bucket
    const lvl = state.levels[mesh.userData.group] ?? 0;
    const it = mesh.userData.items;
    const k = it.reduce((a, e) => a + (e.on ? e.brightness * e.emissive : 0), 0) / it.length;
    return k * lvl * (state.night && it[0].exterior ? 0.6 : 1);   // against a night sky less keeps the warm colour
  };
  // visibility never follows the camera (that would recompile shaders while walking), only the scene and tier
  // Pool lights are in the scene while the preset uses LEDs (ADR 0036). A slider moved up in a preset with none (Off) brings them in
  // once, and they then stay until the preset changes: sliding through 0% never switches a light on or off (that recompiles shaders).
  const showPool = () => {
    const lit = steady || state.poolOn || Object.values(state.base).some((v) => v > 0.001);
    pool.forEach((l, i) => { l.visible = lit && i < active; });
    if (state.poolOff) for (const l of pool) l.visible = false;
  };
  const recompute = () => {
    const out = {};
    for (const g of new Set([...Object.keys(state.base), ...Object.keys(reference)])) {
      const c = classOf(g), v = state.master[c], v0 = state.starts[c];
      out[g] = v0 > 0.001 ? Math.min(1, (state.base[g] ?? 0) * v / v0) : (refPeak[c] > 0 ? Math.min(1, v * (reference[g] ?? 0) / refPeak[c]) : 0);
    }
    state.levels = out;
  };
  const bloomFor = () => {
    const peak = Math.max(0, ...Object.values(state.levels));
    return state.night ? 0.42 * Math.min(1, peak / 0.9) : Math.min(0.34, 0.06 * Math.min(1, peak / 0.05) + 0.3 * peak);
  };
  const apply = () => {
    showPool();
    for (const m of glowMeshes) {
      m.material.emissiveIntensity = emissiveOf(m);
      if (m.userData.plane !== 'exterior') continue;
      m.material.emissive.setRGB(...m.userData.items[0].rgb);
      if (state.night) m.material.emissive.g *= 0.74, m.material.emissive.b *= 0.36;
    }
    showFall();
    state.dirty = true;
  };

  /** Pick the nearest emitters (same level as the camera) and give them to the pool. */
  const assign = (camPos) => {
    const lvl = levelOf(camPos);
    const inside = indoors(camPos);
    const scored = [];
    for (const e of emitters) {
      // facade lights (ADR 0042) serve a viewer outside the house, whatever the camera height; never an isolated floor
      if (e.exterior) { if (inside || state.visibleLevels) continue; } else if (state.night && !inside && !state.visibleLevels) continue;   // from the garden at night the windows are the room light
      else if (e.level !== lvl || (state.visibleLevels && !state.visibleLevels.includes(e.level))) continue;
      const level = state.levels[e.group] ?? 0;
      if (level <= 0.001) continue;
      const d2 = e.pos.distanceToSquared(camPos) + 1;
      scored.push({ e, level, score: ((e.lumens * level) / d2) * (e.exterior ? 100 : 1) });
    }
    scored.sort((a, b) => b.score - a.score);
    const key = `${inside ? 'in' : 'out'}|` + scored.slice(0, active).map((s) => `${s.e.id}:${s.level}`).join('|');
    if (key === state.lastAssign && !state.dirty) return false;
    state.lastAssign = key;
    state.dirty = false;
    pool.forEach((l, i) => {
      const s = i < active ? scored[i] : null;
      if (!s) { l.intensity = 0; return; }
      l.position.copy(s.e.pos);
      l.color.copy(s.e.color);
      if (state.night && s.e.exterior) l.color.g *= 0.76, l.color.b *= 0.45;     // the amber of the reference photograph
      l.distance = s.e.radius_m;
      l.intensity = s.e.lumens * s.level * LIGHT_GAIN * 4 * (s.e.exterior ? EXTERIOR_GAIN * (state.night ? 0.55 : 1) : state.baked ? BAKED_GAIN : 1);
    });
    return true;
  };

  return {
    root, glowMeshes, trimMeshes, pool, emitters,
    get sceneName() { return state.scene; },
    // the trims share one material, so the batcher draws them all in one call (ADR 0057)
    get stats() { return { elements: lighting.elements.length, glowMeshes: glowMeshes.length, drawCalls: glowMeshes.length + (trimMeshes.length ? 1 : 0), pool: active, lights: pool.filter((l) => l.intensity > 0).length }; },
    scenes: lighting.scenes,
    /** A baked LED lightmap lights the architecture: the live pool is reduced to a gentle fill for furniture. */
    setBaked(on) { state.baked = on; state.dirty = true; },
    /** The live lamps on or off as a whole: the Realistic setting has their light worked out beforehand (ADR 0084). */
    setPool(on) { state.poolOff = !on; real = !on; showPool(); showFall(); state.dirty = true; },
    setTier(t) { active = POOL[t] ?? POOL.performance; soft = t === 'high'; showPool(); showFall(); state.dirty = true; },
    /** Slider values (0..1) of the two classes, as the viewer's sliders show them; the preset's own start values come from `starts`. */
    get master() { return { ...state.master }; },
    get starts() { return { ...state.starts }; },
    groupClass: (g) => classOf(g),
    setMaster(m) {
      for (const k of ['led', 'room']) if (m[k] != null) state.master[k] = Math.max(0, Math.min(1, m[k]));
      recompute();
      if (Object.values(state.levels).some((v) => v > 0.001)) state.poolOn = true;
      apply();
      onBloom(bloomFor());
    },
    /** Select a preset; the sliders go to the preset's starting values (`roomStart`: the caller's start for the room-light class). */
    setScene(name, { roomStart = null } = {}) {
      const sc = lighting.scenes[name];
      if (!sc) return false;
      state.scene = name;
      state.base = { ...sc.levels };
      const peak = (c) => Math.max(0, ...Object.entries(sc.levels).filter(([g]) => classOf(g) === c).map(([, v]) => v));
      state.starts = { led: peak('led'), room: Math.max(peak('room'), roomStart ?? 0) };
      state.master = { ...state.starts };
      state.poolOn = false;
      recompute();
      state.daylight = sc.daylight ?? 1;
      state.night = !!sc.night;
      apply();
      onNight(state.night);
      onDaylight(state.daylight);
      // restrained glow: scales with how much the LEDs matter in this scene (off = none)
      onBloom(bloomFor());
      return true;
    },
    /** Floor cut: show only the LEDs of these level ids (null = all), like the rest of an isolated floor. */
    showLevels(ids, cutLevel = null) {
      // the cut floor has no ceiling in the view: its ceiling LEDs would float, so they go with it
      for (const m of [...glowMeshes, ...trimMeshes]) {
        if (m.userData.plane === 'exterior') { m.visible = m.userData.shown = !ids; continue; }
        m.visible = m.userData.shown = (!ids || ids.includes(m.userData.level)) && !(m.userData.plane === 'ceiling' && m.userData.level === cutLevel);
      }
      for (const f of fallMeshes) f.userData.shown = !ids || ids.includes(f.userData.level);
      showFall();
      state.visibleLevels = ids;
      state.dirty = true;
    },
    /** Current dimmer level of a group in the active scene. */
    /** The same as the scene sets it, before the sliders. */
    sceneLevel(group) { return state.base[group] ?? 0; },
    level(group) { return state.levels[group] ?? 0; },
    update(camPos) {
      // a ceiling light faces down: from above its ceiling nothing of it can be seen, so it is not drawn (phone budget, ADR 0067)
      for (const m of glowMeshes) if (m.userData.plane === 'ceiling') m.visible = m.userData.shown && camPos.y <= m.userData.top;
      return assign(camPos);
    },
    dispose() { scene.remove(root); root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}

// Under-cabinet kitchen lights (ADR 0083): the LED strips under the wall cabinets really light the worktop, the splashback and the wall behind them. Each run of strips
// is a line of light worked out per pixel inside the kitchen's own bounds, so it costs nothing elsewhere and adds no lamp to the scene. It follows the LED slider.
import * as THREE from 'three';

const ASSET = 'kitchen_led_strip', MAX = 8;
/** Pure: join strips that continue each other into runs. items: furniture items; dims: the strip's [length, depth, top] in mm. -> [{ ids, a:[x,y,z], b:[x,y,z], out:[x,z] }] */
export function stripRuns(items, dims = [600, 620, 1450], gap = 0.06) {
  const y = (dims[2] - 10) / 1000, runs = [];
  for (const it of items) {
    const a = (it.rotation_deg ?? 0) * Math.PI / 180, dx = Math.cos(a), dz = -Math.sin(a), half = dims[0] / 2000 * (it.scale_x ?? 1), [x, y0, z] = it.position;
    const ends = [-1, 1].map((s) => [x + dx * half * s, y0 + y, z + dz * half * s]);
    if (dx + dz < 0) ends.reverse();                                  // every run points the same way along its axis, whichever way its cabinets face
    runs.push({ ids: [it.id], a: ends[0], b: ends[1], out: [Math.sin(a), Math.cos(a)] });
  }
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= gap;
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < runs.length && !again; i++) for (let j = 0; j < runs.length && !again; j++) {
      const p = runs[i], q = runs[j];
      if (i !== j && near(p.b, q.a) && p.out[0] * q.out[0] + p.out[1] * q.out[1] > 0.99) { runs[i] = { ids: [...p.ids, ...q.ids], a: p.a, b: q.b, out: p.out }; runs.splice(j, 1); again = true; }
    }
  }
  return runs;
}

export function createUnderCabinet(furniture) {
  const items = (furniture?.items ?? []).filter((i) => i.asset === ASSET);
  if (!items.length) return null;
  const runs = stripRuns(items, furniture.assets?.[ASSET]?.dims).slice(0, MAX), n = runs.length, lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = new THREE.Vector3(-1e9, -1e9, -1e9);
  for (const r of runs) for (const p of [r.a, r.b]) { const v = new THREE.Vector3(...p); lo.min(v); hi.max(v); }
  lo.add(new THREE.Vector3(-1.6, -1.7, -1.6)); hi.add(new THREE.Vector3(1.6, 0.0, 1.6));
  const u = { uUcA: { value: runs.map((r) => new THREE.Vector3(...r.a)) }, uUcB: { value: runs.map((r) => new THREE.Vector3(...r.b)) }, uUcLo: { value: lo }, uUcHi: { value: hi }, uUcOut: { value: runs.map((r) => new THREE.Vector2(...r.out)) }, uUcLight: { value: new THREE.Vector3() } };
  const colour = new THREE.Color(0xffd9a0).multiplyScalar(1 / 0.75);
  const GLSL = `
#define UC_N ${n}
varying vec3 vUc; uniform vec3 uUcA[UC_N], uUcB[UC_N], uUcLo, uUcHi, uUcLight; uniform vec2 uUcOut[UC_N];
// the light a strip throws on a point: five points of the strip nearest to it, each shining down and a little towards the wall
float underCabinet(vec3 p, vec3 nrm) {
  float sum = 0.0;
  for (int i = 0; i < UC_N; i++) {
    vec3 a = uUcA[i], ab = uUcB[i] - a; float len = length(ab); vec3 d = ab / len; float t = dot(p - a, d);
    if (p.y > a.y - 0.004 || dot(p.xz - a.xz, uUcOut[i]) < -0.36) continue;                      // above the cabinet's floor, or behind the wall
    float w0 = max(0.0, t - 0.7), w1 = min(len, t + 0.7); if (w1 <= w0) { w0 = t < 0.0 ? 0.0 : len - 0.02; w1 = w0 + 0.02; }
    float step5 = (w1 - w0) / 5.0;
    for (int k = 0; k < 5; k++) { vec3 L = a + d * (w0 + (float(k) + 0.5) * step5) - p; float d2 = dot(L, L) + 0.0012; vec3 l = L / sqrt(d2); sum += step5 * max(dot(nrm, l), 0.0) * pow(max(l.y, 0.0), 0.8) / d2; }
  }
  return sum;
}`;
  const attach = (m) => {
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
    m.onBeforeCompile = (s, r) => {
      prev?.call(m, s, r); Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vUc;').replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          q = instanceMatrix * q;
        #endif
        vUc = (modelMatrix * q).xyz; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${GLSL}`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (uUcLight.x > 0.0005 && all(greaterThan(vUc, uUcLo)) && all(lessThan(vUc, uUcHi))) {
          vec3 nUc = normalize((vec4(normal, 0.0) * viewMatrix).xyz); vec3 ucE = uUcLight * underCabinet(vUc, nUc);
          reflectedLight.directDiffuse += ucE * BRDF_Lambert(material.diffuseColor);
          reflectedLight.directSpecular += ucE * material.specularColor * (1.0 - material.roughness) * 0.35;
        }`);
    };
    m.customProgramCacheKey = () => `${key ? key() : ''}|uc${n}`;
    return m;
  };
  const state = { level: 0, shown: true, gain: 1 };
  const apply = () => { const v = state.shown ? state.level : 0; u.uUcLight.value.set(colour.r, colour.g, colour.b).multiplyScalar(v * 1.15 * state.gain); return v; };
  return {
    runs, attach, uniforms: u,
    get level() { return state.shown ? state.level : 0; },
    /** 0..1, the LED slider's own value: off with the LEDs, dimmed with them. */
    setLevel(v) { state.level = Math.max(0, Math.min(1, v)); return apply(); },
    /** How strong against the room's other light: 1, but less in the Realistic setting, where the other lamps have their true strength (ADR 0101). */
    setGain(k) { state.gain = k; return apply(); },
    /** The strips themselves are furniture: hidden furniture gives no light. */
    setShown(on) { state.shown = !!on; return apply(); },
  };
}

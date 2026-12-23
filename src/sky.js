// The sky (ADR 0082): a clear-day gradient that follows the sun's height, a sun with its glow, and drifting clouds, drawn on a dome in one small shader.
// The same sky, without the sun's disc, is what lights the house (lighting.js captures it), so the light outside always matches what is overhead.
// The Night preset has its own star map (night.js) and hides the dome.
import * as THREE from 'three';
import { noiseTexture, sway } from './noise.js';

// colours by the sun's height above the horizon (degrees): straight up, at the horizon, the haze near the sun, light and shade of the clouds
const STOPS = [
  { el: -6, up: [0.045, 0.075, 0.17], low: [0.20, 0.17, 0.24], near: [0.50, 0.24, 0.16], lit: [0.34, 0.24, 0.27], shade: [0.10, 0.11, 0.17] },
  { el: 0, up: [0.10, 0.17, 0.34], low: [0.52, 0.38, 0.36], near: [1.35, 0.62, 0.26], lit: [1.00, 0.58, 0.40], shade: [0.24, 0.23, 0.31] },
  { el: 8, up: [0.16, 0.28, 0.52], low: [0.78, 0.66, 0.54], near: [1.45, 0.90, 0.46], lit: [1.40, 1.00, 0.70], shade: [0.42, 0.40, 0.46] },
  { el: 25, up: [0.19, 0.34, 0.62], low: [0.70, 0.77, 0.84], near: [1.10, 1.00, 0.84], lit: [1.32, 1.26, 1.16], shade: [0.56, 0.61, 0.70] },
  { el: 50, up: [0.18, 0.34, 0.66], low: [0.66, 0.77, 0.88], near: [1.00, 1.00, 0.98], lit: [1.34, 1.33, 1.30], shade: [0.62, 0.68, 0.77] },
];
/** Pure: the sky's colours for a sun this many degrees up. */
export function skyColours(el) {
  const i = Math.max(1, STOPS.findIndex((s) => s.el >= el)), b = el >= STOPS.at(-1).el ? STOPS.at(-1) : STOPS[i], a = el >= STOPS.at(-1).el ? b : STOPS[i - 1];
  const k = a === b ? 0 : Math.max(0, Math.min(1, (el - a.el) / (b.el - a.el)));
  return Object.fromEntries(['up', 'low', 'near', 'lit', 'shade'].map((c) => [c, a[c].map((v, n) => v + (b[c][n] - v) * k)]));
}

const VERT = `varying vec3 vDir;
void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`;
const FRAG = `varying vec3 vDir;
uniform vec3 uUp, uLow, uNear, uLit, uShade, uSun, uGround; uniform float uTime, uCover, uDisc, uBright, uFloor; uniform sampler2D uNoise;
#include <common>
float puffs(vec2 p) { return texture2D(uNoise, p * 0.11 + vec2(uTime * 0.0011, 0.0)).r * 0.60 + texture2D(uNoise, p * 0.31 + vec2(uTime * 0.0019, 0.013)).g * 0.27 + texture2D(uNoise, p * 0.93 + vec2(uTime * 0.003, 0.0)).a * 0.13; }
void main() {
  vec3 d = normalize(vDir); float h = max(d.y, 0.0);
  float sd = max(dot(d, uSun), 0.0), flatSun = max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5)), 0.0);
  float low = exp(-h * 5.2);
  vec3 c = mix(uUp, uLow, low);
  c = mix(c, uNear, clamp(pow(sd, 6.0) * 0.30 + low * pow(flatSun, 4.0) * 0.45, 0.0, 0.85) * (0.35 + 0.65 * low));
  c += uNear * pow(sd, 220.0) * 0.55 * uDisc;
  if (d.y > 0.006 && uCover > 0.0) {
    vec2 p = d.xz / (d.y + 0.10) * 1.55;
    float n = puffs(p), edge = 1.0 - uCover;
    float a = smoothstep(edge, edge + 0.20, n);
    float toSun = puffs(p + normalize(uSun.xz + 1e-5) * 0.55 - vec2(0.0, 0.0));
    float light = clamp(0.62 + (n - toSun) * 2.6 - smoothstep(edge + 0.10, edge + 0.42, n) * 0.42, 0.0, 1.0);
    vec3 cl = mix(uShade, uLit, light) + uNear * pow(sd, 9.0) * 0.35 * (1.0 - a);
    float veil = smoothstep(0.42, 0.86, texture2D(uNoise, vec2(p.x * 0.035 + uTime * 0.0006, p.y * 0.12)).r * 0.7 + texture2D(uNoise, p * vec2(0.09, 0.31)).g * 0.3);
    c = mix(c, uLit * 0.92, veil * 0.30 * smoothstep(0.03, 0.30, d.y));
    c = mix(c, mix(cl, uLow, exp(-d.y * 9.0) * 0.75), a * smoothstep(0.012, 0.09, d.y) * 0.94);
  }
  c = mix(c, uGround, (1.0 - smoothstep(-0.05, 0.0, d.y)) * uFloor);
  c += vec3(1.0, 0.93, 0.80) * smoothstep(0.99992, 0.99997, dot(d, uSun)) * 22.0 * uDisc * step(0.0, d.y);
  gl_FragColor = vec4(c * uBright, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The dome and its controls. `set({ dir, el, bright, cover })` puts the sun and colours in place; `capture()` is the scene the environment light is made from. */
export function createSky({ ground = 0x5c6638 } = {}) {
  const v3 = () => ({ value: new THREE.Vector3() });
  const uniforms = { uUp: v3(), uLow: v3(), uNear: v3(), uLit: v3(), uShade: v3(), uSun: v3(), uGround: { value: new THREE.Color(ground) }, uTime: sway, uCover: { value: 0.46 }, uDisc: { value: 1 }, uBright: { value: 1 }, uFloor: { value: 0 }, uNoise: { value: noiseTexture() } };
  const material = (u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, fog: false });
  const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), material(uniforms));
  dome.name = 'sky'; dome.frustumCulled = false; dome.renderOrder = -1000; dome.userData.noAO = true;
  dome.raycast = () => {};
  // what the light is made from: the same colours with no disc (the sun is a real light) and the ground's own colour below
  const envUniforms = { ...uniforms, uDisc: { value: 0 }, uFloor: { value: 1 }, uBright: { value: 1.22 }, uTime: { value: 0 } };
  const envScene = new THREE.Scene(), envDome = new THREE.Mesh(dome.geometry, material(envUniforms));
  envDome.frustumCulled = false; envDome.material.depthTest = false; envDome.material.toneMapped = false; envScene.add(envDome);
  const state = { el: 46, bright: 1 };
  return {
    dome, uniforms, state,
    set({ dir, el, bright = 1, cover = 0.46 }) {
      const c = skyColours(el);
      for (const [k, u] of [['up', 'uUp'], ['low', 'uLow'], ['near', 'uNear'], ['lit', 'uLit'], ['shade', 'uShade']]) uniforms[u].value.fromArray(c[k]);
      uniforms.uSun.value.copy(dir).normalize(); uniforms.uBright.value = bright; uniforms.uCover.value = cover;
      uniforms.uDisc.value = el > -1 ? 1 : 0; envUniforms.uBright.value = 1.22 * (0.35 + 0.65 * bright);
      Object.assign(state, { el, bright, colours: c });
      return c;
    },
    capture() { return envScene; },
  };
}

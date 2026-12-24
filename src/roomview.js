// What stands across the road, seen from inside a detailed room (ADR 0110): a street that exists nowhere, drawn beforehand in Blender (street_view.py) in three parts, the
// sky's light, the sun's and the lamps', which are added up here for the hour that is shown. It stands at the far kerb of the property's own road, so it keeps its place when
// the visitor walks about in the room, and it is there only for eyes inside the house: from the garden and from the air the house stands where it always stood.
import * as THREE from 'three';
import { surfaceShape } from './frontgarden.js';
import { beyond, reach, runOn } from './roomview-math.js';

const RAD = Math.PI / 180;
const TUNE = Object.fromEntries((new URLSearchParams(location.search).get('viewtune') ?? '').split(',').filter(Boolean).map((x) => { const [k, v] = x.split(':'); return [k, +v]; }));

export async function createRoomView({ url, view: v, scene, light, site, groundY, small = false }) {
  const pics = await Promise.all(v.layers.map(async (k) => { const b = await (await fetch(new URL(`view-${k}${small ? '-s' : ''}.webp`, url))).blob(), bm = await createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new THREE.Texture(bm); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; t.userData.bytes = b.size; return t; }));
  const across = 96, up = 24, pos = [], uv = [], ix = [], right = [-v.out[1], v.out[0]], eyeY = groundY + v.eye_m;
  for (let i = 0; i <= across; i++) for (let j = 0; j <= up; j++) {
    const a = v.from_deg + (v.to_deg - v.from_deg) * i / across, e = v.low_deg + (v.high_deg - v.low_deg) * j / up, d = reach(a, v.kerb_m), s = Math.sin(a * RAD) * d, c = Math.cos(a * RAD) * d;
    pos.push(v.eye[0] + right[0] * s + v.out[0] * c, eyeY + Math.tan(e * RAD) * d, v.eye[2] + right[1] * s + v.out[1] * c); uv.push(i / across, j / up);
    if (i < across && j < up) { const n = i * (up + 1) + j; ix.push(n, n + up + 1, n + 1, n + 1, n + up + 1, n + up + 2); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(ix);
  const u = { a: { value: pics[0] }, b: { value: pics[1] }, c: { value: pics[2] }, sky: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3() }, lamps: { value: new THREE.Vector3() }, soft: { value: new THREE.Vector4() } };
  const mat = new THREE.ShaderMaterial({ name: 'room-view', uniforms: u, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D a, b, c; uniform vec3 sky, sun, lamps; uniform vec4 soft; varying vec2 q; void main() { vec4 A = texture2D(a, q); vec3 B = texture2D(b, q).rgb, C = texture2D(c, q).rgb; float side = smoothstep(0.0, 0.03, q.x) * smoothstep(0.0, 0.015, 1.0 - q.x);
      vec3 l = A.rgb * A.rgb * sky + B * B * sun + C * C * lamps; gl_FragColor = vec4(mix(l, soft.rgb, soft.a * smoothstep(0.35, 1.0, q.x)), A.a * side);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
  const group = new THREE.Group(), sheet = new THREE.Mesh(geo, mat); group.name = 'room-view'; group.visible = false; sheet.name = 'room-view'; sheet.renderOrder = -900; sheet.userData.noAO = true; sheet.raycast = () => {}; sheet.frustumCulled = false; group.add(sheet);
  const ends = runOn(site?.front_garden?.surfaces, v.out), ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, envMapIntensity: 0.7 });
  for (const s of ends) { const m = new THREE.Mesh(surfaceShape(s, groundY), ground); m.name = `room-view:${s.kind}`; m.receiveShadow = true; m.raycast = () => {}; group.add(m); }
  scene.add(group);

  // ---- woods and hedges that stand where the street is now: each planting is sorted once, what is beyond the kerb last, and then simply not drawn
  const m4 = new THREE.Matrix4(), c1 = new THREE.Color(), hidden = new Set();
  const sorted = (o) => {
    const S = o.userData.roomView; if (S && S.all === o.count + (S.cut ? S.all - S.near : 0)) return S; const n = o.count, order = []; let near = 0;
    for (let i = 0; i < n; i++) { o.getMatrixAt(i, m4); const far = beyond(v, m4.elements[12], m4.elements[14]); order.push([far ? 1 : 0, i]); if (!far) near++; }
    if (near < n) { order.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const M = o.instanceMatrix.array.slice(), C = o.instanceColor?.array.slice(); order.forEach(([, from], to) => { o.instanceMatrix.array.set(M.subarray(from * 16, from * 16 + 16), to * 16); if (C) o.instanceColor.array.set(C.subarray(from * 3, from * 3 + 3), to * 3); }); o.instanceMatrix.needsUpdate = true; if (C) o.instanceColor.needsUpdate = true; }
    return (o.userData.roomView = { all: n, near, cut: false });
  };
  const clear = (on) => {
    scene.traverse((o) => {
      if (o.isInstancedMesh && (o.userData.site === 'planting' || o.userData.site === 'backdrop')) { const S = sorted(o); if (S.cut !== on) { S.cut = on; o.count = on ? S.near : S.all; } }
      else if (o.name === 'treeline') { if (on && o.visible) { o.visible = false; hidden.add(o); } else if (!on && hidden.delete(o)) o.visible = true; }
    });
  };
  const api = {
    group, view: v, on: false, bytes: pics.reduce((a, t) => a + t.userData.bytes, 0),
    /** Before a frame: shown or not, and in the light of now. */
    update(on) {
      if (on) {
        const s = light.realisticSky(), d = light.night ? 0 : light.daylight, sun = 3.4 / Math.PI, lamps = Math.max(0, 1 - d * 1.6) * (light.night ? TUNE.night ?? 0.55 : TUNE.lamps ?? 1.5), k = v.max, dusk = TUNE.dusk ?? 0.7, by = light.real?.on ? 1 : 1.5;                 // High keeps the garden a little darker than a photograph would
        u.sky.value.fromArray(s.sky).multiplyScalar(k.sky * (TUNE.sky ?? 1) * (d < 0.5 ? dusk : by)); if (d < 0.5) { u.sky.value.x *= 0.80; u.sky.value.z *= 1.22; } u.sun.value.set(...[0, 1, 2].map((i) => s.day[i] + s.low[i] * 0.55)).multiplyScalar(k.sun * sun * (TUNE.sun ?? 1)); u.lamps.value.setScalar(k.lamps * lamps);
        u.soft.value.set(...s.sky.map((x) => x * 0.75), light.night ? 0 : 0.10);
      }
      if (on === api.on) return; api.on = on; group.visible = on; clear(on); light.requestRender(200);
    },
    /** Plants that were made after the street was shown (Realistic makes its own). */
    refresh() { if (api.on) clear(true); },
    dispose() { api.update(false); scene.remove(group); group.traverse((o) => o.geometry?.dispose()); mat.dispose(); ground.dispose(); for (const t of pics) t.dispose(); },
  };
  return api;
}

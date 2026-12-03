// Save Photo View (ADR 0025): capture the exact current viewer camera and design configuration as a property-neutral
// "dsg-photo-view/1" preset, restore it exactly, and hand it to Blender Cycles (engine/dsg/v1/photoview.py).
//
// Everything in this file is pure (no DOM, no Three.js import) so it can be unit-tested in Node. World frame: the
// property's plan frame, millimetres, X east / Y north / Z up (the same frame as plan.json and design.json cameras).
// The viewer's glTF frame is Y-up, metres, with plan y = -glTF z. Nothing here knows about any particular property.

export const FORMAT = 'dsg-photo-view/1';
const R6 = (v) => Math.round(v * 1e6) / 1e6;
const R9 = (v) => Math.round(v * 1e9) / 1e9;
const R3 = (v) => Math.round(v * 1e3) / 1e3;
const RAD = Math.PI / 180;

// ---- frames -----------------------------------------------------------------------------------------------------
export const glToPlanMm = (p) => [R3(p[0] * 1000), R3(-p[2] * 1000), R3(p[1] * 1000)];
export const planMmToGl = (p) => [R6(p[0] / 1000), R6(p[2] / 1000), R6(-p[1] / 1000)];

// ---- quaternions (x, y, z, w) -----------------------------------------------------------------------------------
export const rotate = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
/** Viewing direction (unit, glTF frame): a Three.js camera looks down its local -Z. */
export const viewDirection = (q) => rotate(q, [0, 0, -1]);
/** Camera orientation looking from `eye` at `target` with +Y up (Three.js Object3D.lookAt for cameras). */
export function lookAtQuaternion(eye, target) {
  const z = norm(sub(eye, target));                      // camera +Z points away from the target
  let x = cross([0, 1, 0], z);
  if (len(x) < 1e-9) x = [1, 0, 0];
  x = norm(x);
  const y = cross(z, x);
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];   // columns x, y, z
  const t = m[0] + m[4] + m[8];
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; }
  else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; }
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Roll of the camera about its viewing axis relative to world up (degrees; 0 for Drone and Walk cameras). */
export function rollDeg(q) {
  const right = rotate(q, [1, 0, 0]), up = rotate(q, [0, 1, 0]);
  return Math.atan2(right[1], up[1]) / RAD;
}

// ---- field of view ----------------------------------------------------------------------------------------------
export const hfovFromVfov = (vfovDeg, aspect) => 2 * Math.atan(Math.tan(vfovDeg * RAD / 2) * aspect) / RAD;
export const vfovFromHfov = (hfovDeg, aspect) => 2 * Math.atan(Math.tan(hfovDeg * RAD / 2) / aspect) / RAD;

// ---- floor / room mapping ---------------------------------------------------------------------------------------
function inPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Is the glTF point inside an outbuilding's rotated footprint and below its roof? */
export function insideOutbuilding(ob, p) {
  const [cx, , cz] = ob.centre;
  const dx = p[0] - cx, dy = -(p[2] - cz);                       // plan frame, metres from the centre
  const a = -(ob.rotation_deg ?? 0) * RAD;
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
  const z0 = ob.floor_top_m ?? 0.1;
  return Math.abs(lx) <= ob.size_mm[0] / 2000 && Math.abs(ly) <= ob.size_mm[1] / 2000 && p[1] >= z0 && p[1] <= z0 + ob.height_mm / 1000;
}
/**
 * Map an eye position (glTF metres) to { level, room, area, floor_ffl_m, base_m }.
 *   level  the storey whose floor is at most (eye_y - 0.5 m) below the eye; 'Exterior' outdoors / in an outbuilding.
 *   room   a plan room id, 'OB-<id>' inside an outbuilding, otherwise the pseudo room 'SITE'.
 * `outbuildingOn(id)` lets the viewer ignore an outbuilding that is switched off.
 */
export function locate(manifest, p, { outbuildingOn = () => true } = {}) {
  for (const ob of manifest.site?.outbuildings ?? []) {
    if (outbuildingOn(ob.id) && insideOutbuilding(ob, p)) return { level: 'Exterior', room: `OB-${ob.id}`, area: 'outbuilding', floor_ffl_m: 0, base_m: ob.floor_top_m ?? 0.1 };
  }
  const levels = [...manifest.levels].sort((a, b) => a.ffl_m - b.ffl_m);
  let lv = levels[0];
  for (const l of levels) if (l.ffl_m <= p[1] - 0.5) lv = l;
  const rooms = manifest.minimap?.levels?.[lv.id]?.rooms ?? [];
  const next = levels.find((l) => l.ffl_m > lv.ffl_m);
  const ceiling = next ? next.ffl_m - lv.ffl_m : 3.6;
  if (p[1] - lv.ffl_m <= ceiling) {
    for (const r of rooms) if (r.polys.some((poly) => inPolygon(p[0], p[2], poly))) return { level: lv.id, room: r.id, area: 'interior', floor_ffl_m: lv.ffl_m, base_m: lv.ffl_m };
  }
  return { level: 'Exterior', room: 'SITE', area: 'exterior', floor_ffl_m: 0, base_m: 0 };
}

// ---- capture / restore -------------------------------------------------------------------------------------------
/**
 * Build the preset. All inputs are plain data (the caller reads them from Three.js):
 *   position [x,y,z] glTF m, quaternion [x,y,z,w], vfov (deg), aspect (w/h), manifest (viewer.json), design { choices,
 *   lighting_scene, furniture_mode, quality, render_scale }, view { mode, cut }, screenshot { file, width, height }.
 */
export function capturePreset({ position, quaternion, vfov, aspect, manifest, design = {}, view = {}, screenshot = null, id, now,
  targetDistanceM = 2, outbuildingOn }) {
  const pos = position.map(R6);
  const q = quaternion.map(R9);
  const loc = locate(manifest, pos, { outbuildingOn });
  const dir = viewDirection(q).map(R9);
  const targetGl = pos.map((v, i) => R6(v + dir[i] * targetDistanceM));
  const hfov = hfovFromVfov(vfov, aspect);
  const rel = (gl) => { const p = glToPlanMm(gl); return [p[0], p[1], R3(p[2] - loc.base_m * 1000)]; };
  return {
    format: FORMAT,
    id,
    created_at: now,
    property: manifest.property?.id ?? manifest.property?.name ?? null,
    state: manifest.state ?? null,
    label: manifest.label ?? null,
    world: { frame: 'plan', units: 'mm', axes: 'x east, y north, z up', gltf: 'metres, y up, plan y = -z' },
    camera: {
      plan: { eye_mm: glToPlanMm(pos), target_mm: glToPlanMm(targetGl) },
      gltf: { position: pos, quaternion: q, direction: dir, target: targetGl },
      hfov_deg: R6(hfov), vfov_deg: R6(vfov), aspect: R6(aspect), roll_deg: R6(rollDeg(q)), target_distance_m: targetDistanceM,
    },
    location: {
      level: loc.level, room: loc.room, area: loc.area, floor_ffl_m: loc.floor_ffl_m,
      eye_height_mm: R3((pos[1] - loc.base_m) * 1000),
      room_name: manifest.rooms?.find((r) => r.id === loc.room)?.name ?? null,
    },
    design: {
      choices: { ...(design.choices ?? {}) }, lighting_scene: design.lighting_scene ?? null, furniture_mode: design.furniture_mode ?? null,
      quality: design.quality ?? null, render_scale: design.render_scale ?? null,
    },
    view: { mode: view.mode ?? null, floor_cut: view.cut ?? null },
    // design.json camera entry (eye / target in plan mm, z above the room's floor) for Blender Cycles and the room-photo renderer
    design_camera: { room: loc.room, eye: rel(pos), target: rel(targetGl), hfov_deg: R6(hfov), aspect: R6(aspect), note: `Saved photo view ${id}` },
    screenshot,
  };
}

/** Exact camera for a preset: same position and orientation; the vertical FOV keeps the saved horizontal FOV at `aspect`. */
export function restoreCamera(preset, aspect = preset.camera.aspect) {
  const c = preset.camera;
  return {
    position: [...c.gltf.position], quaternion: [...c.gltf.quaternion], aspect,
    vfov: Math.abs(aspect - c.aspect) < 1e-5 ? c.vfov_deg : vfovFromHfov(c.hfov_deg, aspect), hfov: c.hfov_deg,
    target: [...c.gltf.target],
  };
}

export function validatePreset(p) {
  const bad = [];
  if (!p || p.format !== FORMAT) bad.push(`format must be ${FORMAT}`);
  const c = p?.camera;
  if (!c?.gltf?.position || c.gltf.position.length !== 3) bad.push('camera.gltf.position');
  if (!c?.gltf?.quaternion || c.gltf.quaternion.length !== 4) bad.push('camera.gltf.quaternion');
  if (!(c?.hfov_deg > 1 && c.hfov_deg < 179)) bad.push('camera.hfov_deg');
  if (!(c?.aspect > 0.2 && c.aspect < 6)) bad.push('camera.aspect');
  if (!p?.location?.room || !p?.location?.level) bad.push('location');
  return bad;
}

export const presetId = (now, room) => `pv-${String(room).replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${now.replace(/[^0-9]/g, '').slice(0, 14)}`;
export const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b)))));

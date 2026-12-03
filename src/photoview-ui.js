// Save Photo View: toolbar button + result card. Pure maths lives in photoview.js; this file only reads the viewer state,
// takes the screenshot and offers Copy / Download / Restore. Nothing is uploaded: everything stays on this device.
import { FORMAT, capturePreset, restoreCamera, validatePreset, presetId } from './photoview.js';

const $ = (id) => document.getElementById(id);
const dataUrlToBlob = (u) => {
  const [head, b64] = u.split(',');
  const bin = atob(b64); const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], { type: head.match(/:(.*?);/)[1] });
};
const save = (blob, name) => {
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};

/**
 * deps: manifest, camera, orbit, canvas, light, getMode, setMode, setCut, getCut, levelOrder,
 *       getChoices, restoreChoices(choices), getLightingScene, setLightingScene(name), getFurnitureMode, getQuality, getScale,
 *       outbuildingOn(id), showOutbuilding(id), hold(id), nowIso()
 */
export function setupPhotoView(deps) {
  const { manifest, camera, orbit, canvas, light } = deps;
  const btn = $('pvw-save'), card = $('pvw-card');
  if (!btn || !card) return null;
  let last = null;           // { preset, png (data URL) }

  const snapshot = (id) => {
    const now = deps.nowIso();
    camera.updateMatrixWorld(true);
    light.render();                                         // draw now so the buffer is valid for toDataURL
    const png = canvas.toDataURL('image/png');
    const preset = capturePreset({
      position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), vfov: camera.fov, aspect: camera.aspect,
      manifest, id: id ?? 'pending', now, outbuildingOn: deps.outbuildingOn,
      design: { choices: deps.getChoices(), lighting_scene: deps.getLightingScene(), furniture_mode: deps.getFurnitureMode(),
        quality: deps.getQuality(), render_scale: deps.getScale() },
      view: { mode: deps.getMode(), cut: deps.getCut() },
    });
    preset.id = presetId(now, preset.location.room);
    preset.design_camera.note = `Saved photo view ${preset.id}`;
    preset.screenshot = { file: `${preset.id}.png`, width: canvas.width, height: canvas.height, css_width: canvas.clientWidth,
      css_height: canvas.clientHeight, render_scale: deps.getScale() };
    return { preset, png };
  };

  const show = () => {
    const p = last.preset;
    card.hidden = false;
    $('pvw-thumb').src = last.png;
    $('pvw-info').textContent = `${p.location.room_name ?? p.location.room} (${p.location.room}) · ${p.location.level} · `
      + `eye ${Math.round(p.location.eye_height_mm)} mm · FOV ${p.camera.hfov_deg.toFixed(1)}° horizontal · `
      + `${p.camera.aspect.toFixed(2)}:1 · light ${p.design.lighting_scene ?? 'n/a'} · furniture ${p.design.furniture_mode ?? 'n/a'}`;
    $('pvw-status').textContent = '';
  };

  const copyJson = async () => {
    if (!last) return false;
    const text = JSON.stringify(last.preset, null, 2);
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } finally { ta.remove(); }
    }
    $('pvw-status').textContent = 'Camera JSON copied.';
    return true;
  };
  const download = () => {
    if (!last) return false;
    const { preset, png } = last;
    save(new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' }), `${preset.id}.json`);
    save(dataUrlToBlob(png), preset.screenshot.file);
    $('pvw-status').textContent = `Downloaded ${preset.id}.json and ${preset.screenshot.file}.`;
    return true;
  };

  const restore = async (preset = last?.preset) => {
    const bad = preset ? validatePreset(preset) : ['no photo view'];
    if (bad.length) { $('pvw-status').textContent = `Cannot restore: ${bad.join(', ')}`; return { ok: false, bad }; }
    const d = preset.design ?? {};
    if (String(preset.location.room).startsWith('OB-')) deps.showOutbuilding(preset.location.room.slice(3));
    await deps.restoreChoices(d.choices ?? {});
    if (d.lighting_scene) deps.setLightingScene(d.lighting_scene);
    if (deps.getMode() !== 'orbit') deps.setMode('orbit');
    deps.setCut(preset.view?.floor_cut ?? null);
    deps.hold('photoview');
    const rc = restoreCamera(preset, camera.aspect);
    camera.position.set(...rc.position);
    camera.quaternion.set(...rc.quaternion);
    camera.fov = rc.vfov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    orbit.target.set(...rc.target);
    light.invalidate?.();
    $('pvw-status').textContent = 'Photo view restored. Any Drone or Walk input releases it.';
    return { ok: true, camera: rc };
  };

  btn.onclick = () => { last = snapshot(); show(); };
  $('pvw-copy').onclick = copyJson;
  $('pvw-download').onclick = download;
  $('pvw-restore').onclick = () => restore();
  $('pvw-close').onclick = () => { card.hidden = true; };
  $('pvw-load').onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { const preset = JSON.parse(await f.text()); last = { preset, png: last?.png ?? '' }; await restore(preset); }
    catch (err) { $('pvw-status').textContent = `Could not read that file: ${err.message}`; }
    e.target.value = '';
  };
  return { snapshot, show, copyJson, download, restore, FORMAT, get last() { return last; },
    capture: () => { last = snapshot(); show(); return last; } };
}

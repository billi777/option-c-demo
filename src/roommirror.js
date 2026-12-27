// The polished floors of the detailed rooms (ADR 0117, 0121): the rooms of one floor lie in one plane, so one mirror picture does for all of them, however many are in view.
import * as THREE from 'three';

export const LAYER = 7;                            // what a polished floor mirrors
/** o: { renderer, scene, light, leds, quiet, empty }. */
export function createFloorMirror({ renderer, scene, light, leds, quiet, empty }) {
  const mir = { rt: null, cam: new THREE.PerspectiveCamera(), size: new THREE.Vector2() }, bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), dir = new THREE.Vector3(), up = new THREE.Vector3(), rq = new THREE.Quaternion(), view = new THREE.Frustum(), m4 = new THREE.Matrix4(), full = new THREE.Matrix4();
  mir.cam.layers.set(LAYER);
  const api = {
    frames: 0,
    release() { mir.rt?.depthTexture.dispose(); mir.rt?.dispose(); mir.rt = null; },
    /** Before a frame is drawn: the rooms once more, seen from under their floor, at half size. rooms: the detailed rooms shown now. */
    draw(camera, rooms) {
      for (const r of rooms) r.uniforms.uRsMirOn.value = 0; const all = rooms.filter((r) => r.floor?.visible && r.state.reflect === 'full'), on = all.filter((r) => r.near(camera.position)); if (!on.length) return;
      camera.updateMatrixWorld(); view.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); const seen = on.filter((r) => view.intersectsBox(r.slab)); if (!seen.length) return;
      const y = seen.reduce((a, r) => (Math.abs(camera.position.y - r.slab.min.y) < Math.abs(camera.position.y - a) && camera.position.y > r.slab.min.y ? r.slab.min.y : a), seen[0].slab.min.y), floors = seen.filter((r) => Math.abs(r.slab.min.y - y) < 0.01), c = mir.cam;
      renderer.getDrawingBufferSize(mir.size); const w = Math.max(2, mir.size.x >> 1), h = Math.max(2, mir.size.y >> 1); if (!mir.rt) mir.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); else if (mir.rt.width !== w || mir.rt.height !== h) mir.rt.setSize(w, h);
      for (const l of [light.sun, light.hemi, ...leds.pool]) l.layers.enable(LAYER); for (const g of leds.glowMeshes) g.layers.enable(LAYER);
      camera.getWorldDirection(dir); camera.getWorldQuaternion(rq); up.set(0, 1, 0).applyQuaternion(rq); c.position.copy(camera.position); c.position.y = 2 * y - c.position.y; c.up.set(up.x, -up.y, up.z); dir.y = -dir.y; c.lookAt(dir.add(c.position)); c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrixInverse.copy(camera.projectionMatrixInverse); c.near = camera.near; c.far = camera.far; c.updateMatrixWorld();
      full.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).premultiply(bias); const under = rooms.filter((r) => r.floor?.visible && Math.abs(r.slab.min.y - y) < 0.01); for (const r of rooms) { r.uniforms.uRsMir.value = r.uniforms.uRsMirD.value = null; } const lower = rooms.filter((r) => r.group.visible && r.slab.min.y < y - 0.5); for (const r of [...under.map((r) => r.floor), ...lower.map((r) => r.group)]) r.visible = false; const bg = scene.background; scene.background = null; const film = light.film.value, curve = light.curve.value; light.film.value = 1; light.curve.value = 0;      // the floor that shows this picture is exposed already
      quiet(() => { empty(mir.rt); renderer.autoClear = false; renderer.render(scene, c); }); light.film.value = film; light.curve.value = curve; scene.background = bg; for (const r of [...under.map((r) => r.floor), ...lower.map((r) => r.group)]) r.visible = true;      // under an upper floor lies the ceiling of the room below: this eye would see it first
      for (const r of floors) { const u = r.uniforms; u.uRsMirM.value.copy(full); u.uRsMirS.value.set(w, h, camera.near, camera.far); u.uRsMir.value = mir.rt.texture; u.uRsMirD.value = mir.rt.depthTexture; u.uRsMirOn.value = 1; } api.frames++;
    },
  };
  return api;
}

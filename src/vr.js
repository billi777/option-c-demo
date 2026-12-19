// VR headset mode (ADR 0055): WebXR "Enter VR", shown only when a headset (or the WebXR emulator) is available. The visitor walks the same model with the same
// lighting presets by teleporting: point a controller at the floor and press the trigger; the grip button switches to the next lighting preset; the thumbstick snap-turns.
// Nothing here runs, and nothing is added to the frame cost, unless a VR session is open. The Performance tier is used inside VR (no post-processing).
import { offsetTransform, validTeleport, snapYaw, vrAvailable, SNAP_DEG } from './vr-math.js';

const $ = (id) => document.getElementById(id);

/**
 * deps: THREE, renderer, scene, camera, walk, meshes (pickable model meshes), eyeHeight, setMode, getMode, setCut, light, nextPreset(), onState(active)
 */
export function setupVR(deps) {
  const { THREE, renderer, scene, camera, walk, light } = deps;
  const btn = $('vr-btn');
  if (!btn) return null;
  let session = null, baseSpace = null, feet = new THREE.Vector3(), yaw = 0, savedQuality = null, snapLock = false, squeezeLock = false;
  const state = { available: false, active: false, lastTeleport: null, lastError: null, lastAim: null };

  const detect = async () => {
    state.available = await vrAvailable(navigator.xr);
    btn.hidden = !state.available;
    return state.available;
  };
  detect();
  navigator.xr?.addEventListener?.('devicechange', detect);

  // ---- controllers: a pointing ray and a landing marker
  const rayMat = new THREE.LineBasicMaterial({ color: 0xf0a63a, toneMapped: false });
  const badMat = new THREE.LineBasicMaterial({ color: 0xe5484d, toneMapped: false });
  const ringGeo = new THREE.RingGeometry(0.18, 0.24, 32).rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf0a63a, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false, fog: false }));
  ring.visible = false; ring.raycast = () => {}; ring.renderOrder = 10; scene.add(ring);
  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), rayMat);
    line.scale.z = 4; line.raycast = () => {}; c.add(line); c.userData.line = line; c.visible = false;
    c.addEventListener('selectend', () => teleportFrom(c));
    c.addEventListener('squeezestart', () => { if (!squeezeLock) { squeezeLock = true; deps.nextPreset?.(); setTimeout(() => { squeezeLock = false; }, 400); } });
    scene.add(c);
    return c;
  });

  const ray = new THREE.Raycaster(); ray.layers.enableAll();
  const o = new THREE.Vector3(), d = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const aim = (c) => {
    m4.identity().extractRotation(c.matrixWorld);
    c.getWorldPosition(o); d.set(0, 0, -1).applyMatrix4(m4).normalize();
    ray.set(o, d); ray.far = 40;
    const hit = ray.intersectObjects(deps.meshes().filter((x) => x.visible), false)[0];
    if (!hit) return (state.lastAim = { hit: null, origin: o.toArray(), dir: d.toArray(), res: { ok: false, reason: 'nothing there' } });
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).toArray() : [0, 1, 0];
    const h = { point: hit.point.toArray(), normal: n, distance: hit.distance };
    return (state.lastAim = { hit: h, origin: o.toArray(), dir: d.toArray(), obj: hit.object.userData.dsg?.id ?? hit.object.name, res: validTeleport(h, o.toArray()) });
  };

  const applyOffset = async () => {
    if (!session || !baseSpace) return;
    const lift = renderer.xr.getReferenceSpaceType?.() === 'local' ? deps.eyeHeight : 0;     // a seated-only device: raise the origin to standing eye height
    const t = offsetTransform(feet.toArray(), yaw, lift);
    const XRT = globalThis.XRRigidTransform;
    renderer.xr.setReferenceSpace(baseSpace.getOffsetReferenceSpace(new XRT({ x: t.position[0], y: t.position[1], z: t.position[2] }, { x: t.orientation[0], y: t.orientation[1], z: t.orientation[2], w: t.orientation[3] })));
    walk.setPose(feet.clone(), yaw);
    light.requestRender(300);
  };
  function teleportFrom(c) {
    const a = aim(c);
    if (!a.res.ok) { state.lastTeleport = { ok: false, reason: a.res.reason }; return; }
    feet.set(...a.hit.point);
    state.lastTeleport = { ok: true, to: a.hit.point.map((v) => +v.toFixed(2)) };
    applyOffset();
  }

  const onEnd = () => {
    session = null; baseSpace = null; state.active = false;
    controllers.forEach((c) => { c.visible = false; }); ring.visible = false;
    renderer.xr.enabled = false;
    btn.textContent = 'Enter VR'; btn.classList.remove('active');
    document.body.classList.remove('in-vr');
    const back = savedQuality; savedQuality = null;
    if (back && back !== light.quality) setTimeout(() => deps.setQuality(back), 100);       // after the headset has let go of the canvas size
    deps.onState?.(false);
    light.requestRender(500);
  };
  const enter = async () => {
    if (session) { await session.end(); return; }
    try {
      state.lastError = null;
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
      session = s;
      savedQuality = light.quality;
      if (light.tier !== 'performance') await deps.setQuality('mobile');                  // no post-processing in a headset (the same Performance tier as the Design panel)
      if (deps.getMode() !== 'walk') deps.setMode('walk');                                 // start where the walker is: the same floor, the same presets
      deps.setCut(null);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local-floor');
      renderer.xr.setFramebufferScaleFactor(0.9);
      await renderer.xr.setSession(s);
      baseSpace = renderer.xr.getReferenceSpace();
      feet.copy(walk.feet); yaw = walk.yaw ?? 0;
      state.active = true;
      controllers.forEach((c) => { c.visible = true; });
      btn.textContent = 'Exit VR'; btn.classList.add('active');
      document.body.classList.add('in-vr');
      s.addEventListener('end', onEnd, { once: true });
      await applyOffset();
      deps.onState?.(true);
    } catch (e) {
      state.lastError = String(e?.message ?? e);
      btn.title = `VR could not start: ${state.lastError}`;
      session = null; renderer.xr.enabled = false;
    }
  };
  btn.onclick = enter;

  return {
    get state() { return state; }, get active() { return state.active; }, detect,
    /** Per frame while a session is open: aim rays, the landing marker, snap turn. Returns true when VR owns the frame. */
    update() {
      if (!state.active) return false;
      let shown = false;
      for (const c of controllers) {
        if (!c.visible) continue;
        const a = aim(c);
        c.userData.line.material = a.res.ok ? rayMat : badMat;
        c.userData.line.scale.z = a.hit ? Math.min(a.hit.distance, 12) : 4;
        if (a.res.ok && !shown) { ring.position.set(...a.hit.point).y += 0.02; shown = true; }
      }
      ring.visible = shown;
      let push = 0;                                                  // snap turn on the thumbstick: the strongest push of either hand, one step per push
      for (const src of session?.inputSources ?? []) { const x = src.gamepad?.axes?.[2] ?? 0; if (Math.abs(x) > Math.abs(push)) push = x; }
      if (Math.abs(push) > 0.7 && !snapLock) { snapLock = true; yaw = snapYaw(yaw, push); applyOffset(); }
      else if (Math.abs(push) < 0.3) snapLock = false;
      return true;
    },
    api: { enter, teleportTo: (p) => { feet.set(...p); state.lastTeleport = { ok: true, to: p }; return applyOffset(); }, end: () => session?.end(), feet: () => feet.toArray(), yaw: () => yaw, SNAP_DEG },
  };
}

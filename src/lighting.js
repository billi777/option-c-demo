// Architectural daylight for the viewer (generic). Two quality tiers (ADR 0017); the manifest's option ids stay
// `mobile` / `desktop`, shown to people as Performance / High Quality:
//   performance - the viewer's previous look: soft studio environment, one shadow-casting sun (1024 px), ACES, no
//                 post-processing. Only the backdrop (physical sky, haze) and the exterior are new.
//   high        - physically based sky environment, 4096 px sun shadows, multisampled ambient occlusion (GTAO),
//                 warm sun, ACES at a higher exposure (AgX was tried: it greyed the interiors against the Cycles
//                 references) and a live ROOM PROBE: while the camera is inside, the room is
//                 captured to a cube map (sky through the windows, sunlit floor, wall colours) and used as the
//                 environment light, twice (a second bounce). That gives interiors their own colour-bled ambient
//                 light and real reflections instead of a generic studio environment.
// Nothing here knows about a property: the sun direction, ground colour and building box are inputs.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { nightSkyTexture, NIGHT_HORIZON } from './night.js';
import { meanLuminance, roomLightLimit } from './roomlight.js';

export const TIER_OF = { mobile: 'performance', performance: 'performance', desktop: 'high', high: 'high' };
export const LEGACY_ID = { performance: 'mobile', high: 'desktop' };
export const tierOf = (q) => TIER_OF[q] ?? 'performance';

// Sun as the Cycles references use it (towards-the-sun vector, glTF axes): elevation 46.5 deg, from the front-right.
export const SUN_DIR = new THREE.Vector3(0.532, 0.726, 0.4355).normalize();
const HAZE = new THREE.Color(0xc9d8e6);        // distance haze = horizon colour (fog and the sky's lower edge)

// review-only overrides: ?tune=exposure:1.4,leak:0.3,probe:1.5,sun:3,hemi:0.3,ao:0.9,aoscale:0.5,aosamples:8,msaa:4,pr:1.5
const TUNE = Object.fromEntries((new URLSearchParams(globalThis.location?.search).get('tune') || '').split(',')
  .filter(Boolean).map((kv) => kv.split(':')).map(([k, v]) => [k, Number(v)]));
// ADR 0036: ambient occlusion is a soft, low-frequency effect, so it is computed below the render resolution and upsampled
const AO_SCALE = TUNE.aoscale ?? 0.5, AO_SAMPLES = TUNE.aosamples ?? 8, MSAA = TUNE.msaa ?? 4;
const AO_WHILE_MOVING = TUNE.aomove ?? 0;   // 0: while the camera moves High draws without AO (full frame rate), AO at rest
const REST_MS = 120;          // the camera has to be still this long before the full-quality frame is drawn
const SETTLE_MS = 400;        // after a content change keep drawing (and refreshing shadows) this long: swaps and loads are async
let LOOK = {};   // the property's owner-preferred look (viewer-config defaults.look, ADR 0038): exposure, sun, hemi, probe, colours
const SETTINGS = {
  performance: { shadow: 1024, pixelRatio: 1.5, exposure: 0.95, tone: THREE.ACESFilmicToneMapping, sky: 0.8,
    hemi: 0.65, sun: 2.4, probe: false },
  high: { shadow: 4096, pixelRatio: TUNE.pr ?? 1.5, exposure: TUNE.exposure ?? 1.25, tone: THREE.ACESFilmicToneMapping, sky: 1.0, hemi: TUNE.hemi ?? 0.3, sun: TUNE.sun ?? 3.4,
    probe: true },
};

function skyScene(groundColour) {
  const s = new THREE.Scene();
  const sky = new Sky();
  sky.scale.setScalar(450000);
  const u = sky.material.uniforms;
  u.turbidity.value = 2.2;
  u.rayleigh.value = 1.3;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(SUN_DIR);
  // the sun is a real light in the scene: keep it out of the environment so it is not counted twice
  sky.material.fragmentShader = sky.material.fragmentShader.replace('L0 += ( vSunE * 19000.0 * Fex ) * sundisk;', '');
  s.add(sky);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(20000, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: groundColour }));
  disc.position.y = -1;
  s.add(disc);
  return s;
}

export function setupLighting(renderer, scene, camera, box, { shadows = true, ground = 0x7d8a52, look = null } = {}) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (look) {                                  // ADR 0038: per-property look; ?tune= still wins for experiments
    LOOK = look;
    if (look.exposure != null) { SETTINGS.high.exposure = TUNE.exposure ?? look.exposure; SETTINGS.performance.exposure = look.exposure * 0.9; }
    if (look.sun != null) { SETTINGS.high.sun = TUNE.sun ?? look.sun; SETTINGS.performance.sun = look.sun * 0.72; }
    if (look.sky != null) { SETTINGS.high.sky = look.sky; SETTINGS.performance.sky = look.sky * 0.8; }
    if (look.hemi != null) { SETTINGS.high.hemi = TUNE.hemi ?? look.hemi; SETTINGS.performance.hemi = look.hemi * 2; }
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  // environment light (sky above, grass bounce below) and a separate backdrop whose lower half is the haze colour
  const envTex = pmrem.fromScene(skyScene(new THREE.Color(ground).multiplyScalar(0.34)), 0.0).texture;
  // interior-friendly variant: a neutral warm lower half, so down-facing surfaces (ceilings) never pick up grass green
  // Performance keeps the viewer's previous soft studio environment: unchanged look, no sky-lit interior
  const envNeutral = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const bgTex = pmrem.fromScene(skyScene(HAZE.clone().multiplyScalar(1 / 0.85)), 0.0).texture;
  scene.environment = envTex;
  scene.background = bgTex;
  scene.backgroundIntensity = 0.85;
  const fog = new THREE.Fog(HAZE.clone(), 120, 360);   // kept here: the dollhouse takes scene.fog away for a while
  scene.fog = fog;

  const hemi = new THREE.HemisphereLight(LOOK.hemi_sky ?? 0xeef4fb, LOOK.hemi_ground ?? 0x8a8370, 0.65);
  scene.add(hemi);

  const centre = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const sun = new THREE.DirectionalLight(LOOK.sun_color ?? 0xffe8cc, 2.4);
  sun.position.copy(centre).add(SUN_DIR.clone().multiplyScalar(r * 3));
  sun.target.position.copy(centre);
  scene.add(sun, sun.target);
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;        // the sun and the house stand still: redrawn only when content changes
    sun.castShadow = true;
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -r * 1.2;
    cam.right = cam.top = r * 1.2;
    cam.near = r * 0.5;
    cam.far = r * 6;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
  }

  // ---- post-processing (high tier only): multisampled scene -> GTAO -> output (tone mapping)
  let composer = null, aoPass = null, bloomPass = null, bloomStrength = 0, quality = null, tier = null;
  let renderScale = 1;        // render-resolution scale (1 / 0.75 / 0.5): only the 3D canvas pixel ratio, never layout or FOV
  let daylight = 1;           // 1 = the scene's normal daylight; lower = dusk (set by the LED lighting scenes)
  // Sun path override (ADR 0050): a date and time give the sun's direction, strength and warmth; null = the preset's own sun. Ignored at Night (the moon).
  let sunOv = null, sunDirty = false, sunShadowAt = 0;
  const SUN_LOW = new THREE.Color(0xff9a50);
  const sunActive = () => !!sunOv && !night;
  const dl = () => (sunActive() ? sunOv.ambient : 0.1 + 0.9 * daylight);      // the sun path replaces the preset's daylight level      // sky / ambient keep a little light at night
  // ---- render on demand (ADR 0036): a frame is drawn only when the camera moved (the caller's check) or something asked for it
  let dirtyUntil = performance.now() + 3000, frames = 3, movedAt = 0, atRest = false;
  const redraw = (n = 2) => { frames = Math.max(frames, n); };
  const changed = (ms = SETTLE_MS) => { dirtyUntil = Math.max(dirtyUntil, performance.now() + ms); redraw(); };
  const ensureComposer = async () => {
    if (composer) return composer;
    try {
      const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { OutputPass }, { UnrealBloomPass }] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'), import('three/addons/postprocessing/OutputPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js')]);
      const size = renderer.getSize(new THREE.Vector2());
      const pr = renderer.getPixelRatio();
      // the default framebuffer is antialiased, a composer's target is not unless asked for
      const target = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples: MSAA });
      composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, camera));
      aoPass = new GTAOPass(scene, camera, size.x, size.y);
      aoPass.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, samples: AO_SAMPLES });
      aoPass.blendIntensity = TUNE.ao ?? LOOK.ao ?? 0.9;
      const aoSize = aoPass.setSize.bind(aoPass);
      aoPass.setSize = (w, h) => aoSize(Math.max(1, Math.round(w * AO_SCALE)), Math.max(1, Math.round(h * AO_SCALE)));
      composer.addPass(aoPass);
      // restrained bloom for emissive LEDs only: a high luminance threshold keeps sunlit walls and sky out of it
      bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), bloomStrength, 0.35, TUNE.bloomT ?? 1.7);
      bloomPass.enabled = bloomStrength > 0.001;
      if (night) bloomPass.threshold = TUNE.bloomT ?? 0.75;
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      composer.setPixelRatio(pr);
      composer.setSize(size.x, size.y);
    } catch (err) {
      console.warn('ambient occlusion unavailable; continuing without it', err);
      composer = null;
    }
    return composer;
  };

  // ---- room probe (high tier): interior environment light captured from where the camera is
  const probe = { rt: null, cam: null, env: null, at: null, dirty: true, since: 0, inside: false, captures: 0, lastMs: 0, job: null, lum: 0 };
  // One capture is 2 bounces x (6 cube faces + 1 prefilter) = 14 steps. All at once on entering (there is no probe yet);
  // afterwards one step per frame, so walking never stalls. The scene keeps the previous probe until the new one is whole.
  function* captureSteps(pos) {
    const t0 = performance.now();
    probe.rt ??= new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    probe.cam ??= new THREE.CubeCamera(0.05, 400, probe.rt);
    probe.cam.position.copy(pos);
    probe.cam.coordinateSystem = renderer.coordinateSystem;
    probe.cam.updateCoordinateSystem();
    probe.cam.updateMatrixWorld(true);
    const at = pos.clone();
    probe.dirty = false;                          // a change during the capture sets it again and a new capture follows
    const face = (i, env, intensity) => {
      const keep = [scene.environment, scene.environmentIntensity, hemi.intensity];
      scene.environment = env;
      scene.environmentIntensity = intensity;
      hemi.intensity = 0;
      renderer.setRenderTarget(probe.rt, i);
      renderer.render(scene, probe.cam.children[i]);
      renderer.setRenderTarget(null);
      [scene.environment, scene.environmentIntensity, hemi.intensity] = keep;
    };
    // bounce 1: the interior only receives a little sky leakage; the sun and the windows do the work
    for (let i = 0; i < 6; i++) { face(i, envNeutral, (TUNE.leak ?? 0.35) * dl()); yield; }
    const e1 = pmrem.fromCubemap(probe.rt.texture);
    renderer.setRenderTarget(null);
    yield;
    // bounce 2: relight with bounce 1
    for (let i = 0; i < 6; i++) { face(i, e1.texture, 1.0); yield; }
    const e2 = pmrem.fromCubemap(probe.rt.texture);
    renderer.setRenderTarget(null);
    e1.dispose();
    // how bright the room itself is: a small room full of strong lights must not be lit by its own glare until it is white
    const N = probe.rt.width, bufs = Array.from({ length: 6 }, () => new Uint16Array(N * N * 4));
    if (probe.sync) bufs.forEach((b, i) => renderer.readRenderTargetPixels(probe.rt, 0, 0, N, N, b, i));
    else {
      let left = 6;                                  // read back without stalling the frame
      bufs.forEach((b, i) => renderer.readRenderTargetPixelsAsync(probe.rt, 0, 0, N, N, b, i).then(() => { left--; }, () => { left--; }));
      for (let k = 0; left > 0 && k < 240; k++) yield;
    }
    probe.lum = meanLuminance(bufs);
    probe.env?.dispose();
    probe.env = e2;
    probe.at = at;
    probe.captures++;
    probe.lastMs = performance.now() - t0;
    applyProbe();
  }
  const applyProbe = () => {
    if (!probe.inside || night) return;
    scene.environment = probe.env.texture;
    const want = TUNE.probe ?? LOOK.probe ?? 1.5;
    scene.environmentIntensity = want * roomLightLimit(probe.lum, want, SETTINGS[tier].exposure * (1 + 0.2 * (1 - daylight)), TUNE.roommax);
    hemi.intensity = (LOOK.hemi_inside ?? 0) * dl();   // the probe already carries the sky and the room's own colour; a property look may add a warm fill
    redraw();
  };
  const captureNow = (pos) => { probe.job = null; probe.sync = true; for (const _ of captureSteps(pos)); probe.sync = false; };
  const stepProbe = () => { if (probe.job?.next().done) probe.job = null; };
  // ---- Night preset (ADR 0043): night sky, one dim cool moon, a soft cool fill outdoors and a warm one indoors
  let night = false, nightInside = false, skyNight = null;
  const DAY = { sun: sun.color.clone(), sunPos: sun.position.clone(), sky: hemi.color.clone(), ground: hemi.groundColor.clone() };
  const applyNight = () => {
    if (!scene.background?.isColor) scene.background = skyNight;   // the dollhouse keeps its own plain backdrop
    scene.backgroundIntensity = 1;
    fog.color.set(NIGHT_HORIZON);
    renderer.toneMappingExposure = 1.0;
    sun.color.set(0x9db4ff);
    sun.intensity = 0.32;
    sun.castShadow = shadows;
    sun.position.copy(centre).addScaledVector(new THREE.Vector3(0.45, 0.7, -0.55).normalize(), r * 3);
    scene.environment = envNeutral;
    scene.environmentIntensity = nightInside ? 0.22 : 0.015;
    hemi.color.set(nightInside ? 0xffe0b5 : 0x4a5c94);
    hemi.groundColor.set(nightInside ? 0x8a6c4c : 0x1c2418);
    hemi.intensity = nightInside ? 0.4 : 0.32;
    // lit rooms are bright all over: only the fittings themselves may bloom there
    if (bloomPass) bloomPass.threshold = TUNE.bloomT ?? (nightInside ? 1.6 : 0.75);
    redraw();
  };
  const applySun = () => {
    if (night) return;
    if (sunOv) {
      sun.position.copy(centre).addScaledVector(sunOv.dir, r * 3);
      sun.color.copy(DAY.sun).lerp(SUN_LOW, sunOv.warm * 0.75);
    } else { sun.position.copy(DAY.sunPos); sun.color.copy(DAY.sun); }
    sun.intensity = (sunOv ? SETTINGS[tier].sun * sunOv.strength : SETTINGS[tier].sun * daylight);
    sun.castShadow = shadows && (sunOv ? sunOv.strength > 0 : daylight > 0.02);
    scene.backgroundIntensity = 0.85 * dl();
    fog.color.copy(HAZE).multiplyScalar(dl());
    if (!(tier === 'high' && probe.inside && probe.env)) useSky(); else hemi.intensity = 0;
  };
  const useSky = () => {
    if (night) { applyNight(); return; }
    scene.environment = tier === 'performance' ? envNeutral : envTex;
    scene.environmentIntensity = SETTINGS[tier].sky * dl();
    hemi.intensity = SETTINGS[tier].hemi * dl();
    redraw();
  };

  const ctl = {
    sun, hemi, probe,
    get quality() { return quality; },          // legacy id: 'mobile' | 'desktop'
    get tier() { return tier; },                // 'performance' | 'high'
    get aoActive() { return tier === 'high' && !!composer; },
    get probeActive() { return tier === 'high' && probe.inside && !!probe.env; },
    /** true while a probe capture is wanted but has not happened yet (captures wait for the camera to settle) */
    get probeBusy() { return tier === 'high' && probe.inside && (probe.dirty || probe.since > 0 || !!probe.job); },
    async setQuality(q) {
      tier = tierOf(q);
      quality = LEGACY_ID[tier];
      const S = SETTINGS[tier];
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, S.pixelRatio) * renderScale);
      renderer.toneMapping = S.tone;
      renderer.toneMappingExposure = S.exposure * (1 + 0.2 * (1 - daylight));
      sun.intensity = sunActive() ? S.sun * sunOv.strength : S.sun * daylight;
      if (shadows) {
        if (sun.shadow.mapSize.x !== S.shadow) {
          sun.shadow.mapSize.set(S.shadow, S.shadow);
          sun.shadow.map?.dispose();
          sun.shadow.map = null;
        }
      }
      if (S.probe) await ensureComposer();
      if (tier === 'performance') {
        probe.job = null;
        probe.env?.dispose();
        probe.env = null;
        probe.dirty = true;
      }
      if (night || tier === 'performance' || !probe.env || !probe.inside) useSky(); else applyProbe();
      ctl.resize();
      changed();
    },
    /** Daylight factor 1 (normal) .. 0 (dusk): sun, sky, background, fog and exposure follow; the room probe is recaptured. */
    setDaylight(f) {
      daylight = Math.max(0, Math.min(1, f));
      sun.intensity = sunActive() ? SETTINGS[tier].sun * sunOv.strength : SETTINGS[tier].sun * daylight;
      sun.castShadow = shadows && (sunActive() ? sunOv.strength > 0 : daylight > 0.02);
      renderer.toneMappingExposure = SETTINGS[tier].exposure * (1 + 0.2 * (1 - daylight));
      scene.backgroundIntensity = 0.85 * dl();
      fog.color.copy(HAZE).multiplyScalar(dl());
      if (night || !(tier === 'high' && probe.inside && probe.env)) useSky();
      else { hemi.intensity = 0; }
      probe.dirty = true;
      changed();
    },
    get daylight() { return daylight; },
    get night() { return night; },
    /** The sky backdrop of the current preset (the dollhouse restores it when it closes). */
    get skyTexture() { return night ? skyNight : bgTex; },
    /** Switch the sky and lights to the Night preset or back (the caller follows with setDaylight, which applies it). */
    setNight(on) {
      if (on === night) return;
      night = on;
      if (on) { skyNight ??= nightSkyTexture(tier === 'high' ? 4096 : 2048); }
      else {
        scene.background = bgTex;
        sun.color.copy(DAY.sun);
        sun.position.copy(DAY.sunPos);
        if (sunOv) applySun();
        hemi.color.copy(DAY.sky);
        hemi.groundColor.copy(DAY.ground);
        probe.inside = false;            // re-enter the room: a fresh probe by day
        probe.since = 0;
        probe.job = null;
      }
      changed();
    },
    /** Sun path (ADR 0050): { dir: [x,y,z] towards the sun (glTF), elDeg, strength 0..1, warm 0..1, ambient 0.3..1 } or null for the preset's own sun.
     *  Cheap to call while dragging: it moves the light and sets intensities; shadows are refreshed at a limited rate (see wantsFrame). */
    setSun(ov) {
      sunOv = ov ? { dir: new THREE.Vector3(...ov.dir).normalize(), el: ov.elDeg, strength: ov.strength, warm: ov.warm, ambient: ov.ambient } : null;
      applySun();
      sunDirty = true;
      redraw(2);
    },
    /** The sun stopped moving: one full refresh (shadows and the High room probe). */
    sunSettled() { probe.dirty = true; changed(300); },
    get sunActive() { return sunActive(); },
    get sunState() { return sunOv ? { elDeg: sunOv.el, strength: sunOv.strength } : null; },
    /** Bloom strength for emissive LEDs (High Quality only; 0 switches the pass off). */
    setBloom(v) { bloomStrength = v; if (bloomPass) { bloomPass.strength = v; bloomPass.enabled = v > 0.001; bloomPass.threshold = TUNE.bloomT ?? (night ? 0.75 : 1.7); } redraw(); },
    get bloomActive() { return !!bloomPass?.enabled && tier === 'high'; },
    /** The scene's lit content changed (finish, furniture, floor cut): the room probe must be recaptured. */
    invalidate() { probe.dirty = true; changed(); },
    /** Something visible changed without changing the lit content (UI, a highlight): draw again; shadows are refreshed too. */
    requestRender(ms = 0) { changed(ms); },
    /** Draw again without refreshing shadows or the room probe: for intensity-only changes such as the brightness sliders (ADR 0045). */
    redrawOnly() { redraw(2); },
    /** Called once per display frame. True when a frame has to be drawn; `moved` = the camera changed since the last one. */
    wantsFrame(moved) {
      const now = performance.now(), settling = now < dirtyUntil;
      if (moved) { movedAt = now; atRest = false; }
      if (sunDirty && now - sunShadowAt >= 66) {        // a moving sun refreshes the shadows at most ~15 times a second, the picture draws every frame
        renderer.shadowMap.needsUpdate = true; sunShadowAt = now; sunDirty = false; frames = Math.max(frames, 1);
      }
      const rested = now - movedAt >= REST_MS;
      const owed = rested && !atRest;               // one full-quality frame after the camera stops
      if (settling) renderer.shadowMap.needsUpdate = true;
      if (!(moved || settling || frames > 0 || owed)) return null;
      if (frames > 0) frames--;
      if (rested) atRest = true;
      return { moving: !rested };
    },
    /** Tell the lighting whether the camera is inside the building (walk / held room view) and where it is. */
    setInside(inside, pos) {
      if (night) {
        if (inside !== nightInside) { nightInside = inside; applyNight(); changed(); }
        return;
      }
      if (tier !== 'high') return;
      if (inside !== probe.inside) {
        probe.inside = inside;
        probe.since = 0;
        probe.job = null;
        if (!inside) { useSky(); return; }
        probe.dirty = true;
      }
      if (!inside) return;
      if (probe.job) { stepProbe(); return; }
      const movedFar = probe.at && probe.at.distanceTo(pos) > 2.5;
      if (probe.dirty || movedFar) {
        const now = performance.now();
        // first capture on entering is immediate; later ones wait until the camera has stopped, then run a step per frame
        if (!probe.env) { captureNow(pos); probe.since = 0; return; }
        if (!probe.since) probe.since = now;
        if (now - probe.since > 350) { probe.job = captureSteps(pos.clone()); probe.since = 0; stepProbe(); }
      } else probe.since = 0;
    },
    get renderScale() { return renderScale; },
    /** Render-resolution scale (ADR 0024): the canvas keeps its CSS size; only the pixel ratio of the 3D render changes. */
    setRenderScale(s) {
      renderScale = s;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, SETTINGS[tier].pixelRatio) * renderScale);
      ctl.resize();
      const size = renderer.getSize(new THREE.Vector2());
      renderer.setSize(size.x, size.y, false);
      if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(size.x, size.y); }
      changed();
    },
    resize() {
      const size = renderer.getSize(new THREE.Vector2());
      if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(size.x, size.y); }
      redraw(3);
    },
    /** Compile the shaders of everything in the scene (or of some new materials) in the background, for both ways a frame is drawn: through the composer at rest and
     *  straight to the canvas while moving. Resolves when the graphics driver has finished, so the next frame does not freeze the page (ADR 0062). */
    async prepare(what = null) {
      const before = renderer.getRenderTarget();
      for (const target of tier === 'high' && composer ? [composer.renderTarget1, null] : [null]) {
        renderer.setRenderTarget(target);
        renderer.compile(what ?? scene, camera, what ? scene : null);
      }
      renderer.setRenderTarget(before);
      if (!renderer.extensions.has('KHR_parallel_shader_compile')) return;
      while (renderer.info.programs.some((p) => !p.isReady())) await new Promise((r) => setTimeout(r, 15));
    },
    render(moving = false) {
      const ao = !!aoPass && (TUNE.ao ?? LOOK.ao ?? 0.9) > 0 && (!moving || !!AO_WHILE_MOVING);
      if (aoPass) aoPass.enabled = ao;
      // the composer is needed for AO or bloom; otherwise the antialiased canvas is drawn directly (about half the cost)
      if (tier === 'high' && composer && (ao || bloomPass.enabled)) composer.render();
      else renderer.render(scene, camera);
    },
  };
  return ctl;
}

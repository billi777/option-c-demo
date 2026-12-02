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

export const TIER_OF = { mobile: 'performance', performance: 'performance', desktop: 'high', high: 'high' };
export const LEGACY_ID = { performance: 'mobile', high: 'desktop' };
export const tierOf = (q) => TIER_OF[q] ?? 'performance';

// Sun as the Cycles references use it (towards-the-sun vector, glTF axes): elevation 46.5 deg, from the front-right.
export const SUN_DIR = new THREE.Vector3(0.532, 0.726, 0.4355).normalize();
const HAZE = new THREE.Color(0xc9d8e6);        // distance haze = horizon colour (fog and the sky's lower edge)

// review-only overrides: ?tune=exposure:1.4,leak:0.3,probe:1.5,sun:3,hemi:0.3,ao:0.9
const TUNE = Object.fromEntries((new URLSearchParams(globalThis.location?.search).get('tune') || '').split(',')
  .filter(Boolean).map((kv) => kv.split(':')).map(([k, v]) => [k, Number(v)]));
const SETTINGS = {
  performance: { shadow: 1024, pixelRatio: 1.5, exposure: 0.95, tone: THREE.ACESFilmicToneMapping, sky: 0.8,
    hemi: 0.65, sun: 2.4, probe: false },
  high: { shadow: 4096, pixelRatio: 2, exposure: TUNE.exposure ?? 1.25, tone: THREE.ACESFilmicToneMapping, sky: 1.0, hemi: TUNE.hemi ?? 0.3, sun: TUNE.sun ?? 3.4,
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

export function setupLighting(renderer, scene, camera, box, { shadows = true, ground = 0x7d8a52 } = {}) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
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
  scene.fog = new THREE.Fog(HAZE, 120, 360);

  const hemi = new THREE.HemisphereLight(0xeef4fb, 0x8a8370, 0.65);
  scene.add(hemi);

  const centre = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const sun = new THREE.DirectionalLight(0xffe8cc, 2.4);
  sun.position.copy(centre).add(SUN_DIR.clone().multiplyScalar(r * 3));
  sun.target.position.copy(centre);
  scene.add(sun, sun.target);
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  let composer = null, aoPass = null, quality = null, tier = null;
  const ensureComposer = async () => {
    if (composer) return composer;
    try {
      const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { OutputPass }] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'), import('three/addons/postprocessing/OutputPass.js')]);
      const size = renderer.getSize(new THREE.Vector2());
      const pr = renderer.getPixelRatio();
      // the default framebuffer is antialiased, a composer's target is not unless asked for
      const target = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples: 4 });
      composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, camera));
      aoPass = new GTAOPass(scene, camera, size.x, size.y);
      aoPass.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, samples: 16 });
      aoPass.blendIntensity = TUNE.ao ?? 0.9;
      composer.addPass(aoPass);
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
  const probe = { rt: null, cam: null, env: null, at: null, dirty: true, since: 0, inside: false, captures: 0, lastMs: 0 };
  const captureProbe = (pos) => {
    const t0 = performance.now();
    probe.rt ??= new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    probe.cam ??= new THREE.CubeCamera(0.05, 400, probe.rt);
    probe.cam.position.copy(pos);
    const keepHemi = hemi.intensity;
    // bounce 1: the interior only receives a little sky leakage; the sun and the windows do the work
    scene.environment = envNeutral;
    scene.environmentIntensity = TUNE.leak ?? 0.35;
    hemi.intensity = 0;
    probe.cam.update(renderer, scene);
    let e1 = pmrem.fromCubemap(probe.rt.texture);
    // bounce 2: relight with bounce 1
    scene.environment = e1.texture;
    scene.environmentIntensity = 1.0;
    probe.cam.update(renderer, scene);
    const e2 = pmrem.fromCubemap(probe.rt.texture);
    e1.dispose();
    probe.env?.dispose();
    probe.env = e2;
    scene.environment = e2.texture;
    scene.environmentIntensity = TUNE.probe ?? 1.5;
    hemi.intensity = keepHemi;
    renderer.setRenderTarget(null);
    probe.at = pos.clone();
    probe.dirty = false;
    probe.captures++;
    probe.lastMs = performance.now() - t0;
  };
  const useSky = () => {
    scene.environment = tier === 'performance' ? envNeutral : envTex;
    scene.environmentIntensity = SETTINGS[tier].sky;
    hemi.intensity = SETTINGS[tier].hemi;
  };
  const useProbeLight = () => {
    hemi.intensity = 0;           // the probe already carries the sky and the room's own colour
  };

  const ctl = {
    sun, hemi, probe,
    get quality() { return quality; },          // legacy id: 'mobile' | 'desktop'
    get tier() { return tier; },                // 'performance' | 'high'
    get aoActive() { return tier === 'high' && !!composer; },
    get probeActive() { return tier === 'high' && probe.inside && !!probe.env; },
    /** true while a probe capture is wanted but has not happened yet (captures wait for the camera to settle) */
    get probeBusy() { return tier === 'high' && probe.inside && (probe.dirty || probe.since > 0); },
    async setQuality(q) {
      tier = tierOf(q);
      quality = LEGACY_ID[tier];
      const S = SETTINGS[tier];
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, S.pixelRatio));
      renderer.toneMapping = S.tone;
      renderer.toneMappingExposure = S.exposure;
      sun.intensity = S.sun;
      if (shadows) {
        if (sun.shadow.mapSize.x !== S.shadow) {
          sun.shadow.mapSize.set(S.shadow, S.shadow);
          sun.shadow.map?.dispose();
          sun.shadow.map = null;
        }
      }
      if (S.probe) await ensureComposer();
      if (tier === 'performance') {
        probe.env?.dispose();
        probe.env = null;
        probe.dirty = true;
      }
      if (tier === 'performance' || !probe.env) useSky(); else useProbeLight();
      ctl.resize();
    },
    /** The scene's lit content changed (finish, furniture, floor cut): the room probe must be recaptured. */
    invalidate() { probe.dirty = true; },
    /** Tell the lighting whether the camera is inside the building (walk / held room view) and where it is. */
    setInside(inside, pos) {
      if (tier !== 'high') return;
      if (inside !== probe.inside) {
        probe.inside = inside;
        if (!inside) { useSky(); probe.since = 0; return; }
        probe.dirty = true;
        probe.since = 0;
      }
      if (!inside) return;
      const moved = probe.at && probe.at.distanceTo(pos) > 2.5;
      if (probe.dirty || moved) {
        const now = performance.now();
        // first capture on entering is immediate; later ones wait until the camera has stopped
        if (!probe.env) { captureProbe(pos); useProbeLight(); probe.since = 0; return; }
        if (!probe.since) probe.since = now;
        if (now - probe.since > 350) { captureProbe(pos); useProbeLight(); probe.since = 0; }
      } else probe.since = 0;
    },
    resize() {
      const size = renderer.getSize(new THREE.Vector2());
      if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(size.x, size.y); }
    },
    render() {
      if (tier === 'high' && composer) composer.render();
      else renderer.render(scene, camera);
    },
  };
  return ctl;
}

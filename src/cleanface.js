// A picture taken all round a room for its reflections must hold only real numbers (ADR 0132). One dot that is not a number (a graphics chip may make one where another does not) spreads over the whole
// picture when it is softened, so every surface that reflects turns black; and as the next picture shows those surfaces, it stays black whatever is changed. So each side is drawn on a sheet of its own first and
// copied from there: what is not a number, or below nothing, becomes 0, what is endless becomes the largest number the picture can hold. Every other dot is copied as it is.
import * as THREE from 'three';

export const MOST = 65504;      // the largest number of a half float
/** The same rule for a shader's own colour. A comparison, not isnan(): shaders may be compiled as if there were no such numbers, and then isnan() is always false. */
export const real = (v) => `(${v} >= 0.0 ? min(${v}, ${MOST.toFixed(1)}) : 0.0)`;
export const realColour = (c) => `${c} = vec3(${['r', 'g', 'b'].map((k) => real(`${c}.${k}`)).join(', ')});`;

export function createCleanFace(renderer) {
  let sheet = null; const mat = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D t; varying vec2 v; void main() { vec4 c = texture2D(t, v); vec3 k = c.rgb; ${realColour('k')} gl_FragColor = vec4(k, ${real('c.a')}); }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), cam = new THREE.Camera(); quad.frustumCulled = false;
  return {
    /** One side of the picture: draw() renders into the target that is set. The target set before is not put back. */
    take(cube, face, draw) {
      if (!sheet || sheet.width !== cube.width) { sheet?.dispose(); sheet = new THREE.WebGLRenderTarget(cube.width, cube.width, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); mat.uniforms.t.value = sheet.texture; }
      renderer.setRenderTarget(sheet); draw(); renderer.setRenderTarget(cube, face); const auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate; renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false; renderer.render(quad, cam); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need;
    },
    dispose() { sheet?.dispose(); sheet = null; mat.dispose(); quad.geometry.dispose(); },
  };
}

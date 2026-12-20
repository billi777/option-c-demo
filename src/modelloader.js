// One GLTFLoader for every model the viewer loads (ADR 0062). A package made for the web may carry compressed meshes (EXT_meshopt_compression) and
// compressed textures (KHR_texture_basisu); a plain build has neither, and then no decoder is downloaded: the manifest says what is needed.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let needs = { meshopt: false, ktx2: false }, made = null;
/** Called once with the manifest's ``load`` block (written by the web packager; absent = nothing is compressed). */
export function setCompression(load) { needs = { meshopt: !!load?.meshopt, ktx2: !!load?.ktx2 }; made = null; }

export function modelLoader(renderer) {
  made ??= (async () => {
    const loader = new GLTFLoader();
    if (needs.meshopt) loader.setMeshoptDecoder((await import('three/addons/libs/meshopt_decoder.module.js')).MeshoptDecoder);
    if (needs.ktx2) loader.setKTX2Loader(await (await import('./materials.js')).compressedLoader(renderer));
    return loader;
  })();
  return made;
}

// Render batching (generic, ADR 0012). The building GLB has one mesh per element (and per material slot), which
// is what collision, picking, finishes and the level cutaway work with: hundreds of draw calls. The batcher
// leaves those meshes exactly as they are (same objects, materials, visibility, raycasting) but moves them to a
// non-rendered layer, and draws merged copies instead: one mesh per (material instance, shadow flags, attribute
// layout). Whenever a source's effective visibility or material changes (finish switch, cutaway, highlight), the
// batches are rebuilt from the sources on the next frame. Geometry is never altered, only copied for drawing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clipBelow, capGeometry } from './dollhouse.js';
import { sheetShadow } from './lighting.js';

export const SOURCE_LAYER = 1;   // raycasters must enable this layer (they do: layers.enableAll())

/** What the drawn copies keep of a shape. A model's own texture coordinates are not among them: it shows the one colour its photograph has at the corner. */
export const DRAWN = ['position', 'normal', 'uv1', 'aLm', 'aRl', 'aGr'];
/** The same shape as the batcher draws it, sharing its data: what is lifted out of a batch (a piece being moved) keeps the look it had there. */
export function asDrawn(geometry) {
  const g = new THREE.BufferGeometry(); g.setIndex(geometry.index); for (const n of DRAWN) if (geometry.attributes[n]) g.setAttribute(n, geometry.attributes[n]); g.boundingBox = geometry.boundingBox; g.boundingSphere = geometry.boundingSphere; return g;
}

function shown(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

export class RenderBatcher {
  constructor(scene, sources) {
    this.sources = sources;
    this.group = new THREE.Group();
    this.group.name = 'render-batches';
    scene.add(this.group);
    for (const s of sources) s.layers.set(SOURCE_LAYER);
    this.signature = null;
    this.clip = null;           // dollhouse cutaway: { y, kinds, capKinds, capMaterial } (ADR 0037); null = whole building
    this.rebuilds = 0;
    this.stats = { sources: sources.length, batches: 0 };
  }

  setClip(clip) { this.clip = clip; }

  /** Replace the source list (furniture meshes are rebuilt when a layout changes, a model arrives or the tier changes). */
  setSources(sources) {
    const keep = new Set(sources);
    for (const s of this.sources) if (!keep.has(s)) s.layers.set(0);
    for (const s of sources) s.layers.set(SOURCE_LAYER);
    this.sources = sources;
    this.stats.sources = sources.length;
    this.signature = null;
  }

  currentSignature() {
    let h = this.clip ? Math.round(this.clip.y * 1000) + 1 : 0;
    for (const s of this.sources) {
      const v = shown(s) ? s.material.id + 1 : 0;
      h = (Math.imul(h, 31) + v) | 0;
    }
    return h;
  }

  update() {
    const sig = this.currentSignature();
    if (sig !== this.signature) {
      this.rebuild();
      this.signature = sig;
      return true;
    }
    return false;
  }

  rebuild() {
    for (const b of this.group.children) b.geometry.dispose();
    this.group.clear();
    const buckets = new Map();
    const segs = [];
    const clip = this.clip;
    for (const s of this.sources) {
      if (!shown(s)) continue;
      s.updateWorldMatrix(true, false);
      let g = s.geometry.clone();                          // indices kept: cheaper to merge and draw
      // position + normal, and lightmap UVs where a room is baked (ADR 0013)
      for (const name of Object.keys(g.attributes)) if (!DRAWN.includes(name)) g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(s.matrixWorld);
      if (clip && clip.kinds.has(s.userData.dsg?.kind)) {   // dollhouse: draw copy cut at the plane; the source stays whole
        const r = clipBelow(g, clip.y);
        g.dispose();
        if (clip.capKinds.has(s.userData.dsg.kind)) for (const sg of r.segs) segs.push(sg);
        if (!r.geometry) continue;
        g = r.geometry;
      }
      const extra = !s.userData.dsg || s.userData.dsg.kind === 'outbuilding';                    // furniture, LED trim, outbuilding parts: drawn whole, never part of the building cut (ADR 0057)
      const key = `${extra ? 'x' : 'b'}|${s.material.id}|${s.castShadow ? 1 : 0}${s.receiveShadow ? 1 : 0}|${g.index ? 'i' : 'n'}${g.attributes.uv1 ? 'l' : ''}${g.attributes.aLm ? 's' : ''}${g.attributes.aRl ? 'r' : ''}${g.attributes.aGr ? 'g' : ''}`;
      if (!buckets.has(key)) buckets.set(key, { extra, material: s.material, cast: s.castShadow, receive: s.receiveShadow, geoms: [] });
      buckets.get(key).geoms.push(g);
    }
    for (const b of buckets.values()) {
      const merged = b.geoms.length === 1 ? b.geoms[0] : mergeGeometries(b.geoms, false);
      if (b.geoms.length > 1) b.geoms.forEach((g) => g.dispose());
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, b.material);
      mesh.castShadow = b.cast;
      if (b.material.userData.sheet) mesh.customDepthMaterial = sheetShadow();      // ADR 0135
      mesh.receiveShadow = b.receive;
      mesh.matrixAutoUpdate = false;
      mesh.userData.batch = true;
      if (b.extra) mesh.userData.extra = true;
      this.group.add(mesh);
    }
    if (clip && segs.length) {
      const cg = capGeometry(segs, clip.y);
      if (cg) {
        const cap = new THREE.Mesh(cg, clip.capMaterial);
        cap.matrixAutoUpdate = false;
        cap.userData.batch = true;
        cap.userData.cap = true;
        this.group.add(cap);
      }
    }
    this.rebuilds++;
    this.stats.batches = this.group.children.length;
  }
}

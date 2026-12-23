// Visual layer v2: turns the manifest's finish scheme (viewer.json "visual") into PBR materials.
// Generic: finishes, surface categories, zones, floors and options all come from the manifest; nothing here
// knows a property. Patterns are generated in code at runtime (albedo + height -> normal map). A finish may
// also name an external CC0 material role (ADR 0011): its processed maps are loaded from the build and replace
// the procedural pattern once loaded; if they are missing or fail, the procedural pattern simply stays.
// Textures are mapped by world position (the GLB carries no UVs), so one GLB serves every finish scheme;
// tiled floors are offset per room so each layout is centred in its room (origins come from the engine).
import * as THREE from 'three';
import { bakeMaterial } from './bake.js';
import { PAVING, drawPaving } from './paving.js';

const FALLBACK = { label: 'Unassigned (fallback)', family: 'fallback', color: '#c8c8c8', roughness: 0.9 };

function rng(seed) {   // mulberry32: deterministic textures
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; };
const srgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const css = (c) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')})`;
const vary = (c, r, amt) => { const k = 1 + (r() - 0.5) * 2 * amt; return [c[0] * k, c[1] * k * (1 + (r() - 0.5) * amt * 0.3), c[2] * k]; };

/** Seamless value noise on an n x n lattice (wraps at the texture edge), fractal sum of octaves. */
function periodicNoise(r, n) {
  const g = Float32Array.from({ length: n * n }, () => r());
  const sm = (t) => t * t * (3 - 2 * t);
  return (u, v) => {   // u, v in lattice units
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = sm(u - x0), fy = sm(v - y0);
    const at = (x, y) => g[((y % n + n) % n) * n + ((x % n + n) % n)];
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
}
function fbm(r, base, octaves) {
  const layers = Array.from({ length: octaves }, (_, i) => ({ n: periodicNoise(r, base << i), f: base << i, a: 0.5 ** i }));
  const norm = layers.reduce((s, l) => s + l.a, 0);
  return (x, y) => layers.reduce((s, l) => s + l.n(x * l.f, y * l.f) * l.a, 0) / norm;   // x, y in 0..1
}

/** Two canvases (albedo, height) for a pattern. mm -> px uses the finish's real-world tile size.
 *  detail (0..1) thins out procedural detail for the mobile mode (epoxy flakes, chips, noise octaves). */
function drawPattern(f, S, detail = 1, fill = null) {
  const p = f.pattern;
  const [Wm, Hm] = p.scale_m;
  const sx = S / (Wm * 1000), sy = S / (Hm * 1000);            // px per mm
  const al = document.createElement('canvas'), ht = document.createElement('canvas');
  al.width = al.height = ht.width = ht.height = S;
  const A = al.getContext('2d'), Hc = ht.getContext('2d');
  const r = rng(hash(p.type + f.color));
  const paint = p.true_colour ? srgb : rgb;                    // rgb() draws older finishes darker than their colour value; they were chosen by eye that way, so it stays
  const base = paint(f.color), joint = paint(p.joint || f.color);
  const v = p.variation ?? 0.06;
  const rect = (ctx, x, y, w, h) => {   // wrapped rectangle: the texture tiles seamlessly
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) ctx.fillRect(x + dx, y + dy, w, h);
  };
  A.fillStyle = css(base); A.fillRect(0, 0, S, S);
  Hc.fillStyle = '#ffffff'; Hc.fillRect(0, 0, S, S);
  let noiseAmt = 0.04, heightNoise = 0.04, blur = 0;
  if (p.type === 'brick') {
    const [bw, bh] = p.brick_mm, j = p.joint_mm;
    const cols = Math.round(Wm * 1000 / (bw + j)), rows = Math.round(Hm * 1000 / (bh + j));
    const cw = S / cols, rh = S / rows, jx = j * sx, jy = j * sy;
    A.fillStyle = css(joint); A.fillRect(0, 0, S, S);
    Hc.fillStyle = 'rgb(70,70,70)'; Hc.fillRect(0, 0, S, S);   // mortar recessed
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const x0 = x * cw + (y % 2 ? cw / 2 : 0);
        const c = vary(base, r, v);
        if (r() < 0.08) { c[0] *= 0.82; c[1] *= 0.8; c[2] *= 0.8; }   // occasional darker (overfired) brick
        A.fillStyle = css(c); rect(A, x0 + jx / 2, y * rh + jy / 2, cw - jx, rh - jy);
        Hc.fillStyle = 'rgb(235,235,235)';
        rect(Hc, x0 + jx / 2, y * rh + jy / 2, cw - jx, rh - jy);
      }
    }
    noiseAmt = 0.09; heightNoise = 0.12;
  } else if (p.type === 'slate') {
    const [w, h] = p.slate_mm;
    const cols = Math.round(Wm * 1000 / w), rows = Math.round(Hm * 1000 / h);
    const cw = S / cols, rh = S / rows, gap = Math.max(1.5, S / 340), tail = Math.max(1.5, S / 260);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const x0 = x * cw + (y % 2 ? cw / 2 : 0), c = vary(base, r, v), k = 0.86 + r() * 0.26, drop = (r() - 0.5) * tail * 0.7;      // each slate its own shade, hung very slightly unevenly
        const shade = (m) => css([c[0] * k * m, c[1] * k * m, c[2] * k * m * (1 + (r() - 0.5) * 0.03)]);
        for (const dx of [0, -S]) {
          const X = x0 + dx, Y = y * rh, a = A.createLinearGradient(0, Y, 0, Y + rh);
          a.addColorStop(0, shade(0.62)); a.addColorStop(0.16, shade(0.94)); a.addColorStop(1, shade(1.08));      // in the shade of the course above at its head
          A.fillStyle = a; A.fillRect(X, Y, cw, rh);
          const g = Hc.createLinearGradient(0, Y, 0, Y + rh);          // thicker at the tail (lower edge)
          g.addColorStop(0, 'rgb(120,120,120)'); g.addColorStop(1, 'rgb(250,250,250)');
          Hc.fillStyle = g; Hc.fillRect(X, Y, cw, rh);
          A.strokeStyle = shade(1.16); A.globalAlpha = 0.25; A.lineWidth = 1;                                       // cleft lines
          for (let q = 0; q < 4; q++) { const u = X + r() * cw; A.beginPath(); A.moveTo(u, Y + r() * rh * 0.5); A.lineTo(u + (r() - 0.5) * cw * 0.2, Y + rh * (0.5 + r() * 0.5)); A.stroke(); }
          A.globalAlpha = 1;
          A.fillStyle = css(joint.map((q) => q * 0.34)); A.fillRect(X, Y, gap, rh); A.fillRect(X, Y + rh - tail + drop, cw, tail);
          Hc.fillStyle = 'rgb(40,40,40)'; Hc.fillRect(X, Y, gap, rh); Hc.fillRect(X, Y + rh - tail + drop, cw, tail);
        }
      }
    }
    noiseAmt = 0.05; heightNoise = 0.06;
  } else if (p.type === 'planks') {
    const [bw, blen] = p.plank_mm;
    const cols = Math.round(Wm * 1000 / bw), cw = S / cols;
    for (let x = 0; x < cols; x++) {
      let y = -r() * blen * sy;
      while (y < S) {
        const len = blen * (0.55 + r() * 0.5) * sy;
        const c = vary(base, r, v);
        A.fillStyle = css(c); rect(A, x * cw, y, cw, len);
        A.globalAlpha = 0.22;                       // grain: long thin streaks along the board
        for (let k = 0; k < 14; k++) {
          A.fillStyle = css(c.map((q) => q * (0.8 + r() * 0.35)));
          rect(A, x * cw + r() * cw, y, Math.max(1, cw * 0.02 + r() * cw * 0.05), len);
        }
        A.globalAlpha = 1;
        Hc.fillStyle = 'rgb(90,90,90)'; rect(Hc, x * cw, y, cw, Math.max(1, S / 700));   // end joint
        y += len;
      }
      Hc.fillStyle = 'rgb(90,90,90)'; rect(Hc, x * cw, 0, Math.max(1, S / 700), S);       // long joint
      A.fillStyle = css(base.map((q) => q * 0.8)); rect(A, x * cw, 0, Math.max(1, S / 900), S);
    }
    noiseAmt = 0.03; heightNoise = 0.02;
  } else if (p.type === 'herringbone') {
    // True herringbone: the L-shaped pair (one horizontal, one vertical block) translated along
    // t1 = (W, W) and t2 = (L, -L); rotated -45 deg the lattice is axis-aligned with periods W*sqrt2 and
    // L*sqrt2, so a tile spanning a multiple of both repeats seamlessly.
    const [W, L] = p.block_mm;
    const k = S / (Wm * 1000);
    const draw = (ctx, paint, stroke) => {
      ctx.save();
      ctx.scale(k, k);
      ctx.rotate(-Math.PI / 4);
      const span = Wm * 1000 * 1.5;
      for (let m = -Math.ceil(span / W) - 8; m <= Math.ceil(span / W) + 8; m++) {
        for (let n = -Math.ceil(span / L) - 4; n <= Math.ceil(span / L) + 4; n++) {
          const ox = m * W + n * L, oy = m * W - n * L;
          for (const [x, y, w, h] of [[ox, oy, L, W], [ox, oy + W, W, L]]) {
            ctx.fillStyle = paint(x, y, w, h);
            ctx.fillRect(x, y, w, h);
            if (fill && ctx === A) {   // per-block tone variation over the photographic fill
              ctx.fillStyle = css(vary(base, r, v));
              ctx.globalAlpha = 0.18;
              ctx.fillRect(x, y, w, h);
              ctx.globalAlpha = 1;
            }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = p.joint_mm ?? 2.2; ctx.strokeRect(x, y, w, h); }
          }
        }
      }
      ctx.restore();
    };
    let paintA = () => css(vary(base, r, v));
    if (fill) {   // fill = { image, size_mm }: grain runs along the image x axis; vertical blocks turn it 90 deg
      const pat = A.createPattern(fill.image, 'repeat');
      const s = fill.size_mm / fill.image.width;
      paintA = (x, y, w, h) => {
        const ox = r() * fill.size_mm, oy = r() * fill.size_mm;
        const m = new DOMMatrix().translate(x, y);
        pat.setTransform((w >= h ? m : m.translate(w, 0).rotate(90)).translate(-ox, -oy).scale(s));
        return pat;
      };
    }
    draw(A, paintA, css(p.joint ? joint : base.map((q) => q * 0.78)));
    draw(Hc, () => 'rgb(240,240,240)', 'rgb(80,80,80)');
    if (fill) noiseAmt = 0.01;
    noiseAmt = 0.03; heightNoise = 0.02;
  } else if (PAVING.has(p.type)) {
    drawPaving(p, S, { A, Hc, r, fbm, base, joint, tones: (p.tones ?? [f.color]).map(paint), vary });
    noiseAmt = 0.03; heightNoise = 0.02;
  } else if (p.type === 'tiles') {
    // exact module: pitch = tile + grout; joint lines sit on the texture edges (the room origin is a joint line)
    const j = p.joint_mm;
    const [tw, th] = p.rotation_deg === 90 ? [p.tile_mm[1], p.tile_mm[0]] : p.tile_mm;
    const cols = Math.round(Wm * 1000 / (tw + j)), rows = Math.round(Hm * 1000 / (th + j));
    const cw = S / cols, rh = S / rows, jx = Math.max(1, j * sx), jy = Math.max(1, j * sy);
    A.fillStyle = css(joint); A.fillRect(0, 0, S, S);
    Hc.fillStyle = 'rgb(110,110,110)'; Hc.fillRect(0, 0, S, S);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      A.fillStyle = css(vary(base, r, p.variation ?? 0.025));
      rect(A, x * cw + jx / 2, y * rh + jy / 2, cw - jx, rh - jy);
      Hc.fillStyle = 'rgb(240,240,240)';
      rect(Hc, x * cw + jx / 2, y * rh + jy / 2, cw - jx, rh - jy);
    }
    noiseAmt = 0.015; heightNoise = 0.0;
  } else if (p.type === 'epoxy_solid' || p.type === 'epoxy_metallic') {
    // seamless poured resin: soft cloudy variation; metallic adds domain-warped swirls and veins
    const metallic = p.type === 'epoxy_metallic';
    const oct = Math.max(2, Math.round((metallic ? 5 : 3) * detail));
    const cloud = fbm(r, 3, oct), warpX = fbm(r, 2, oct), warpY = fbm(r, 2, oct);
    const veins = (p.vein_colours || []).map(rgb);
    const k = p.vein_contrast ?? 0.5;
    const img = A.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, w = y / S;
      let c = base;
      const cl = cloud(u, w) - 0.5;
      if (metallic && veins.length) {
        const q = cloud(u + 0.35 * warpX(u, w), w + 0.35 * warpY(u, w));
        const band = Math.abs(Math.sin(q * 18.0));                 // thin bright/dark veins along the swirl
        const t = Math.pow(1 - band, 10) * k * 0.6, s = (q - 0.5) * 2 * k * 0.8;   // soft veins, never cracks
        const v1 = veins[Math.floor(q * veins.length * 0.999) % veins.length];
        c = [0, 1, 2].map((i) => base[i] + (v1[i] - base[i]) * Math.max(0, Math.min(1, Math.abs(s) * 0.8 + t)));
      }
      const o = (y * S + x) * 4;
      for (let i = 0; i < 3; i++) img.data[o + i] = Math.max(0, Math.min(255, c[i] * (1 + cl * (metallic ? 0.08 : 0.06))));
    }
    A.putImageData(img, 0, 0);
    Hc.fillStyle = 'rgb(200,200,200)'; Hc.fillRect(0, 0, S, S);
    noiseAmt = 0.01; heightNoise = 0.01;
  } else if (p.type === 'epoxy_flake' || p.type === 'epoxy_terrazzo') {
    // broadcast flakes / terrazzo chips sealed under a clear coat: flat height, coloured shards
    const cols = (p.flake_colours || ['#808080']).map(rgb);
    const [mn, mx] = p.flake_mm || [2, 6];
    const area = Wm * 1000 * Hm * 1000;
    const mean = ((mn + mx) / 2) ** 2 * (p.type === 'epoxy_flake' ? 0.5 : 0.6);
    const n = Math.round((p.flake_density ?? 0.4) * area / mean * detail);
    const sides = p.type === 'epoxy_flake' ? 4 : 6;
    for (let i = 0; i < n; i++) {
      const cx = r() * S, cy = r() * S, size = (mn + r() * (mx - mn)) * sx, rot = r() * Math.PI * 2;
      const c = vary(cols[Math.floor(r() * cols.length)], r, 0.06);
      const pts = Array.from({ length: sides }, (_, k) => {
        const a = rot + (k / sides) * Math.PI * 2 + (r() - 0.5) * 0.9, rad = size * (0.35 + r() * 0.3);
        return [Math.cos(a) * rad, Math.sin(a) * rad];
      });
      A.fillStyle = css(c);
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {   // wrapped: seamless
        A.beginPath();
        pts.forEach(([px, py], k) => (k ? A.lineTo : A.moveTo).call(A, cx + px + dx, cy + py + dy));
        A.closePath(); A.fill();
      }
    }
    Hc.fillStyle = 'rgb(200,200,200)'; Hc.fillRect(0, 0, S, S);
    noiseAmt = 0.012; heightNoise = 0.008;
  } else if (p.type === 'carpet' || p.type === 'grass' || p.type === 'render') {
    noiseAmt = p.type === 'carpet' ? 0.07 : p.type === 'grass' ? 0.18 : 0.035;
    heightNoise = p.type === 'render' ? 0.5 : 0.35;
    blur = p.type === 'render' ? 1 : 0;
  }
  // per-pixel noise (albedo and height), then the normal map from the height field
  const ai = A.getImageData(0, 0, S, S), hi = Hc.getImageData(0, 0, S, S);
  const hgt = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const n = (r() - 0.5) * 2;
    for (let c = 0; c < 3; c++) ai.data[i * 4 + c] = Math.max(0, Math.min(255, ai.data[i * 4 + c] * (1 + n * noiseAmt)));
    hgt[i] = hi.data[i * 4] / 255 + (r() - 0.5) * heightNoise;
  }
  if (blur) {   // soften the render stipple
    const t = new Float32Array(hgt);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += t[((y + dy + S) % S) * S + ((x + dx + S) % S)];
      hgt[y * S + x] = s / 9;
    }
  }
  A.putImageData(ai, 0, 0);
  const nc = document.createElement('canvas');
  nc.width = nc.height = S;
  const N = nc.getContext('2d');
  const nd = N.createImageData(S, S);
  const at = (x, y) => hgt[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * 2, ny = dy * 2, nz = 1;
    const L = Math.hypot(nx, ny, nz);
    nx /= L; ny /= L; nz /= L;
    const o = (y * S + x) * 4;
    nd.data[o] = (nx * 0.5 + 0.5) * 255; nd.data[o + 1] = (ny * 0.5 + 0.5) * 255; nd.data[o + 2] = (nz * 0.5 + 0.5) * 255;
    nd.data[o + 3] = 255;
  }
  N.putImageData(nd, 0, 0);
  return { albedo: al, normal: nc };
}

function texture(canvas, color) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** World-position (box) mapping for map, normalMap and roughnessMap: the dominant axis of the flat face
 *  normal picks the plane. uTile (repeat size, m) and uOrigin (layout origin on floors, m) are shared uniform
 *  objects, so external maps or a room's tile origin can change them without recompiling. */
function worldMapped(material, tile, origin = [0, 0]) {
  const u = { uTile: { value: new THREE.Vector2(tile[0], tile[1]) }, uOrigin: { value: new THREE.Vector2(origin[0], origin[1]) },
    uSwap: { value: 0 }, uGrainU: { value: 1 } };
  material.userData.wm = u;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTile = u.uTile;
    shader.uniforms.uOrigin = u.uOrigin;
    shader.uniforms.uSwap = u.uSwap; shader.uniforms.uGrainU = u.uGrainU;
    const pick = `
      vec3 wfn = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
      wfn = normalize(floor(wfn * 64. + 0.5) / 64.);      // quantised: a 45 degree roof slope must not flip its mapping plane per pixel
      vec3 afn = abs(wfn);
      vec2 tuv; vec3 tT, tB, tN;
      if (afn.y >= afn.x && afn.y >= afn.z) {
        tuv = vWPos.xz - uOrigin; tT = vec3(1., 0., 0.); tB = vec3(0., 0., 1.); tN = vec3(0., sign(wfn.y), 0.);
        if (uSwap > 0.5) { tuv = tuv.yx; tT = vec3(0., 0., 1.); tB = vec3(1., 0., 0.); }   // planks along the room
      }
      else if (afn.x >= afn.z) { tuv = vWPos.zy; tT = vec3(0., 0., 1.); tB = vec3(0., 1., 0.); tN = vec3(sign(wfn.x), 0., 0.); }
      else { tuv = vWPos.xy; tT = vec3(1., 0., 0.); tB = vec3(0., 1., 0.); tN = vec3(0., 0., sign(wfn.z)); }
      float tone = 1.0;
      #ifdef USE_GRAIN
        if (dot(vGr.xyz, vGr.xyz) > 0.25) {                // furniture boards: the grain runs along the board, and no two boards show the same piece of it
          bool along = abs(dot(vGr.xyz, tT)) >= abs(dot(vGr.xyz, tB));
          if (along != (uGrainU > 0.5)) { tuv = tuv.yx; vec3 q = tT; tT = tB; tB = q; }
          tuv += vec2(vGr.w * 3.7, vGr.w * 1.9); tone = 1.0 + vGr.w * 0.09;
        }
      #endif
      tuv /= uTile;`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n#ifdef USE_GRAIN\nattribute vec4 aGr; varying vec4 vGr;\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_GRAIN
          #ifdef USE_INSTANCING
            vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vGr = vec4(mat3(modelMatrix) * mat3(instanceMatrix) * aGr.xyz, aGr.w);
          #else
            vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vGr = vec4(mat3(modelMatrix) * aGr.xyz, aGr.w);
          #endif
        #else
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform vec2 uTile;\nuniform vec2 uOrigin;\nuniform float uSwap;\n#ifdef USE_GRAIN\nuniform float uGrainU; varying vec4 vGr;\n#endif')
      .replace('#include <map_fragment>', `${pick}\n#ifdef USE_MAP\n diffuseColor *= texture2D(map, tuv);\n#endif\ndiffuseColor.rgb *= tone;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= texture2D(roughnessMap, tuv).g;
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP
          vec3 mapN = texture2D(normalMap, tuv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          vec3 gT = normalize(tT - wfn * dot(tT, wfn)), gB = normalize(tB - wfn * dot(tB, wfn));   // frame follows a sloped face (equals the axis frame on flat ones)
          vec3 nw = normalize(gT * mapN.x + gB * mapN.y + wfn * (dot(wfn, tN) >= 0. ? 1. : -1.) * mapN.z);
          normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
        #endif`);
  };
  material.customProgramCacheKey = () => 'wm4';
}

/** Average linear colour of a loaded image (8 x 8 downsample): used to recolour neutral photographic maps. */
export function meanLinear(image) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(image, 0, 0, 8, 8);
  const d = x.getImageData(0, 0, 8, 8).data;
  const acc = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) acc[k] += d[i + k] / 255;
  const lin = new THREE.Color().setRGB(acc[0] / 64, acc[1] / 64, acc[2] / 64, THREE.SRGBColorSpace);
  return lin;
}

// KTX2 / Basis textures (ADR 0062): smaller to download and they stay compressed on the graphics card. The decoder loads only when a manifest names such a file.
let ktx2 = null;
export function compressedLoader(renderer) {
  ktx2 ??= import('three/addons/loaders/KTX2Loader.js').then(({ KTX2Loader }) => new KTX2Loader()
    .setTranscoderPath(import.meta.resolve('three/addons/libs/basis/')).setWorkerLimit(3).detectSupport(renderer));
  return ktx2;
}

// One-pixel stand-ins until the real maps are there: a material keeps the same shader from start to finish, so an arriving texture never stops the page
// to compile a new one (ADR 0062).
const dot = (r, g, b, color) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (color) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
const BLANK = { map: dot(255, 255, 255, true), normalMap: dot(128, 128, 255, false), roughnessMap: dot(255, 255, 255, false) };
/** Put maps on a material; its shader is only rebuilt when a kind of map appears or disappears. */
function setMaps(m, maps) {
  let rebuild = false;
  for (const k of ['map', 'normalMap', 'roughnessMap']) { const next = maps[k] ?? null; if (!!m[k] !== !!next) rebuild = true; m[k] = next; }
  if (rebuild) m.needsUpdate = true;
}
const spare = () => new Promise((r) => { (window.requestIdleCallback ?? setTimeout)(r, window.requestIdleCallback ? { timeout: 250 } : 0); });

export class MaterialSystem {
  constructor(visual, { mobile = false, base = location.href, smoothPaint = false, plan = null, renderer = null } = {}) {
    this.base = base;
    this.plan = plan;                 // staged loading (ADR 0062): photographic maps wait their turn in the load plan
    this.renderer = renderer;         // compressed textures (KTX2) ask it which formats the graphics card reads
    this.useOf = new Map();           // role or finish id -> { first: needed by the opening view, levels: Set } (main.js)
    this.settled = !plan;             // while the house is still loading, patterns are drawn in the browser's spare time; afterwards at once
    this.means = new WeakMap();       // drawn pattern -> its average colour
    this.recolour = new Map();        // finish id -> '#rrggbb' chosen instead of its own colour (ADR 0086)
    this.glow = new Map();            // finish id -> { color, intensity }: lit fittings (look.lamp_glow, ADR 0041)
    this.smoothPaint = smoothPaint;   // look.smooth_paint (ADR 0041): painted walls/ceilings are plain smooth plaster, no photographic grain
    this.visual = visual || { finishes: {}, surfaces: {}, floors: {}, underside: {}, options: [] };
    this.mobile = mobile;
    this.cache = new Map();
    this.textures = new Map();          // procedural canvases per finish and size
    this.missing = new Set();
    this.textureFallbacks = new Set();
    this.textureBytes = 0;
    this.external = new Map();          // `${role}|${variant}` -> Promise<maps | null>, shared by every finish/room
    this.externalLoaded = new Set();
    this.externalFailed = new Set();
    this.pending = [];
    this.loader = new THREE.TextureLoader();
  }

  /** Resolves when every texture load started so far has finished (loaded or fallen back). */
  async ready() {
    let n;
    do { n = this.pending.length; await Promise.allSettled(this.pending); } while (this.pending.length !== n);
  }

  variant() { return this.mobile ? 'mobile' : 'desktop'; }

  externalMaps(ext) {
    if (!ext?.available) return null;
    const key = `${ext.role}|${this.variant()}`;
    if (!this.external.has(key)) {
      const urls = (this.mobile ? ext.maps_mobile : ext.maps) || ext.maps;
      const one = async (k, color) => {
        if (!urls[k]) return null;
        const u = new URL(urls[k], this.base).href;
        const tx = u.endsWith('.ktx2') ? await (await compressedLoader(this.renderer)).loadAsync(u) : await this.loader.loadAsync(u);
        tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
        tx.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tx.anisotropy = this.mobile ? 2 : 16;
        return tx;
      };
      const load = () => Promise.all([one('color', true), one('normal', false), one('roughness', false)]);
      const use = () => this.useOf.get(ext.role);
      const maps = this.plan ? this.plan.add({ name: ext.role, weight: 3, stage: () => (use()?.first ? 0 : 1), levels: () => [...(use()?.levels ?? [])], run: load }) : load();
      const pr = maps
        .then(([map, normalMap, roughnessMap]) => {
          this.externalLoaded.add(ext.role);
          for (const tx of [map, normalMap, roughnessMap]) {
            if (tx) this.textureBytes += tx.image.width * tx.image.height * (tx.isCompressedTexture ? 1 : 4);      // compressed: at most one byte a pixel
          }
          return { map, normalMap, roughnessMap, mean: ext.mean ? { r: ext.mean[0], g: ext.mean[1], b: ext.mean[2] } : map && !map.isCompressedTexture ? meanLinear(map.image) : null };
        })
        .catch((err) => {   // missing / broken external maps: the procedural pattern is used instead
          console.warn(`external maps for ${ext.role} unavailable, keeping the procedural pattern`, err);
          this.externalFailed.add(ext.role);
          return null;
        });
      this.external.set(key, pr);
      this.pending.push(pr);
    }
    return this.external.get(key);
  }

  finish(id) {
    const f = this.visual.finishes?.[id];
    if (!f) this.missing.add(id ?? '(none)');
    return f || this.visual.finishes?.fallback || FALLBACK;
  }

  /** Is this finish's pattern already drawn at the present quality? */
  drawn(id, f) { return this.textures.has(`${id}|${this.sizeOf(f)}|`); }

  sizeOf(f) {
    let size = f.quality?.[this.variant()] ?? (this.mobile ? 512 : 1024);
    if (this.mobile && f.family === 'fabric') size = Math.min(size, 256);      // small soft furnishings on a phone: a quarter of the memory (ADR 0057)
    return size;
  }

  maps(id, f, fill = null) {
    const size = this.sizeOf(f);
    const key = `${id}|${size}|${fill ? 'fill' : ''}`;
    if (!this.textures.has(key)) {
      try {
        const detail = this.mobile ? (f.mobile_mode?.detail ?? 1) : 1;
        const { albedo, normal } = drawPattern(f, size, detail, fill);
        this.textures.set(key, { map: texture(albedo, true), normalMap: f.normal ? texture(normal, false) : null });
        this.textureBytes += size * size * 4 * (f.normal ? 2 : 1);
      } catch (err) {   // missing/failed texture: plain colour fallback, reported by the self-test
        console.warn(`texture for ${id} failed, using its colour`, err);
        this.textureFallbacks.add(id);
        this.textures.set(key, null);
      }
    }
    return this.textures.get(key);
  }

  /** Forget a finish that nothing shows any more: its drawn textures leave the graphics memory (phones, when a driveway style is replaced). */
  release(id) {
    for (const [key, tex] of this.textures) {
      if (!key.startsWith(`${id}|`)) continue;
      const size = Number(key.split('|')[1]);
      if (tex) { tex.map?.dispose(); tex.normalMap?.dispose(); this.textureBytes -= size * size * 4 * (tex.normalMap ? 2 : 1); }
      this.textures.delete(key);
    }
    for (const [key, m] of this.cache) if (key.startsWith(`${id}|`)) { m.dispose(); this.cache.delete(key); }
  }

  /** Clear coat used for this finish at the current quality (mobile drops it: cheaper and never mirror-like). */
  clearcoat(f) {
    if (!f.clearcoat) return 0;
    return this.mobile ? (f.mobile_mode?.clearcoat ?? 0) : f.clearcoat;
  }

  /** Material for a finish id. side: THREE.FrontSide | BackSide | DoubleSide.
   *  origin: [x, z] tile layout origin (per room); axis: 'x' | 'z', the room's long axis for plank grain.
   *  Each distinct (finish, room layout) is its own instance; textures are shared. */
  material(id, side = THREE.DoubleSide, { offset = false, origin = null, axis = null, bake = null } = {}) {
    if (bake?.shared) origin = null;                  // it travels with the geometry (bake.js setSharedOrigin), so one material serves every room
    const key = `${id}|${side}|${offset}|${origin ? origin.join(',') : ''}|${axis || ''}|${bake ? bake.room : ''}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const f = this.finish(id);
    const glass = f.family === 'glass';
    const opts = {
      color: new THREE.Color(f.color), roughness: f.roughness ?? 0.9,
      metalness: f.metalness ?? 0, side, transparent: glass || f.opacity !== undefined,
      opacity: f.opacity ?? 1, depthWrite: !glass, envMapIntensity: glass ? 1.0 : 1,
    };
    if (f.emissive) {   // LED strips glow; they do not light the realtime scene (Cycles renders the light)
      opts.emissive = new THREE.Color(f.emissive);
      opts.emissiveIntensity = Math.min(f.emissive_strength ?? 1, 3);
    }
    // resin finishes are always physical (clear coat on desktop, 0 on mobile) so quality can switch in place
    const m = f.clearcoat
      ? new THREE.MeshPhysicalMaterial({ ...opts, clearcoatRoughness: f.clearcoat_roughness ?? 0.2 })
      : new THREE.MeshStandardMaterial(opts);
    m.name = `finish:${this.visual.finishes?.[id] ? id : 'fallback'}`;
    m.userData.finish = this.visual.finishes?.[id] ? id : 'fallback';
    if (f.pattern || f.external?.available) worldMapped(m, f.pattern?.scale_m || f.external.size_m, origin || [0, 0]);
    // finish layers lie on the structural slab's plane: draw them in front (no z-fighting, no geometry change)
    if (offset) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    m.userData.dress = () => this.dress(m, id, f, axis);
    m.userData.dress();
    if (bake && !glass) bakeMaterial(m, bake);     // baked room: lightmap irradiance, live finish colour (ADR 0013)
    const gl = this.glow.get(m.userData.finish);
    if (gl) { m.emissive = new THREE.Color(gl.color); m.emissiveIntensity = gl.intensity; }
    if (!glass) this.patch?.(m);                   // light worked out per pixel for every finish (under-cabinet strips, ADR 0083)
    this.cache.set(key, m);
    return m;
  }

  /** Make every material of a finish glow (lit lamp shades) or stop (intensity 0); materials built later pick it up too. */
  setGlow(id, color, intensity) {
    this.glow.set(id, { color, intensity });
    for (const m of this.cache.values()) if (m.userData.finish === id) { m.emissive = new THREE.Color(color); m.emissiveIntensity = intensity; }
  }

  /** The colour of a material: `base` as the finish says, or moved to the chosen recolouring (ADR 0086). `mean`: the photograph's own average, where the finish
   *  shows a photograph as it is; otherwise the finish's colour is what is seen. */
  paint(m, id, base = m.userData.base, mean = base === m.userData.base ? m.userData.baseMean : null) {
    if (!base) return;
    m.userData.base = base; m.userData.baseMean = mean; m.color = base.clone();
    const to = this.recolour.get(id); m.userData.recoloured = to ?? null;
    if (!to) return;
    if (!mean && m.map?.image?.width > 1 && !m.map.isCompressedTexture && !m.map.isDataTexture) { if (!this.means.has(m.map)) this.means.set(m.map, meanLinear(m.map.image)); mean = this.means.get(m.map); }      // a drawn pattern: its real average
    const want = new THREE.Color(to), was = mean ? { r: mean.r * base.r, g: mean.g * base.g, b: mean.b * base.b } : new THREE.Color(this.finish(id).color);
    for (const k of ['r', 'g', 'b']) m.color[k] = base[k] * Math.min(14, want[k] / Math.max(was[k], 0.01));
  }

  /** {finish id: '#rrggbb'}: show these finishes in other colours (kitchen fronts, fabrics). An empty object puts everything back. */
  setRecolour(colors) {
    const ids = new Set([...this.recolour.keys(), ...Object.keys(colors)]);
    this.recolour = new Map(Object.entries(colors));
    for (const m of this.cache.values()) if (ids.has(m.userData.finish)) this.paint(m, m.userData.finish);
  }

  /** (Re)apply textures for the current quality: external photographic maps when available (procedural pattern
   *  only if they fail), the procedural pattern otherwise. Called again when quality switches. */
  dress(m, id, f, axis) {
    const ext = f.external?.available && !(this.smoothPaint && f.family === 'paint') ? f.external : null;
    const grainSwap = (grain) => (axis && grain ? ((grain === 'u') !== (axis === 'x') ? 1 : 0) : 0);
    m.clearcoat !== undefined && (m.clearcoat = this.clearcoat(f));
    const patterned = f.pattern && !(this.smoothPaint && f.family === 'paint');
    const proceduralNow = () => {
      const tex = patterned ? this.maps(id, f) : null;
      setMaps(m, { map: tex?.map, normalMap: tex?.normalMap });
      if (tex?.normalMap) m.normalScale = new THREE.Vector2(f.normal, f.normal);
      this.paint(m, id, new THREE.Color(tex ? 0xffffff : f.color));
      if (m.userData.wm && f.pattern) {
        m.userData.wm.uTile.value.set(...f.pattern.scale_m);
        m.userData.wm.uSwap.value = f.pattern.type === 'planks' ? grainSwap('v') : 0;
      }
      delete m.userData.external;
    };
    const turn = (m.userData.turn = (m.userData.turn ?? 0) + 1);      // a newer dress() (quality switched, finish redrawn) wins
    const procedural = () => {
      if (this.settled || !patterned || this.drawn(id, f)) { proceduralNow(); return Promise.resolve(); }
      setMaps(m, { map: BLANK.map, normalMap: f.normal ? BLANK.normalMap : null });      // flat colour until the pattern is drawn
      this.paint(m, id, new THREE.Color(f.color));
      const use = () => this.useOf.get(id), run = async () => { await spare(); if (m.userData.turn === turn) proceduralNow(); };
      const p = this.plan.add({ name: `pattern ${id}`, weight: 1, stage: () => (use()?.first ? 0 : 1), levels: () => [...(use()?.levels ?? [])], run });
      this.pending.push(p);
      return p;
    };
    if (!ext) { procedural(); return; }
    if (ext.use === 'fill') {   // photographic fill inside the exact procedural block pattern (herringbone)
      const first = procedural();
      const filled = Promise.all([this.externalMaps(ext), first]).then(async ([maps]) => {
        if (!maps?.map) return;
        if (!this.settled) await spare();
        if (m.userData.turn !== turn) return;
        const tex = this.maps(id, f, { image: maps.map.image, size_mm: ext.size_m[0] * 1000 });
        if (!tex) return;
        setMaps(m, { map: tex.map, normalMap: m.normalMap });
        this.paint(m, id, new THREE.Color(0xffffff));
        m.userData.external = ext.role;
      });
      this.pending.push(filled);
      return;
    }
    // photographic maps; show the flat finish colour until they arrive, the procedural pattern if they fail
    const urls = (this.mobile ? ext.maps_mobile : ext.maps) || ext.maps;
    setMaps(m, { map: BLANK.map, normalMap: urls.normal ? BLANK.normalMap : null, roughnessMap: urls.roughness ? BLANK.roughnessMap : null });
    this.paint(m, id, new THREE.Color(f.color));
    this.externalMaps(ext).then((maps) => {
      if (m.userData.turn !== turn) return;            // quality switched meanwhile: a newer dress() applies
      if (!maps?.map) { procedural(); return; }
      setMaps(m, maps); m.userData.mapMean = maps.mean ?? null;
      m.normalScale = new THREE.Vector2(ext.normal ?? 1, ext.normal ?? 1);
      // recolour: keep the finish's own colour on a neutral photographic map (e.g. one plaster, five renders)
      if (ext.recolour && maps.mean) {
        const want = new THREE.Color(f.color);
        this.paint(m, id, new THREE.Color(want.r / Math.max(maps.mean.r, 0.02), want.g / Math.max(maps.mean.g, 0.02),
          want.b / Math.max(maps.mean.b, 0.02)));
      } else this.paint(m, id, new THREE.Color(ext.tint || 0xffffff), maps.mean);
      m.userData.wm.uTile.value.set(...ext.size_m);
      m.userData.wm.uSwap.value = grainSwap(ext.grain); if (f.family === 'furniture_timber') { m.userData.wm.uGrainU.value = ext.grain === 'v' ? 0 : 1; m.defines = { ...m.defines, USE_GRAIN: '' }; }
      m.userData.external = ext.role;
    });
  }

  /** Switch texture variants (mobile 512 px / desktop 1K) and clear coat in place: every material keeps its
   *  identity (meshes, furniture and selections are untouched). */
  setMobile(mobile) {
    if (this.mobile === mobile) return;
    this.mobile = mobile;
    for (const m of this.cache.values()) m.userData.dress?.();
  }

  surfaceFinish(category) {
    return this.visual.surfaces?.[category] ?? 'fallback';
  }

  floorFinish(room) {
    return this.visual.floors?.[room] ?? this.surfaceFinish('floor');
  }
}

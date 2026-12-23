// Guided tour timeline (ADR 0051). Pure (no DOM, no Three.js): runs in Node and is a pure function of time, so a recording and the local
// frame-by-frame renderer produce the same camera for the same moment. No AI: a path through the rooms in house order.
const v3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len: (a) => Math.hypot(...a), dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) };
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const smooth = (k) => k * k * (3 - 2 * k);
export const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2);
const smoothstep = (e0, e1, x) => smooth(clamp((x - e0) / (e1 - e0), 0, 1));
/** Forward vector of a yaw (radians; the viewer's walk yaw: 0 looks down -z). */
export const yawDir = (yaw, pitch = 0) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

/**
 * The order of the stops: the property's photo-gallery order when there is one (the same natural order), then any remaining rooms floor by floor
 * (ground up), each floor as a nearest-neighbour walk from where the previous room ended. `rooms` need {id, level, spawn:[x,y,z]}; `levelOrder` maps level id -> order.
 */
export function orderRooms(rooms, levelOrder, galleryRoomIds = [], start = null, minAreaM2 = 3) {
  const by = new Map(rooms.map((r) => [r.id, r]));
  const out = [], seen = new Set();
  for (const id of galleryRoomIds) if (by.has(id) && !seen.has(id)) { out.push(by.get(id)); seen.add(id); }
  const rest = rooms.filter((r) => !seen.has(r.id) && (r.area_m2 == null || r.area_m2 >= minAreaM2))     // cupboards and the like only when the gallery shows them
    .sort((a, b) => (levelOrder[a.level] - levelOrder[b.level]) || (a.id < b.id ? -1 : 1));
  const nn = (pool, from) => {                       // nearest-neighbour order of a pool, starting from a point (or in id order without one)
    const res = []; let at = from;
    while (pool.length) {
      let bi = 0;
      if (at) { let bd = Infinity; pool.forEach((r, i) => { const d = Math.hypot(r.spawn[0] - at[0], r.spawn[2] - at[2]); if (d < bd - 1e-9) { bd = d; bi = i; } }); }
      const r = pool.splice(bi, 1)[0]; res.push(r); at = r.spawn;
    }
    return res;
  };
  for (const lv of [...new Set(rest.map((r) => levelOrder[r.level]))].sort((a, b) => a - b)) {
    const group = rest.filter((r) => levelOrder[r.level] === lv);
    let at = -1;                                                    // insert after the last room already on this floor, else before the first higher floor
    out.forEach((r, i) => { if (levelOrder[r.level] === lv) at = i; });
    if (at < 0) { const hi = out.findIndex((r) => levelOrder[r.level] > lv); at = hi < 0 ? out.length - 1 : hi - 1; }
    const from = at >= 0 ? out[at].spawn : start;
    out.splice(at + 1, 0, ...nn(group, from));
  }
  return out;
}

/**
 * stops: [{id, name, level, eye:[x,y,z], yaw}] in tour order; the first is the arrival at the front (level null).
 * opts: topY (the building's top, metres), dwell (s), minS/maxS (fly duration limits), sway (radians of the slow pan while in a room).
 * Returns { stops, segments:[{kind:'dwell'|'fly', t0, t1, stop|from,to}], duration, starts:[t of each stop's dwell] }.
 */
export function buildTimeline(stops, { topY = 8, dwell = 3.5, minS = 3.5, maxS = 8, sway = 0.32, flights = true } = {}) {
  const segments = [], starts = [];
  let t = 0;
  stops.forEach((s, i) => {
    if (i > 0) {
      const a = stops[i - 1], b = s, hover = Math.max(topY + 1.5, a.eye[1] + 3, b.eye[1] + 3);
      const c1 = [a.eye[0], hover, a.eye[2]], c2 = [b.eye[0], hover, b.eye[2]];
      const dist = v3.dist(a.eye, c1) + v3.dist(c1, c2) + v3.dist(c2, b.eye);
      const dur = clamp(minS + dist / 40, minS, maxS);
      segments.push({ kind: 'fly', t0: t, t1: t + dur, from: i - 1, to: i, c1, c2 });
      t += dur;
    }
    starts.push(t);
    const lead = flights && s.flight ? s.flight.seconds : 0;                 // a stop with its own slow arrival (the front of the house) takes that much longer
    segments.push({ kind: 'dwell', t0: t, t1: t + lead + dwell, stop: i, ...(lead ? { lead } : {}) });
    t += lead + dwell;
  });
  return { stops, segments, starts, duration: t, sway };
}

/** The slow arrival (ADR 0082): from beside the front, a little above head height, round to the arrival point. `eye` and `yaw` are the stop's own; the flight ends there. */
export function arrivalFlight(eye, yaw, { side = 6.5, up = 2.4, back = 3.5, look = 7, seconds = 9 } = {}) {
  const f = yawDir(yaw), right = [-f[2], 0, f[0]], at = (r, u, b) => [eye[0] + right[0] * r - f[0] * b, eye[1] + u, eye[2] + right[2] * r - f[2] * b];
  return { seconds, from: at(side, up, back * 0.4), c1: at(side * 0.55, up * 1.05, back * 1.5), c2: at(side * 0.05, up * 0.55, back * 1.2), target: [eye[0] + f[0] * look, eye[1] + 1.1, eye[2] + f[2] * look] };
}

/** The endless slow drift in front of the house behind the start menu: a gentle swing from side to side, always looking at the house. t in seconds. */
export function frontDrift(t, { eye, yaw, look = 7, side = 4.2, period = 64 }) {
  const f = yawDir(yaw), right = [-f[2], 0, f[0]], a = (t / period) * Math.PI * 2, r = Math.sin(a) * side, b = 2.6 + 0.9 * Math.cos(a * 0.5), u = 0.75 + 0.55 * Math.sin(a * 0.5 + 0.6);
  const pos = [eye[0] + right[0] * r - f[0] * b, eye[1] + u, eye[2] + right[2] * r - f[2] * b], tgt = [eye[0] + f[0] * look, eye[1] + 1.2, eye[2] + f[2] * look];
  return { pos, dir: norm(v3.sub(tgt, pos)) };
}

const bez = (p0, p1, p2, p3, k) => {
  const u = 1 - k, a = u * u * u, b = 3 * u * u * k, c = 3 * u * k * k, d = k * k * k;
  return [0, 1, 2].map((i) => a * p0[i] + b * p1[i] + c * p2[i] + d * p3[i]);
};
const blendDir = (a, b, k) => norm(lerp3(a, b, k));

/** The camera at time t (seconds): { phase, stop (index of the stop dwelt in or flown to), pos, dir, cutLevel (a level id while flying in, else null), inside } */
export function sampleTimeline(tl, t) {
  const tt = clamp(t, 0, tl.duration);
  const seg = tl.segments.find((s) => tt >= s.t0 && tt <= s.t1) ?? tl.segments[tl.segments.length - 1];
  if (seg.kind === 'dwell') {
    const s = tl.stops[seg.stop], lead = seg.lead ?? 0, k = Math.max(0, (tt - seg.t0 - lead) / (seg.t1 - seg.t0 - lead));
    if (tt - seg.t0 < lead) {
      const q = smooth((tt - seg.t0) / lead), pos = bez(s.flight.from, s.flight.c1, s.flight.c2, s.eye, q);
      return { phase: 'dwell', stop: seg.stop, pos, dir: blendDir(norm(v3.sub(s.flight.target, pos)), yawDir(s.yaw - tl.sway), smoothstep(0.55, 1, q)), cutLevel: null, inside: false };
    }
    const yaw = s.yaw + tl.sway * Math.sin((k - 0.5) * Math.PI);               // a slow pan, centred on the room's own viewing direction
    return { phase: 'dwell', stop: seg.stop, pos: s.eye, dir: yawDir(yaw), cutLevel: null, inside: s.level !== null };
  }
  const a = tl.stops[seg.from], b = tl.stops[seg.to];
  const k = easeInOut((tt - seg.t0) / (seg.t1 - seg.t0));
  const pos = bez(a.eye, seg.c1, seg.c2, b.eye, k);
  const fA = yawDir(a.yaw), fB = yawDir(b.yaw);
  const fLook = norm(v3.sub([b.eye[0], Math.min(b.eye[1], pos[1] - 0.5), b.eye[2]], pos));
  let dir = blendDir(fA, fLook, smoothstep(0, 0.25, k));
  dir = blendDir(dir, fB, smoothstep(0.55, 1, k));
  return { phase: 'fly', stop: seg.to, pos, dir, cutLevel: b.level, inside: false };
}

export const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Supported recorder formats, best first (MP4 where the browser can write it, else WebM). */
export const RECORD_TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export const pickRecordType = (isSupported) => RECORD_TYPES.find((t) => { try { return isSupported(t); } catch { return false; } }) ?? null;
export const extOf = (mime) => (String(mime).startsWith('video/mp4') ? 'mp4' : 'webm');

// ---- narration and the vertical video (ADR 0080)
/** The caption read out (and shown) at a stop: the room's own or automatic caption (manifest.narration), else its name. */
export function stopCaption(stop, narration, title = '') {
  if (!stop) return '';
  if (!stop.id) return `${stop.name || 'Arriving'}${title ? `: ${title}` : ''}.`;
  const c = narration?.captions?.[stop.id];
  return typeof c === 'string' && c.trim() ? c.trim() : `${stop.name || stop.id}.`;
}
/** A British English voice if the browser has one, else any English one, else none (the browser's default). Local voices first. */
export function pickVoice(voices) {
  const v = [...(voices ?? [])].sort((a, b) => Number(!!b.localService) - Number(!!a.localService));
  return v.find((x) => /^en[-_]GB$/i.test(x.lang ?? '')) ?? v.find((x) => /^en\b/i.test(x.lang ?? '')) ?? null;
}
/** Video sizes: 16:9 landscape, or 9:16 portrait (phones, stories). */
export const VIDEO = { landscape: [1920, 1080], portrait: [1080, 1920] };
/** Burned-in caption layout for a frame of W x H: font sizes and the band at the bottom (portrait leaves room for the phone's own buttons). */
export function captionBox(W, H) {
  const big = Math.round(Math.min(W, H) * 0.06), small = Math.round(big * 0.55), pad = Math.round(big * 0.5);
  const band = big + small + pad * 3, bottom = Math.round(H * (H > W ? 0.12 : 0.05));
  return { big, small, pad, y: H - bottom - band, h: band };
}

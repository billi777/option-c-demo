// Guided tour controller and recorder (ADR 0051). The path is the pure timeline of tour-math.js; this file applies it to the camera, runs the
// transport controls (Play / Pause / Next / Previous) and records the canvas to 1080p30 MP4 or WebM in the browser (no upload, no AI).
import { calm } from './a11y.js';
import { orderRooms, buildTimeline, sampleTimeline, pickRecordType, extOf } from './tour-math.js';

const $ = (id) => document.getElementById(id);

export function setupTour(deps) {
  const { THREE, camera, canvas, manifest, spawnRooms, levelOrder, roomPose, eyeHeight, galleryRoomIds = () => [], topY, camCfg,
    setMode, getMode, setCut, goToRoom, goToStart, light, isBlocked = () => false } = deps;
  const bar = $('tour-bar'), btn = $('tour-btn');
  if (!bar || !btn) return null;

  const buildStops = () => {
    const stops = [];
    const ws = manifest.walk_start;
    if (ws) stops.push({ id: null, name: 'Arriving at the house', level: null, eye: [ws.position[0], ws.position[1] + eyeHeight, ws.position[2]],
      yaw: Math.atan2(-ws.dir[0], -ws.dir[2]) });
    const lastStart = stops[0]?.eye ?? null;
    for (const r of orderRooms(spawnRooms, levelOrder, galleryRoomIds(), lastStart)) {
      const { p, yaw } = roomPose(r);
      stops.push({ id: r.id, name: r.name ?? r.id, level: r.level, eye: [p.x, p.y + eyeHeight, p.z], yaw });
    }
    return stops;
  };
  let stops = [], tl = null, tlCalm = null;
  const ensure = () => { if (!tl || (!active && tlCalm !== calm())) { tlCalm = calm(); stops = buildStops(); tl = buildTimeline(stops, { topY: topY(), ...(tlCalm ? { minS: 1e-3, maxS: 1e-3, sway: 0 } : { minS: camCfg.fly_min_s, maxS: camCfg.fly_max_s }) }); } return tl; };      // reduced motion: from room to room without the flight or the pan

  let active = false, playing = false, t = 0, lastCut = undefined, lastStop = -1;
  const fwd = new THREE.Vector3(), tgt = new THREE.Vector3();
  const state = { inside: false };

  const apply = (time) => {
    const s = sampleTimeline(ensure(), time);
    camera.position.set(...s.pos);
    tgt.set(s.pos[0] + s.dir[0], s.pos[1] + s.dir[1], s.pos[2] + s.dir[2]);
    camera.lookAt(tgt);
    if (s.cutLevel !== lastCut) { lastCut = s.cutLevel; setCut(s.cutLevel === null ? null : levelOrder[s.cutLevel]); }
    state.inside = s.inside;
    if (s.stop !== lastStop) { lastStop = s.stop; caption(s); }
    prog.style.width = `${(100 * time) / tl.duration}%`;
    return s;
  };
  const cap = $('tour-cap'), prog = $('tour-prog'), play = $('tour-play'), recBtn = $('tour-rec'), recNote = $('tour-rec-note');
  const caption = (s) => { cap.textContent = `${stops[s.stop].name} \u00b7 ${s.stop + 1} of ${stops.length}`; };
  const syncPlay = () => { play.textContent = playing ? '\u23f8' : '\u25b6'; play.title = playing ? 'Pause' : 'Play'; play.setAttribute('aria-label', play.title); };

  const begin = () => {
    ensure();
    if (!active) {
      active = true; lastCut = undefined; lastStop = -1;
      document.body.classList.add('touring');
      if (getMode() !== 'walk') setMode('walk', { skipStart: true });
      bar.hidden = false; btn.classList.add('active');
    }
  };
  const end = () => {
    if (!active) return;
    const s = sampleTimeline(ensure(), t);
    active = false; playing = false; lastCut = undefined; lastStop = -1; state.inside = false;
    stopRecording(true);
    document.body.classList.remove('touring');
    bar.hidden = true; btn.classList.remove('active'); syncPlay();
    const st = stops[s.stop];
    setCut(null);
    if (st?.id) goToRoom(st.id); else goToStart();       // leave the tour standing where it is, in Walk, ready to explore
  };
  const toStop = (i) => { i = Math.max(0, Math.min(stops.length - 1, i)); t = tl.starts[i]; apply(t); light.requestRender(150); };

  // ---- recording: the canvas is copied each frame onto a 1920x1080 surface (cover-fit) and recorded at 30 fps
  let rec = null;
  const recordable = typeof MediaRecorder !== 'undefined' && !!pickRecordType((m) => MediaRecorder.isTypeSupported(m)) && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  if (!recordable) recBtn.hidden = true;
  const startRecording = () => {
    const mime = pickRecordType((m) => MediaRecorder.isTypeSupported(m));
    const off = document.createElement('canvas'); off.width = 1920; off.height = 1080;
    const ctx = off.getContext('2d', { alpha: false });
    const stream = off.captureStream(30);
    const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec = { mr, ctx, off, chunks, mime, save: true };
    mr.onstop = () => {
      const r = rec; rec = null;
      recBtn.textContent = 'Record'; recBtn.classList.remove('active');
      if (!r.save || !r.chunks.length) { recNote.textContent = ''; return; }
      const blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${(manifest.title || 'house').replace(/[^\w]+/g, '-').toLowerCase()}-tour.${extOf(r.mime)}`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      recNote.textContent = `Saved ${a.download} (${(blob.size / 1048576).toFixed(1)} MB, 1920x1080, 30 fps).`;
    };
    mr.start(500);
    recBtn.textContent = 'Stop recording'; recBtn.classList.add('active');
    recNote.textContent = 'Recording 1080p30: the tour plays once, keep this tab in front.';
    t = 0; lastCut = undefined; lastStop = -1; playing = true; apply(0); syncPlay();
  };
  const stopRecording = (discard = false) => { if (rec) { rec.save = !discard; if (rec.mr.state !== 'inactive') rec.mr.stop(); } };
  const drawRec = () => {
    if (!rec) return;
    const { ctx } = rec, W = 1920, H = 1080, cw = canvas.width, ch = canvas.height;
    const k = Math.max(W / cw, H / ch), sw = W / k, sh = H / k;
    ctx.drawImage(canvas, (cw - sw) / 2, (ch - sh) / 2, sw, sh, 0, 0, W, H);
  };

  // ---- controls
  btn.onclick = () => { if (active) end(); else { begin(); t = 0; apply(0); playing = true; syncPlay(); light.requestRender(150); } };
  $('tour-x').onclick = end;
  play.onclick = () => { if (!active) return; if (t >= tl.duration - 0.01) { t = 0; } playing = !playing; syncPlay(); };
  $('tour-next').onclick = () => { if (active) toStop(sampleTimeline(tl, t).stop + 1); };
  $('tour-prev').onclick = () => { if (active) { const s = sampleTimeline(tl, t); toStop(s.phase === 'dwell' && t - tl.starts[s.stop] > 1.5 ? s.stop : s.stop - 1); } };
  recBtn.onclick = () => { if (rec) stopRecording(false); else { begin(); startRecording(); } };
  addEventListener('keydown', (e) => {
    if (!active || e.target?.closest?.('input,select,textarea')) return;
    if (e.key === ' ' && e.target?.closest?.('button')) return;      // Space presses the button that has the focus
    if (e.key === ' ' ) { e.preventDefault(); play.onclick(); } else if (e.key === 'ArrowRight') $('tour-next').onclick(); else if (e.key === 'ArrowLeft') $('tour-prev').onclick(); else if (e.key === 'Escape') end();
  });

  return {
    get active() { return active; },
    get playing() { return playing; },
    get inside() { return active && state.inside; },
    get t() { return t; },
    get duration() { return ensure().duration; },
    get stops() { ensure(); return stops; },
    get timeline() { return ensure(); },
    get recordable() { return recordable; },
    /** Per frame, before the camera logic. */
    update(dt) {
      if (!active) return false;
      if (playing) {
        t = Math.min(tl.duration, t + Math.min(dt, 0.1));
        if (t >= tl.duration) { playing = false; syncPlay(); if (rec) stopRecording(false); }
      }
      apply(t);
      return true;
    },
    afterRender() { drawRec(); },
    /** Deterministic: put the tour at an exact time (frame-by-frame renderer, tests). */
    seek(time) { begin(); playing = false; t = Math.max(0, Math.min(tl.duration, time)); const s = apply(t); light.requestRender(150); return { t, phase: s.phase, stop: s.stop }; },
    end,
  };
}

// Guided tour controller and recorder (ADR 0051). The path is the pure timeline of tour-math.js; this file applies it to the camera, runs the
// transport controls (Play / Pause / Next / Previous) and records the canvas to 1080p30 MP4 or WebM in the browser (no upload, no AI).
// ADR 0080: optional narration (each stop's caption shown and read out by the browser's own voice) and a 9:16 vertical video with the room
// names burned in.
import { calm } from './a11y.js';
import { orderRooms, buildTimeline, arrivalFlight, sampleTimeline, pickRecordType, extOf, stopCaption, pickVoice, VIDEO, captionBox } from './tour-math.js';

const $ = (id) => document.getElementById(id);

export function setupTour(deps) {
  const { THREE, camera, canvas, manifest, spawnRooms, levelOrder, roomPose, eyeHeight, galleryRoomIds = () => [], topY, camCfg,
    setMode, getMode, setCut, goToRoom, goToStart, light, isBlocked = () => false, setRecordSize = () => {} } = deps;
  const bar = $('tour-bar'), btn = $('tour-btn');
  if (!bar || !btn) return null;

  const buildStops = () => {
    const stops = [];
    const ws = manifest.walk_start;
    if (ws) stops.push({ id: null, name: 'Arriving at the house', level: null, eye: [ws.position[0], ws.position[1] + eyeHeight, ws.position[2]],
      yaw: Math.atan2(-ws.dir[0], -ws.dir[2]) });
    if (stops[0]) stops[0].flight = arrivalFlight(stops[0].eye, stops[0].yaw);        // round the front of the house first (ADR 0082)
    const lastStart = stops[0]?.eye ?? null;
    for (const r of orderRooms(spawnRooms, levelOrder, galleryRoomIds(), lastStart)) {
      const { p, yaw } = roomPose(r);
      stops.push({ id: r.id, name: r.name ?? r.id, level: r.level, eye: [p.x, p.y + eyeHeight, p.z], yaw });
    }
    return stops;
  };
  let stops = [], tl = null, tlCalm = null;
  const ensure = () => { if (!tl || (!active && tlCalm !== calm())) { tlCalm = calm(); stops = buildStops(); tl = buildTimeline(stops, { topY: topY(), ...(tlCalm ? { minS: 1e-3, maxS: 1e-3, sway: 0, flights: false } : { minS: camCfg.fly_min_s, maxS: camCfg.fly_max_s }) }); } return tl; };      // reduced motion: from room to room without the flight or the pan

  let active = false, playing = false, t = 0, lastCut = undefined, lastStop = -1, loop = false;   // loop: the kiosk's attract mode (ADR 0074)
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
  const caption = (s) => { cap.textContent = `${stops[s.stop].name} \u00b7 ${s.stop + 1} of ${stops.length}`; if (narrate) say(s.stop); };

  // ---- narration: the stop's caption on screen, read out by the browser's own speech (nothing is sent anywhere)
  const sayBtn = $('tour-say'), sayCap = $('tour-say-cap'), fmtSel = $('tour-fmt');
  const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  let narrate = false, said = { count: 0, text: '', voice: null };
  const say = (i) => {
    const text = stopCaption(stops[i], manifest.narration, manifest.title);
    if (sayCap) { sayCap.textContent = text; sayCap.hidden = false; }
    said.text = text;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text), v = pickVoice(synth.getVoices());
    u.lang = v?.lang ?? 'en-GB'; if (v) u.voice = v;
    said.count++; said.voice = v?.name ?? null;
    synth.speak(u);
  };
  const hush = () => { synth?.cancel(); };
  const setNarrate = (on) => {
    narrate = !!on;
    if (sayBtn) { sayBtn.classList.toggle('active', narrate); sayBtn.setAttribute('aria-pressed', String(narrate)); sayBtn.title = narrate ? 'Narration on: captions shown and read out' : 'Narration: read each room out (your browser\'s own voice), with captions'; }
    if (!narrate) { hush(); if (sayCap) sayCap.hidden = true; } else if (active) say(sampleTimeline(ensure(), t).stop);
  };
  if (sayBtn) sayBtn.onclick = () => setNarrate(!narrate);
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
    active = false; playing = false; loop = false; lastCut = undefined; lastStop = -1; state.inside = false;
    stopRecording(true);
    hush(); if (sayCap) sayCap.hidden = true;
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
    const shape = fmtSel?.value === 'portrait' ? 'portrait' : 'landscape', [W, H] = VIDEO[shape];
    if (shape === 'portrait') setRecordSize(W, H);              // the 3D view itself is drawn 1080 x 1920 while it records (and shown so on screen)
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const ctx = off.getContext('2d', { alpha: false });
    const stream = off.captureStream(30);
    const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec = { mr, ctx, off, chunks, mime, save: true, W, H, shape, started: false, stopAt: 0 };
    // the encoder can take a second or more to start (a tall 1080 x 1920 MP4 especially): a stop pressed before it has recorded anything is
    // held until it has recorded half a second, so a quick Stop still saves a (short) video
    const r0 = rec;
    mr.onstart = () => { r0.started = performance.now(); if (r0.stopAt) setTimeout(() => { if (mr.state !== 'inactive') mr.stop(); }, 500); };
    mr.onstop = () => {
      const r = rec; rec = null;
      if (r.shape === 'portrait') setRecordSize(null);
      if (fmtSel) fmtSel.disabled = false;
      recBtn.textContent = 'Record'; recBtn.classList.remove('active');
      if (!r.save) { recNote.textContent = ''; return; }
      if (!r.chunks.length) { recNote.textContent = 'Nothing was recorded (the recording was stopped before it began), so no video was saved.'; return; }
      const blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${(manifest.title || 'house').replace(/[^\w]+/g, '-').toLowerCase()}-tour${r.shape === 'portrait' ? '-vertical' : ''}.${extOf(r.mime)}`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      recNote.textContent = `Saved ${a.download} (${(blob.size / 1048576).toFixed(1)} MB, ${r.W}x${r.H}, 30 fps).`;
      lastSaved = { name: a.download, bytes: blob.size, W: r.W, H: r.H, type: blob.type };
    };
    mr.start(500);
    recBtn.textContent = 'Stop recording'; recBtn.classList.add('active');
    recNote.textContent = `Recording ${shape === 'portrait' ? '1080 x 1920 (9:16, room names written on)' : '1080p30'}: the tour plays once, keep this tab in front.`;
    if (fmtSel) fmtSel.disabled = true;
    t = 0; lastCut = undefined; lastStop = -1; playing = true; apply(0); syncPlay();
  };
  const stopRecording = (discard = false) => {
    if (!rec) return;
    rec.save = !discard;
    if (rec.mr.state === 'inactive') return;
    if (!discard && !rec.started) {                  // see onstart; an encoder that never starts is stopped after 5 s all the same
      const r = rec; r.stopAt = performance.now(); recNote.textContent = 'Finishing the recording\u2026';
      setTimeout(() => { if (rec === r && r.mr.state !== 'inactive') r.mr.stop(); }, 5000);
      return;
    }
    rec.mr.stop();
  };
  let lastSaved = null;
  const drawRec = () => {
    if (!rec) return;
    const { ctx, W, H } = rec, cw = canvas.width, ch = canvas.height;
    const k = Math.max(W / cw, H / ch), sw = W / k, sh = H / k;
    ctx.drawImage(canvas, (cw - sw) / 2, (ch - sh) / 2, sw, sh, 0, 0, W, H);
    if (rec.shape === 'portrait') burn(ctx, W, H);
  };
  // the vertical video carries its words: the room (and the narration caption when it is on), and the preliminary label
  const burn = (ctx, W, H) => {
    const s = sampleTimeline(ensure(), t), st = stops[s.stop], b = captionBox(W, H);
    const line2 = narrate ? stopCaption(st, manifest.narration, manifest.title) : `${s.stop + 1} of ${stops.length}`;
    ctx.save();
    ctx.fillStyle = 'rgba(16, 20, 24, 0.62)'; ctx.fillRect(0, b.y, W, b.h);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `600 ${b.big}px "Segoe UI", system-ui, sans-serif`; ctx.fillText(st?.name ?? '', W / 2, b.y + b.pad, W - 2 * b.pad);
    ctx.fillStyle = '#f3c173'; ctx.font = `${b.small}px "Segoe UI", system-ui, sans-serif`; ctx.fillText(line2, W / 2, b.y + b.pad * 1.6 + b.big, W - 2 * b.pad);
    ctx.font = `600 ${Math.round(b.small * 0.8)}px "Segoe UI", system-ui, sans-serif`; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(16, 20, 24, 0.6)'; const tag = 'PRELIMINARY visualisation', tw = ctx.measureText(tag).width;
    ctx.fillRect(b.pad * 0.6, b.pad * 1.6, tw + b.pad, b.small * 1.4); ctx.fillStyle = '#f3c173'; ctx.fillText(tag, b.pad * 1.1, b.pad * 1.6 + b.small * 0.25);
    ctx.restore();
  };

  // ---- controls
  btn.onclick = () => { if (active) end(); else { begin(); t = 0; apply(0); playing = true; syncPlay(); light.requestRender(150); } };
  $('tour-x').onclick = end;
  play.onclick = () => { if (!active) return; if (t >= tl.duration - 0.01) { t = 0; } playing = !playing; if (!playing) hush(); syncPlay(); };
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
    get narration() { return { on: narrate, ...said, caption: sayCap && !sayCap.hidden ? sayCap.textContent : null, speech: !!synth }; },
    setNarration: setNarrate,
    get lastSaved() { return lastSaved; },
    get recording() { return rec ? { W: rec.W, H: rec.H, shape: rec.shape, frame: rec.off } : null; },
    /** Per frame, before the camera logic. */
    update(dt) {
      if (!active) return false;
      if (playing) {
        t = Math.min(tl.duration, t + Math.min(dt, 0.1));
        if (t >= tl.duration && loop && !rec) { t = 0; lastStop = -1; lastCut = undefined; }      // attract mode: round again
        else if (t >= tl.duration) { playing = false; syncPlay(); if (rec) stopRecording(false); }
      }
      apply(t);
      return true;
    },
    afterRender() { drawRec(); },
    /** Deterministic: put the tour at an exact time (frame-by-frame renderer, tests). */
    seek(time, keepPlaying = false) { begin(); playing = keepPlaying && playing; t = Math.max(0, Math.min(tl.duration, time)); const s = apply(t); light.requestRender(150); return { t, phase: s.phase, stop: s.stop }; },
    end,
    get looping() { return active && loop; },
    /** Play from the start, round and round until end() (the kiosk's attract mode). */
    attract() { begin(); loop = true; t = 0; lastStop = -1; lastCut = undefined; playing = true; apply(0); syncPlay(); light.requestRender(150); },
  };
}

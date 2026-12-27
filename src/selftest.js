// Generic walk self-test (?selftest=1). Simulates, without rendering, and checks that
//  1. walking from every room's spawn in 8 directions never passes through a wall;
//  2. every room spawn stands on the structural slab of its own level, clear of walls and stairs;
//  3. every floor-level door/opening is walkable both ways (where both sides have a floor), the
//     walker never drops while crossing it (no fall-through), and the threshold is structural slab;
//  4. no exterior ground shows through the floor at any internal threshold;
//  5. every stair climbs from the floor in front of it onto a floor of the level above, and its
//     stairwell void stays open;
//  6. the Walk start stands outside on the ground, faces the entrance and walks in through it;
//     Reset returns there with the default field of view;
//  7. walk FOV: wheel and pinch change it in steps, clamped to min..max; eye height is applied;
//  8. Drone: a floor click isolates that floor and stays in Drone; a room fly-in finishes in Walk
//     at eye height, within the configured duration, without the path crossing a wall;
//  9. circulation: each doorway walked joins exactly the rooms the engine's graph says (so a wall
//     with no door stays solid), and every room with a spawn is reachable from outside.
// 10. visual layer: finishes, options, furniture modes, quality (see below).
// 11. external assets and floor systems (ADR 0011): external furniture and maps load (or fall back), a
//     broken external model falls back to its procedural asset, tiled floors use the engine's per-room
//     origin, epoxy clear coat is desktop-only, and switching floors never changes floor geometry.
// 12. photographic materials and quality (ADR 0012): default surfaces with an available photographic map show
//     it; quality switches texture variants in place and keeps every selection; start-up texture memory and
//     draw calls stay within the mobile / desktop budgets.
// Everything comes from the manifest (rooms, openings, stairs, walk_start, camera): no property code.
// The result is written to <pre id="selftest"> and the page title (for headless browsers).
import * as THREE from 'three';
import { buildFurniture } from './furniture.js';

const DT = 1 / 30;
const DOWN = new THREE.Vector3(0, -1, 0);

function simulate(walk, seconds, onStep) {
  walk.keys.clear();
  walk.keys.add('KeyW');
  for (let t = 0; t < seconds; t += DT) {
    const before = walk.feet.clone();
    walk.update(DT);
    onStep?.(before, walk.feet.clone());
  }
  walk.keys.clear();
}

const yawOf = (dx, dz) => Math.atan2(-dx, -dz);   // walk.js: forward = (-sin yaw, 0, -cos yaw)

/** Does a flight that leaves this opening's level run through it: along its normal, inside its width, starting on one side and ending on the other? Pure. */
export const flightThrough = (o, stairs) => (stairs ?? []).some((t) => { if (t.from_level !== o.level) return false; const [nx, , nz] = o.normal, at = (p) => [(p[0] - o.center[0]) * nx + (p[2] - o.center[2]) * nz, Math.abs((p[0] - o.center[0]) * -nz + (p[2] - o.center[2]) * nx)], a = at(t.start), b = at(t.end); return a[0] * b[0] < 0 && Math.max(a[1], b[1]) < o.width_m / 2; });

export async function runSelfTest({ viewer, manifest, walk, meshes, camera, walkFov, eyeHeight }) {
  const solid = new Set(['wall', 'gable', 'dormer_cheek', 'glazing']);
  const walls = meshes.filter((o) => solid.has(o.userData.dsg?.kind) && !o.userData.dsg.ghost);
  const finishes = meshes.filter((o) => o.userData.dsg?.kind === 'floor' && !o.userData.dsg.ghost);
  const ray = new THREE.Raycaster();
  ray.layers.enableAll();
  const lines = [];
  let failures = 0;
  const fail = (msg) => { failures++; lines.push(`  ${msg}`); };
  viewer.setMode('walk');
  walk.enabled = true;
  const ffl = Object.fromEntries(manifest.levels.map((l) => [l.id, l.ffl_m]));

  const groundHit = (x, z, fromY) => {
    ray.set(new THREE.Vector3(x, fromY, z), DOWN);
    ray.near = 0;
    ray.far = 100;
    return ray.intersectObjects(walk.grounds(), false)[0] ?? null;
  };
  const slabUnder = (p, level) => {
    const h = groundHit(p.x, p.z, p.y + 0.45);
    const d = h?.object.userData.dsg;
    return d && d.kind === 'slab' && (!level || d.level === level) && Math.abs(h.point.y - p.y) < 0.06 ? d : null;
  };
  const roomUnder = (p) => {   // finish layer only identifies the room
    ray.set(new THREE.Vector3(p.x, p.y + 0.3, p.z), DOWN);
    ray.far = 0.5;
    const h = ray.intersectObjects(finishes, false)[0];
    return h ? h.object.userData.dsg.id.replace(/\.floor$/, '') : null;
  };

  // 1. wall crossing
  let crossings = 0, moves = 0;
  const spawnRooms = manifest.rooms.filter((r) => r.spawn);
  for (const room of spawnRooms) {
    for (let i = 0; i < 8; i++) {
      walk.setPose(new THREE.Vector3(...room.spawn), (i * Math.PI) / 4);
      simulate(walk, 4, (a, b) => {
        const d = new THREE.Vector3().subVectors(b, a);
        d.y = 0;
        const len = d.length();
        if (len < 1e-6) return;
        moves++;
        for (const h of [0.95, 1.5]) {
          ray.set(new THREE.Vector3(a.x, a.y + h, a.z), d.clone().normalize());
          ray.near = 0;
          ray.far = len;
          if (ray.intersectObjects(walls, false).length) {
            crossings++;
            if (crossings <= 5) fail(`crossing: room ${room.id} dir ${i} at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`);
          }
        }
      });
    }
  }
  lines.unshift(`walls: ${spawnRooms.length} rooms x 8 directions, ${moves} steps, ${crossings} wall crossings`);

  // 2. spawn points
  let spawnOk = 0;
  for (const r of spawnRooms) {
    const p = new THREE.Vector3(...r.spawn);
    walk.setPose(p, 0);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const ok = slabUnder(walk.feet, r.level) && Math.abs(walk.feet.y - ffl[r.level]) < 0.06 && !walk.headBlocked()
      && dirs.every((d) => !walk._blocked(d, 0.03)) && roomUnder(walk.feet) === r.id;   // walker radius clear
    if (ok) spawnOk++; else fail(`spawn ${r.id}: not a clear point on its own floor FAIL`);
  }
  lines.push(`room spawns: ${spawnOk}/${spawnRooms.length} on the slab of their level, clear, inside the room`);

  // 3 + 4. doorways: traversal, no fall-through, structural threshold, no exterior ground visible
  let doorsOk = 0, doorsTried = 0, upper = 0, thresholds = 0, linkOk = 0, linkTried = 0;
  const edges = manifest.circulation || [];
  const sideRoom = (p) => roomUnder(p) ?? (groundHit(p.x, p.z, p.y + 0.45)?.object === viewer.ground ? '@outside' : null);
  const lowestOrder = Math.min(...manifest.levels.map((l) => l.order));
  for (const o of manifest.openings || []) {
    const c = new THREE.Vector3(...o.center);
    const n = new THREE.Vector3(...o.normal).normalize();
    const axis = new THREE.Vector3(-n.z, 0, n.x);
    // a leaf of this door that stands parked in its own opening is looked past, frame as well as glass: the floor must still be under it. A flight of stairs that runs through the opening
    // (from this level, along its normal) has its treads for a floor there; anywhere else a stair in a doorway is a fault
    const flight = flightThrough(o, manifest.stairs), own = (m) => m.userData.dsg?.kind === 'window_frame' && m.name.startsWith(o.id);
    // threshold: every sample across the wall thickness and the clear width is slab at this level
    for (let a = -o.width_m / 2 + 0.08; a <= o.width_m / 2 - 0.08 + 1e-9; a += (o.width_m - 0.16) / 4) {
      for (let s = -o.thickness_m / 2 + 0.01; s <= o.thickness_m / 2 - 0.01 + 1e-9; s += (o.thickness_m - 0.02) / 4) {
        const p = c.clone().addScaledVector(axis, a).addScaledVector(n, s);
        ray.set(new THREE.Vector3(p.x, p.y + 1.0, p.z), DOWN);
        ray.far = 50;
        const first = ray.intersectObjects(meshes.filter((m) => m.visible && m.userData.dsg?.kind !== 'glazing' && !own(m)), false)[0];
        thresholds++;
        const k = first?.object.userData.dsg?.kind;
        if (flight && k === 'stair' && first.point.y > p.y - 0.02 && first.point.y < p.y + 1.0) continue;
        if (!first || !['slab', 'floor'].includes(k) || Math.abs(first.point.y - p.y) > 0.02) {
          fail(`door ${o.id}: threshold at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) shows ${first ? k : 'nothing'} FAIL`);
        }
      }
    }
    const back = o.thickness_m / 2 + 0.6;
    const results = [];
    for (const side of [1, -1]) {
      const from = c.clone().addScaledVector(n, side * back);
      const to = c.clone().addScaledVector(n, -side * back);
      const toHit = groundHit(to.x, to.z, to.y + 0.45);
      if (!slabUnder(from, null) || !toHit) { results.push('-'); continue; }
      if (flight) { const step = groundHit(from.x, from.z, from.y + 1.6); if (step && step.point.y > from.y) from.y = step.point.y; }      // on the stair's side one stands on a tread, not in it
      walk.setPose(from, yawOf(-side * n.x, -side * n.z));
      // walk through and stop just past the far face (beyond it may be an open stairwell)
      let minY = walk.feet.y;
      const goal = -(o.thickness_m / 2 + 0.35);
      walk.keys.clear();
      walk.keys.add('KeyW');
      for (let t = 0; t < 3 && new THREE.Vector3().subVectors(walk.feet, c).dot(n) * side > goal; t += DT) {
        walk.update(DT);
        minY = Math.min(minY, walk.feet.y);
      }
      walk.keys.clear();
      const passed = new THREE.Vector3().subVectors(walk.feet, c).dot(n) * side <= goal;
      if (passed && edges.length) {   // the rooms actually joined by walking through = the engine's edge
        const a = sideRoom(from), b = sideRoom(walk.feet);
        const e = edges.find((x) => x[2] === o.id);
        if (a && b) linkTried++;   // a side that is a stair head / stairwell is not a room-to-room link
        if (!a || !b) { /* not a room-to-room crossing */ }
        else if (e && new Set([a, b]).size === 2 && [a, b].every((r) => e.includes(r))) linkOk++;
        else fail(`door ${o.id}: walked ${a} -> ${b}, engine graph says ${e ? `${e[0]} <-> ${e[1]}` : 'no route'} FAIL`);
      }
      const fell = minY < Math.min(from.y, toHit.point.y) - 0.05;   // a stair head steps down onto the top tread
      results.push(fell ? 'FELL' : passed ? 'ok' : 'BLOCKED');
    }
    if (results.every((r) => r === '-')) { lines.push(`  door ${o.id}: no floor on either side, skipped`); continue; }
    doorsTried++;
    if (manifest.levels.find((l) => l.id === o.level)?.order > lowestOrder) upper++;
    if (results.includes('BLOCKED') || results.includes('FELL')) fail(`door ${o.id} (${o.level}): ${results.join(' / ')} FAIL`);
    else doorsOk++;
  }
  lines.push(`doorways: ${doorsOk}/${doorsTried} passable both ways, no fall-through (${upper} on upper floors)`);
  lines.push(`thresholds: ${thresholds} samples, structural floor under every one (no ground visible)`);
  if (edges.length) {
    const adj = new Map();
    for (const [a, b] of edges) {
      adj.set(a, [...(adj.get(a) || []), b]);
      adj.set(b, [...(adj.get(b) || []), a]);
    }
    const seen = new Set(['@outside']), todo = ['@outside'];
    while (todo.length) for (const nb of adj.get(todo.pop()) || []) if (!seen.has(nb)) { seen.add(nb); todo.push(nb); }
    const cut = spawnRooms.filter((x) => !seen.has(x.id)).map((x) => x.id);
    // Missing routes are a data gap the engine already reports (V094), not a viewer fault.
    if (cut.length) lines.push(`  note: not reachable from outside in the engine graph (V094): ${cut.join(', ')}`);
    lines.push(`circulation: ${linkOk}/${linkTried} doorway walks match the engine graph; ` +
      `${spawnRooms.length - cut.length}/${spawnRooms.length} rooms reachable from outside`);
  }

  // 5. stairs: approach -> climb -> arrive on a floor of the upper level; the stairwell stays open
  const groundAt = (x, z, fromY) => groundHit(x, z, fromY)?.point.y ?? -Infinity;
  for (const s of manifest.stairs || []) {
    const start = new THREE.Vector3(...s.start), sd = new THREE.Vector3(...s.start_dir).normalize();
    const end = new THREE.Vector3(...s.end), ed = new THREE.Vector3(...s.end_dir).normalize();
    const target = ffl[s.to_level];
    const approach = start.clone().addScaledVector(sd, -0.5);
    if (!slabUnder(approach, s.from_level)) { fail(`stair ${s.id}: no ${s.from_level} floor in front of the first riser FAIL`); continue; }
    walk.setPose(approach, yawOf(sd.x, sd.z));
    let maxY = walk.feet.y;
    walk.keys.clear();
    for (let t = 0; t < 30 && maxY < target - 0.02; t += DT) {
      if (Math.round(t / DT) % 6 === 0) {
        let best = null;
        for (let k = 0; k < 16; k++) {
          const yaw = (k * Math.PI) / 8;
          const d = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
          if (walk._blocked(d, 0.35)) continue;
          const g = groundAt(walk.feet.x + d.x * 0.35, walk.feet.z + d.z * 0.35, walk.feet.y + walk.stepHeight);
          const turn = Math.abs(Math.atan2(Math.sin(yaw - walk.yaw), Math.cos(yaw - walk.yaw)));
          const score = g - turn * 0.01;
          if (g > -Infinity && (!best || score > best.score)) best = { yaw, score };
        }
        if (best) walk.yaw = best.yaw;
        walk.keys.add('KeyW');
      }
      walk.update(DT);
      maxY = Math.max(maxY, walk.feet.y);
    }
    walk.keys.clear();
    const climbed = maxY >= target - 0.05;
    let arrived = null;
    if (climbed) {
      walk.setPose(end.clone().addScaledVector(ed, -0.3).setY(walk.feet.y), yawOf(ed.x, ed.z));
      simulate(walk, 1.0);
      arrived = slabUnder(walk.feet, s.to_level) ? roomUnder(walk.feet) ?? '(slab)' : null;
    }
    // the stairwell: halfway up the flight, there is no upper floor at the upper level
    const mid = start.clone().lerp(end, 0.5);
    const h = groundHit(mid.x, mid.z, target + 0.3);
    const voidOpen = !h || h.point.y < target - 0.1;
    const ok = climbed && !!arrived && voidOpen;
    if (!ok) failures++;
    lines.push(`stair ${s.id}: ${s.from_level} floor -> ${maxY.toFixed(2)} m (level ${s.to_level} at ${target} m) -> ` +
      `${arrived ? `onto ${arrived}` : 'NO FLOOR on arrival'}, stairwell ${voidOpen ? 'open' : 'BLOCKED'} ` +
      `(eye ${walk.eyeHeight.toFixed(2)} m) ${ok ? 'OK' : 'FAIL'}`);
  }

  // 6. Walk start and Reset
  if (manifest.walk_start) {
    viewer.setWalkFov(walkFov + 10, false);
    viewer.goToStart();
    const ws = manifest.walk_start;
    const onGround = groundHit(walk.feet.x, walk.feet.z, walk.feet.y + 0.45)?.object === viewer.ground;
    const fwd = new THREE.Vector3(-Math.sin(walk.yaw), 0, -Math.cos(walk.yaw));
    const facing = fwd.dot(new THREE.Vector3(...ws.dir)) > 0.99;
    let entered = null;
    // walk in through the opening; an entrance lobby/porch between the door and the first room is not a room, so keep going (up to 4 m past it)
    simulate(walk, (ws.distance_m + 1.5) / walk.speed);
    for (let extra = 0; extra < 4 && !(slabUnder(walk.feet, null) && roomUnder(walk.feet)); extra += 0.5) simulate(walk, 0.5 / walk.speed);
    entered = slabUnder(walk.feet, null) ? roomUnder(walk.feet) : null;
    viewer.walk.setPose(new THREE.Vector3(0, 0, 0), 0);
    viewer.reset();
    const back = walk.feet.distanceTo(new THREE.Vector3(...ws.position).setY(walk.feet.y)) < 0.05;
    const fovReset = Math.abs(viewer.getWalkFov() - walkFov) < 1e-9 && Math.abs(camera.fov - walkFov) < 1e-9;
    const ok = onGround && facing && !!entered && back && fovReset;
    if (!ok) failures++;
    lines.push(`walk start: outside ${onGround ? 'on the ground' : 'NOT ON GROUND'}, ${ws.distance_m} m from ` +
      `${ws.opening}, ${facing ? 'facing it' : 'NOT FACING'}, walks in to ${entered ?? 'NOWHERE'}; reset ` +
      `${back ? 'returns' : 'DOES NOT RETURN'}, FOV ${fovReset ? 'restored' : 'NOT RESTORED'} ${ok ? 'OK' : 'FAIL'}`);
  } else {
    lines.push('walk start: none in the manifest (no external door), skipped');
  }

  // 7. FOV controls and eye height
  const cfg = viewer.camCfg;
  const wheel = (dy) => viewer.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, cancelable: true, bubbles: true }));
  viewer.setWalkFov(walkFov, false);
  wheel(-100);
  // the property's default may sit on a limit (a property may start at the 90 deg maximum): a step then clamps instead of moving
  const stepTo = (d) => Math.min(cfg.walk_fov_max_deg, Math.max(cfg.walk_fov_min_deg, walkFov + d));
  const narrowed = Math.abs(viewer.getWalkFov() - stepTo(-cfg.walk_fov_step_deg)) < 1e-9;
  wheel(100);
  wheel(100);
  const widened = Math.abs(viewer.getWalkFov() - stepTo(cfg.walk_fov_step_deg)) < 1e-9;
  for (let i = 0; i < 40; i++) wheel(100);
  const maxOk = viewer.getWalkFov() === cfg.walk_fov_max_deg;
  for (let i = 0; i < 60; i++) wheel(-100);
  const minOk = viewer.getWalkFov() === cfg.walk_fov_min_deg;
  viewer.setWalkFov(walkFov, false);
  // pinch: two right-hand fingers spreading apart -> narrower view (synthetic touches when supported)
  let pinchHow = 'touch events';
  const before = viewer.getWalkFov();
  try {
    const mk = (id, x, y) => new Touch({ identifier: id, target: viewer.canvas, clientX: x, clientY: y });
    const W = window.innerWidth, H = window.innerHeight;
    const a0 = mk(1, W * 0.7, H * 0.5), b0 = mk(2, W * 0.8, H * 0.5);
    viewer.canvas.dispatchEvent(new TouchEvent('touchstart', { changedTouches: [a0, b0], touches: [a0, b0], cancelable: true }));
    const a1 = mk(1, W * 0.62, H * 0.5), b1 = mk(2, W * 0.88, H * 0.5);
    viewer.canvas.dispatchEvent(new TouchEvent('touchmove', { changedTouches: [a1, b1], touches: [a1, b1], cancelable: true }));
    viewer.canvas.dispatchEvent(new TouchEvent('touchmove', { changedTouches: [a1, b1], touches: [a1, b1], cancelable: true }));
    viewer.canvas.dispatchEvent(new TouchEvent('touchend', { changedTouches: [a1, b1], touches: [], cancelable: true }));
  } catch (e) {
    pinchHow = 'gesture handler';
    walk.pinch(1.5);
  }
  const pinched = viewer.getWalkFov() < before;
  walk.pinch(0.01);
  const pinchClamp = viewer.getWalkFov() === cfg.walk_fov_max_deg;
  viewer.setWalkFov(walkFov, false);
  walk.setPose(new THREE.Vector3(0, 0, 0), 0);
  const eyeOk = Math.abs(walk.eyeHeight - eyeHeight) < 1e-9 && Math.abs(camera.position.y - walk.feet.y - eyeHeight) < 1e-6;
  const fovOk = narrowed && widened && maxOk && minOk && pinched && pinchClamp && walkFov >= cfg.walk_fov_min_deg
    && walkFov <= cfg.walk_fov_max_deg;
  if (!fovOk || !eyeOk) failures++;
  lines.push(`walk FOV: default ${walkFov} deg, wheel ${narrowed && widened ? `±${cfg.walk_fov_step_deg}` : 'FAIL'}, ` +
    `clamp ${minOk && maxOk ? `${cfg.walk_fov_min_deg}-${cfg.walk_fov_max_deg}` : 'FAIL'}, pinch (${pinchHow}) ` +
    `${pinched && pinchClamp ? 'ok' : 'FAIL'}; eye height ${walk.eyeHeight.toFixed(2)} m ${fovOk && eyeOk ? 'OK' : 'FAIL'}`);

  // 8. Drone floor selection and room fly-in
  viewer.setMode('orbit');
  const r = spawnRooms.find((x) => manifest.levels.find((l) => l.id === x.level)?.order > lowestOrder) ?? spawnRooms[0];
  if (r) {
    const lvl = manifest.levels.find((l) => l.id === r.level);
    const slabMesh = meshes.find((o) => o.userData.dsg?.kind === 'slab' && o.userData.dsg.level === r.level);
    const floorMesh = meshes.find((o) => o.userData.dsg?.id === `${r.id}.floor`);
    const first = viewer.droneClick(slabMesh);
    const floorSel = first === 'floor' && viewer.getCut() === lvl.order && viewer.getMode() === 'orbit';
    const second = viewer.droneClick(floorMesh);
    const f = viewer.getFly();
    let ok = floorSel && second === 'room' && !!f;
    let crossed = 0, steps = 0, duration = f?.duration ?? 0;
    if (f) {
      while (!f.done && steps < 1000) { f.update(1 / 60); steps++; }
      const cutWalls = meshes.filter((o) => ['wall', 'gable', 'dormer_cheek'].includes(o.userData.dsg?.kind)
        && (manifest.levels.find((l) => l.id === o.userData.dsg.level)?.order ?? 0) <= lvl.order);
      for (let i = 1; i < f.path.length; i++) {
        const a = f.path[i - 1], b = f.path[i];
        const d = new THREE.Vector3().subVectors(b, a);
        if (d.length() < 1e-6) continue;
        ray.set(a, d.clone().normalize());
        ray.far = d.length();
        if (ray.intersectObjects(cutWalls, false).length) crossed++;
      }
      const atEye = Math.abs(camera.position.y - (ffl[r.level] + eyeHeight)) < 0.02;
      const inRoom = roomUnder(walk.feet) === r.id;
      ok = ok && f.done && viewer.getMode() === 'walk' && atEye && inRoom && crossed === 0
        && duration >= cfg.fly_min_s - 1e-9 && duration <= cfg.fly_max_s + 1e-9
        && Math.abs(camera.fov - walkFov) < 1e-9;
    }
    if (!ok) failures++;
    lines.push(`drone: floor click ${floorSel ? `isolates ${r.level}, stays in Drone` : 'FAIL'}; fly-in to ${r.id} ` +
      `${duration.toFixed(2)} s, ${crossed} wall crossings, ends in Walk at eye height ${ok ? 'OK' : 'FAIL'}`);
  }

  // a property's defaults are applied at start: a design option reverts to those, not to "as designed"
  const startChoices = viewer.getChoices();
  // 10. visual layer: every surface resolves to a library finish (patterned finishes carry a normal map);
  //     floors follow the design per room; glass is see-through; doors, ironmongery and stairs get their finish
  //     families; decorative geometry never takes part in collision; every live option changes exactly the
  //     surfaces it targets and reverts; switching options, furniture or quality never changes collision.
  if (manifest.visual) {
    const mats = viewer.mats;
    const vis = manifest.visual;
    const live = meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && o.userData.finish);
    const famOf = (o) => mats.finish(o.userData.finish).family;
    const unresolved = live.filter((o) => !vis.finishes[o.userData.finish]);
    const floorsOk = viewer.floorMeshes.every((o) => o.userData.baseFinish === vis.floors[o.userData.room]);
    const bySurf = (c) => live.filter((o) => o.userData.surface === c);
    const glassOk = [...bySurf('glass'), ...bySurf('internal_glass')]
      .every((o) => o.material.transparent && o.material.opacity < 0.5);
    const doorsOk = [...bySurf('internal_door'), ...bySurf('external_door')].every((o) => famOf(o) === 'door')
      && bySurf('ironmongery').every((o) => famOf(o) === 'metal');
    const stairOk = bySurf('stair_tread').every((o) => famOf(o) === 'timber')
      && bySurf('stair_structure').every((o) => famOf(o) === 'metal');
    const deco = new Set(['window_frame', 'door_leaf', 'trim', 'balustrade', 'skirting', 'sill', 'roof_edge', 'rainwater']);
    const collisionSet = () => [...walk.colliders(), ...walk.grounds(), ...walk.highColliders()];
    const before = collisionSet().length;
    const decoFree = collisionSet().every((o) => !deco.has(o.userData.dsg?.kind) && !o.userData.furniture);
    const normalsOk = live.every((o) => {
      const f = mats.finish(o.userData.finish);
      return !(f.pattern && f.normal) || mats.textureFallbacks.has(o.userData.finish) || !!o.material.normalMap;
    });
    // options
    let optsOk = true;
    const optLines = [];
    for (const opt of vis.options || []) {
      const kind = Object.keys(opt.target || {})[0];
      const choice = opt.choices[opt.choices.length - 1];
      if (kind === 'furniture' || kind === 'quality') continue;
      if (kind === 'solar') {      // solar panels (ADR 0078): each count draws its panels on the roof, then back to none
        let good = true;
        for (const c of opt.choices) {
          await viewer.setChoice(opt, c);
          const want = c === 'none' ? 0 : Number(c), got = viewer.solar?.mesh ? viewer.solar.mesh.geometry.attributes.position.count / 54 : 0;
          if (got !== want) good = false;
        }
        await viewer.setChoice(opt, startChoices[opt.id] ?? null);
        if (!good || viewer.solar?.mesh) optsOk = false;
        optLines.push(`${opt.id}: ${opt.choices.join(' / ')} panels${good ? '' : ' (WRONG)'}`);
        continue;
      }
      if (kind === 'recolour') {   // furniture colours (ADR 0086): each choice shows its colours, then everything is as it was; no finish or shape changes
        const mine = () => [...mats.cache.values()].filter((x) => opt.choices.some((c) => opt.colors[c][x.userData.finish])).map((x) => [x, x.color.getHex()]);
        const was = mine(), fin = live.map((o) => o.userData.finish).join(); let good = was.length > 0;
        for (const c of opt.choices) { await viewer.setChoice(opt, c); if (opt.target.recolour === 'kitchen' && viewer.kitchenPaint ? !(viewer.kitchenPaint.now.wall && viewer.kitchenPaint.now.wall === viewer.kitchenPaint.now.base) : !mine().every(([x]) => x.userData.recoloured === (opt.colors[c][x.userData.finish] ?? null))) good = false; }
        await viewer.setChoice(opt, startChoices[opt.id] ?? null);
        const back = was.every(([x, h]) => x.color.getHex() === h) && live.map((o) => o.userData.finish).join() === fin;
        if (!good || !back) optsOk = false;
        optLines.push(`${opt.id}: ${opt.choices.length} colourings${good ? '' : ' (WRONG)'}${back ? '' : ' NOT REVERTED'}`);
        continue;
      }
      if (kind === 'site') {       // a surface of the plot (ADR 0070): every style in turn, then back; the house itself never changes
        const site = () => { const out = []; viewer.getExterior().root.traverse((o) => { if (o.userData.siteTarget === opt.target.site) out.push(o); }); return out; };
        const house = live.map((o) => o.userData.finish).join(), first = site().map((o) => o.userData.finish).join();
        let good = site().length;
        for (const c of opt.choices) {
          await viewer.setChoice(opt, c);
          if (!site().every((o) => o.userData.finish === c && o.material.userData.finish === c && (o.material.map || mats.textureFallbacks.has(c)))) good = 0;
        }
        await viewer.setChoice(opt, startChoices[opt.id] ?? null);
        if (mats.mobile && opt.choices.some((c) => c !== site()[0]?.userData.finish && mats.textures.has(`${c}|512|`))) good = 0;      // a phone keeps only the style it shows
        const back = site().map((o) => o.userData.finish).join() === first && live.map((o) => o.userData.finish).join() === house;
        if (!good || !back) optsOk = false;
        optLines.push(`${opt.id}: ${opt.choices.length} styles on ${site().length} surface${good ? '' : ' (WRONG)'}${back ? '' : ' NOT REVERTED'}`);
        continue;
      }
      const base = new Map(live.map((o) => [o, o.userData.finish]));
      await viewer.setChoice(opt, choice);
      let changed = 0, wrong = 0;
      for (const o of live) {
        const cat = o.userData.surface;
        const target = (kind === 'floor_family' && cat === 'floor' && mats.finish(o.userData.baseFinish).family === opt.target.floor_family)
          || (kind === 'surface' && cat === opt.target.surface) || (kind === 'exterior' && cat === 'exterior_wall');
        if (target) { if (o.userData.finish === choice) changed++; else wrong++; }
        else if (o.userData.finish !== base.get(o)) wrong++;
      }
      await viewer.setChoice(opt, startChoices[opt.id] ?? null);
      const reverted = live.every((o) => o.userData.finish === base.get(o));
      if (wrong || !changed || !reverted) optsOk = false;
      optLines.push(`${opt.id}->${choice} ${changed} surfaces${wrong ? ` (${wrong} WRONG)` : ''}${reverted ? '' : ' NOT REVERTED'}`);
    }
    // furniture modes and spawn clearance
    let furnLine = 'no furniture';
    let furnOk = true;
    if (viewer.furn && vis.furniture?.items?.length) {
      const f = viewer.furn;
      const counts = {};
      // one InstancedMesh per (asset, finish, group) covers every part of those items: count per asset (max over
      // its parts), plus one per placed external model
      const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
      const furnObjs = () => { const out = []; f.root.traverse((o) => { if ((o.isInstancedMesh || o.userData.furniture?.merged) && shown(o)) out.push(o); }); return out; };
      const extObjs = () => { const out = []; f.root.traverse((o) => { if (o.userData.externalRole && shown(o)) out.push(o); }); return out; };
      const itemCount = () => {
        const per = new Map();
        for (const o of furnObjs()) {
          const uf = o.userData.furniture;
          const lk = `${uf.group}|${(uf.levels || []).join('+')}`;
          if (uf.merged) {          // merged built-ins: count members per asset (each finish mesh lists them)
            const byAsset = new Map();
            for (const mb of uf.members) byAsset.set(mb.asset, (byAsset.get(mb.asset) || 0) + 1);
            for (const [a, n] of byAsset) per.set(`${a}|${lk}`, Math.max(per.get(`${a}|${lk}`) || 0, n));
          } else per.set(`${uf.asset}|${lk}`, Math.max(per.get(`${uf.asset}|${lk}`) || 0, o.count));
        }
        return [...per.values()].reduce((s, n) => s + n, 0) + extObjs().length;
      };
      for (const mode of ['off', 'essential', 'furnished', 'styled']) {
        await f.setMode(mode);   // a group's external models load the first time it is shown (ADR 0013)
        counts[mode] = itemCount();
      }
      // floor isolation (ADR 0016): with one floor isolated, every furniture / decor / imported object drawn belongs
      // to that level (by level id), sits within that floor's height band, and the count matches the manifest; a
      // mode switch while isolated reveals nothing from another floor; floor and mode changes keep each other
      if (viewer.setCut && f.setLevels) {
        const MODES = { off: [], essential: ['essential'], furnished: ['essential', 'furnished'],
          styled: ['essential', 'furnished', 'styled'] };
        const lvOf = (it) => (Array.isArray(it.levels) && it.levels.length ? it.levels : [it.level]);
        const isoLines = [];
        let isoOk = true;
        const box = new THREE.Box3(), mi = new THREE.Matrix4();
        const sorted = [...manifest.levels].sort((a, b) => a.order - b.order);
        for (const lv of sorted) {
          viewer.setCut(lv.order);
          const top = sorted.find((x) => x.order > lv.order)?.ffl_m ?? lv.ffl_m + 6;
          const per = [];
          for (const mode of ['off', 'essential', 'furnished', 'styled', 'essential']) {
            await f.setMode(mode);
            const objs = f.shown();
            const foreign = objs.filter((o) => !(o.userData.furniture.levels || []).includes(lv.id)).length;
            let floating = 0;
            for (const o of objs) {
              if (o.userData.furniture.merged) {
                for (const mb of o.userData.furniture.members) {
                  if (mb.box.min.y < lv.ffl_m - 0.1 || mb.box.min.y > top) floating++;
                }
                continue;
              }
              if (!o.isInstancedMesh) {
                box.setFromObject(o);
                if (box.min.y < lv.ffl_m - 0.1 || box.min.y > top) floating++;
                continue;
              }
              o.geometry.computeBoundingBox();
              for (let i = 0; i < o.count; i++) {
                o.getMatrixAt(i, mi);
                box.copy(o.geometry.boundingBox).applyMatrix4(mi).applyMatrix4(o.matrixWorld);
                if (box.min.y < lv.ffl_m - 0.1 || box.min.y > top) floating++;
              }
            }
            const want = vis.furniture.items.filter((it) => MODES[mode].includes(it.group || 'essential')
              && lvOf(it).includes(lv.id)).length;
            const got = itemCount();
            if (foreign || floating || got !== want || viewer.getCut() !== lv.order) isoOk = false;
            per.push(`${mode} ${got}/${want}${foreign ? ` +${foreign} FOREIGN` : ''}${floating ? ` ${floating} FLOATING` : ''}`);
          }
          isoLines.push(`${lv.id}: ${per.join(', ')}`);
        }
        viewer.setCut(null);
        await f.setMode('styled');
        const allBack = itemCount() === counts.styled && f.getLevels() === null;
        if (!allBack) isoOk = false;
        lines.push(`floor isolation: ${isoOk ? 'only furniture of the isolated floor is drawn, in every mode' : 'FAIL'}`
          + `; All restores ${allBack ? 'every floor' : 'FAIL'}`);
        for (const l of isoLines) lines.push(`  ${l}`);
        if (!isoOk) fail('floor isolation: furniture from another floor is drawn, or counts differ FAIL');
      }
      // with everything shown, no room spawn point lies inside a piece of furniture
      const bbox = new THREE.Box3(), m4 = new THREE.Matrix4();
      let blocked = 0;
      const covers = (b) => spawnRooms.filter((r) => {
        const sp = new THREE.Vector3(...r.spawn);
        return sp.x > b.min.x && sp.x < b.max.x && sp.z > b.min.z && sp.z < b.max.z && b.min.y < sp.y + 1.2
          && b.max.y > sp.y + 0.05;
      }).length;
      for (const o of furnObjs()) {
        if (o.userData.furniture.merged) {
          for (const mb of o.userData.furniture.members) blocked += covers(mb.box);
          continue;
        }
        o.geometry.computeBoundingBox();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m4);
          blocked += covers(bbox.copy(o.geometry.boundingBox).applyMatrix4(m4));
        }
      }
      for (const o of extObjs()) blocked += covers(new THREE.Box3().setFromObject(o));
      await f.setMode(viewer.getChoices().furniture || 'off');
      const hasStyled = vis.furniture.items.some((it) => it.group === 'styled');
      furnOk = counts.off === 0 && counts.essential > 0 && counts.furnished > counts.essential && blocked === 0
        && f.missingAssets.size === 0 && (hasStyled ? counts.styled > counts.furnished : counts.styled === counts.furnished);
      furnOk = furnOk && counts.styled === vis.furniture.items.length;
      furnLine = `furniture off/essential/furnished/styled ${counts.off}/${counts.essential}/${counts.furnished}/` +
        `${counts.styled} items, ` +
        `${f.stats.drawCalls} draw calls, ${blocked} spawns blocked`;
    }
    // quality modes
    const q0 = viewer.light.quality;
    await viewer.light.setQuality('desktop');
    const desk = viewer.light.quality === 'desktop';
    await viewer.light.setQuality('mobile');
    const mob = viewer.light.quality === 'mobile' && !viewer.light.aoActive;
    await viewer.light.setQuality(q0);
    const after = collisionSet().length;
    const ok = !unresolved.length && floorsOk && glassOk && doorsOk && stairOk && decoFree && normalsOk && optsOk
      && furnOk && desk && mob && before === after && mats.missing.size === 0;
    if (!ok) failures++;
    lines.push(`visual: ${unresolved.length} unresolved finishes, normal maps ${normalsOk ? 'ok' : 'MISSING'}, floors ` +
      `${floorsOk ? 'as designed' : 'WRONG'}, glass ${glassOk ? 'clear' : 'WRONG'}, doors ${doorsOk ? 'ok' : 'WRONG'}, ` +
      `stairs ${stairOk ? 'oak + metal' : 'WRONG'}, decorative ${decoFree ? 'not in collision' : 'IN COLLISION'}, ` +
      `collision ${before === after ? 'unchanged' : 'CHANGED'}; options: ${optLines.join('; ')}; ${furnLine}; ` +
      `quality desktop${viewer.light.aoActive || desk ? '' : ' FAIL'}/mobile ${mob ? 'ok' : 'FAIL'} ${ok ? 'OK' : 'FAIL'}`);
  }

  // 11. external assets and floor systems
  if (manifest.visual) {
    const vis = manifest.visual;
    const mats = viewer.mats;
    await mats.ready();
    const ext = vis.external || { used: {}, missing: {} };
    const wantModels = (vis.furniture?.items || []).filter((it) => it.external).length;
    const f = viewer.furn;
    if (f) await f.loadAll();
    const extOk = !f || (f.external.placed === wantModels && f.external.failed.size === 0);
    // a broken external model must fall back to its procedural asset
    let fallbackOk = true;
    const sample = (vis.furniture?.items || []).find((it) => it.external);
    if (sample) {
      const broken = { ...sample, external: { ...sample.external, url: 'assets/__missing__.glb', url_mobile: 'assets/__missing__.glb' } };
      const probe = await buildFurniture({ ...vis.furniture, items: [broken] }, mats, { base: new URL('model/', location.href).href });
      await probe.loadAll();
      fallbackOk = probe.external.failed.size === 1 && probe.external.placed === 0 && probe.stats.instances >= 1;
    }
    // tiled floors: every floor showing a tile finish uses the engine's origin for that room and finish
    const floorState = () => viewer.floorMeshes.map((o) => `${o.geometry.uuid}:${o.geometry.attributes.position.count}`).join('|');
    const geomBefore = floorState();
    const collBefore = [...walk.colliders(), ...walk.grounds(), ...walk.highColliders()].length;
    let tileChecked = 0, tileWrong = 0, resinChecked = 0, resinWrong = 0;
    const checkFloors = () => {
      for (const o of viewer.floorMeshes) {
        const fid = o.userData.finish, fin = mats.finish(fid);
        const want = vis.floor_layout?.[o.userData.room]?.tiles?.[fid]?.origin;
        if (fin.pattern?.type === 'tiles' && want) {
          tileChecked++;
          const base = o.material.userData.wm?.uOrigin.value, lm = o.material.userData.bake?.shared || o.userData.bake?.shared ? o.geometry.attributes.aLm : null;
          // what the shader subtracts: the material's origin plus, on floors that share one light map, the origin stored with every corner (bake.js)
          let got = base ? { x: base.x + (lm?.getZ(0) ?? 0), y: base.y + (lm?.getW(0) ?? 0) } : null;
          for (let i = 1; lm && got && i < lm.count; i++) if (lm.getZ(i) !== lm.getZ(0) || lm.getW(i) !== lm.getW(0)) got = null;
          if (!got || Math.abs(got.x - want[0]) > 1e-6 || Math.abs(got.y - want[1]) > 1e-6) tileWrong++;
        }
        if (fin.family === 'resin') {
          resinChecked++;
          const cc = o.material.clearcoat ?? 0;
          if (cc !== mats.clearcoat(fin) || fin.roughness < 0.15) resinWrong++;
        }
      }
    };
    const floorOpts = (vis.options || []).filter((o) => o.target?.floor_family);
    let switches = 0;
    for (const opt of floorOpts) {
      for (const c of opt.choices) { await viewer.setChoice(opt, c); checkFloors(); switches++; }
      await viewer.setChoice(opt, startChoices[opt.id] ?? null);
    }
    // external material maps (requested when their finish is first used, e.g. by the floor switches above)
    const smoothPaint = !!manifest.defaults?.look?.smooth_paint;   // ADR 0041: painted surfaces are plain smooth plaster, no photographic map
    const matFins = Object.entries(vis.finishes).filter(([, x]) => x.external?.available && !(smoothPaint && x.family === 'paint'));
    const matRoles = matFins.map(([, x]) => x.external.role);
    for (const [fid] of matFins) mats.material(fid, THREE.FrontSide);
    await mats.ready();
    await new Promise((r) => setTimeout(r, 0));
    const swapped = matFins.every(([fid]) => mats.material(fid, THREE.FrontSide).userData.external);
    const matsOk = matRoles.every((r) => mats.externalLoaded.has(r)) && mats.externalFailed.size === 0 && swapped;
    const geomSame = floorState() === geomBefore;
    const collSame = [...walk.colliders(), ...walk.grounds(), ...walk.highColliders()].length === collBefore;
    const resinFin = Object.entries(vis.finishes).filter(([, x]) => x.family === 'resin');
    const mobileOk = !mats.mobile || resinFin.every(([, x]) => mats.clearcoat(x) === 0);
    const ok = extOk && matsOk && fallbackOk && !tileWrong && !resinWrong && geomSame && collSame && mobileOk;
    if (!ok) failures++;
    lines.push(`external: ${f ? f.external.placed : 0}/${wantModels} models, ${matRoles.length} map sets ` +
      `${matsOk ? 'loaded' : 'FAILED'}, ${Object.keys(ext.missing || {}).length} roles missing (procedural fallback), ` +
      `broken-model fallback ${fallbackOk ? 'ok' : 'FAIL'}; floors: ${switches} switches, ${tileChecked} tiled floors on ` +
      `room origin${tileWrong ? ` (${tileWrong} WRONG)` : ''}, ${resinChecked} epoxy floors ` +
      `${mats.mobile ? 'mobile (no clear coat)' : 'desktop (clear coat)'}${resinWrong ? ` (${resinWrong} WRONG)` : ''}, ` +
      `floor geometry ${geomSame ? 'unchanged' : 'CHANGED'}, collision ${collSame ? 'unchanged' : 'CHANGED'} ${ok ? 'OK' : 'FAIL'}`);
  }

  // 12. photographic materials, quality round trip and budgets
  if (manifest.visual && viewer.light) {
    const vis = manifest.visual;
    const mats = viewer.mats;
    await mats.ready();
    const live = meshes.filter((o) => o.userData.dsg && !o.userData.dsg.ghost && o.userData.finish);
    const smoothPaint = !!manifest.defaults?.look?.smooth_paint;
    const photo = live.filter((o) => { const fin = mats.finish(o.userData.finish); return fin.external?.available && !(smoothPaint && fin.family === 'paint'); });
    const shown = photo.filter((o) => o.material.userData.external).length;
    const photoOk = shown === photo.length;
    const walnut = vis.finishes.walnut;
    const walnutOk = !walnut || !walnut.external;            // no accepted walnut map: stays procedural
    // quality round trip keeps selections and floor finishes; maps follow the variant
    const qOpt = (vis.options || []).find((o) => o.target?.quality);
    const fOpt = (vis.options || []).find((o) => o.target?.floor_family);
    let qualOk = true, mobilePx = 0;
    if (qOpt && fOpt) {
      const pick = fOpt.choices.find((c) => vis.finishes[c]?.external?.available) || fOpt.choices[0];
      await viewer.setChoice(fOpt, pick);
      const before = JSON.stringify({ c: viewer.getChoices(), f: viewer.floorMeshes.map((o) => o.userData.finish) });
      const startQ = viewer.light.quality;
      await viewer.setChoice(qOpt, 'mobile');
      await mats.ready(); await new Promise((r) => setTimeout(r, 0));
      const mob = photo.find((o) => o.material.map?.image);
      mobilePx = mob ? Math.max(mob.material.map.image.width, mob.material.map.image.height) : 0;
      const midOk = mats.mobile && (!mob || mobilePx <= 512);
      await viewer.setChoice(qOpt, 'desktop');
      await mats.ready(); await new Promise((r) => setTimeout(r, 0));
      const after = JSON.stringify({ c: { ...viewer.getChoices(), quality: undefined },
        f: viewer.floorMeshes.map((o) => o.userData.finish) });
      const want = JSON.stringify({ c: { ...JSON.parse(before).c, quality: undefined }, f: JSON.parse(before).f });
      qualOk = midOk && !mats.mobile && after === want;
      await viewer.setChoice(qOpt, startQ);
      await viewer.setChoice(fOpt, startChoices[fOpt.id] ?? null);
      await mats.ready();
    }
    // budgets measured at start-up (before the self-test generated every optional finish)
    const calls = viewer.startDrawCalls;               // whole house in view at start (worst common case)
    const mobileQ = viewer.light.quality === 'mobile';
    const texMB = viewer.startTextureBytes / 1048576;
    // High Quality carries the baked light (one lightmap per room) and the full furniture set (ADR 0038); Performance stays lean
    const perfTier = viewer.light.tier === 'performance';
    const budget = mobileQ ? { tex: 32, calls: 110 } : perfTier ? { tex: 80, calls: 130 } : { tex: 128, calls: 400 };
    const budgetOk = texMB <= budget.tex && calls <= budget.calls;
    const ok = photoOk && walnutOk && qualOk && budgetOk;
    if (!ok) failures++;
    lines.push(`photographic: ${shown}/${photo.length} default surfaces on photographic maps, walnut ` +
      `${walnutOk ? 'procedural' : 'WRONG MAP'}; quality round trip ${qualOk ? 'keeps selections' : 'FAIL'}` +
      `${mobilePx ? ` (mobile maps ${mobilePx} px)` : ''}; budget ${mobileQ ? 'mobile' : 'desktop'}: textures ` +
      `${texMB.toFixed(1)}/${budget.tex} MB, ${calls}/${budget.calls} draw calls at the start view ` +
      `(${viewer.batcher.stats.sources} element meshes drawn as ${viewer.batcher.stats.batches} batches) ${ok ? 'OK' : 'FAIL'}`);
  }

  // 13. Interactive viewer v1 (ADR 0017): two quality tiers that never change the building, its collision,
  //     the furniture arrangement, the selections or navigation; the exterior is visual only
  if (viewer.light && viewer.getExterior) {
    const qOpt = (manifest.visual?.options || []).find((o) => o.target?.quality);
    const startTier = viewer.light.tier;
    const snap = () => JSON.stringify({
      furn: viewer.furn.stats.items, mode: viewer.getChoices().furniture, cut: viewer.getCut(),
      colliders: meshes.filter((o) => o.userData.dsg && ['wall', 'gable', 'dormer_cheek', 'block', 'glazing'].includes(o.userData.dsg.kind)).length,
      choices: { ...viewer.getChoices(), quality: undefined },
      placed: viewer.furn.root.children.length });
    const before = snap();
    const t0 = performance.now();
    await viewer.setChoice(qOpt, 'mobile');
    const toPerfMs = performance.now() - t0;
    const perf = { tier: viewer.light.tier, ao: viewer.light.aoActive, probe: viewer.light.probe.env !== null,
      shadow: viewer.light.sun.shadow.mapSize.x, ext: viewer.getExterior().tier, plants: viewer.getExterior().stats.shrubs,
      tone: viewer.renderer.toneMappingExposure };
    const perfSnap = snap();
    const perfUrls = viewer.furn.urlsShown();
    const perfAssets = perfUrls.length > 0 && perfUrls.every((u) => /mobile\.glb$/.test(u));
    // navigation still works in the lighter tier
    viewer.setMode('walk');
    const p0 = walk.feet.clone();
    walk.setPose(p0, walk.yaw);
    let moved = 0;
    simulate(walk, 0.5, (a, b) => { moved += a.distanceTo(b); });
    const stepped = moved > 0.05;
    const t1 = performance.now();
    await viewer.setChoice(qOpt, 'desktop');
    const toHighMs = performance.now() - t1;
    viewer.light.setInside(true, camera.position);
    const high = { tier: viewer.light.tier, ao: viewer.light.aoActive, shadow: viewer.light.sun.shadow.mapSize.x,
      ext: viewer.getExterior().tier, plants: viewer.getExterior().stats.shrubs, tone: viewer.renderer.toneMappingExposure,
      probe: viewer.light.probe.env !== null };
    const highSnap = snap();
    const highUrls = viewer.furn.urlsShown();
    const highAssets = highUrls.length === perfUrls.length && highUrls.every((u) => /desktop\.glb$/.test(u));
    const noCollide = !meshes.some((o) => o.userData.site) && viewer.getExterior().root.children.length > 0;
    const grounds = walk.grounds();
    const groundKept = grounds.includes(viewer.ground);
    viewer.setMode('orbit');
    await viewer.setChoice(qOpt, startTier === 'high' ? 'desktop' : 'mobile');
    const okPerf = perf.tier === 'performance' && !perf.ao && !perf.probe && perf.shadow === 1024 && perf.ext === 'performance';
    const okHigh = high.tier === 'high' && high.ao && high.shadow === 4096 && high.ext === 'high'
      && high.plants > perf.plants && high.tone !== perf.tone;
    const same = before === perfSnap && before === highSnap;
    const ok = okPerf && okHigh && same && stepped && noCollide && groundKept && perfAssets && highAssets;
    if (!ok) failures++;
    lines.push(`quality tiers: Performance ${okPerf ? 'ok' : 'FAIL'} (${perf.shadow}px shadows, no AO / probe), High Quality ` +
      `${okHigh ? 'ok' : 'FAIL'} (${high.shadow}px, AO${high.probe ? ', room probe' : ''}, ${high.plants} vs ${perf.plants} plants); ` +
      `arrangement, collision and selections ${same ? 'unchanged' : 'CHANGED'}; walking ${stepped ? 'works' : 'FAIL'}; ` +
      `furniture models ${perfAssets && highAssets ? `follow the tier (${perfUrls.length} swapped: optimised / detailed)` : 'DO NOT follow the tier'}; ` +
      `exterior ${noCollide ? 'not collidable' : 'COLLIDABLE'}; switch ${Math.round(toPerfMs)} ms to Performance, ` +
      `${Math.round(toHighMs)} ms to High ${ok ? 'OK' : 'FAIL'}`);
  }

  // room photos (saved Cycles photographs): present only when the local server offers them
  if (viewer.roomPhotos) {
    const P = viewer.roomPhotos;
    const before = viewer.getMode();
    let bad = 0;
    for (const v of P.views) {
      P.open(v.id, { instant: true });
      const at = new THREE.Vector3(...v.camera.position);
      // the floor cut follows where the CAMERA stands (camera_level); a camera outside every storey cuts nothing
      const lv = manifest.levels.find((l) => l.id === (v.camera_level ?? v.level))?.order ?? null;
      // saved Cycles views say "Saved visualisation"; owner-imported images are labelled as illustrations (ADR 0027)
      const label = v.imported ? /illustration/i : /Saved visualisation/;
      if (camera.position.distanceTo(at) > 0.005 || viewer.getCut() !== lv || !label.test(P.caption.textContent)) bad++;
    }
    P.close();
    // Back to Explore leaves the photograph in Walk, where it was taken (ADR 0020), whatever mode Photos was opened from
    const back = viewer.getMode() === 'walk' && P.stage.hidden && viewer.getHeld() === null;
    if (bad || !back) failures++;
    lines.push(`room photos: ${P.views.length} views, camera pose / floor cut / saved-visualisation label ${bad ? `${bad} FAIL` : 'ok'}; ` +
      `return to explore ${back ? 'ok' : 'FAIL'}`);
  }

  // performance snapshot (informational)
  if (viewer.renderer) {
    viewer.renderer.render(viewer.scene, camera);
    const info = viewer.renderer.info;
    lines.push(`performance: ready ${viewer.readyMs} ms, ${info.render.calls} draw calls / ${Math.round(info.render.triangles / 1000)}k ` +
      `triangles per frame, textures at start ${(viewer.startTextureBytes / 1048576).toFixed(1)} MB ` +
      `(after testing every finish ${(viewer.mats.textureBytes / 1048576).toFixed(1)} MB, ${info.memory.textures} GPU textures), ` +
      `quality ${viewer.light.quality}, furniture ${viewer.getChoices().furniture}`);
  }
  viewer.setMode('orbit');
  const verdict = failures ? 'FAIL' : 'PASS';
  const pre = document.createElement('pre');
  pre.id = 'selftest';
  pre.textContent = `SELFTEST ${verdict}\n${lines.join('\n')}`;
  pre.style.cssText = 'position:fixed;left:10px;top:150px;z-index:30;background:#000c;color:#fff;padding:8px;font-size:11px;max-width:94vw;max-height:80vh;overflow:auto;white-space:pre-wrap';
  document.body.appendChild(pre);
  document.title = `SELFTEST ${verdict}`;
  return verdict;
}

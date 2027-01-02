// RN 101 3D HQ — Three.js scene (RN-OFFICE-003): exterior + three floors, built on demand. Everything is made from
// primitive geometry in code: no downloaded models, textures, fonts or images (asset list: office/3d/ASSETS.md).
// No shadows on any tier; the quality tier (lib/tier.mjs) sets pixel ratio, antialias and circle detail.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildFloor, disposeTree, visibleStats, TONE, GREY, PLACES } from './build.mjs';
import { createNav, VIEW_IDS, VIEW_LABEL, floorBase, TRANSITION_TOTAL_MS } from './floors.mjs';
import { selectTier, TIERS, pixelRatioFor, createFpsGovernor, segs } from './tier.mjs';
import { ASSET_FILES, FLOOR_AT, GLB_SEATS, GLB_LABELS, GLB_NPC, GLB_HOT, ARRIVE, bakeMerged, buildSign, cloneBody } from './assets.mjs';
import { frameFor, LABEL_MARGIN } from './frame.mjs';
import { buildGrid, findPath, nearestFree, createWalker, stepWalker } from './walk.mjs';
import { visitorFigure, poseWalk, poseReception } from './avatar.mjs';
import { avoidOverlap, farOffscreen, PRI } from './labels.mjs';

export { PLACES, VIEW_IDS, VIEW_LABEL };
function textSprite(text, { size = 64, color = '#1f2328', bg = 'rgba(255,255,255,0.92)', w = 512 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = size * 1.6;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color; g.font = `600 ${size}px -apple-system, "PingFang TC", "Noto Sans TC", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set(c.width / 160, c.height / 160, 1);
  return s;
}

export function createOffice(canvas, { onPick, onAction = null, onNear = null, search = location.search, assets = null, onAssetFallback = null } = {}) {
  const traits = {
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory, // undefined on Safari/Firefox: then only the other traits count
    screenWidth: Math.min(screen.width || innerWidth, innerWidth || screen.width),
    touch: navigator.maxTouchPoints > 0 || 'ontouchstart' in window,
  };
  const pick = selectTier(traits, search);
  let tier = pick.tier;
  const governor = createFpsGovernor({ tier });
  const dpr = window.devicePixelRatio || 1;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: TIERS[tier].antialias, powerPreference: 'low-power' });
  renderer.setPixelRatio(pixelRatioFor(tier, dpr));
  renderer.shadowMap.enabled = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef1f4);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb7a98f, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(6, 12, 8); scene.add(sun);

  const nav = createNav();
  const floors = {};          // id → buildFloor() result (ext always; 1F..3F while built)
  const slotAssets = new Map(); // slot → Object3D (attached by mountAsset)
  const facade = { gltf: null, pending: null }; // facade-sign-staff: sign (exterior) + figure bodies (2F)
  let lastModel = null;
  let handoffs = [];
  const ctx = () => ({ THREE, tier, label: textSprite });

  function mountAssets(f) {
    for (const [slot, o] of slotAssets) {
      const p = f.slots[slot];
      if (p && !o.parent) { o.position.set(p.x, p.y, p.z); f.group.add(o); }
    }
  }
  function ensure(id) {
    if (floors[id]) return floors[id];
    const f = buildFloor(id, ctx());
    f.group.position.y = floorBase(id);
    f.group.visible = false;
    scene.add(f.group);
    floors[id] = f;
    mountAssets(f);
    if (id === '2F') { dressSeats(f); applyModel(); }
    requestAssets(id, f);
    f.grid = null; // walkable area: derived on first use, again after a model is mounted
    return f;
  }
  function drop(id) {
    const f = floors[id];
    if (!f) return;
    for (const o of slotAssets.values()) if (o.parent === f.group) f.group.remove(o); // slot assets outlive the floor
    disposeTree(f.group);
    delete floors[id];
  }

  // ---- MAYA GLB works (RN-OFFICE-004). Loaded on demand, verified by the loader; any failure keeps the built-in
  // geometry. Nothing is fetched here: the loader does it (lib/assets.mjs) and remembers failures.
  const fallback = (file, r) => { if (onAssetFallback) onAssetFallback(file, r.reason); };
  function dropMeshes(list) {
    for (const o of list) { o.removeFromParent(); o.geometry?.dispose?.(); for (const m of [].concat(o.material ?? [])) { m.map?.dispose?.(); m.dispose?.(); } }
    list.length = 0;
  }
  function requestAssets(id, f) {
    if (!assets) return;
    const file = ASSET_FILES[id];
    assets.load(file).then((r) => {
      if (!r.ok) { fallback(file, r); return; }
      if (floors[id] !== f) return; // the floor was disposed while the file was loading
      if (id === 'ext') { facade.gltf = r.gltf; placeSign(f); if (floors['2F']) { dressSeats(floors['2F']); applyModel(); } return; }
      const baked = bakeMerged(THREE, mergeGeometries, r.gltf.scene);
      const at = FLOOR_AT[id];
      baked.position.set(at.x, at.y, at.z); baked.rotation.y = at.ry;
      dropMeshes(f.replaceable);       // the built-in furniture goes; lift frame, labels, figures and hit proxies stay
      f.group.add(baked);
      f.asset = baked;
      refit(id); // the mounted model is narrower than the built-in layout: tighten the default view if nobody moved the camera yet
      for (const [tag, pos] of Object.entries(GLB_LABELS[id] ?? {})) f.labels[tag]?.position.set(...pos); // labels follow their furniture
      const np = GLB_NPC[id];
      if (np && f.npc) { f.npc.position.set(np.x, 0, np.z); f.hot.reception.position.set(np.x, 0.9, np.z); }
      for (const [k, q] of Object.entries(GLB_HOT[id] ?? {})) f.hot[k]?.position.set(q.x, q.y, q.z);
      if (id === '2F') { seatOnDesks(f); dressSeats(f); applyModel(); }
      f.grid = null;
      if (me && nav.current === id) { if (me.fresh) place(id, me.entrance); else settle(f); if (follow) followCamera(); if (goal) visit(goal); }
    }).catch((e) => fallback(file, { reason: `ERROR ${e?.message ?? e}` }));
    if (id !== 'ext' && !facade.gltf && !facade.pending) facade.pending = assets.load(ASSET_FILES.ext); // figure bodies need the facade file too
    if (id === '2F' && facade.pending) facade.pending.then((r) => { if (r.ok && floors['2F'] === f) { facade.gltf = r.gltf; dressSeats(f); applyModel(); } });
  }
  // staff-floor.glb has its own desks: the six seat groups move onto them (status logic, picking and labels follow).
  function seatOnDesks(f) {
    for (const [seat, o] of Object.entries(f.seats ?? {})) {
      const p = GLB_SEATS[seat];
      if (!p) continue;
      o.group.position.set(p.x, 0, p.z); o.group.rotation.y = 0;
      o.fig.position.z = seat === 'NOVA' ? 0.9 : 1.0;
      if (p.screen) { o.screen.position.set(0, p.screen.y, p.screen.z); o.screen.scale.x = p.screen.sx; } else o.screen.position.set(0, 0.9, -0.17);
    }
  }
  function placeSign(f) {
    if (!facade.gltf || f.signAsset) return;
    const sign = buildSign(THREE, mergeGeometries, facade.gltf.scene);
    dropMeshes(f.sign);                 // built-in plate and its label
    f.group.add(sign);
    f.signAsset = sign;
  }
  // 2F figures: the `<seat>-body` subtree from the facade GLB replaces the primitive body, head and arms in place. The
  // marker, STOP sign, status colours and all motion stay the existing, status-driven code; the GLB's own animation
  // clips (glow, waiting) are never played — no animation player exists in this code.
  function dressSeats(f) {
    if (!facade.gltf || !f.seats) return;
    for (const [seat, o] of Object.entries(f.seats)) {
      if (o.dressed) continue;
      const b = cloneBody(THREE, facade.gltf.scene, seat);
      if (!b || !b.head || !b.armL || !b.armR) continue; // incomplete model → keep the built-in figure
      const u = o.fig.userData;
      for (const part of [...o.fig.children]) if (part !== u.marker) { o.fig.remove(part); part.traverse((x) => { x.geometry?.dispose?.(); for (const m of [].concat(x.material ?? [])) m.dispose?.(); }); }
      o.fig.add(b.node);
      const mat = b.node.material ?? b.materials[0];
      Object.assign(u, { body: b.node, head: b.head, armL: b.armL, armR: b.armR, bodyMat: mat, color: mat.color.getHex(), baseY: b.node.position.y, armRest: -1.1, fade: b.materials });
      o.dressed = true;
    }
  }
  const seatsNow = () => floors['2F']?.seats ?? {};

  // Papers for handoffs (pool of 3); shown on 2F only.
  const papers = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })); m.visible = false; m.position.y = floorBase('2F'); scene.add(m); return m; });

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.minDistance = 3;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.screenSpacePanning = false;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  const clampCamera = () => {
    const base = floorBase(nav.current);
    controls.target.x = Math.max(-16, Math.min(16, controls.target.x));
    controls.target.z = Math.max(-12, Math.min(12, controls.target.z));
    controls.target.y = Math.max(base, controls.target.y);
    if (camera.position.y < base + 0.6) camera.position.y = base + 0.6; // never below the floor
  };

  // Default camera per view from the screen aspect (lib/frame.mjs): the main subject fills a set share of the width,
  // so a portrait iPhone pulls back / widens the fov instead of leaving wide empty margins.
  const aspectNow = () => (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
  const presetFor = (view) => {
    const fr = frameFor(view, aspectNow(), { model: !!floors[view]?.asset }), base = floorBase(view);
    const t = new THREE.Vector3(fr.target[0], fr.target[1] + base, fr.target[2]);
    return { pos: t.clone().addScaledVector(new THREE.Vector3(...fr.dir), fr.dist), target: t, maxDist: fr.maxDist, fov: fr.fov };
  };
  let fly = null, touched = false; // touched: the visitor has moved the camera since the last view change
  controls.addEventListener('start', () => { touched = true; });
  function refit(id) {
    if (nav.current !== id || touched) return;
    if (me && follow) return; // the camera stays with the visitor
    const pr = presetFor(id);
    controls.maxDistance = pr.maxDist;
    fly = { t: 0, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: pr.pos, toT: pr.target };
  }
  function setVisible(view) {
    for (const [id, f] of Object.entries(floors)) f.group.visible = id === view;
  }
  function goTo(view, { instant = false } = {}) {
    const r = nav.go(view);
    if (!r) return false;
    for (const id of r.dispose) drop(id);
    for (const id of r.build) ensure(id);
    ensure(r.view);
    setVisible(r.view);
    const pr = presetFor(r.view);
    controls.maxDistance = pr.maxDist;
    camera.fov = pr.fov; camera.updateProjectionMatrix(); touched = false;
    fly = { t: 0, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: pr.pos, toT: pr.target };
    goal = null;
    if (me) { if (r.view !== 'ext') place(r.view); else me.fig.visible = false; near(null); if (follow && r.view !== 'ext') followCamera(); }
    if (instant) { nav.tick(TRANSITION_TOTAL_MS); fly.t = 1; }
    return true;
  }
  {
    ensure('ext'); floors.ext.group.visible = true;
    const pr = presetFor('ext');
    camera.position.copy(pr.pos); controls.target.copy(pr.target); controls.maxDistance = pr.maxDist;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = frameFor(nav.current, w / h).fov;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // Picking: a tap opens what it hits (label, seat figure / desk, receptionist, lift, manager's desk); a tap on the floor
  // sends the local visitor there. A drag or a second finger is a camera move, never a tap.
  const ray = new THREE.Raycaster();
  const fingers = new Set();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { fingers.add(e.pointerId); down = fingers.size === 1 ? { x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); down = null; });
  addEventListener('pointerup', (e) => fingers.delete(e.pointerId)); // released outside the canvas
  addEventListener('blur', () => { fingers.clear(); down = null; steer.clear(); });
  canvas.addEventListener('pointerup', (e) => {
    fingers.delete(e.pointerId);
    const d = down; down = null;
    if (!d || nav.current === 'ext' || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const f = floors[nav.current];
    const lab = arranged.boxes.find((b) => b.action && Math.abs(px - b.x) <= b.w / 2 && Math.abs(py - b.y) <= b.h / 2);
    if (lab) { act(lab.action); return; }
    ray.setFromCamera(new THREE.Vector2((px / r.width) * 2 - 1, -(py / r.height) * 2 + 1), camera);
    const seats = seatsNow();
    const hit = ray.intersectObjects([...(nav.current === '2F' ? Object.values(seats).map((s) => s.group) : []), ...Object.values(f.hot)], true)[0];
    if (hit) {
      if (hit.object.userData.action) { act(hit.object.userData.action); return; }
      let o = hit.object;
      while (o && !Object.values(seats).some((s) => s.group === o)) o = o.parent;
      const seat = Object.keys(seats).find((k) => seats[k].group === o);
      if (seat) { visit(seat); if (onPick) onPick(seat); return; }
    }
    if (!me) return;
    const y = floorBase(nav.current), t = (y - ray.ray.origin.y) / ray.ray.direction.y;
    if (t > 0 && t < 90) walkTo(ray.ray.origin.x + ray.ray.direction.x * t, ray.ray.origin.z + ray.ray.direction.z * t);
  });
  function act(action) {
    if (action === 'nova') visit('NOVA'); else visit(action);
    if (onAction) onAction(action);
  }

  // ---- RN-OFFICE-011: the local visitor. One figure, this browser only; nothing about it is sent or stored here.
  let me = null, follow = false, nearNow = null, goal = null; // goal: where the visitor was sent, kept while a floor model is still loading
  const steer = new Set(); // keys held: up / down / left / right
  const triangles = (f) => {
    f.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(f.group.matrixWorld).invert(), m = new THREE.Matrix4(), v3 = new THREE.Vector3(), out = [];
    const skip = new Set([f.npc, f.doors?.left, f.doors?.right, ...Object.values(f.hot), ...Object.values(f.seats ?? {}).map((s) => s.group)]);
    const walk = (o) => {
      if (skip.has(o)) return;
      if (o.isMesh) {
        const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count;
        m.multiplyMatrices(inv, o.matrixWorld);
        for (let i = 0; i < n; i++) { v3.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(m); out.push(v3.x, v3.y, v3.z); }
      }
      o.children.forEach(walk);
    };
    walk(f.group);
    return out;
  };
  const seatSpot = (o) => ({ x: o.group.position.x + Math.sin(o.group.rotation.y) * o.fig.position.z, z: o.group.position.z + Math.cos(o.group.rotation.y) * o.fig.position.z });
  function gridOf(f) {
    return (f.grid ??= buildGrid(triangles(f), [...Object.values(f.seats ?? {}).map((o) => ({ ...seatSpot(o), r: 0.3 })), ...(f.npc ? [{ x: f.npc.position.x, z: f.npc.position.z, r: 0.35 }] : [])]));
  }
  function settle(f) { const p = nearestFree(gridOf(f), me.w.x, me.w.z); if (p) { me.w.x = p.x; me.w.z = p.z; } me.w.path = []; }
  function place(id, entrance = false) {
    const f = ensure(id);
    const a = entrance ? ARRIVE.entrance : (f.asset && ARRIVE.model[id]) || ARRIVE.lift;
    me.w = createWalker(a.x, a.z); settle(f);
    me.fig.visible = true; me.fresh = true; me.entrance = entrance; me.lx = me.w.x; me.lz = me.w.z;
  }
  // look → show / replace the figure; null → remove it and free its geometry.
  function setVisitor(look) {
    const keep = me && look ? me : null;
    if (me) { scene.remove(me.fig); disposeTree(me.fig); }
    if (!look) { me = null; follow = false; near(null); return; }
    const fig = visitorFigure(THREE, look, (n) => segs(tier, n));
    scene.add(fig);
    me = { look, fig, w: keep?.w ?? createWalker(), phase: 0, fresh: keep?.fresh ?? true, entrance: keep?.entrance ?? false, lx: 0, lz: 0 };
    fig.visible = nav.current !== 'ext';
    if (keep) { me.lx = me.w.x; me.lz = me.w.z; } else if (nav.current !== 'ext') place(nav.current, nav.current === '1F');
  }
  function walkTo(x, z) { goal = null; if (!me || nav.current === 'ext') return false; me.w.path = findPath(gridOf(floors[nav.current]), me.w, { x, z }); if (me.w.path.length) me.fresh = false; return me.w.path.length > 0; }
  // Walk up to a seat, the receptionist, the manager's desk or the lift.
  function spotOf(k) {
    const f = floors[nav.current];
    if (!f || nav.current === 'ext') return null;
    if (f.seats?.[k]) return seatSpot(f.seats[k]);
    if (k === 'reception' && f.npc) return { x: f.npc.position.x, z: f.npc.position.z + 2.3 };
    if (k === 'manager' && f.hot.manager) return { x: f.hot.manager.position.x, z: f.hot.manager.position.z + 1.4 };
    if (k === 'lift') return (f.asset && ARRIVE.model[nav.current]) || ARRIVE.lift;
    return null;
  }
  function visit(k) { const p = me && spotOf(k); if (p) { walkTo(p.x, p.z); goal = floors[nav.current].asset ? null : k; } }
  function near(k) { if (k !== nearNow) { nearNow = k; if (onNear) onNear(k); } }
  function findNear() {
    const f = floors[nav.current];
    let best = null, bd = Infinity;
    const keys = [...Object.keys(f.seats ?? {}), ...(f.npc ? ['reception'] : []), ...(f.hot.manager ? ['manager'] : [])];
    for (const k of keys) { const p = spotOf(k), d = Math.hypot(p.x - me.w.x, p.z - me.w.z), lim = k === 'NOVA' ? 2.6 : 1.5; if (d < lim && d < bd) { bd = d; best = k; } }
    near(best);
  }
  function setFollow(on) {
    follow = !!on && !!me && nav.current !== 'ext';
    if (follow) followCamera();
    else if (nav.current !== 'ext') { touched = false; refit(nav.current); }
    return follow;
  }
  function followCamera() {
    const y = floorBase(nav.current), t = new THREE.Vector3(me.w.x, y + 0.9, me.w.z), p = aspectNow() < 0.8;
    fly = { t: 0, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: t.clone().add(new THREE.Vector3(0, p ? 9.5 : 4.2, p ? 12.5 : 6.4)), toT: t }; // the portrait lens is narrow (30°), so it stands further back
  }
  const fwd = new THREE.Vector3();
  function steerDir() {
    if (!steer.size) return null;
    fwd.subVectors(controls.target, camera.position); fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const a = (steer.has('up') ? 1 : 0) - (steer.has('down') ? 1 : 0), b = (steer.has('right') ? 1 : 0) - (steer.has('left') ? 1 : 0);
    return { x: fwd.x * a - fwd.z * b, z: fwd.z * a + fwd.x * b };
  }
  function moveVisitor(dt, t) {
    const f = floors[nav.current];
    if (f?.npc) poseReception(f.npc, t, greetUntil > t || nearNow === 'reception');
    if (!me || nav.current === 'ext' || !f) return;
    const dir = steerDir();
    if (dir || me.w.path.length || me.w.vx || me.w.vz) { stepWalker(me.w, dt, gridOf(f), dir); if (me.w.speed > 0.05) me.fresh = false; }
    else me.w.speed = 0;
    me.phase += me.w.speed * (dt / 1000) * 5.5;
    poseWalk(me.fig, me.phase, me.w.speed);
    me.fig.position.set(me.w.x, floorBase(nav.current), me.w.z); me.fig.rotation.y = me.w.yaw;
    const dx = me.w.x - me.lx, dz = me.w.z - me.lz;
    if (follow && (dx || dz)) for (const q of fly ? [fly.fromP, fly.fromT, fly.toP, fly.toT] : [camera.position, controls.target]) { q.x += dx; q.z += dz; }
    me.lx = me.w.x; me.lz = me.w.z;
    findNear();
  }
  let greetUntil = 0;
  const greet = () => { greetUntil = performance.now() / 1000 + 2.5; };
  const visitorState = () => (me ? { floor: nav.current === 'ext' ? null : nav.current, x: me.w.x, z: me.w.z, speed: me.w.speed, walking: me.w.path.length > 0, near: nearNow, follow, free: floors[nav.current]?.grid?.count ?? 0 } : null);
  function visitorAnchor() {
    if (!me || nav.current === 'ext') return null;
    const p = new THREE.Vector3(me.w.x, floorBase(nav.current) + 1.72, me.w.z).project(camera);
    return { x: (p.x * 0.5 + 0.5) * canvas.clientWidth, y: (-p.y * 0.5 + 0.5) * canvas.clientHeight, visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 };
  }

  // The model (real or labelled simulation) is stored; 2F figures are (re)dressed from it whenever they exist.
  function applyModel() {
    const seats = seatsNow();
    if (!lastModel) return;
    for (const s of lastModel.seats) {
      const o = seats[s.seat];
      if (!o) continue;
      o.anim = s.anim;
      const u = o.fig.userData;
      u.bodyMat.color.setHex(s.anim === 'unknown' ? GREY : u.color);
      // Unknown = half transparent and still; nothing else is ever faded.
      for (const fm of u.fade ?? [u.bodyMat]) { fm.transparent = s.anim === 'unknown'; fm.opacity = s.anim === 'unknown' ? 0.5 : 1; fm.needsUpdate = true; }
      u.marker.material.color.setHex(TONE[s.tone] ?? TONE.unknown);
      o.stopSign.visible = s.stopped;
      if (o.screen) o.screen.material.color.setHex(s.anim === 'working' ? 0x74c0fc : s.anim === 'unknown' || s.anim === 'stopped' ? 0x1a1d22 : 0x495057);
    }
    handoffs = lastModel.handoffs.filter((h) => h.animate && seats[h.to]).slice(0, papers.length);
  }
  function update(model) { lastModel = model; applyModel(); }

  const from = new THREE.Vector3(), to = new THREE.Vector3();
  function animate(t) {
    const seats = seatsNow();
    for (const o of Object.values(seats)) {
      const u = o.fig.userData;
      const k = t + o.phase;
      const y0 = u.baseY ?? 0.78, a0 = u.armRest ?? -1.1;
      u.body.position.y = y0; u.head.rotation.y = 0; u.armL.rotation.x = a0; u.armR.rotation.x = a0; u.marker.visible = true;
      switch (o.anim) {
        case 'working': u.armL.rotation.x = a0 + Math.sin(k * 14) * 0.18; u.armR.rotation.x = a0 - Math.sin(k * 14) * 0.18; u.body.position.y = y0 + Math.abs(Math.sin(k * 7)) * 0.01; break;
        case 'waiting': u.head.rotation.y = Math.sin(k * 1.5) * 0.6; u.marker.scale.setScalar(1 + Math.sin(k * 5) * 0.25); break;
        case 'idle': u.body.position.y = y0 + Math.sin(k * 1.2) * 0.012; break;
        case 'alert': u.marker.visible = Math.sin(k * 8) > -0.2; u.head.rotation.y = Math.sin(k * 3) * 0.25; break;
        default: break; // stopped / unknown: still
      }
      if (o.anim !== 'waiting') u.marker.scale.setScalar(1);
      u.marker.rotation.y = o.anim === 'unknown' || o.anim === 'stopped' ? 0 : k * 1.5;
    }
    const show = nav.current === '2F' && seats.NOVA;
    papers.forEach((p, i) => {
      p.visible = !!show && i < handoffs.length;
      if (!p.visible) return;
      const h = handoffs[i];
      const a = seats.NOVA.group.position, b = seats[h.to].group.position, y0 = floorBase('2F');
      from.set(a.x, y0 + 1.0, a.z + 0.6); to.set(b.x, y0 + 0.85, b.z + 0.2);
      const f = ((t * 0.25) + i / papers.length) % 1;
      p.position.lerpVectors(from, to, f);
      p.position.y += Math.sin(f * Math.PI) * 1.6;
      p.rotation.set(-Math.PI / 2 + Math.sin(f * 6) * 0.3, f * 4, 0);
    });
  }
  // Lift doors follow the navigation phases (only the current floor's doors are visible).
  function doors() {
    const f = floors[nav.current];
    if (!f?.doors) return;
    const open = nav.doors();
    f.doors.left.position.x = f.doors.x - 0.45 - 0.55 * open;
    f.doors.right.position.x = f.doors.x + 0.45 + 0.55 * open;
  }

  // Quality drop at run time: half the circle detail, pixel ratio 1; every floor is rebuilt from scratch.
  function degrade(reason) {
    if (tier === 'low') return;
    tier = 'low';
    renderer.setPixelRatio(pixelRatioFor('low', dpr));
    resize();
    const cur = nav.current;
    for (const id of Object.keys(floors)) drop(id);
    nav.reset();
    ensure('ext');
    if (cur !== 'ext') { ensure(cur); nav.markBuilt(cur); }
    setVisible(cur);
    if (me) setVisitor(me.look); // rebuilt with half the circle detail
    degradeReason = reason;
  }
  let degradeReason = null;

  let last = 0, frames = 0, fpsT = 0, fps = 0, running = true;
  const FRAME_MS = 1000 / 60;
  function loop(ms) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (document.hidden || ms - last < FRAME_MS - 1) return;
    const dt = last ? ms - last : 16;
    last = ms;
    if (!pick.forced && governor.sample(ms, dt)) degrade('fps<30 3s');
    nav.tick(dt);
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / TRANSITION_TOTAL_MS);
      const e = 1 - (1 - fly.t) ** 3;
      camera.position.lerpVectors(fly.fromP, fly.toP, e);
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      if (fly.t >= 1) fly = null;
    }
    moveVisitor(dt, ms / 1000);
    controls.update();
    clampCamera();
    doors();
    arrange();
    animate(ms / 1000);
    renderer.render(scene, camera);
    frames++;
    if (ms - fpsT >= 1000) { fps = Math.round((frames * 1000) / (ms - fpsT)); frames = 0; fpsT = ms; }
  }
  requestAnimationFrame(loop);

  // ---- RN-OFFICE-006: arrange the floor's 3D labels on the screen. layout: { bounds: {x0,y0,x1,y1} (px, the part of the canvas
  // not under the top banner / bottom buttons), fixed: [{x,y,w,h}] (DOM boxes: floor title, status boxes) } from app.mjs.
  let layout = { bounds: null, fixed: [] };
  const lray = new THREE.Raycaster(), lv = new THREE.Vector3(), ldir = new THREE.Vector3(), lcam = new THREE.Vector3();
  const MAX_LABEL_PX = 30;
  let arranged = { view: null, boxes: [], key: '' };
  const floorLabels = (f) => { const out = []; for (const o of f.group.children) if (o.isSprite && o.userData.pri) out.push(o); return out; };
  function occluders(f) {
    const out = [];
    f.group.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const ms = [].concat(o.material ?? []);
      if (ms.some((m) => m.visible === false || m.transparent)) return; // glass, hit proxies, faded figures
      out.push(o);
    });
    return out;
  }
  // Sight line camera → label. Returns the hit distance when something opaque of the floor stands in front of the label.
  function blockedAt(list, pos) {
    ldir.copy(pos).sub(lcam); const dist = ldir.length(); ldir.normalize();
    lray.set(lcam, ldir); lray.far = dist;
    const hit = lray.intersectObjects(list, false)[0];
    return hit && hit.distance < dist - 0.05 ? hit.distance : 0;
  }
  let arrangeMs = 0;
  function arrange() {
    const t0 = performance.now();
    if (arrangeInner() === true) arrangeMs = performance.now() - t0; // only a real re-arrangement is timed (low tier budget: 2 ms)
  }
  function arrangeInner() {
    const f = floors[nav.current];
    if (!f || nav.current === 'ext' || fly) { arranged = { view: null, boxes: [], key: '' }; return; }
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    camera.updateMatrixWorld(); camera.updateProjectionMatrix(); f.group.updateMatrixWorld(true);
    const sprites = floorLabels(f);
    lcam.setFromMatrixPosition(camera.matrixWorld);
    const key = `${nav.current}|${w}x${h}|${camera.matrixWorld.elements.map((x) => x.toFixed(3)).join()}|${sprites.length}|${JSON.stringify(layout)}`;
    const moved = sprites.some((s) => !s.userData.applied || !s.position.equals(s.userData.applied));
    if (key === arranged.key && !moved) return false;
    const bounds = layout.bounds ?? { x0: 0, y0: 0, x1: w, y1: h };
    const occ = occluders(f), ppu = (h / 2) / Math.tan((camera.fov * Math.PI) / 360); // px per metre at distance 1
    const items = [];
    for (const s of sprites) {
      const u = s.userData;
      if (!u.scale0) { u.scale0 = s.scale.clone(); s.material.depthTest = false; s.renderOrder = 10; s.frustumCulled = false; } // frustumCulled: the culling sphere ignores Sprite.center, which moves the quad
      if (!u.applied || !s.position.equals(u.applied)) u.anchor = s.position.clone(); // moved by the asset code → new anchor
      s.scale.copy(u.scale0); s.position.copy(u.anchor); s.center.set(0.5, 0.5); s.updateMatrixWorld(true);
      // RN-OFFICE-011: close up (following the visitor) a label stays at most MAX_LABEL_PX high.
      const near0 = -lv.setFromMatrixPosition(s.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z, hpx = (s.scale.y * ppu) / near0;
      const cap = near0 > 0 && hpx > MAX_LABEL_PX ? MAX_LABEL_PX / hpx : 1;
      if (cap < 1) { s.scale.multiplyScalar(cap); s.updateMatrixWorld(true); }
      // 1) a wall between the camera and the label → same screen spot, but on the near side of the wall
      const dist0 = lv.setFromMatrixPosition(s.matrixWorld).distanceTo(lcam);
      const hitD = blockedAt(occ, lv.copy(s.position).applyMatrix4(f.group.matrixWorld));
      u.blocked = false;
      if (hitD > 0.5) {
        const k = Math.max(hitD - 0.15, 0.3) / dist0;
        lv.setFromMatrixPosition(s.matrixWorld); lv.lerpVectors(lcam, lv, k); f.group.worldToLocal(lv);
        s.position.copy(lv); s.scale.copy(u.scale0).multiplyScalar(k * cap); s.updateMatrixWorld(true);
        u.blocked = true;
      }
      u.applied = s.position.clone();
      lv.setFromMatrixPosition(s.matrixWorld);
      const wp = lv.clone().project(camera);
      const d = -lv.clone().applyMatrix4(camera.matrixWorldInverse).z; // camera-space depth, as the sprite projection uses (not the straight distance)
      const sx = (wp.x * 0.5 + 0.5) * w, sy = (-wp.y * 0.5 + 0.5) * h;
      // behind the camera, or the anchor is far outside the screen (RN-OFFICE-007): hidden, shown again when the anchor returns
      items.push({ s, id: u.text, pri: u.pri === 2 ? PRI.room : PRI.other, behind: wp.z > 1 || farOffscreen({ x: sx, y: sy }, { w, h }),
        x: sx, y: sy, w: (s.scale.x * ppu) / d, h: (s.scale.y * ppu) / d });
    }
    const fixed = layout.fixed.map((b, i) => ({ id: `#fixed${i}`, ...b, pri: PRI.status, fixed: true }));
    const placed = avoidOverlap([...fixed, ...items.filter((i) => !i.behind)], { bounds });
    for (const it of items) {
      const p = placed.find((q) => q.id === it.id);
      if (it.behind || !p) { it.s.visible = false; continue; }
      it.s.visible = true;
      it.s.center.set(0.5 - p.dx / it.w, 0.5 + p.dy / it.h);
      it.box = { x: p.x, y: p.y, w: it.w, h: it.h };
    }
    arranged = { view: nav.current, key, boxes: items.filter((i) => i.box).map((i) => ({ text: i.id, action: i.s.userData.action ?? null, pri: i.pri, blocked: i.s.userData.blocked, ...i.box })) };
    return true;
  }
  // RN-OFFICE-006 check hook: every visible 3D label of the current floor on the screen, and whether a wall is between it
  // and the camera (same opaque objects of the scene the arranger uses).
  function labelBoxes() {
    const f = floors[nav.current];
    if (!f || nav.current === 'ext') return [];
    arrange();
    const occ = occluders(f);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    return floorLabels(f).filter((s) => s.visible).map((s) => {
      s.updateMatrixWorld(true);
      lv.setFromMatrixPosition(s.matrixWorld);
      const b = arranged.boxes.find((x) => x.text === s.userData.text);
      return { text: s.userData.text, pri: s.userData.pri, box: b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null, occluded: blockedAt(occ, lv) > 0, canvas: { w, h } };
    });
  }
  function setLayout(l) { layout = { bounds: l.bounds ?? null, fixed: l.fixed ?? [] }; }

  const v = new THREE.Vector3();
  function anchors() {
    const out = {};
    if (nav.current !== '2F') return out;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const [seat, o] of Object.entries(seatsNow())) {
      o.fig.getWorldPosition(v); v.y += 2.05; v.project(camera);
      out[seat] = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 && v.z > -1 };
      o.fig.getWorldPosition(v); v.y += 0.8; v.project(camera);
      out[seat].body = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    }
    return out;
  }
  // RN-OFFICE-005 check hook: the current floor's bounding box projected to the screen (shares of the screen width / height).
  function footprint() {
    const f = floors[nav.current];
    if (!f || nav.current === 'ext') return null;
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const bb = new THREE.Box3().setFromObject(f.group), p = new THREE.Vector3();
    bb.min.z -= LABEL_MARGIN; // the lift label is a camera-facing sprite the box does not contain
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
      p.set(x, y, z).project(camera); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    return { view: nav.current, wShare: (x1 - x0) / 2, hShare: (y1 - y0) / 2, inside: x0 >= -1 && x1 <= 1 && y0 >= -1 && y1 <= 1, aspect: camera.aspect, rotated: Math.abs(camera.position.x - controls.target.x) > Math.abs(camera.position.z - controls.target.z) };
  }
  const stats = () => {
    const vs = visibleStats(scene);
    return {
      arrangeMs, fps, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, sceneTriangles: vs.triangles, sceneCalls: vs.calls,
      pixelRatio: renderer.getPixelRatio(), tier, tierReason: pick.reason, tierForced: pick.forced, degraded: degradeReason,
      view: nav.current, phase: nav.phase, built: nav.built, figures: Object.keys(seatsNow()).length,
      handoffsAnimated: nav.current === '2F' ? handoffs.length : 0,
      assets: assets ? assets.status() : { loaded: [], failed: [] },
      floorAsset: Object.fromEntries(Object.entries(floors).map(([k, f]) => [k, !!(f.asset || f.signAsset)])),
      figuresDressed: Object.values(seatsNow()).filter((o) => o.dressed).length,
      anim: Object.fromEntries(Object.entries(seatsNow()).map(([k, o]) => [k, o.anim])),
    };
  };
  // RN-OFFICE-004 hook: attach an already loaded Object3D (e.g. a MAYA GLB) to a named slot. Nothing is fetched here.
  function mountAsset(slot, obj) {
    slotAssets.set(slot, obj);
    for (const f of Object.values(floors)) mountAssets(f);
  }
  return { setVisitor, walkTo, visit, setFollow, greet, steer, visitorState, visitorAnchor, update, focus: goTo, anchors, footprint, labelBoxes, setLayout, stats, resize, mountAsset, stop: () => { running = false; renderer.dispose(); } };
}

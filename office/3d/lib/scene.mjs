// RN 101 3D HQ — Three.js scene (RN-OFFICE-003): exterior + three floors, built on demand. Everything is made from
// primitive geometry in code: no downloaded models, textures, fonts or images (asset list: office/3d/ASSETS.md).
// No shadows on any tier; the quality tier (lib/tier.mjs) sets pixel ratio, antialias and circle detail.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildFloor, disposeTree, visibleStats, TONE, GREY, PLACES } from './build.mjs';
import { createNav, VIEW_IDS, VIEW_LABEL, floorBase, TRANSITION_TOTAL_MS } from './floors.mjs';
import { selectTier, TIERS, pixelRatioFor, createFpsGovernor } from './tier.mjs';

export { PLACES, VIEW_IDS, VIEW_LABEL };
// Camera presets per view, relative to the floor base height (exterior: ground).
const PRESET = {
  ext: { pos: [0, 9, 42], target: [0, 5, 0], maxDist: 80 },
  floor: { pos: [0, 17, 15], target: [0, 0.8, 0], maxDist: 40 },
};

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

export function createOffice(canvas, { onPick, search = location.search } = {}) {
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
  const assets = new Map();   // slot → Object3D (RN-OFFICE-004 interface; nothing is loaded here)
  let lastModel = null;
  let handoffs = [];
  const ctx = () => ({ THREE, tier, label: textSprite });

  function mountAssets(f) {
    for (const [slot, o] of assets) {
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
    if (id === '2F') applyModel();
    return f;
  }
  function drop(id) {
    const f = floors[id];
    if (!f) return;
    for (const o of assets.values()) if (o.parent === f.group) f.group.remove(o); // assets outlive the floor
    disposeTree(f.group);
    delete floors[id];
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

  // Portrait phones see a narrow slice of the floor: pull the camera back along its view line.
  const presetFor = (view) => {
    const pr = view === 'ext' ? PRESET.ext : PRESET.floor, base = floorBase(view);
    const p = new THREE.Vector3(pr.pos[0], pr.pos[1] + base, pr.pos[2]), t = new THREE.Vector3(pr.target[0], pr.target[1] + base, pr.target[2]);
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    const k = aspect < 0.8 ? Math.min(1.7, 0.95 / Math.max(aspect, 0.4)) : 1;
    return { pos: t.clone().add(p.sub(t).multiplyScalar(k)), target: t, maxDist: pr.maxDist * (k > 1 ? k : 1) };
  };
  let fly = null;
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
    fly = { t: 0, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: pr.pos, toT: pr.target };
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
    camera.fov = w / h < 0.8 ? 62 : 45;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // Picking: tap/click a figure or desk on 2F → onPick(seat).
  const ray = new THREE.Raycaster();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || nav.current !== '2F' || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
    const seats = seatsNow();
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(Object.values(seats).map((s) => s.group), true)[0];
    if (!hit) return;
    let o = hit.object;
    while (o && !Object.values(seats).some((s) => s.group === o)) o = o.parent;
    const seat = Object.keys(seats).find((k) => seats[k].group === o);
    if (seat && onPick) onPick(seat);
  });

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
      u.bodyMat.transparent = s.anim === 'unknown'; u.bodyMat.opacity = s.anim === 'unknown' ? 0.5 : 1; u.bodyMat.needsUpdate = true;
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
      u.body.position.y = 0.78; u.head.rotation.y = 0; u.armL.rotation.x = -1.1; u.armR.rotation.x = -1.1; u.marker.visible = true;
      switch (o.anim) {
        case 'working': u.armL.rotation.x = -1.1 + Math.sin(k * 14) * 0.18; u.armR.rotation.x = -1.1 - Math.sin(k * 14) * 0.18; u.body.position.y = 0.78 + Math.abs(Math.sin(k * 7)) * 0.01; break;
        case 'waiting': u.head.rotation.y = Math.sin(k * 1.5) * 0.6; u.marker.scale.setScalar(1 + Math.sin(k * 5) * 0.25); break;
        case 'idle': u.body.position.y = 0.78 + Math.sin(k * 1.2) * 0.012; break;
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
    controls.update();
    clampCamera();
    doors();
    animate(ms / 1000);
    renderer.render(scene, camera);
    frames++;
    if (ms - fpsT >= 1000) { fps = Math.round((frames * 1000) / (ms - fpsT)); frames = 0; fpsT = ms; }
  }
  requestAnimationFrame(loop);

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
  const stats = () => {
    const vs = visibleStats(scene);
    return {
      fps, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, sceneTriangles: vs.triangles, sceneCalls: vs.calls,
      pixelRatio: renderer.getPixelRatio(), tier, tierReason: pick.reason, tierForced: pick.forced, degraded: degradeReason,
      view: nav.current, phase: nav.phase, built: nav.built, figures: Object.keys(seatsNow()).length,
      handoffsAnimated: nav.current === '2F' ? handoffs.length : 0,
      anim: Object.fromEntries(Object.entries(seatsNow()).map(([k, o]) => [k, o.anim])),
    };
  };
  // RN-OFFICE-004 hook: attach an already loaded Object3D (e.g. a MAYA GLB) to a named slot. Nothing is fetched here.
  function mountAsset(slot, obj) {
    assets.set(slot, obj);
    for (const f of Object.values(floors)) mountAssets(f);
  }
  return { update, focus: goTo, anchors, stats, resize, mountAsset, stop: () => { running = false; renderer.dispose(); } };
}

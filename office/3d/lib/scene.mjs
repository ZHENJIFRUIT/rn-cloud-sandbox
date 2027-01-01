// RN 101 3D HQ — Three.js scene. Everything is built from primitive geometry in code: no downloaded models,
// textures, fonts or images (asset list: office/3d/ASSETS.md). Tuned for iPhone and an 8 GB Intel Mac:
// no shadows, Lambert materials, pixel ratio ≤ 1.5, ≤ 30 fps, rendering paused while the tab is hidden.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SEAT_COLOR = { NOVA: 0xe0a13a, CLAUDE: 0xd97757, CODEX: 0x3f7fd1, MAYA: 0xc9508f, DOT: 0x3aa58a, MUSE: 0x8b6cd6 };
const TONE = { busy: 0x2f9e44, wait: 0xe8a317, ok: 0x5c7cfa, bad: 0xe03131, stop: 0xc92a2a, unknown: 0x9aa0a6 };
const GREY = 0xb8bcc2;
// Floor plan (metres). x → east, z → south. Seat desks face north (towards the NOVA command desk).
export const PLACES = {
  NOVA: { x: 0, z: 0.6, rot: 0 },
  CLAUDE: { x: -6, z: -3.2, rot: 0 },
  CODEX: { x: -2.5, z: -3.2, rot: 0 },
  MAYA: { x: 2.5, z: -3.2, rot: 0 },
  DOT: { x: 6, z: -3.2, rot: 0 },
  MUSE: { x: 6, z: 1.2, rot: -Math.PI / 2 },
};
export const VIEWS = {
  overview: { pos: [0, 17, 15], target: [0, 0, 0], label: '總覽' },
  nova: { pos: [0, 4.5, 6.5], target: [0, 0.8, 0], label: 'NOVA 指揮台' },
  desks: { pos: [0, 6, 3.5], target: [0, 0.8, -3.2], label: '員工工位' },
  river: { pos: [-8.5, 6, 11], target: [-8.5, 0.8, 5.5], label: 'RIVER 辦公室' },
  meeting: { pos: [8.5, 6, 11], target: [8.5, 0.8, 5.5], label: '會議室' },
  elevator: { pos: [4.5, 4, -2], target: [10.2, 1.4, -6.4], label: '電梯' },
};

const mats = new Map();
const mat = (color, opts = {}) => {
  const k = `${color}|${JSON.stringify(opts)}`;
  if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color, ...opts }));
  return mats.get(k);
};
const box = (w, h, d, color, opts) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));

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

function glassRoom(x, z, w, d, name) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const glass = mat(0x9fc6e6, { transparent: true, opacity: 0.22, depthWrite: false });
  const frame = mat(0x6b7280);
  const walls = [[0, -d / 2, w, 0.06], [-w / 2, 0, 0.06, d], [w / 2, 0, 0.06, d]];
  for (const [wx, wz, ww, wd] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 2.4, wd), glass);
    m.position.set(wx, 1.2, wz); g.add(m);
    const top = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.08, wd + 0.02), frame);
    top.position.set(wx, 2.4, wz); g.add(top);
  }
  const floor = box(w, 0.02, d, 0xe9e4da); floor.position.y = 0.01; g.add(floor);
  const sign = textSprite(name, { size: 56 });
  sign.position.set(0, 2.85, -d / 2); g.add(sign);
  return g;
}

function desk(color, withScreen = true) {
  const g = new THREE.Group();
  const top = box(1.6, 0.06, 0.8, 0xd9c7a7); top.position.y = 0.74; g.add(top);
  for (const [lx, lz] of [[-0.75, -0.35], [0.75, -0.35], [-0.75, 0.35], [0.75, 0.35]]) {
    const leg = box(0.05, 0.74, 0.05, 0x55585e); leg.position.set(lx, 0.37, lz); g.add(leg);
  }
  const plate = box(0.5, 0.12, 0.03, color); plate.position.set(0, 0.83, 0.38); g.add(plate);
  let screen = null;
  if (withScreen) {
    const mon = box(0.7, 0.42, 0.04, 0x2b2f36); mon.position.set(0, 1.08, -0.25); g.add(mon);
    screen = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.36), new THREE.MeshBasicMaterial({ color: 0x1a1d22 }));
    screen.position.set(0, 1.08, -0.228); g.add(screen);
    const stand = box(0.06, 0.2, 0.06, 0x2b2f36); stand.position.set(0, 0.86, -0.25); g.add(stand);
  }
  const chair = new THREE.Group();
  const seat = box(0.5, 0.08, 0.5, 0x3d4350); seat.position.y = 0.48; chair.add(seat);
  const back = box(0.5, 0.55, 0.07, 0x3d4350); back.position.set(0, 0.8, 0.25); chair.add(back);
  const post = box(0.06, 0.44, 0.06, 0x55585e); post.position.y = 0.22; chair.add(post);
  chair.position.z = 0.75; g.add(chair);
  return { group: g, screen };
}

// Original figure: capsule body, round head, one accessory per seat so they are told apart without a colour.
function figure(seat) {
  const color = SEAT_COLOR[seat];
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const headMat = new THREE.MeshLambertMaterial({ color: 0xf1d7c0 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.42, 4, 10), bodyMat);
  body.position.y = 0.78; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), headMat);
  head.position.y = 1.33; g.add(head);
  const armGeo = new THREE.CapsuleGeometry(0.06, 0.3, 3, 6);
  const armL = new THREE.Mesh(armGeo, bodyMat); armL.position.set(-0.27, 0.86, -0.12); armL.rotation.x = -1.1; g.add(armL);
  const armR = new THREE.Mesh(armGeo, bodyMat); armR.position.set(0.27, 0.86, -0.12); armR.rotation.x = -1.1; g.add(armR);
  const dark = mat(0x2b2f36);
  const acc = {
    NOVA: () => { const m = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 20, Math.PI), dark); m.position.y = 1.36; return m; },
    CLAUDE: () => { const m = new THREE.Group(); for (const x of [-0.07, 0.07]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 14), dark); r.position.set(x, 1.35, -0.18); m.add(r); } return m; },
    CODEX: () => { const m = box(0.34, 0.08, 0.1, 0x1c7ed6); m.position.set(0, 1.36, -0.15); return m; },
    MAYA: () => { const m = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.05, 6, 16), mat(0xffd43b)); m.rotation.x = Math.PI / 2; m.position.y = 1.12; return m; },
    DOT: () => { const m = new THREE.Group(); const st = box(0.02, 0.18, 0.02, 0x2b2f36); st.position.y = 1.58; const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), mat(0x3aa58a)); b.position.y = 1.69; m.add(st, b); return m; },
    MUSE: () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), mat(0x5f3dc4)); m.position.set(0.03, 1.5, 0); m.rotation.z = 0.2; return m; },
  }[seat]();
  g.add(acc);
  const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: TONE.unknown }));
  marker.position.y = 1.85; g.add(marker);
  g.userData = { seat, body, head, armL, armR, marker, bodyMat, color };
  return g;
}

export function createOffice(canvas, { onPick } = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 1.5, powerPreference: 'low-power' });
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef1f4);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb7a98f, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(6, 12, 8); scene.add(sun);

  // Building shell: floor, outer walls on north and west so the camera can see in from the south-east.
  const floor = box(26, 0.1, 18, 0xdcd6cb); floor.position.y = -0.05; scene.add(floor);
  const wallN = box(26, 3, 0.2, 0xf8f9fa); wallN.position.set(0, 1.5, -9); scene.add(wallN);
  const wallW = box(0.2, 3, 18, 0xf8f9fa); wallW.position.set(-13, 1.5, 0); scene.add(wallW);
  const title = textSprite('RN 101｜1F AI 總部', { size: 60, w: 640 }); title.position.set(-3, 2.5, -8.5); scene.add(title);

  // NOVA command desk: a curved console with a wall display behind it.
  const cmd = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.8, 24, 1, true, Math.PI * 1.15, Math.PI * 0.7), mat(0x495057, { side: THREE.DoubleSide }));
  ring.position.y = 0.4; cmd.add(ring);
  const ctop = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.65, 24, 1, Math.PI * 0.15 + Math.PI, Math.PI * 0.7), mat(0xd9c7a7, { side: THREE.DoubleSide }));
  ctop.rotation.x = -Math.PI / 2; ctop.rotation.z = 0; ctop.position.y = 0.81; cmd.add(ctop);
  const wall = box(3.4, 1.6, 0.08, 0x212529); wall.position.set(0, 1.9, -1.6); cmd.add(wall);
  const cmdScreen = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.4), new THREE.MeshBasicMaterial({ color: 0x1a1d22 }));
  cmdScreen.position.set(0, 1.9, -1.55); cmd.add(cmdScreen);
  const cmdSign = textSprite('NOVA 指揮台', { size: 56 }); cmdSign.position.set(0, 3.05, -1.6); cmd.add(cmdSign);
  cmd.position.set(0, 0, 0.2);
  scene.add(cmd);

  // Rooms.
  const river = glassRoom(-8.5, 5.5, 6, 5, 'RIVER 辦公室');
  const rd = desk(0x868e96); rd.group.position.set(0, 0, 0.2); river.add(rd.group);
  const plant = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.1, 8), mat(0x2f9e44)); plant.position.set(2.3, 0.55, -1.8); river.add(plant);
  scene.add(river);
  const meet = glassRoom(8.5, 5.5, 6, 5, '會議室');
  const mtable = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.06, 24), mat(0xd9c7a7)); mtable.position.y = 0.74; meet.add(mtable);
  const mleg = box(0.12, 0.72, 0.12, 0x55585e); mleg.position.y = 0.36; meet.add(mleg);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const c = box(0.45, 0.5, 0.45, 0x3d4350); c.position.set(Math.cos(a) * 1.8, 0.25, Math.sin(a) * 1.8); meet.add(c);
  }
  scene.add(meet);
  // Elevator with floor indicator; upper floors reserved.
  const lift = new THREE.Group();
  const frame = box(2.2, 2.8, 0.3, 0x868e96); frame.position.y = 1.4; lift.add(frame);
  for (const x of [-0.45, 0.45]) { const door = box(0.86, 2.3, 0.05, 0xced4da); door.position.set(x, 1.2, 0.17); lift.add(door); }
  const ind = textSprite('1F ▲ 2F–3F 預留', { size: 50, w: 560, bg: 'rgba(33,37,41,0.92)', color: '#ffd43b' }); ind.position.set(0, 3.2, 0.2); lift.add(ind);
  lift.position.set(10.2, 0, -8.7);
  scene.add(lift);

  // Seats.
  const seats = {};
  for (const [seat, p] of Object.entries(PLACES)) {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z); g.rotation.y = p.rot;
    let screen = null;
    if (seat !== 'NOVA') { const d = desk(SEAT_COLOR[seat]); g.add(d.group); screen = d.screen; }
    const f = figure(seat);
    f.position.z = seat === 'NOVA' ? 0.9 : 0.75;
    if (seat === 'NOVA') f.rotation.y = 0; // faces the wall display
    g.add(f);
    const stopSign = textSprite('STOP', { size: 60, w: 256, bg: 'rgba(201,42,42,0.95)', color: '#ffffff' });
    stopSign.position.set(0, 0.45, -0.45); stopSign.scale.multiplyScalar(0.55); stopSign.visible = false; g.add(stopSign);
    scene.add(g);
    seats[seat] = { group: g, fig: f, screen: seat === 'NOVA' ? cmdScreen : screen, stopSign, anim: 'unknown', phase: Math.random() * 6 };
  }

  // Handoff papers (pool of 3).
  const papers = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })); m.visible = false; scene.add(m); return m; });
  let handoffs = [];

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.minDistance = 3; controls.maxDistance = 50;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.screenSpacePanning = false;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  let fly = null;
  // Portrait phones see a narrow slice of the floor: pull the camera back along its view line.
  const viewPos = (v) => {
    const p = new THREE.Vector3(...v.pos), t = new THREE.Vector3(...v.target);
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    const k = aspect < 0.8 ? Math.min(1.7, 0.95 / Math.max(aspect, 0.4)) : 1;
    return t.clone().add(p.sub(t).multiplyScalar(k));
  };
  function focus(name) {
    const v = VIEWS[name] ?? VIEWS.overview;
    fly = { t: 0, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: viewPos(v), toT: new THREE.Vector3(...v.target) };
  }
  camera.position.copy(viewPos(VIEWS.overview)); controls.target.set(...VIEWS.overview.target);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Narrow (portrait phone) screens need a wider vertical angle to keep the floor in view.
    camera.fov = w / h < 0.8 ? 62 : 45;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // Picking: tap/click a figure or desk → onPick(seat).
  const ray = new THREE.Raycaster();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(Object.values(seats).map((s) => s.group), true)[0];
    if (!hit) return;
    let o = hit.object;
    while (o && !Object.values(seats).some((s) => s.group === o)) o = o.parent;
    const seat = Object.keys(seats).find((k) => seats[k].group === o);
    if (seat && onPick) onPick(seat);
  });

  function update(model) {
    for (const s of model.seats) {
      const o = seats[s.seat];
      if (!o) continue;
      o.anim = s.anim;
      const u = o.fig.userData;
      u.bodyMat.color.setHex(s.anim === 'unknown' ? GREY : u.color);
      u.marker.material.color.setHex(TONE[s.tone] ?? TONE.unknown);
      o.stopSign.visible = s.stopped;
      if (o.screen) o.screen.material.color.setHex(s.anim === 'working' ? 0x74c0fc : s.anim === 'unknown' || s.anim === 'stopped' ? 0x1a1d22 : 0x495057);
    }
    handoffs = model.handoffs.filter((h) => h.animate && seats[h.to]).slice(0, papers.length);
    papers.forEach((p, i) => { p.visible = i < handoffs.length; });
  }

  const from = new THREE.Vector3(), to = new THREE.Vector3();
  function animate(t) {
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
    handoffs.forEach((h, i) => {
      const p = papers[i];
      const a = seats.NOVA.group.position, b = seats[h.to].group.position;
      from.set(a.x, 1.0, a.z + 0.6); to.set(b.x, 0.85, b.z + 0.2);
      const f = ((t * 0.25) + i / papers.length) % 1;
      p.position.lerpVectors(from, to, f);
      p.position.y += Math.sin(f * Math.PI) * 1.6;
      p.rotation.set(-Math.PI / 2 + Math.sin(f * 6) * 0.3, f * 4, 0);
    });
  }

  let last = 0, frames = 0, fpsT = 0, fps = 0, running = true;
  const FRAME_MS = 1000 / 30;
  function loop(ms) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (document.hidden || ms - last < FRAME_MS - 1) return;
    last = ms;
    const t = ms / 1000;
    if (fly) {
      fly.t = Math.min(1, fly.t + 0.045);
      const e = 1 - (1 - fly.t) ** 3;
      camera.position.lerpVectors(fly.fromP, fly.toP, e);
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      if (fly.t >= 1) fly = null;
    }
    controls.update();
    animate(t);
    renderer.render(scene, camera);
    frames++;
    if (ms - fpsT >= 1000) { fps = Math.round((frames * 1000) / (ms - fpsT)); frames = 0; fpsT = ms; }
  }
  requestAnimationFrame(loop);

  // Screen position of each seat's status box anchor (above the head), for the HTML overlay.
  const v = new THREE.Vector3();
  function anchors() {
    const out = {};
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const [seat, o] of Object.entries(seats)) {
      o.fig.getWorldPosition(v); v.y += 2.05; v.project(camera);
      out[seat] = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 && v.z > -1 };
      o.fig.getWorldPosition(v); v.y += 0.8; v.project(camera);
      out[seat].body = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    }
    return out;
  }
  const stats = () => ({ fps, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelRatio: renderer.getPixelRatio(), figures: Object.keys(seats).length, handoffsAnimated: handoffs.length, anim: Object.fromEntries(Object.entries(seats).map(([k, o]) => [k, o.anim])) });
  return { update, focus, anchors, stats, resize, stop: () => { running = false; renderer.dispose(); } };
}

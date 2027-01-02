// RN 101 3D HQ (RN-OFFICE-003) — geometry for the exterior and the three floors. Everything is original and made
// from primitive shapes in code. No DOM and no bare 'three' import: the caller passes THREE and a label factory,
// so the triangle and draw-call budgets are tested in node (test/office3d-floors.test.mjs).
// Static furniture is baked into one vertex-coloured mesh per floor (plus one glass mesh), so a floor costs a few
// dozen draw calls even with six animated figures.
import { segs } from './tier.mjs';
import { FLOOR_H } from './floors.mjs';
import { receptionFigure } from './avatar.mjs';

export const TRI_BUDGET = 60_000;   // visible triangles at any moment
export const DRAW_BUDGET = 150;     // draw calls per floor
export const SEAT_COLOR = { NOVA: 0xe0a13a, CLAUDE: 0xd97757, CODEX: 0x3f7fd1, MAYA: 0xc9508f, DOT: 0x3aa58a, MUSE: 0x8b6cd6 };
export const TONE = { busy: 0x2f9e44, wait: 0xe8a317, ok: 0x5c7cfa, bad: 0xe03131, stop: 0xc92a2a, unknown: 0x9aa0a6 };
export const GREY = 0xb8bcc2;
// 2F floor plan (metres). x → east, z → south. Seat desks face north (towards the NOVA command desk).
export const PLACES = {
  NOVA: { x: 0, z: 0.6, rot: 0 },
  CLAUDE: { x: -6, z: -3.2, rot: 0 },
  CODEX: { x: -2.5, z: -3.2, rot: 0 },
  MAYA: { x: 2.5, z: -3.2, rot: 0 },
  DOT: { x: 6, z: -3.2, rot: 0 },
  MUSE: { x: 6, z: 1.2, rot: -Math.PI / 2 },
};
export const LIFT_POS = { x: 10.2, z: -8.7 };
// Reserved for RN-OFFICE-004 (MAYA GLB works): named anchors where a loaded model may be attached. With no
// asset the built-in primitive placeholder stays.
export const ASSET_SLOTS = { '1F': ['lobby-display'], '2F': ['wall-display'], '3F': ['gallery-wall'] };

function baker(THREE) {
  const pos = [], nor = [], col = [];
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), c = new THREE.Color(), v = new THREE.Vector3();
  const q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const api = {
    geo(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      q.setFromEuler(e.set(rx, ry, rz)); m.compose(p.set(x, y, z), q, one); nm.getNormalMatrix(m); c.setHex(color);
      const P = g.attributes.position, N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
        col.push(c.r, c.g, c.b);
      }
      if (g !== geo) g.dispose();
      geo.dispose();
    },
    box(w, h, d, color, x, y, z, ry = 0) { api.geo(new THREE.BoxGeometry(w, h, d), color, { x, y, z, ry }); },
    get empty() { return pos.length === 0; },
    mesh(material) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return new THREE.Mesh(g, material);
    },
  };
  return api;
}

export function countTriangles(root) {
  let n = 0;
  root.traverse((o) => {
    if (!o.visible) return;
    if (o.isSprite) n += 2;
    else if (o.isMesh && o.geometry) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  });
  return Math.round(n);
}
export function countDrawCalls(root) {
  let n = 0;
  root.traverse((o) => { if (o.visible && (o.isMesh || o.isSprite)) n += 1; });
  return n;
}
// Visibility along the parent chain matters for the budget: count only what is actually rendered.
export function visibleStats(root) {
  let tri = 0, calls = 0;
  const walk = (o) => {
    if (!o.visible) return;
    if (o.isSprite) { tri += 2; calls += 1; }
    else if (o.isMesh && o.geometry) { tri += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; calls += 1; }
    for (const ch of o.children) walk(ch);
  };
  walk(root);
  return { triangles: Math.round(tri), calls };
}

export function disposeTree(root) {
  const seen = new Set();
  root.traverse((o) => {
    o.geometry?.dispose?.();
    for (const mt of [].concat(o.material ?? [])) {
      if (seen.has(mt)) continue;
      seen.add(mt); mt.map?.dispose?.(); mt.dispose?.();
    }
  });
  root.removeFromParent?.();
}

// ctx: { THREE, tier, label(text, opts) → Sprite }
export function buildFloor(id, ctx) {
  const { THREE } = ctx;
  const S = (n) => segs(ctx.tier, n);
  const bk = baker(THREE), glass = baker(THREE), fixed = baker(THREE), plate = baker(THREE);
  const group = new THREE.Group();
  group.name = id;
  // replaceable: built-in furniture meshes a loaded MAYA model takes over; sign: the built-in exterior plate; the lift
  // frame (fixed) and every label stay.
  const out = { id, group, seats: null, doors: null, slots: {}, replaceable: [], sign: [], fixed: null, labels: {}, npc: null, hot: {} };
  const lambert = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });
  // tag: furniture-specific labels are recorded in out.labels so a loaded MAYA model can move them onto its own furniture.
  // pri (RN-OFFICE-006): 2 = room name, 1 = anything else; the scene arranges labels on the screen by it (lib/labels.mjs).
  const label = (t, o, x, y, z, tag, pri = 1) => { const s = ctx.label(t, o); s.position.set(x, y, z); s.userData.text = t; s.userData.pri = pri; group.add(s); if (tag) out.labels[tag] = s; return s; };

  // RN-OFFICE-011: invisible tap areas (lift, receptionist, manager's desk). action = what the page opens.
  const hot = (action, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
    m.name = 'hit-proxy'; m.userData.action = action; m.position.set(x, y, z); group.add(m); out.hot[action] = m; return m;
  };

  const lift = () => {
    const { x, z } = LIFT_POS;
    fixed.box(2.2, 2.8, 0.3, 0x868e96, x, 1.4, z);
    const dm = new THREE.MeshLambertMaterial({ color: 0xced4da });
    const dl = new THREE.Mesh(new THREE.BoxGeometry(0.86, 2.3, 0.05), dm), dr = new THREE.Mesh(new THREE.BoxGeometry(0.86, 2.3, 0.05), dm);
    dl.position.set(x - 0.45, 1.2, z + 0.17); dr.position.set(x + 0.45, 1.2, z + 0.17);
    group.add(dl, dr);
    out.doors = { left: dl, right: dr, x };
    label(`${id} 電梯`, { size: 50, w: 400, bg: 'rgba(33,37,41,0.92)', color: '#ffd43b' }, x, 3.2, z + 0.3).userData.action = 'lift';
    hot('lift', 2.4, 2.9, 0.8, x, 1.45, z + 0.2);
  };
  const shell = () => {
    bk.box(26, 0.1, 18, 0xdcd6cb, 0, -0.05, 0);
    bk.box(26, 3, 0.2, 0xf8f9fa, 0, 1.5, -9);
    bk.box(0.2, 3, 18, 0xf8f9fa, -13, 1.5, 0);
    // The floor title is a screen label now (office/3d/app.mjs, lib/labels.mjs): a 3D label here sat behind the wall or on top of others.
    lift();
  };
  const plant = (x, z) => { bk.geo(new THREE.ConeGeometry(0.35, 1.1, S(8)), 0x2f9e44, { x, y: 0.55, z }); bk.box(0.3, 0.2, 0.3, 0x6b5b45, x, 0.1, z); };
  const sofa = (x, z, ry) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    let [px, pz] = at(0, 0); bk.box(1.8, 0.4, 0.8, 0x4c6a92, px, 0.3, pz, ry);
    [px, pz] = at(0, 0.35); bk.box(1.8, 0.5, 0.15, 0x3e5878, px, 0.7, pz, ry);
  };
  const glassRoom = (x, z, w, d, name, tag) => {
    for (const [wx, wz, ww, wd] of [[0, -d / 2, w, 0.06], [-w / 2, 0, 0.06, d], [w / 2, 0, 0.06, d]]) {
      glass.box(ww, 2.4, wd, 0x9fc6e6, x + wx, 1.2, z + wz);
      bk.box(ww, 0.08, wd + 0.02, 0x6b7280, x + wx, 2.4, z + wz);
    }
    bk.box(w, 0.02, d, 0xe9e4da, x, 0.01, z);
    label(name, { size: 56 }, x, 2.85, z - d / 2, tag, 2);
  };
  const deskStatic = (color, px, pz, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const b = (w, h, d, col, lx, ly, lz) => bk.box(w, h, d, col, px + lx * c + lz * s, ly, pz - lx * s + lz * c, rot);
    b(1.6, 0.06, 0.8, 0xd9c7a7, 0, 0.74, 0);
    for (const [lx, lz] of [[-0.75, -0.35], [0.75, -0.35], [-0.75, 0.35], [0.75, 0.35]]) b(0.05, 0.74, 0.05, 0x55585e, lx, 0.37, lz);
    b(0.5, 0.12, 0.03, color, 0, 0.83, 0.38);
    b(0.7, 0.42, 0.04, 0x2b2f36, 0, 1.08, -0.25);
    b(0.06, 0.2, 0.06, 0x2b2f36, 0, 0.86, -0.25);
    b(0.5, 0.08, 0.5, 0x3d4350, 0, 0.48, 0.75);
    b(0.5, 0.55, 0.07, 0x3d4350, 0, 0.8, 1.0);
    b(0.06, 0.44, 0.06, 0x55585e, 0, 0.22, 0.75);
  };

  if (id === 'ext') {
    bk.box(70, 0.1, 56, 0xc9d3c1, 0, -0.1, 4);                        // grounds
    bk.box(10, 0.04, 14, 0xb5b0a6, 0, -0.02, 15);                     // forecourt path
    for (let i = 0; i <= 3; i++) bk.box(26.4, 0.3, 18.4, 0x868e96, 0, i * FLOOR_H, 0); // slabs incl. roof
    for (const [x, z] of [[-13, -9], [13, -9], [-13, 9], [13, 9]]) bk.box(0.4, 12, 0.4, 0x6b7280, x, 6, z);
    // Curtain wall: glass panes + mullion grid (one merged mesh each).
    glass.box(26, 12, 0.1, 0x8fb8d8, 0, 6, 9); glass.box(26, 12, 0.1, 0x8fb8d8, 0, 6, -9);
    glass.box(0.1, 12, 18, 0x8fb8d8, -13, 6, 0); glass.box(0.1, 12, 18, 0x8fb8d8, 13, 6, 0);
    for (let x = -13; x <= 13.01; x += 2) { bk.box(0.1, 12, 0.14, 0x4a5058, x, 6, 9.05); bk.box(0.1, 12, 0.14, 0x4a5058, x, 6, -9.05); }
    for (let z = -9; z <= 9.01; z += 2) { bk.box(0.14, 12, 0.1, 0x4a5058, 13.05, 6, z); bk.box(0.14, 12, 0.1, 0x4a5058, -13.05, 6, z); }
    for (let i = 1; i <= 2; i++) { bk.box(26, 0.1, 0.16, 0x4a5058, 0, i * FLOOR_H + 0.9, 9.06); bk.box(0.16, 0.1, 18, 0x4a5058, 13.06, i * FLOOR_H + 0.9, 0); }
    // Entrance: canopy on two posts over a dark glass door.
    bk.box(6, 0.2, 3, 0x343a40, 0, 3.2, 10.5);
    bk.box(0.2, 3.2, 0.2, 0x343a40, -2.8, 1.6, 11.8); bk.box(0.2, 3.2, 0.2, 0x343a40, 2.8, 1.6, 11.8);
    bk.box(2.6, 2.6, 0.12, 0x1c2128, 0, 1.3, 9.12);
    // Signage position about 6 m above ground (placeholder plate with the building name).
    plate.box(10, 1.3, 0.25, 0x212529, 0, 6, 9.2);
    const plateLabel = label('RN 101', { size: 80, w: 512, bg: 'rgba(33,37,41,0.0)', color: '#ffd43b' }, 0, 6, 9.42);
    plateLabel.scale.multiplyScalar(0.9);
    out.sign.push(plateLabel);
    for (const x of [-9, 9]) { bk.geo(new THREE.ConeGeometry(1.1, 3, S(10)), 0x2f9e44, { x, y: 1.5, z: 13 }); }
  } else if (id === '1F') {
    shell();
    bk.box(5, 1.1, 0.9, 0x6b5b45, 0, 0.55, -2);                        // reception counter
    bk.box(5.2, 0.08, 1.1, 0xd9c7a7, 0, 1.13, -2);
    bk.box(4, 1.6, 0.08, 0x212529, 0, 1.9, -4.2);                      // lobby display wall
    label('接待員｜點我導覽', { size: 56 }, 0, 2.5, -3.2, 'reception', 2).userData.action = 'reception';
    // Fixed front-desk host (RN-OFFICE-011): not one of the six AI seats, so no marker, no STOP sign, no status box.
    out.npc = receptionFigure(THREE, S); out.npc.position.set(0, 0, -3.2); group.add(out.npc);
    hot('reception', 1.1, 1.8, 0.9, 0, 0.9, -3.2);
    out.slots['lobby-display'] = { x: 0, y: 1.9, z: -4.1 };
    bk.box(6, 0.02, 5, 0xe9e4da, -6.5, 0.01, 4);                       // waiting area rug
    sofa(-8, 5.5, 0); sofa(-4.8, 5.5, 0); sofa(-10, 3, Math.PI / 2);
    bk.geo(new THREE.CylinderGeometry(0.6, 0.6, 0.4, S(16)), 0xd9c7a7, { x: -6.5, y: 0.2, z: 3.2 });
    bk.box(4, 0.02, 4, 0xd0d4d9, 9.5, 0.01, -6.2);                     // lift hall floor
    label('電梯廳', { size: 50, w: 320 }, 8.2, 2.3, -6);
    plant(-11, -7); plant(11, 6);
  } else if (id === '2F') {
    shell();
    // NOVA command desk: curved console with a wall display behind it.
    bk.geo(new THREE.CylinderGeometry(1.6, 1.6, 0.8, S(24), 1, true, Math.PI * 1.15, Math.PI * 0.7), 0x495057, { x: 0, y: 0.4, z: 0.2 });
    bk.geo(new THREE.RingGeometry(1.25, 1.65, S(24), 1, Math.PI * 1.15, Math.PI * 0.7), 0xd9c7a7, { x: 0, y: 0.81, z: 0.2, rx: -Math.PI / 2 });
    bk.box(3.4, 1.6, 0.08, 0x212529, 0, 1.9, -1.4);
    out.slots['wall-display'] = { x: 0, y: 1.9, z: -1.3 };
    label('NOVA 黑板｜點我查詢', { size: 50, w: 560 }, 0, 3.05, -1.4, 'nova-desk').userData.action = 'nova';
    for (const seat of ['CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE']) { const p = PLACES[seat]; deskStatic(SEAT_COLOR[seat], p.x, p.z, p.rot); }
    glassRoom(8.5, 5.5, 6, 5, '會議室', 'meeting');
    bk.geo(new THREE.CylinderGeometry(1.3, 1.3, 0.06, S(24)), 0xd9c7a7, { x: 8.5, y: 0.74, z: 5.5 });
    bk.box(0.12, 0.72, 0.12, 0x55585e, 8.5, 0.36, 5.5);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; bk.box(0.45, 0.5, 0.45, 0x3d4350, 8.5 + Math.cos(a) * 1.8, 0.25, 5.5 + Math.sin(a) * 1.8); }
    plant(-11, 7);
    // Six figures (NOVA standing at the command desk) — only the stored model changes what they do.
    const seats = {};
    const screenMat = () => new THREE.MeshBasicMaterial({ color: 0x1a1d22 });
    for (const [seat, p] of Object.entries(PLACES)) {
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.z); g.rotation.y = p.rot;
      let screen = null;
      if (seat !== 'NOVA') {
        screen = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.36), screenMat());
        screen.position.set(0, 1.08, -0.228); g.add(screen);
      } else {
        screen = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.4), screenMat());
        screen.position.set(0, 1.9, -1.95); g.add(screen); // wall display face: world z = -1.35 (NOVA group is at z 0.6)
      }
      const f = figure(THREE, seat, S);
      f.position.z = seat === 'NOVA' ? 0.9 : 0.75;
      g.add(f);
      const stop = ctx.label('STOP', { size: 60, w: 256, bg: 'rgba(201,42,42,0.95)', color: '#ffffff' });
      stop.position.set(0, 0.45, -0.45); stop.scale.multiplyScalar(0.55); stop.visible = false; g.add(stop);
      // Invisible hit proxy (desk + chair area): the desks are baked into the floor mesh, so tapping one must still pick its seat.
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(...(seat === 'NOVA' ? [3.2, 1.2, 1.8] : [1.8, 1.4, 1.9])), new THREE.MeshBasicMaterial({ visible: false }));
      proxy.name = 'hit-proxy'; proxy.position.set(0, seat === 'NOVA' ? 0.6 : 0.7, seat === 'NOVA' ? -0.5 : 0.4); g.add(proxy);
      group.add(g);
      seats[seat] = { group: g, fig: f, screen, stopSign: stop, anim: 'unknown', phase: (seat.charCodeAt(0) * 7) % 6 };
    }
    out.seats = seats;
  } else if (id === '3F') {
    shell();
    bk.box(3.2, 0.08, 1.2, 0x6b5b45, 0, 0.76, -3);                    // manager's desk (RIVER is a person: no figure)
    for (const x of [-1.4, 1.4]) bk.box(0.08, 0.72, 1.1, 0x55585e, x, 0.36, -3);
    bk.box(0.6, 0.08, 0.6, 0x212529, 0, 0.5, -1.9); bk.box(0.6, 0.6, 0.1, 0x212529, 0, 0.85, -1.6);
    bk.box(0.9, 0.5, 0.05, 0x2b2f36, 0, 1.15, -3.3);
    label('RIVER｜MANAGER', { size: 56 }, 0, 2.6, -3, 'chairman', 2).userData.action = 'manager';
    label('公司客服信箱', { size: 50, w: 400 }, 0, 2.8, -8.6, 'mailbox').userData.action = 'manager';
    hot('manager', 3.2, 1.5, 1.8, 0, 0.75, -2.7);
    bk.box(4.5, 1.6, 0.08, 0x343a40, 0, 1.6, -8.8);                   // gallery wall
    out.slots['gallery-wall'] = { x: 0, y: 1.6, z: -8.7 };
    bk.box(4, 0.8, 0.5, 0x6b5b45, -7, 0.4, -8.5);                      // credenza
    sofa(-6, 3, 0); sofa(-2.5, 3, 0);
    bk.geo(new THREE.CylinderGeometry(0.7, 0.7, 0.4, S(16)), 0xd9c7a7, { x: -4.2, y: 0.2, z: 1.8 });
    bk.box(7, 0.02, 6, 0xe9e4da, -4.2, 0.01, 2.4);
    glassRoom(5, 3, 7, 6, '接待與簡報', 'briefing');
    plant(-11, 7); plant(11, 7);
  } else throw new Error(`unknown floor ${id}`);

  const solid = bk.mesh(lambert());
  group.add(solid);
  if (id !== 'ext') out.replaceable.push(solid);
  if (!glass.empty) {
    const gm = glass.mesh(lambert({ transparent: true, opacity: id === 'ext' ? 0.3 : 0.22, depthWrite: false }));
    group.add(gm);
    if (id !== 'ext') out.replaceable.push(gm);
  }
  if (!fixed.empty) { out.fixed = fixed.mesh(lambert()); group.add(out.fixed); }
  if (!plate.empty) { const pm = plate.mesh(lambert()); group.add(pm); out.sign.push(pm); }
  return out;
}

// Original figure: capsule body, round head, one accessory per seat so they are told apart without a colour.
export function figure(THREE, seat, S = (n) => n) {
  const color = SEAT_COLOR[seat];
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const headMat = new THREE.MeshLambertMaterial({ color: 0xf1d7c0 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
  const lm = (c) => new THREE.MeshLambertMaterial({ color: c });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.42, 4, S(10)), bodyMat); body.position.y = 0.78; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, S(14), S(10)), headMat); head.position.y = 1.33; g.add(head);
  const armGeo = new THREE.CapsuleGeometry(0.06, 0.3, 3, S(6));
  const armL = new THREE.Mesh(armGeo, bodyMat); armL.position.set(-0.27, 0.86, -0.12); armL.rotation.x = -1.1; g.add(armL);
  const armR = new THREE.Mesh(armGeo, bodyMat); armR.position.set(0.27, 0.86, -0.12); armR.rotation.x = -1.1; g.add(armR);
  const box = (w, h, d, c) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lm(c));
  const acc = {
    NOVA: () => { const m = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, S(20), Math.PI), dark); m.position.y = 1.36; return m; },
    CLAUDE: () => { const m = new THREE.Group(); for (const x of [-0.07, 0.07]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, S(14)), dark); r.position.set(x, 1.35, -0.18); m.add(r); } return m; },
    CODEX: () => { const m = box(0.34, 0.08, 0.1, 0x1c7ed6); m.position.set(0, 1.36, -0.15); return m; },
    MAYA: () => { const m = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.05, 6, S(16)), lm(0xffd43b)); m.rotation.x = Math.PI / 2; m.position.y = 1.12; return m; },
    DOT: () => { const m = new THREE.Group(); const st = box(0.02, 0.18, 0.02, 0x2b2f36); st.position.y = 1.58; const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, S(8), 6), lm(0x3aa58a)); b.position.y = 1.69; m.add(st, b); return m; },
    MUSE: () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, S(16)), lm(0x5f3dc4)); m.position.set(0.03, 1.5, 0); m.rotation.z = 0.2; return m; },
  }[seat]();
  g.add(acc);
  const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: TONE.unknown }));
  marker.position.y = 1.85; g.add(marker);
  g.userData = { seat, body, head, armL, armR, marker, bodyMat, color };
  return g;
}

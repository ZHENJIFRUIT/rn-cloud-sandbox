// RN-OFFICE-011 — original figures made from primitive shapes: the 1F receptionist and the local visitor. THREE is passed
// in, so both are built and measured in node. Neither is an AI seat: no status marker, no STOP sign, no work state.
export const LOOKS = Object.freeze([
  { id: 'sky', label: '天空藍', top: 0x4dabf7, bottom: 0x364fc7, hair: 0x4a3222, style: 'short' },
  { id: 'coral', label: '珊瑚紅', top: 0xff8787, bottom: 0x5c3d2e, hair: 0x2b2326, style: 'bob' },
  { id: 'mint', label: '薄荷綠', top: 0x63e6be, bottom: 0x2b4a43, hair: 0x6b4423, style: 'bun' },
  { id: 'sun', label: '向日黃', top: 0xffd43b, bottom: 0x495057, hair: 0x1f1b1a, style: 'cap' },
  { id: 'grape', label: '葡萄紫', top: 0xb197fc, bottom: 0x3b2f63, hair: 0x8d5524, style: 'bob' },
  { id: 'cream', label: '奶油白', top: 0xfff3d6, bottom: 0x7a6651, hair: 0x3a2a20, style: 'short' },
]);
export const lookOf = (id) => LOOKS.find((l) => l.id === id) ?? LOOKS[0];

// Faces +z (the walking direction at yaw 0). About 1.5 m tall.
function person(THREE, S, { top, bottom, hair, style, skirt = false }) {
  const g = new THREE.Group();
  const mats = {};
  const lm = (c) => (mats[c] ??= new THREE.MeshLambertMaterial({ color: c }));
  const add = (parent, geo, c, x, y, z) => { const m = new THREE.Mesh(geo, lm(c)); m.position.set(x, y, z); parent.add(m); return m; };
  const limb = (x, y, len, r, c, tip) => { // pivot at the joint, so a rotation swings the limb
    const p = new THREE.Group(); p.position.set(x, y, 0); g.add(p);
    add(p, new THREE.CapsuleGeometry(r, len, 3, S(8)), c, 0, -len / 2 - r * 0.5, 0);
    add(p, new THREE.SphereGeometry(r * 1.15, S(8), S(6)), tip, 0, -len - r, r * 0.3);
    return p;
  };
  const SKIN = 0xf3d3b8, SHOE = 0x343a40;
  const legL = limb(-0.1, 0.5, 0.3, 0.075, bottom, SHOE), legR = limb(0.1, 0.5, 0.3, 0.075, bottom, SHOE);
  add(g, new THREE.CapsuleGeometry(0.19, 0.28, 4, S(12)), top, 0, 0.76, 0);
  if (skirt) add(g, new THREE.CylinderGeometry(0.17, 0.27, 0.3, S(14)), bottom, 0, 0.5, 0);
  const armL = limb(-0.25, 0.96, 0.26, 0.055, top, SKIN), armR = limb(0.25, 0.96, 0.26, 0.055, top, SKIN);
  armL.rotation.z = -0.14; armR.rotation.z = 0.14;
  const head = new THREE.Group(); head.position.y = 1.28; g.add(head);
  add(head, new THREE.SphereGeometry(0.2, S(16), S(12)), SKIN, 0, 0, 0);
  for (const x of [-0.07, 0.07]) { add(head, new THREE.SphereGeometry(0.024, S(8), S(6)), 0x2b2326, x, 0.01, 0.187); add(head, new THREE.SphereGeometry(0.028, S(8), S(6)), 0xf4a59a, x * 1.75, -0.055, 0.155); }
  const smile = add(head, new THREE.TorusGeometry(0.045, 0.01, 4, S(10), Math.PI), 0xb4493f, 0, -0.055, 0.186); smile.rotation.z = Math.PI;
  const cap = add(head, new THREE.SphereGeometry(0.212, S(16), S(8), 0, Math.PI * 2, 0, Math.PI * 0.5), style === 'cap' ? top : hair, 0, 0.03, -0.02); cap.rotation.x = -0.3;
  if (style === 'bob') add(head, new THREE.SphereGeometry(0.205, S(14), S(10)), hair, 0, -0.03, -0.05);
  if (style === 'bun') add(head, new THREE.SphereGeometry(0.09, S(10), S(8)), hair, 0, 0.2, -0.1);
  if (style === 'cap') { const b = add(head, new THREE.CylinderGeometry(0.13, 0.13, 0.02, S(12)), bottom, 0, 0.1, 0.16); b.scale.z = 0.8; }
  g.userData = { legL, legR, armL, armR, head, add };
  return g;
}
export function visitorFigure(THREE, look, S = (n) => n) { const g = person(THREE, S, lookOf(look)); g.name = 'visitor'; return g; }
// Front-desk host: navy uniform, gold scarf, name plate, hair bun, a small headset.
export function receptionFigure(THREE, S = (n) => n) {
  const g = person(THREE, S, { top: 0x14213d, bottom: 0x14213d, hair: 0x4a2f22, style: 'bun', skirt: true });
  const { add, head } = g.userData;
  const scarf = add(g, new THREE.TorusGeometry(0.12, 0.035, 6, S(14)), 0xe0a13a, 0, 1.06, 0.01); scarf.rotation.x = Math.PI / 2;
  add(g, new THREE.BoxGeometry(0.07, 0.11, 0.03), 0xe0a13a, 0.03, 0.99, 0.17);
  add(g, new THREE.BoxGeometry(0.13, 0.05, 0.02), 0xffffff, -0.09, 0.9, 0.185);
  const band = add(head, new THREE.TorusGeometry(0.215, 0.012, 5, S(18), Math.PI), 0x343a40, 0, 0.01, 0); band.rotation.y = 0;
  add(head, new THREE.SphereGeometry(0.035, S(8), S(6)), 0x343a40, 0.2, 0, 0.02);
  g.name = 'reception';
  return g;
}
// Walking swing from the real speed; standing still = arms and legs at rest.
export function poseWalk(g, phase, speed) {
  const u = g.userData, k = Math.min(1, speed / 2.6), s = Math.sin(phase) * 0.75 * k;
  u.legL.rotation.x = s; u.legR.rotation.x = -s; u.armL.rotation.x = -s * 0.8; u.armR.rotation.x = s * 0.8;
}
// The receptionist greets: waves while `wave` is true, otherwise stands with a slight nod. A greeting, not a work state.
export function poseReception(g, t, wave) {
  const u = g.userData;
  u.armR.rotation.z = wave ? 2.5 + Math.sin(t * 9) * 0.28 : 0.14;
  u.head.rotation.x = Math.sin(t * 1.1) * 0.03; u.head.rotation.z = wave ? 0.08 : 0;
}

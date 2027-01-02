// RN-OFFICE-011: walkable grid, path finding, walker, receptionist and visitor figures, page wiring. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../office/3d/vendor/three/three.module.min.js';
import { buildGrid, isFree, nearestFree, clearLine, findPath, createWalker, stepWalker, SPEED } from '../office/3d/lib/walk.mjs';
import { LOOKS, visitorFigure, receptionFigure, poseWalk } from '../office/3d/lib/avatar.mjs';
import { buildFloor, visibleStats, TRI_BUDGET, DRAW_BUDGET } from '../office/3d/lib/build.mjs';

const quad = (x0, z0, x1, z1, y) => [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
const wall = (x0, z0, x1, z1, y0 = 0, y1 = 2) => [x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0];
// 8 × 6 m room, a wall across the middle with a gap at the east end, a lamp at 1.9 m, a rug.
const room = [...quad(-4, -3, 4, 3, 0), ...wall(-4, 0, 2.5, 0), ...quad(0, 1, 1, 2, 1.9), ...quad(-3, 1, -2, 2, 0.02)];

test('grid: floor is walkable, walls are not, lamps and rugs do not block, outside is never free', () => {
  const g = buildGrid(room);
  assert.ok(isFree(g, 0.5, 1.5) && isFree(g, -2.5, 1.5) && isFree(g, 0, -2));
  assert.ok(!isFree(g, 0, 0) && !isFree(g, 6, 0) && !isFree(g, 99, 99));
  const p = nearestFree(g, 50, 50); assert.ok(isFree(g, p.x, p.z));
  const c = buildGrid(room, [{ x: 0, z: -2, r: 0.4 }]); assert.ok(!isFree(c, 0, -2));
  assert.equal(nearestFree(buildGrid([]), 0, 0), null);
  assert.deepEqual(findPath(buildGrid([]), { x: 0, z: 0 }, { x: 1, z: 1 }), []);
});
test('grid: a sealed corner is not reachable and never chosen', () => {
  const g = buildGrid([...quad(-4, -3, 4, 3, 0), ...wall(-4, 0, 4, 0), ...wall(-1, 0, -1, 3)]);
  assert.ok(isFree(g, 0, -2)); assert.ok(!isFree(g, -2.5, 2));
});
test('path: goes round the wall, every leg is clear; the walker arrives without entering a blocked cell', () => {
  const g = buildGrid(room), from = { x: -3, z: -2 }, to = { x: -3, z: 2 };
  assert.ok(!clearLine(g, from, to));
  const path = findPath(g, from, to);
  assert.ok(path.length >= 2);
  let a = from; for (const p of path) { assert.ok(clearLine(g, a, p)); a = p; }
  for (const dt of [16, 33, 100]) {
    const w = createWalker(from.x, from.z); w.path = findPath(g, from, to);
    let n = 0;
    for (; n < 2000 && w.path.length; n++) { stepWalker(w, dt, g); assert.ok(isFree(g, w.x, w.z)); assert.ok(w.speed <= SPEED + 1e-6); }
    assert.ok(Math.hypot(w.x - to.x, w.z - to.z) < 0.3, `dt ${dt} ends at ${w.x},${w.z}`);
  }
});
test('steering with keys slides along a wall, stops when released', () => {
  const g = buildGrid(room), w = createWalker(-2, -1);
  for (let i = 0; i < 120; i++) { stepWalker(w, 16, g, { x: 1, z: 1 }); assert.ok(isFree(g, w.x, w.z)); }
  assert.ok(w.x > -1, 'slid east along the wall');
  for (let i = 0; i < 60; i++) stepWalker(w, 16, g, null);
  assert.equal(w.speed, 0);
});
test('figures: light, distinct, no status marker; standing still is at rest', () => {
  for (const l of LOOKS) { const s = visibleStats(visitorFigure(THREE, l.id)); assert.ok(s.triangles < 4000 && s.calls <= 26, `${l.id} ${JSON.stringify(s)}`); }
  const r = receptionFigure(THREE); assert.equal(r.userData.marker, undefined); assert.equal(r.userData.seat, undefined);
  const v = visitorFigure(THREE, 'sky'); poseWalk(v, 1, 0); assert.equal(Math.abs(v.userData.legL.rotation.x), 0);
  poseWalk(v, 1, SPEED); assert.notEqual(v.userData.legL.rotation.x, 0);
});
test('1F has the fixed receptionist, apart from the six seats; every floor plus a visitor stays inside the budgets', () => {
  const label = (t) => { const s = new THREE.Sprite(); s.userData.text = t; return s; };
  const visitor = visibleStats(visitorFigure(THREE, 'bob'));
  for (const id of ['1F', '2F', '3F']) {
    const f = buildFloor(id, { THREE, tier: 'high', label }), s = visibleStats(f.group);
    assert.ok(s.triangles + visitor.triangles <= TRI_BUDGET && s.calls + visitor.calls <= DRAW_BUDGET, `${id} ${JSON.stringify(s)}`);
    assert.equal(!!f.npc, id === '1F'); assert.ok(f.hot.lift);
    if (f.seats) assert.ok(!('reception' in f.seats));
    if (id === '3F') { const t = f.group.children.filter((o) => o.isSprite).map((o) => o.userData.text); assert.ok(t.includes('RIVER｜MANAGER') && t.includes('公司客服信箱')); }
  }
});
test('page wiring: read-only, no seat can be faked by the visitor, typing does not switch floors', () => {
  const app = readFileSync(new URL('../office/3d/app.mjs', import.meta.url), 'utf8'), html = readFileSync(new URL('../office/3d/index.html', import.meta.url), 'utf8');
  assert.ok(!/method:\s*['"](?:POST|PUT|PATCH|DELETE)|sendBeacon|WebSocket|XMLHttpRequest/.test(app));
  assert.match(app, /typing\(e\)/);
  assert.match(app, /目前看不到其他真人訪客/);
  for (const k of ['reception', 'visitor', 'nova', 'cards', 'manager']) assert.ok(html.includes(`data-p="${k}"`), k);
});

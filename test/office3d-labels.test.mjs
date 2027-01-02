// RN-OFFICE-006 tests: floor-title text and timing, and the label-avoidance algorithm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../office/3d/vendor/three/three.module.min.js';
import { floorTitle, FLOOR_TITLE, avoidOverlap, overlapRatio, worstOverlap, insideBounds, PRI, MAX_OVERLAP } from '../office/3d/lib/labels.mjs';
import { buildFloor } from '../office/3d/lib/build.mjs';
import { VIEW_IDS } from '../office/3d/lib/floors.mjs';

const box = (id, x, y, w, h, pri, extra = {}) => ({ id, x, y, w, h, pri, ...extra });

test('floor titles: exact text for 1F / 2F / 3F, none for the exterior or an unknown view', () => {
  assert.equal(floorTitle('1F'), 'RN 101｜1F 接待大廳');
  assert.equal(floorTitle('2F'), 'RN 101｜2F AI 員工辦公區');
  assert.equal(floorTitle('3F'), 'RN 101｜3F MANAGER ROOM');
  assert.equal(floorTitle('ext'), '');
  assert.equal(floorTitle('9F'), '');
  assert.deepEqual(Object.keys(FLOOR_TITLE), ['1F', '2F', '3F']);
});

test('floor titles: built floors no longer carry a fixed 3D title; the page shows it in a screen label that follows the view', () => {
  const label = (t) => { const s = new THREE.Sprite(); s.userData.made = t; return s; };
  for (const id of ['1F', '2F', '3F']) {
    const f = buildFloor(id, { THREE, tier: 'high', label });
    const texts = f.group.children.filter((o) => o.isSprite).map((o) => o.userData.text);
    assert.ok(!texts.some((t) => /^RN 101｜/.test(t)), `${id}: no 3D floor title`);
    assert.ok(texts.some((t) => /電梯/.test(t)), `${id}: lift label stays`);
  }
  const app = readFileSync(new URL('../office/3d/app.mjs', import.meta.url), 'utf8');
  assert.match(app, /showTitle\(id\);/, 'goView updates the title');
  assert.match(app, /t\.hidden = !txt/, 'no title on the exterior');
  const html = readFileSync(new URL('../office/3d/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="floortitle"[^>]*hidden/);
  const css = readFileSync(new URL('../office/3d/styles.css', import.meta.url), 'utf8');
  assert.match(css, /#floortitle \{ position: fixed; left: 8px;/);
});

test('room-name labels carry a higher priority than the lift and desk labels', () => {
  const label = () => new THREE.Sprite();
  const f = buildFloor('2F', { THREE, tier: 'high', label });
  const by = Object.fromEntries(f.group.children.filter((o) => o.isSprite && o.userData.pri).map((o) => [o.userData.text, o.userData.pri]));
  assert.equal(by['NOVA 黑板｜點我查詢'], 1);
  assert.ok(Object.values(by).some((p) => p === 2), 'a room name exists on 2F');
  assert.equal(by['2F 電梯'], 1);
});

test('overlapRatio: share of the smaller box that is covered', () => {
  assert.equal(overlapRatio(box('a', 0, 0, 100, 20), box('b', 200, 0, 100, 20)), 0);
  assert.equal(overlapRatio(box('a', 0, 0, 100, 20), box('b', 0, 0, 100, 20)), 1);
  assert.ok(Math.abs(overlapRatio(box('a', 0, 0, 100, 20), box('b', 50, 0, 100, 20)) - 0.5) < 1e-9);
  assert.equal(overlapRatio(box('a', 0, 0, 100, 20), box('b', 0, 0, 20, 10)), 1); // small box fully inside
});

test('avoidOverlap: a stack of overlapping labels ends at most 20 % overlapped, inside the bounds', () => {
  const bounds = { x0: 0, y0: 60, x1: 390, y1: 780 };
  const boxes = [box('a', 200, 300, 160, 30, 1), box('b', 210, 305, 160, 30, 2), box('c', 190, 298, 160, 30, 1), box('d', 205, 310, 120, 30, 2), box('e', 200, 300, 200, 30, 1)];
  const out = avoidOverlap(boxes, { bounds });
  const placed = out.map((o, i) => ({ ...boxes[i], x: o.x, y: o.y }));
  assert.ok(worstOverlap(placed) <= MAX_OVERLAP, `worst ${worstOverlap(placed)}`);
  for (const p of placed) assert.ok(insideBounds(p, bounds));
  assert.ok(worstOverlap(boxes) > 0.8, 'the input really did overlap');
});

test('avoidOverlap: a status box (fixed, top priority) never moves; the room name moves first, then the rest', () => {
  const status = box('NOVA', 200, 300, 120, 24, PRI.status, { fixed: true });
  const room = box('meeting', 205, 302, 120, 30, PRI.room);
  const other = box('lift', 200, 300, 120, 30, PRI.other);
  const out = avoidOverlap([status, room, other], { bounds: { x0: 0, y0: 0, x1: 800, y1: 800 } });
  const get = (id) => out.find((o) => o.id === id);
  assert.deepEqual([get('NOVA').dx, get('NOVA').dy], [0, 0], 'status box stays');
  // the higher-priority room name is placed first, so it moves no more than the lift label does
  assert.ok(Math.hypot(get('meeting').dx, get('meeting').dy) <= Math.hypot(get('lift').dx, get('lift').dy) + 1e-9);
  const all = [status, room, other].map((b) => ({ ...b, x: get(b.id).x, y: get(b.id).y }));
  assert.ok(worstOverlap(all) <= MAX_OVERLAP);
});

test('avoidOverlap: a label that is already clear keeps its place (no needless moves)', () => {
  const boxes = [box('a', 100, 100, 80, 20, 1), box('b', 300, 100, 80, 20, 2)];
  const out = avoidOverlap(boxes, { bounds: { x0: 0, y0: 0, x1: 400, y1: 400 } });
  assert.ok(out.every((o) => o.dx === 0 && o.dy === 0));
});

test('avoidOverlap: a label outside the bounds (behind the wall of the screen, under the banner) is pulled in', () => {
  const out = avoidOverlap([box('edge', 380, 30, 200, 30, 1)], { bounds: { x0: 0, y0: 70, x1: 390, y1: 780 } });
  const p = { ...box('edge', out[0].x, out[0].y, 200, 30, 1) };
  assert.ok(insideBounds(p, { x0: 0, y0: 70, x1: 390, y1: 780 }));
});

test('avoidOverlap: people first — a crowd around one status box leaves the status box at its original place', () => {
  const fixed = box('CLAUDE', 150, 400, 100, 22, PRI.status, { fixed: true });
  const crowd = ['r1', 'r2', 'r3'].map((id, i) => box(id, 150 + i * 5, 400 + i * 3, 110, 28, PRI.room));
  const out = avoidOverlap([fixed, ...crowd], { bounds: { x0: 0, y0: 60, x1: 390, y1: 780 } });
  assert.equal(out[0].x, 150); assert.equal(out[0].y, 400);
  assert.ok(worstOverlap([fixed, ...crowd].map((b, i) => ({ ...b, x: out[i].x, y: out[i].y }))) <= MAX_OVERLAP);
});

test('CODEX round 1: label size on the screen uses camera-space depth, not the straight distance to the camera', () => {
  const src = readFileSync(new URL('../office/3d/lib/scene.mjs', import.meta.url), 'utf8');
  assert.match(src, /const d = -lv\.clone\(\)\.applyMatrix4\(camera\.matrixWorldInverse\)\.z;/);
  assert.doesNotMatch(src, /const d = lv\.distanceTo\(lcam\)/);
});

test('CODEX round 2: arranged labels are not frustum-culled (their quad is moved with Sprite.center)', () => {
  const src = readFileSync(new URL('../office/3d/lib/scene.mjs', import.meta.url), 'utf8');
  assert.match(src, /s\.frustumCulled = false;/);
});

test('CODEX round 3: the floor title follows the banner height on every frame, not only on view changes', () => {
  const src = readFileSync(new URL('../office/3d/app.mjs', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function feedLayout()'));
  assert.match(fn, /\$\('floortitle'\)\.style\.top = top;/);
});

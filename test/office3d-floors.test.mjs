// RN-OFFICE-003 tests: floor navigation, lazy build/dispose, performance tier, geometry budgets. Node only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../office/3d/vendor/three/three.module.min.js';
import { createNav, VIEW_IDS, KEY_TO_VIEW, TRANSITION_TOTAL_MS, KEEP_NAVS, floorBase } from '../office/3d/lib/floors.mjs';
import { selectTier, forcedTier, segs, pixelRatioFor, createFpsGovernor, TIERS } from '../office/3d/lib/tier.mjs';
import { buildFloor, visibleStats, disposeTree, TRI_BUDGET, DRAW_BUDGET } from '../office/3d/lib/build.mjs';

const label = () => new THREE.Sprite();

test('four views exist (外觀, 1F, 2F, 3F), keys 1-4 map to them, exterior is the start', () => {
  assert.deepEqual(VIEW_IDS, ['ext', '1F', '2F', '3F']);
  assert.deepEqual(Object.values(KEY_TO_VIEW), VIEW_IDS);
  assert.equal(createNav().current, 'ext');
  assert.ok(floorBase('3F') > floorBase('2F') && floorBase('2F') > floorBase('1F'));
});

test('transition state machine: closing → moving → opening → idle in under one second', () => {
  assert.ok(TRANSITION_TOTAL_MS < 1000);
  const n = createNav();
  assert.equal(n.phase, 'idle');
  assert.equal(n.go('2F').view, '2F');
  assert.equal(n.phase, 'closing');
  assert.equal(n.doors(), 1);
  assert.equal(n.tick(100), 'closing');
  assert.equal(n.tick(200), 'moving');
  assert.equal(n.doors(), 0);
  assert.equal(n.tick(300), 'opening');
  assert.equal(n.tick(300), 'idle');
  assert.equal(n.doors(), 1);
  assert.equal(n.go('2F'), null, 'same view is not a change');
  assert.equal(n.go('9F'), null, 'unknown view is ignored');
});

test('floors that were never visited are never built; a floor is built on first entry only', () => {
  const n = createNav();
  assert.deepEqual(n.built, []);
  assert.deepEqual(n.go('2F').build, ['2F']);
  assert.deepEqual(n.built, ['2F']);
  n.go('ext');
  assert.deepEqual(n.go('2F').build, [], 'second entry reuses the built floor');
  assert.equal(n.isBuilt('1F'), false);
  assert.equal(n.isBuilt('3F'), false);
});

test('a floor not visited for more than two navigations is disposed; the current and recent ones are kept', () => {
  const n = createNav();
  const gone = [];
  for (const v of ['1F', '2F', '3F', 'ext']) gone.push(...n.go(v).dispose);
  assert.ok(KEEP_NAVS === 2);
  assert.deepEqual(gone, ['1F'], '1F was last seen three moves ago; 2F and 3F are still recent');
  n.go('2F');
  assert.ok(!n.built.includes('1F'));
  assert.ok(n.built.includes('2F'));
  assert.equal(n.go('1F').build[0], '1F', 'a disposed floor is built again when revisited');
});

test('reset drops every floor so a tier change rebuilds from scratch', () => {
  const n = createNav();
  n.go('1F'); n.go('2F');
  assert.deepEqual(n.reset().sort(), ['1F', '2F']);
  assert.deepEqual(n.built, []);
});

test('tier: device traits pick low or high', () => {
  const mac = { hardwareConcurrency: 8, deviceMemory: 8, screenWidth: 1440, touch: false };
  assert.equal(selectTier(mac).tier, 'high');
  assert.equal(selectTier({ hardwareConcurrency: 6, deviceMemory: undefined, screenWidth: 1280, touch: false }).tier, 'high', 'memory hidden → other traits decide');
  assert.equal(selectTier({ ...mac, deviceMemory: 4 }).tier, 'low');
  assert.equal(selectTier({ ...mac, hardwareConcurrency: 4 }).tier, 'low');
  assert.equal(selectTier({ hardwareConcurrency: 6, screenWidth: 390, touch: true }).tier, 'low', 'phone');
  assert.equal(selectTier({ hardwareConcurrency: 8, screenWidth: 1024, touch: true }).tier, 'high', 'tablet-size touch screen is not a phone');
  assert.equal(selectTier({}).tier, 'high');
});

test('tier: URL ?tier=low|high overrides traits; anything else is ignored', () => {
  const weak = { hardwareConcurrency: 2, deviceMemory: 2, screenWidth: 390, touch: true };
  const mac = { hardwareConcurrency: 8, deviceMemory: 8, screenWidth: 1440, touch: false };
  assert.deepEqual(selectTier(weak, '?tier=high'), { tier: 'high', forced: true, reason: 'URL' });
  assert.equal(selectTier(mac, '?tier=low').tier, 'low');
  assert.equal(forcedTier('?tier=ultra'), null);
  assert.equal(selectTier(weak, '?tier=ultra').tier, 'low');
  assert.equal(forcedTier('?sim=1&tier=low'), 'low');
});

test('tier settings: low ≤1 px ratio, no antialias, half segments; high ≤1.5; no shadows on either', () => {
  assert.equal(pixelRatioFor('low', 3), 1);
  assert.equal(pixelRatioFor('high', 3), 1.5);
  assert.equal(pixelRatioFor('high', 1), 1);
  assert.equal(TIERS.low.antialias, false);
  assert.equal(TIERS.low.shadows, false);
  assert.equal(TIERS.high.shadows, false);
  assert.equal(segs('low', 24), 12);
  assert.equal(segs('low', 5), 3);
  assert.equal(segs('high', 24), 24);
});

test('FPS governor: 3 s of average <30 fps drops high → low once; healthy or short dips do not', () => {
  const run = (fpsOf, seconds, g = createFpsGovernor()) => {
    let t = 1000, dropped = false;
    for (let i = 0; i < seconds * 60; i++) { const dt = 1000 / fpsOf(t); t += dt; if (g.sample(t, dt)) dropped = true; }
    return { g, dropped };
  };
  assert.equal(run(() => 60, 10).dropped, false);
  assert.equal(run(() => 45, 10).g.tier, 'high');
  const slow = run(() => 20, 10);
  assert.equal(slow.dropped, true);
  assert.equal(slow.g.tier, 'low');
  // Not before three seconds have passed.
  const g = createFpsGovernor(); let t = 0, early = false;
  for (let i = 0; i < 80; i++) { t += 50; if (g.sample(t, 50)) early = true; }  // 20 fps for 4 s → fires once after the 3 s window
  assert.equal(g.tier, 'low');
  const g2 = createFpsGovernor(); t = 0; early = false;
  for (let i = 0; i < 50; i++) { t += 50; if (g2.sample(t, 50)) early = true; } // 2.5 s only
  assert.equal(early, false);
  // A brief stall inside an otherwise healthy window does not average below 30.
  const g3 = createFpsGovernor(); t = 0; let bad = false;
  for (let i = 0; i < 600; i++) { const dt = i % 100 === 99 ? 200 : 16; t += dt; if (g3.sample(t, dt)) bad = true; }
  assert.equal(bad, false);
  // A long gap (hidden tab) restarts the window instead of counting as slowness.
  const g4 = createFpsGovernor(); t = 0; bad = false;
  g4.sample(t += 16, 16); g4.sample(t += 30_000, 30_000);
  for (let i = 0; i < 100; i++) { t += 16; if (g4.sample(t, 16)) bad = true; }
  assert.equal(bad, false);
  // Already low: nothing more to drop.
  assert.equal(createFpsGovernor({ tier: 'low' }).sample(5000, 100), false);
});

test('geometry budgets: every view ≤ 60,000 visible triangles and ≤ 150 draw calls, on both tiers', () => {
  for (const tier of ['high', 'low']) {
    for (const id of VIEW_IDS) {
      const f = buildFloor(id, { THREE, tier, label });
      const s = visibleStats(f.group);
      assert.ok(s.triangles > 0 && s.triangles <= TRI_BUDGET, `${tier} ${id} triangles ${s.triangles}`);
      assert.ok(s.calls <= DRAW_BUDGET, `${tier} ${id} draw calls ${s.calls}`);
      disposeTree(f.group);
    }
  }
});

test('even all four groups visible at once stay inside the budget; low has fewer triangles than high', () => {
  const tri = (tier) => { const root = new THREE.Group(); for (const id of VIEW_IDS) root.add(buildFloor(id, { THREE, tier, label }).group); return visibleStats(root); };
  const hi = tri('high'), lo = tri('low');
  assert.ok(hi.triangles <= TRI_BUDGET && lo.triangles < hi.triangles);
});

test('floor contents: exterior has a sign near 6 m; 2F has six figures; 1F/3F have none', () => {
  const ext = buildFloor('ext', { THREE, tier: 'high', label });
  const signs = []; ext.group.traverse((o) => { if (o.isSprite) signs.push(o.position.y); });
  assert.ok(signs.some((y) => Math.abs(y - 6) < 0.5), 'sign label at about 6 m');
  const f2 = buildFloor('2F', { THREE, tier: 'high', label });
  assert.deepEqual(Object.keys(f2.seats), ['NOVA', 'CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE']);
  for (const id of ['1F', '3F']) assert.equal(buildFloor(id, { THREE, tier: 'high', label }).seats, null);
  for (const id of ['1F', '2F', '3F']) assert.ok(buildFloor(id, { THREE, tier: 'high', label }).doors, `${id} has lift doors`);
});

test('dispose releases geometry and removes the group from its parent', () => {
  const root = new THREE.Group();
  const f = buildFloor('3F', { THREE, tier: 'high', label });
  root.add(f.group);
  let disposed = 0;
  f.group.traverse((o) => o.geometry?.addEventListener('dispose', () => { disposed += 1; }));
  disposeTree(f.group);
  assert.ok(disposed > 0);
  assert.equal(root.children.length, 0);
});

test('truthfulness is kept: figures stay still without a record; nothing in the new code invents status', () => {
  const src = ['scene.mjs', 'build.mjs'].map((f) => readFileSync(`office/3d/lib/${f}`, 'utf8')).join('\n');
  const f2 = buildFloor('2F', { THREE, tier: 'high', label });
  assert.ok(Object.values(f2.seats).every((o) => o.anim === 'unknown' && o.stopSign.visible === false), 'default = unknown, no STOP sign');
  assert.match(src, /unknown' \? 0\.5 : 1/, '未知 is half transparent');
  assert.doesNotMatch(src, /Math\.random/, 'no random activity');
  assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/, 'no network in the scene code');
  const app = readFileSync('office/3d/app.mjs', 'utf8');
  assert.match(app, /SIM = new URLSearchParams\(location\.search\)\.get\('sim'\) === '1'/);
});

test('page has the four buttons wired, keys 1-4, and ≥44 px touch targets', () => {
  const app = readFileSync('office/3d/app.mjs', 'utf8');
  assert.match(app, /VIEW_IDS\.map/);
  assert.match(app, /KEY_TO_VIEW\[e\.key\]/);
  assert.match(readFileSync('office/3d/styles.css', 'utf8'), /#views button \{[^}]*min-height: 44px/);
});

test('CODEX round 1: hidden labels stay measurable; smoke-test selector quotes the floor value', () => {
  const css = readFileSync('office/3d/styles.css', 'utf8');
  assert.match(css, /body\.lab-off #labels \{ visibility: hidden; \}/);
  assert.doesNotMatch(css, /lab-off #labels[^{]*\{[^}]*display: none/);
  assert.match(readFileSync('office/3d/scripts/check3d.mjs', 'utf8'), /button\[data-v="\$\{v\}"\]/);
});

test('CODEX round 2: every seat group keeps a pickable desk proxy although the desks are baked', () => {
  const f = buildFloor('2F', { THREE, tier: 'high', label });
  f.group.updateMatrixWorld(true);
  for (const [seat, o] of Object.entries(f.seats)) {
    assert.ok(o.group.children.some((c) => c.name === 'hit-proxy' && c.material.visible === false), `${seat} proxy`);
    // Ray straight down onto the desk top from above hits this seat's group.
    const p = o.group.position;
    const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 6, p.z), new THREE.Vector3(0, -1, 0));
    const proxy = o.group.children.find((c) => c.name === 'hit-proxy');
    assert.ok(ray.intersectObject(proxy, false).length > 0, `${seat} desk area is hit`);
  }
});

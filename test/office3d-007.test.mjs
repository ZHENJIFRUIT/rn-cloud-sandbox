// RN-OFFICE-007 tests: the remaining CODEX findings of PR #38, label edge cases, and the GitHub rate-limit display.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { avoidOverlap, worstOverlap, insideBounds, farOffscreen, overlapRatio } from '../office/3d/lib/labels.mjs';
import { fromSnapshot } from '../office/3d/lib/model.mjs';
import { detectRateLimit, limitBanner, limitedModel, resetClock, saveLast, loadLast, rememberLimit, clearLimit, limitedUntil, KEY_SNAP } from '../office/3d/lib/ratelimit.mjs';
import { collect } from '../office/app/lib/github.mjs';
import { project, assertPublicSafe, SCHEMA } from '../office/app/lib/core.mjs';
import { testSources, TEST_NOW } from '../office/fixtures/test-sources.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const box = (id, x, y, w, h, pri = 1) => ({ id, x, y, w, h, pri });
const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const snap = () => project(testSources(), TEST_NOW);
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

// ---- CODEX P2 #1: a moved label must not be culled by the frustum (Frustum.intersectsSprite ignores Sprite.center)
test('P2-1: arranged labels switch frustum culling off', () => {
  const scene = read('office/3d/lib/scene.mjs');
  assert.match(scene, /s\.frustumCulled = false/);
  assert.match(scene, /Sprite\.center/);
});

// ---- CODEX P2 #2: floor title follows a banner whose height changes
test('P2-2: the floor title is re-placed when the banner height changes (ResizeObserver on #bar, and every layout feed)', () => {
  const app = read('office/3d/app.mjs');
  assert.match(app, /new ResizeObserver\(\(\) => showTitle\(office\.stats\(\)\.view\)\)\.observe\(\$\('bar'\)\)/);
  assert.match(app, /if \(\$\('floortitle'\)\.style\.top !== top\)/);
});

// ---- CODEX P2 #3: off-screen anchors must not all land on the same edge
test('P2-3: two 100×20 labels anchored at (-1000,-1000) on a 390×844 screen end less than 20 % overlapped', () => {
  const bounds = { x0: 0, y0: 0, x1: 390, y1: 844 };
  const boxes = [box('a', -1000, -1000, 100, 20), box('b', -1000, -1000, 100, 20)];
  const out = avoidOverlap(boxes, { bounds });
  const placed = out.map((o, i) => ({ ...boxes[i], x: o.x, y: o.y }));
  assert.ok(worstOverlap(placed) < 0.2, `worst ${worstOverlap(placed)}`);
  for (const p of placed) assert.ok(insideBounds(p, bounds));
  // the shift is still measured from the original anchor
  out.forEach((o, i) => { assert.equal(o.dx, o.x - boxes[i].x); assert.equal(o.dy, o.y - boxes[i].y); });
});

test('P2-3: many labels anchored far away spread out instead of piling up on one side', () => {
  const bounds = { x0: 0, y0: 60, x1: 390, y1: 780 };
  const boxes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => box(id, 5000, -3000, 120, 24));
  const out = avoidOverlap(boxes, { bounds });
  const placed = out.map((o, i) => ({ ...boxes[i], x: o.x, y: o.y }));
  assert.ok(worstOverlap(placed) <= 0.2, `worst ${worstOverlap(placed)}`);
  assert.ok(new Set(placed.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)).size === 6);
});

// ---- stale item: sprite size uses camera-space depth
test('sprite size uses camera-space depth, not distanceTo(camera)', () => {
  const scene = read('office/3d/lib/scene.mjs');
  assert.match(scene, /const d = -lv\.clone\(\)\.applyMatrix4\(camera\.matrixWorldInverse\)\.z/);
  assert.match(scene, /w: \(s\.scale\.x \* ppu\) \/ d, h: \(s\.scale\.y \* ppu\) \/ d/);
  // the only remaining distanceTo is the ray ratio that pulls a walled-off label to the wall face (not a size)
  assert.equal((scene.match(/distanceTo\(lcam\)/g) ?? []).length, 1);
});

// ---- label edge behaviour
test('far-off anchors are hidden, near-edge ones stay (more than half a screen width away = hidden)', () => {
  const screen = { w: 390, h: 844 };
  assert.equal(farOffscreen({ x: 100, y: 300 }, screen), false);
  assert.equal(farOffscreen({ x: -150, y: 300 }, screen), false);  // off the left edge by less than half a width
  assert.equal(farOffscreen({ x: -196, y: 300 }, screen), true);
  assert.equal(farOffscreen({ x: 390 + 196, y: 300 }, screen), true);
  assert.equal(farOffscreen({ x: 100, y: -423 }, screen), true);
  assert.equal(farOffscreen({ x: 100, y: 844 + 423 }, screen), true);
  assert.equal(farOffscreen({ x: 195, y: 422 }, screen), false);   // back on screen → shown again
});

test('scene hides far anchors and re-arranges on camera change (pan / zoom), asset load and data update', () => {
  const scene = read('office/3d/lib/scene.mjs');
  assert.match(scene, /farOffscreen\(\{ x: sx, y: sy \}, \{ w, h \}\)/);
  assert.match(scene, /camera\.matrixWorld\.elements\.map/);      // camera matrix is part of the arrange key
  assert.match(scene, /const moved = sprites\.some/);              // an asset moved a label → arrange again
  assert.match(scene, /\$\{JSON\.stringify\(layout\)\}/);           // layout (status boxes, banner height) is part of the key
});

test('arranger speed: 8 labels, worst case (all far and stacked), well under 2 ms per arrangement', () => {
  const bounds = { x0: 0, y0: 60, x1: 390, y1: 780 };
  const boxes = Array.from({ length: 8 }, (_, i) => box(`l${i}`, 9000, 9000, 110, 22, 1 + (i % 2)));
  const fixed = [{ id: 'f0', x: 100, y: 80, w: 150, h: 24, pri: 3, fixed: true }];
  avoidOverlap([...fixed, ...boxes], { bounds }); // warm up
  const N = 300, t0 = performance.now();
  for (let i = 0; i < N; i++) avoidOverlap([...fixed, ...boxes], { bounds });
  const ms = (performance.now() - t0) / N;
  assert.ok(ms < 2, `${ms.toFixed(3)} ms per arrangement`);
});

test('arranger: a few labels that already fit allocate no search candidates (result is exactly the clamped spot)', () => {
  const bounds = { x0: 0, y0: 0, x1: 390, y1: 844 };
  const out = avoidOverlap([box('a', 100, 100, 80, 20), box('b', 300, 400, 80, 20)], { bounds });
  assert.deepEqual(out.map((o) => [o.dx, o.dy]), [[0, 0], [0, 0]]);
  assert.ok(overlapRatio({ ...out[0], w: 80, h: 20 }, { ...out[1], w: 80, h: 20 }) === 0);
  const scene = read('office/3d/lib/scene.mjs');
  assert.match(scene, /arrangeMs/);
  const labels = read('office/3d/lib/labels.mjs');
  assert.ok(!/const cands = \[\]/.test(labels), 'no per-call candidate array');
});

// ---- rate limit
const epoch = (iso) => Math.floor(Date.parse(iso) / 1000);
const limitedFetch = (resetEpoch) => async () => ({ status: 403, ok: false, headers: { get: (k) => ({ 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '60', 'x-ratelimit-reset': String(resetEpoch) })[k] ?? null }, json: async () => ({ message: 'rate limit exceeded' }) });

test('collect() against a 403 with x-ratelimit-remaining 0 is detected as limited, with the reset time', async () => {
  const reset = epoch('2027-01-01T15:30:00Z');
  const src = await collect({ repo: REPO, fetchImpl: limitedFetch(reset) });
  const rl = detectRateLimit(src);
  assert.equal(rl.limited, true);
  assert.equal(rl.resetAt, reset);
});

test('a plain 403 (remaining not 0) or a 404 is not a rate limit', async () => {
  const f = (status, rem) => async () => ({ status, ok: false, headers: { get: (k) => (k === 'x-ratelimit-remaining' ? rem : null) }, json: async () => ({}) });
  assert.equal(detectRateLimit(await collect({ repo: REPO, fetchImpl: f(403, '12') })).limited, false);
  assert.equal(detectRateLimit(await collect({ repo: REPO, fetchImpl: f(404, '12') })).limited, false);
  assert.equal(detectRateLimit({ board: { ok: true } }).limited, false);
});

test('429 with remaining 0 is also a rate limit', async () => {
  const fx = async () => ({ status: 429, ok: false, headers: { get: (k) => ({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798817400' })[k] ?? null }, json: async () => ({}) });
  assert.equal(detectRateLimit(await collect({ repo: REPO, fetchImpl: fx })).limited, true);
});

test('banner text: exact wording with the reset time in Taipei', () => {
  const reset = epoch('2027-01-01T15:30:00Z'); // 23:30 Taipei
  assert.equal(resetClock(reset), '23:30');
  assert.equal(limitBanner(reset), 'GitHub 公開讀取已達每小時上限，約 23:30 恢復（台北時間）；目前無法讀取真實狀態');
  assert.equal(resetClock(epoch('2027-01-01T16:05:00Z')), '00:05'); // next day, never "24:05"
  assert.match(limitBanner(null), /約 未知時間 恢復/);
});

test('limited and never read before: every seat 未知, no animation, no handoff, no guessed data', () => {
  const m = limitedModel(null, epoch('2027-01-01T15:30:00Z'), TEST_NOW);
  assert.equal(m.banner, 'GitHub 公開讀取已達每小時上限，約 23:30 恢復（台北時間）；目前無法讀取真實狀態');
  assert.equal(m.limited, true);
  assert.equal(m.seats.length, 6);
  assert.ok(m.seats.every((s) => s.anim === 'unknown' && s.work === '未知' && s.tone === 'unknown'));
  assert.equal(m.handoffs.length, 0);
  assert.equal(m.mode, 'none');
});

test('limited with a last good read: shown, marked 上次成功讀取 + 可能已過期, stale, and nobody moves', () => {
  const s = snap();
  for (const t of s.team) t.stop = { state: 'clear', files: [] };
  s.team.find((x) => x.seat === 'CLAUDE').work = { state: 'claimed', taskId: 'RN-TEST-001' };
  assert.equal(fromSnapshot(s, TEST_NOW).seats.find((x) => x.seat === 'CLAUDE').anim, 'working'); // would animate normally
  const m = limitedModel({ savedAt: '2027-01-01T10:00:00.000Z', snap: s }, epoch('2027-01-01T15:30:00Z'), '2027-01-01T15:00:00.000Z');
  assert.match(m.banner, /^GitHub 公開讀取已達每小時上限，約 23:30 恢復（台北時間）；目前無法讀取真實狀態｜上次成功讀取：2027\/01\/01 18:00｜可能已過期$/);
  assert.equal(m.stale, true);
  // RN-OFFICE-010: the main status is 目前未知; the last known text is kept only as labelled history.
  assert.equal(m.seats.find((x) => x.seat === 'CLAUDE').work, '目前未知');
  assert.equal(m.seats.find((x) => x.seat === 'CLAUDE').history.work, '執行中');
  assert.ok(m.seats.every((x) => x.anim === 'unknown'));                   // but nobody is animated
  assert.ok(m.handoffs.every((h) => h.animate === false));
});

test('no automatic retry while limited: the page remembers the reset time and skips reading before it', () => {
  const st = memStore(), reset = epoch('2027-01-01T15:30:00Z');
  rememberLimit(st, reset);
  assert.equal(limitedUntil(st, Date.parse('2027-01-01T15:00:00Z')), reset);
  assert.equal(limitedUntil(st, Date.parse('2027-01-01T15:30:01Z')), null);  // after the reset the next load reads again
  clearLimit(st);
  assert.equal(limitedUntil(st, Date.parse('2027-01-01T15:00:00Z')), null);
  const app = read('office/3d/app.mjs');
  assert.match(app, /limitedUntil\(store, Date\.now\(\)\)/);
  assert.ok(!/setInterval\([^)]*loadSnapshot/.test(app));
  assert.match(app, /source === '伺服器快照'\) refresh/); // the timed refresh runs for the server snapshot only
});

test('localStorage holds only the structured snapshot, and only when it passes assertPublicSafe', () => {
  const st = memStore(), s = snap();
  assert.equal(saveLast(st, s, TEST_NOW, REPO), true);
  const stored = JSON.parse(st.m.get(KEY_SNAP));
  assert.deepEqual(Object.keys(stored).sort(), ['savedAt', 'snap']);
  assert.equal(assertPublicSafe(stored.snap, REPO), true);
  const back = loadLast(st, REPO, (x) => x.schema === SCHEMA && Array.isArray(x.team));
  assert.equal(back.savedAt, TEST_NOW);
  // a snapshot that would leak (an address-like string) is refused on save and on load
  const bad = JSON.parse(JSON.stringify(s)); bad.team[0].work = { state: 'claimed', note: 'write to someone@example.com' };
  const st2 = memStore();
  assert.equal(saveLast(st2, bad, TEST_NOW, REPO), false);
  assert.equal(st2.m.size, 0);
  st2.setItem(KEY_SNAP, JSON.stringify({ savedAt: TEST_NOW, snap: bad }));
  assert.equal(loadLast(st2, REPO, () => true), null);
  // junk or a broken timestamp is ignored
  st2.setItem(KEY_SNAP, 'not json'); assert.equal(loadLast(st2, REPO, () => true), null);
  st2.setItem(KEY_SNAP, JSON.stringify({ savedAt: 'yesterday', snap: s })); assert.equal(loadLast(st2, REPO, () => true), null);
  // no storage at all does not throw
  assert.equal(saveLast({ setItem() { throw new Error('quota'); } }, s, TEST_NOW, REPO), false);
});

test('page wiring: limited uses limitedModel; the banner carries no source label then; CSP unchanged (no new origin)', () => {
  const app = read('office/3d/app.mjs');
  assert.match(app, /limit \? limitedModel\(/);
  assert.match(app, /!model\.limited \? `｜\$\{sourceText\(\)\}`/); // RN-OFFICE-008: the label goes through sourceText()
  assert.match(read('office/3d/index.html'), /connect-src 'self' https:\/\/api\.github\.com;/);
});

// ---- check script
test('check3d waits for the real load (poll ≤ 15 s, three outcomes), no fixed 1.2 s wait', () => {
  const c = read('office/3d/scripts/check3d.mjs');
  assert.ok(!/sleep\(1200\)/.test(c));
  assert.match(c, /ASSET_TIMEOUT_MS = 15_000/);
  assert.match(c, /已掛上/); assert.match(c, /載入失敗/); assert.match(c, /逾時/);
  assert.match(c, /timedOutFiles/);
  for (const v of ["'ext'", "'2F'", '${v}']) assert.ok(c.includes(`waitFloor(d.name, ${v === '${v}' ? 'v' : v})`), v);
});

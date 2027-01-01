// RN101-3D-001 tests: the 3D view model shows only what the snapshot proves; simulation is always labelled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fromSnapshot, simulate, SEATS_3D, HANDOFF_ANIM_H } from '../office/3d/lib/model.mjs';
import { project } from '../office/app/lib/core.mjs';
import { testSources, TEST_NOW } from '../office/fixtures/test-sources.mjs';

const snap = () => project(testSources(), TEST_NOW);
const seat = (m, s) => m.seats.find((x) => x.seat === s);

test('six figures always exist; no snapshot → every one 未知, no handoff, mode none', () => {
  const m = fromSnapshot(null, TEST_NOW);
  assert.equal(m.mode, 'none');
  assert.deepEqual(m.seats.map((s) => s.seat), SEATS_3D);
  assert.ok(m.seats.every((s) => s.anim === 'unknown' && s.work === '未知' && s.stop === '未知'));
  assert.equal(m.handoffs.length, 0);
  assert.match(m.banner, /^無資料/);
});

test('a seat with no data source (MUSE) is 未知 and never animated', () => {
  const m = fromSnapshot(snap(), TEST_NOW);
  const muse = seat(m, 'MUSE');
  assert.equal(muse.anim, 'unknown');
  assert.equal(muse.work, '未知');
  assert.match(muse.note, /尚未接入/);
});

test('work state maps from the snapshot only; unknown/unrecognised state → 未知', () => {
  const s = snap();
  for (const m of s.team) { m.stop = { state: 'clear', files: [] }; }
  s.team.find((m) => m.seat === 'CLAUDE').work = { state: 'claimed', taskId: 'RN-TEST-001' };
  s.team.find((m) => m.seat === 'CODEX').work = { state: 'bogus' };
  s.team.find((m) => m.seat === 'DOT').work = { state: 'unknown', note: '沒有可驗證的任務紀錄' };
  const m = fromSnapshot(s, TEST_NOW);
  assert.equal(seat(m, 'CLAUDE').anim, 'working');
  assert.equal(seat(m, 'CLAUDE').task, 'RN-TEST-001');
  assert.equal(seat(m, 'CODEX').anim, 'unknown');
  assert.equal(seat(m, 'CODEX').work, '未知');
  assert.equal(seat(m, 'DOT').anim, 'unknown');
});

test('STOP wins over work; unreadable STOP is STOP 未知, never 無 STOP', () => {
  const s = snap();
  const c = s.team.find((m) => m.seat === 'CLAUDE');
  c.work = { state: 'claimed', taskId: 'RN-TEST-001' };
  c.stop = { state: 'stopped_seat', files: [] };
  const d = s.team.find((m) => m.seat === 'DOT');
  d.stop = { state: 'weird', files: [] };
  const m = fromSnapshot(s, TEST_NOW);
  assert.equal(seat(m, 'CLAUDE').anim, 'stopped');
  assert.equal(seat(m, 'CLAUDE').stopped, true);
  assert.equal(seat(m, 'DOT').stop, 'STOP 未知');
  assert.equal(seat(m, 'DOT').stopped, false);
});

test('handoffs come only from tasks with a real dispatch link; only recent ones animate', () => {
  const s = snap();
  const recent = new Date(Date.parse(TEST_NOW) - 3600_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const old = new Date(Date.parse(TEST_NOW) - (HANDOFF_ANIM_H + 1) * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const D = 'https://github.com/ZHENJIFRUIT/rn-cloud-sandbox/issues/11#issuecomment-9999999999';
  s.tasks = [
    { seat: 'MAYA', taskId: 'RN-TEST-101', eventId: 'D-20261220-001', at: recent, dispatchAt: recent, dispatchUrl: D },
    { seat: 'CLAUDE', taskId: 'RN-TEST-102', eventId: 'D-20261220-002', at: old, dispatchAt: old, dispatchUrl: D },
    // Old dispatch with a fresh result: not a new handoff (recency = dispatch time, not last activity).
    { seat: 'MUSE', taskId: 'RN-TEST-105', eventId: 'D-20261220-004', at: recent, dispatchAt: old, dispatchUrl: D },
    // No dispatch time: listed, never animated.
    { seat: 'CODEX', taskId: 'RN-TEST-106', eventId: 'D-20261220-005', at: recent, dispatchAt: null, dispatchUrl: D },
    { seat: 'CODEX', taskId: 'RN-TEST-103', eventId: null, at: recent, dispatchUrl: null }, // board-only: no handoff
    { seat: 'DOT', taskId: 'RN-TEST-104', eventId: 'D-20261220-003', at: recent, dispatchUrl: 'https://example.com/x' }, // foreign link
  ];
  const m = fromSnapshot(s, TEST_NOW);
  assert.deepEqual(m.handoffs.map((h) => [h.to, h.taskId, h.animate]).sort(), [['CLAUDE', 'RN-TEST-102', false], ['CODEX', 'RN-TEST-106', false], ['MAYA', 'RN-TEST-101', true], ['MUSE', 'RN-TEST-105', false]]);
  assert.ok(m.handoffs.every((h) => h.from === 'NOVA'));
});

test('stale snapshot is labelled; evidence links outside the public repo are dropped', () => {
  const s = snap();
  s.team.find((m) => m.seat === 'MAYA').lastActivity = { at: TEST_NOW, url: 'https://evil.example/x', identity: 'LEDGER' };
  s.team.find((m) => m.seat === 'MAYA').work = { state: 'completed', url: 'javascript:alert(1)' };
  const later = new Date(Date.parse(TEST_NOW) + 20 * 60_000).toISOString();
  const m = fromSnapshot(s, later);
  assert.equal(m.stale, true);
  assert.match(m.banner, /已過期/);
  assert.equal(seat(m, 'MAYA').url, null);
});

test('simulation is labelled on every surface and marked mode sim', () => {
  const m = simulate(TEST_NOW);
  assert.equal(m.mode, 'sim');
  assert.match(m.banner, /^模擬模式/);
  assert.ok(m.seats.every((s) => s.work.startsWith('模擬') && s.note.includes('模擬')));
  assert.ok(m.handoffs.every((h) => h.url === null));
});

test('real model never says 模擬', () => {
  const m = fromSnapshot(snap(), TEST_NOW);
  assert.equal(m.mode, 'real');
  assert.doesNotMatch(JSON.stringify(m), /模擬/);
});

test('page: CSP hash matches the import map; no remote script, model, texture or font', () => {
  const html = readFileSync('office/3d/index.html', 'utf8');
  const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1];
  const h = createHash('sha256').update(map).digest('base64');
  assert.ok(html.includes(`'sha256-${h}'`));
  assert.doesNotMatch(html, /\b(?:src|href)="https?:/);
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
  walk('office/3d');
  // The only binaries allowed: manifest-listed MAYA GLBs under office/3d/assets/ (checked in the next test).
  const listed = new Set(JSON.parse(readFileSync('office/3d/assets/MANIFEST.json', 'utf8')).assets.map((a) => join('office/3d/assets', a.file)));
  assert.ok(!files.some((f) => /\.(?:glb|gltf|fbx|obj|png|jpe?g|webp|ktx2|woff2?|ttf|otf|mp3|wav)$/i.test(f) && !listed.has(f)), 'no unlisted binary assets');
  for (const f of files.filter((x) => /\.(?:mjs|js)$/.test(x) && !x.includes('/vendor/') && !x.includes('/scripts/'))) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /\bimport\s[^;]*from\s+['"]https?:/, f);
  }
});

test('vendored three.js is the recorded r171 build with its MIT licence', () => {
  const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
  assert.equal(sha('office/3d/vendor/three/three.module.min.js'), '7beca683cc871059d68974082de4a98e3e589ae0c4322f1a22a25954d97552f1');
  assert.equal(sha('office/3d/vendor/three/three.core.min.js'), 'b54705636e2190fa8b8ccaa7212407340b5b4248a86fda2709a5a15798880b3e');
  assert.equal(sha('office/3d/vendor/three/addons/controls/OrbitControls.js'), 'ffe21e98ec99e876f1865bfc990d2ad302464f6b400f3295571fa5fc41abddfc');
  assert.equal(sha('office/3d/vendor/three/addons/loaders/GLTFLoader.js'), '45139faddd5aaf48ed2d62203d976e5cbd703db1a592de40527f9f6cf58abd44');
  assert.equal(sha('office/3d/vendor/three/addons/utils/BufferGeometryUtils.js'), 'c25b7930e570e9ec56173cd3b866ec8d2e10016630db3937efb439daf1cedbf6');
  assert.match(readFileSync('office/3d/vendor/three/LICENSE', 'utf8'), /MIT License/);
});

test('snapshot tasks carry the dispatch comment time for real dispatches only', () => {
  const s = snap();
  for (const t of s.tasks) {
    if (t.dispatchUrl) assert.match(t.dispatchAt, /^\d{4}-\d{2}-\d{2}T/);
    else assert.equal(t.dispatchAt, null);
  }
  assert.ok(s.tasks.some((t) => t.dispatchAt));
});

test('observed global STOP wins over an unreadable source in the banner', () => {
  const s = snap();
  s.owner.globalStop = { known: false, files: [{ branch: 'rn-pilot/intake-001', path: 'intake/STOP', scope: 'global' }] };
  assert.match(fromSnapshot(s, TEST_NOW).globalStop, /^全域 STOP（1/);
  s.owner.globalStop = { known: false, files: [] };
  assert.equal(fromSnapshot(s, TEST_NOW).globalStop, '全域 STOP 未知');
  s.owner.globalStop = { known: true, files: [] };
  assert.equal(fromSnapshot(s, TEST_NOW).globalStop, '無全域 STOP');
});

test('MAYA assets: manifest-listed, original, embedded-only glTF 2.0, pinned sha256, size caps', () => {
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const m = JSON.parse(readFileSync('office/3d/assets/MANIFEST.json', 'utf8'));
  assert.equal(m.format, 'rn101-assets/1');
  assert.ok(Array.isArray(m.assets));
  const onDisk = readdirSync('office/3d/assets').filter((f) => f !== 'MANIFEST.json' && f !== 'README.md');
  assert.deepEqual(onDisk.sort(), m.assets.map((a) => a.file).sort(), 'every file listed, every listed file present');
  let total = 0;
  for (const a of m.assets) {
    assert.deepEqual(Object.keys(a).sort(), ['bytes', 'file', 'sha256', 'source', 'taskId', 'triangles'].sort(), a.file);
    assert.match(a.file, /^[a-z0-9][a-z0-9-]{0,40}\.glb$/);
    assert.match(a.taskId, /^RN101-ART-\d{3}$/);
    assert.match(a.source, /^maya\/D-\d{8}-\d{3}$/);
    const b = readFileSync(join('office/3d/assets', a.file));
    assert.equal(b.length, a.bytes, a.file); assert.ok(b.length <= 512_000, a.file); total += b.length;
    assert.equal(sha(b), a.sha256, a.file);
    assert.equal(b.toString('latin1', 0, 4), 'glTF'); assert.equal(b.readUInt32LE(4), 2); assert.equal(b.readUInt32LE(8), b.length);
    const jl = b.readUInt32LE(12); assert.equal(b.toString('latin1', 16, 20), 'JSON');
    const gltf = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
    const v = glbFacts(gltf);
    assert.equal(v.uri, false, `${a.file}: embedded buffers only (decoded keys)`);
    assert.equal(v.ok, true, `${a.file}: ${v.reason}`);
    assert.equal(v.triangles, a.triangles, `${a.file}: manifest triangles must equal the GLB geometry`);
    assert.ok(v.triangles <= 20_000, a.file);
  }
  assert.ok(total <= 4_000_000, 'all assets together at most 4 MB');
});

// Facts derived from the decoded glTF JSON, never from its text: any "uri" key at any depth (escaped spellings decode
// to the same key), and the triangle count from primitives (TRIANGLES mode only; indexed or not).
export function glbFacts(g) {
  let uri = false;
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { if (k === 'uri') uri = true; walk(y); } };
  walk(g);
  const acc = Array.isArray(g.accessors) ? g.accessors : [];
  const count = (i) => (Number.isInteger(i) && acc[i] && Number.isInteger(acc[i].count) && acc[i].count >= 0 ? acc[i].count : null);
  let triangles = 0;
  for (const m of Array.isArray(g.meshes) ? g.meshes : []) for (const p of Array.isArray(m?.primitives) ? m.primitives : []) {
    if ((p.mode ?? 4) !== 4) return { ok: false, uri, reason: 'NON_TRIANGLE_MODE' };
    const n = p.indices !== undefined ? count(p.indices) : count(p.attributes?.POSITION);
    if (n === null || n % 3 !== 0) return { ok: false, uri, reason: 'BAD_PRIMITIVE' };
    triangles += n / 3;
  }
  return { ok: true, uri, triangles };
}

test('glbFacts: decoded uri keys and real triangle counts (CODEX P2 x2)', () => {
  const esc = JSON.parse('{"buffers":[{"u\\u0072i":"http://x/y.bin","byteLength":4}]}');
  assert.equal(glbFacts(esc).uri, true);
  assert.equal(glbFacts({ images: [{ uri: 'a.png' }] }).uri, true);
  const big = { accessors: [{ count: 60_003 }, { count: 3 }], meshes: [{ primitives: [{ indices: 0, attributes: { POSITION: 1 } }] }] };
  assert.equal(glbFacts(big).triangles, 20_001);
  assert.equal(glbFacts({ accessors: [{ count: 9 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }).triangles, 3);
  assert.equal(glbFacts({ accessors: [{ count: 4 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }).ok, false);
  assert.equal(glbFacts({ accessors: [{ count: 6 }], meshes: [{ primitives: [{ mode: 5, attributes: { POSITION: 0 } }] }] }).ok, false);
  assert.equal(glbFacts({ meshes: [{ primitives: [{ attributes: { POSITION: 7 } }] }] }).ok, false);
});

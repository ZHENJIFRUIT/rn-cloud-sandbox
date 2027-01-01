// RN-OFFICE-004 tests: verified GLB loading, on-demand floors, figures, camera framing. Node only, no browser:
// fetch / crypto.subtle / the GLTF parser are fakes, THREE objects are built by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import * as THREE from '../office/3d/vendor/three/three.module.min.js';
import { GLB_LABELS, createAssetLoader, inspectGlb, bakeMerged, cloneBody, buildSign, ASSET_FILES, FLOOR_AT, GLB_SEATS, SIGN_AT, MAX_GLB_BYTES } from '../office/3d/lib/assets.mjs';
import { frameFor, widthShare, projectBox, fitBox, BOX, PORTRAIT_ASPECT } from '../office/3d/lib/frame.mjs';
import { createNav } from '../office/3d/lib/floors.mjs';
import { buildFloor, PLACES } from '../office/3d/lib/build.mjs';

const manifest = JSON.parse(readFileSync('office/3d/assets/MANIFEST.json', 'utf8'));
const disk = (f) => { const b = readFileSync(`office/3d/assets/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const sha = (buf) => createHash('sha256').update(Buffer.from(buf)).digest('hex');
const glbWith = (json) => { // a minimal, self-consistent GLB container around a JSON chunk
  const j = Buffer.from(JSON.stringify(json)); const pad = (4 - (j.length % 4)) % 4; const jc = Buffer.concat([j, Buffer.alloc(pad, 0x20)]);
  const h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + jc.length, 8); h.writeUInt32LE(jc.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  const b = Buffer.concat([h, jc]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
// A fake network: url → ArrayBuffer | JSON; counts every request.
function net(files, { man = manifest } = {}) {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.endsWith('MANIFEST.json')) return { ok: !!man, json: async () => man };
    const f = url.split('/').pop();
    if (!(f in files)) return { ok: false };
    return { ok: true, arrayBuffer: async () => files[f] };
  };
  return { fetchFn, calls };
}
const realFiles = () => Object.fromEntries(manifest.assets.map((a) => [a.file, disk(a.file)]));
const fakeScene = () => ({ scene: new THREE.Group() });

test('loader: a listed file with matching size and sha256 is parsed; the manifest and the file are each fetched once', async () => {
  const n = net(realFiles()); let parsed = 0;
  const L = createAssetLoader({ fetchFn: n.fetchFn, subtle: webcrypto.subtle, parse: async () => { parsed += 1; return fakeScene(); } });
  const [a, b] = await Promise.all([L.load('lobby.glb'), L.load('lobby.glb')]);
  assert.equal(a.ok, true); assert.equal(a, b);
  assert.equal(parsed, 1);
  assert.deepEqual(n.calls, ['./assets/MANIFEST.json', './assets/lobby.glb']);
  assert.deepEqual(L.status(), { loaded: ['lobby.glb'], failed: [] });
});

test('loader: names outside MANIFEST.json (or shaped like paths) are refused before any file is fetched', async () => {
  const n = net({ ...realFiles(), 'extra.glb': disk('lobby.glb') });
  const L = createAssetLoader({ fetchFn: n.fetchFn, subtle: webcrypto.subtle, parse: async () => fakeScene() });
  for (const f of ['extra.glb', '../assets/lobby.glb', 'https://x.invalid/lobby.glb', '/lobby.glb', 'lobby.gltf', '', undefined, 'LOBBY.GLB']) {
    const r = await L.load(f);
    assert.equal(r.ok, false, String(f)); assert.equal(r.reason, 'NOT_LISTED', String(f));
  }
  assert.ok(n.calls.every((u) => u.endsWith('MANIFEST.json')), 'only the manifest was requested');
});

test('loader: sha256 mismatch, size mismatch, missing file, missing subtle, unreadable manifest → refused, never parsed, never retried', async () => {
  let parsed = 0; const parse = async () => { parsed += 1; return fakeScene(); };
  const wrongDigest = { digest: async () => new Uint8Array(32).buffer };
  let n = net(realFiles());
  let L = createAssetLoader({ fetchFn: n.fetchFn, subtle: wrongDigest, parse });
  assert.equal((await L.load('lobby.glb')).reason, 'HASH_MISMATCH');
  await L.load('lobby.glb'); await L.load('lobby.glb');
  assert.equal(n.calls.filter((u) => u.endsWith('lobby.glb')).length, 1, 'no retry');
  assert.deepEqual(L.status().failed, [{ file: 'lobby.glb', reason: 'HASH_MISMATCH' }]);

  const files = realFiles(); files['lobby.glb'] = files['lobby.glb'].slice(0, files['lobby.glb'].byteLength - 4);
  L = createAssetLoader({ fetchFn: net(files).fetchFn, subtle: webcrypto.subtle, parse });
  assert.equal((await L.load('lobby.glb')).reason, 'SIZE_MISMATCH');

  const flipped = new Uint8Array(disk('lobby.glb')); flipped[flipped.length - 1] ^= 1;
  L = createAssetLoader({ fetchFn: net({ ...realFiles(), 'lobby.glb': flipped.buffer }).fetchFn, subtle: webcrypto.subtle, parse });
  assert.equal((await L.load('lobby.glb')).reason, 'HASH_MISMATCH', 'same size, one bit changed');

  const { 'lobby.glb': _gone, ...rest } = realFiles();
  L = createAssetLoader({ fetchFn: net(rest).fetchFn, subtle: webcrypto.subtle, parse });
  assert.equal((await L.load('lobby.glb')).reason, 'FETCH_FAILED');

  L = createAssetLoader({ fetchFn: net(realFiles()).fetchFn, subtle: undefined, parse });
  assert.equal((await L.load('lobby.glb')).reason, 'NO_SUBTLE');

  L = createAssetLoader({ fetchFn: net(realFiles(), { man: null }).fetchFn, subtle: webcrypto.subtle, parse });
  assert.equal((await L.load('lobby.glb')).reason, 'NO_MANIFEST');
  assert.equal(parsed, 0, 'nothing failed verification was ever parsed');
});

test('loader: a GLB that carries any uri (even with a matching manifest hash) or a broken container is refused; parse errors fall back', async () => {
  const bad = glbWith({ asset: { version: '2.0' }, buffers: [{ byteLength: 4, uri: 'https://x.invalid/a.bin' }] });
  const nested = glbWith({ asset: { version: '2.0' }, images: [{ 'ur\u0069': 'data:image/png;base64,AA==' }] });
  const entry = (f, b) => ({ file: f, taskId: 'RN101-ART-999', source: 'maya/D-20270101-999', sha256: sha(b), bytes: b.byteLength, triangles: 0 });
  const man = { format: 'rn101-assets/1', assets: [entry('bad.glb', bad), entry('nested.glb', nested), entry('lobby.glb', disk('lobby.glb'))] };
  const files = { 'bad.glb': bad, 'nested.glb': nested, 'lobby.glb': disk('lobby.glb') };
  const L = createAssetLoader({ fetchFn: net(files, { man }).fetchFn, subtle: webcrypto.subtle, parse: async () => { throw new Error('boom'); } });
  assert.equal((await L.load('bad.glb')).reason, 'EXTERNAL_URI');
  assert.equal((await L.load('nested.glb')).reason, 'EXTERNAL_URI');
  assert.equal((await L.load('lobby.glb')).reason, 'PARSE_FAILED');
  assert.equal(inspectGlb(new ArrayBuffer(8)).reason, 'BAD_GLB');
  const cut = disk('lobby.glb').slice(0, 100);
  assert.equal(inspectGlb(cut).reason, 'BAD_GLB');
  for (const f of Object.values(ASSET_FILES)) assert.equal(inspectGlb(disk(f)).ok, true, f); // the real four are clean
});

test('loader: oversize manifest entries are refused', async () => {
  const man = { format: 'rn101-assets/1', assets: [{ ...manifest.assets[1], bytes: MAX_GLB_BYTES + 1 }] };
  const L = createAssetLoader({ fetchFn: net(realFiles(), { man }).fetchFn, subtle: webcrypto.subtle, parse: async () => fakeScene() });
  assert.equal((await L.load(manifest.assets[1].file)).reason, 'NOT_LISTED');
});

test('each floor maps to one listed file; the four views need four different files', () => {
  const listed = new Set(manifest.assets.map((a) => a.file));
  assert.deepEqual(Object.keys(ASSET_FILES).sort(), ['1F', '2F', '3F', 'ext']);
  for (const f of Object.values(ASSET_FILES)) assert.ok(listed.has(f), f);
  assert.equal(new Set(Object.values(ASSET_FILES)).size, 4);
});

test('on demand: a floor that was never entered is never requested (navigation builds only what is visited)', () => {
  const n = createNav();
  assert.deepEqual(n.built, []);
  assert.deepEqual(n.go('1F').build, ['1F']);
  assert.ok(!n.built.includes('2F') && !n.built.includes('3F'));
  // In the scene, a file is requested from exactly one place: right after a floor is built.
  const src = readFileSync('office/3d/lib/scene.mjs', 'utf8');
  assert.equal(src.match(/assets\.load\(/g).length, 2, 'per-floor file + the facade file for figure bodies');
  assert.match(src, /function requestAssets\(id, f\) \{\s*if \(!assets\) return;\s*const file = ASSET_FILES\[id\];/);
  assert.equal(src.match(/requestAssets\(/g).length, 2, 'defined once, called once (in ensure)');
  assert.match(src, /mountAssets\(f\);\s*if \(id === '2F'\) \{ dressSeats\(f\); applyModel\(\); \}\s*requestAssets\(id, f\);/);
  const app = readFileSync('office/3d/app.mjs', 'utf8');
  assert.doesNotMatch(app, /assets\.load\(/, 'app never preloads a floor');
  assert.match(src, /if \(floors\[id\] !== f\) return;/, 'a floor disposed while loading is not touched');
});

function tri(THREE_, mat, n = 1) { // n triangles, non-indexed
  const g = new THREE_.BufferGeometry();
  g.setAttribute('position', new THREE_.Float32BufferAttribute(Array.from({ length: 9 * n }, (_, i) => i % 7), 3));
  g.setAttribute('normal', new THREE_.Float32BufferAttribute(Array.from({ length: 9 * n }, () => 0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE_.Float32BufferAttribute(Array.from({ length: 6 * n }, () => 0), 2));
  return new THREE_.Mesh(g, mat);
}
const concat = (geos) => { // a stand-in for BufferGeometryUtils.mergeGeometries (which needs the import map in node)
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) out.setAttribute(k, new THREE.Float32BufferAttribute(geos.flatMap((g) => [...g.attributes[k].array]), 3));
  return out;
};

test('bakeMerged: one mesh per material, triangles kept, world transforms baked, source scene untouched, result disposable', () => {
  const root = new THREE.Group(); const a = new THREE.MeshStandardMaterial({ color: 0xff0000 }), b = new THREE.MeshStandardMaterial({ color: 0x00ff00 });
  const m1 = tri(THREE, a, 2), m2 = tri(THREE, a, 3), m3 = tri(THREE, b, 1);
  m1.position.set(5, 0, 0); root.add(m1, m2, m3); m3.name = 'keep-me';
  const beforeUuid = m1.geometry.uuid;
  const out = bakeMerged(THREE, concat, root);
  assert.equal(out.children.length, 2, 'two materials → two draw calls');
  const tris = out.children.map((m) => m.geometry.attributes.position.count / 3).sort();
  assert.deepEqual(tris, [1, 5]);
  assert.ok(out.children.every((m) => !m.geometry.attributes.uv && m.material !== a && m.material !== b), 'uv dropped, materials copied');
  const big = out.children.find((m) => m.geometry.attributes.position.count === 15);
  assert.equal(big.geometry.attributes.position.getX(0), 5 + 0, 'm1 was baked with its x=5 offset');
  assert.equal(m1.geometry.uuid, beforeUuid); assert.ok(m1.geometry.attributes.uv, 'the cached source keeps its geometry');
  let freed = 0; out.children.forEach((m) => m.geometry.addEventListener('dispose', () => { freed += 1; }));
  out.children.forEach((m) => m.geometry.dispose());
  assert.equal(freed, 2);
  const only = bakeMerged(THREE, concat, root, (o) => o.name === 'keep-me');
  assert.equal(only.children.length, 1);
});

test('buildSign keeps only sign-* nodes (and sits on the 6 m signage line)', () => {
  const root = new THREE.Group(); const mat = new THREE.MeshStandardMaterial();
  for (const n of ['sign-base', 'sign-led', 'facade-wall', 'ground', 'nova-body']) { const m = tri(THREE, mat, 1); m.name = n; root.add(m); }
  const s = buildSign(THREE, concat, root);
  assert.equal(s.children.length, 1);
  assert.equal(s.children[0].geometry.attributes.position.count / 3, 2, 'two sign nodes, nothing else');
  assert.equal(s.position.y + 3 * SIGN_AT.scale, 6, 'local y 3 lands on 6 m');
});

const fakeFacade = () => {
  const root = new THREE.Group();
  for (const seat of Object.keys(PLACES)) {
    const s = seat.toLowerCase(); const mat = new THREE.MeshStandardMaterial({ color: 0x123456 });
    const body = tri(THREE, mat); body.name = `${s}-body`; body.position.set(-3.75, 0.45, 1.2);
    for (const part of ['head', 'arm-l', 'arm-r']) { const p = tri(THREE, mat); p.name = `${s}-${part}`; body.add(p); }
    root.add(body);
  }
  root.animations = [{ name: 'waiting' }, { name: 'glow' }];
  return root;
};

test('figures: <seat>-body subtree is cloned with its own materials, faces north, carries no animation', () => {
  const scene = fakeFacade();
  const a = cloneBody(THREE, scene, 'CLAUDE'), b = cloneBody(THREE, scene, 'CLAUDE');
  assert.ok(a && a.head && a.armL && a.armR);
  assert.notEqual(a.node.material, b.node.material, 'each figure owns its materials (fading one never fades another)');
  assert.notEqual(a.node.material, scene.getObjectByName('claude-body').material);
  assert.equal(a.node.position.x, 0); assert.equal(a.node.position.z, 0); assert.equal(a.node.rotation.y, Math.PI);
  assert.equal(a.node.animations?.length ?? 0, 0);
  assert.equal(cloneBody(THREE, new THREE.Group(), 'NOVA'), null, 'missing node → built-in figure stays');
  const src = ['scene.mjs', 'assets.mjs', 'build.mjs'].map((f) => readFileSync(`office/3d/lib/${f}`, 'utf8')).join('\n') + readFileSync('office/3d/app.mjs', 'utf8');
  assert.doesNotMatch(src, /AnimationMixer|clipAction/, 'GLB clips are never played');
});

test('figures: without a real state they are still and half transparent; STOP sign stays hidden until the model says stopped', () => {
  const f = buildFloor('2F', { THREE, tier: 'high', label: () => new THREE.Sprite() });
  for (const o of Object.values(f.seats)) { assert.equal(o.anim, 'unknown'); assert.equal(o.stopSign.visible, false); }
  const src = readFileSync('office/3d/lib/scene.mjs', 'utf8');
  assert.match(src, /for \(const fm of u\.fade \?\? \[u\.bodyMat\]\) \{ fm\.transparent = s\.anim === 'unknown'; fm\.opacity = s\.anim === 'unknown' \? 0\.5 : 1;/);
  assert.match(src, /o\.stopSign\.visible = s\.stopped;/, 'STOP sign follows the model only');
  assert.match(src, /default: break; \/\/ stopped \/ unknown: still/);
  const i = src.indexOf('function animate'); assert.ok(i > 0);
  assert.match(src.slice(i), /const y0 = u\.baseY \?\? 0\.78, a0 = u\.armRest \?\? -1\.1;/, 'GLB figures use the same motion code with their own rest pose');
});

test('seats move onto the staff-floor desks only when that model is loaded; every seat has a desk', () => {
  assert.deepEqual(Object.keys(GLB_SEATS).sort(), Object.keys(PLACES).sort());
  const xs = new Set(Object.entries(GLB_SEATS).map(([, p]) => `${p.x},${p.z}`));
  assert.equal(xs.size, 6, 'six different desks');
  const src = readFileSync('office/3d/lib/scene.mjs', 'utf8');
  assert.match(src, /if \(id === '2F'\) \{ seatOnDesks\(f\); dressSeats\(f\); applyModel\(\); \}/);
  assert.ok(FLOOR_AT['2F'].ry === Math.PI);
});

test('floor replacement keeps the lift frame, labels and hit proxies; only furniture meshes are replaceable', () => {
  const lab = () => new THREE.Sprite();
  for (const id of ['1F', '2F', '3F']) {
    const f = buildFloor(id, { THREE, tier: 'low', label: lab });
    assert.ok(f.fixed && f.doors, `${id}: lift frame + doors are outside the replaceable set`);
    assert.ok(f.replaceable.length >= 1 && !f.replaceable.includes(f.fixed), id);
    assert.ok(f.group.children.filter((c) => c.isSprite).length >= 2, `${id}: labels are separate sprites`);
  }
  const f2 = buildFloor('2F', { THREE, tier: 'low', label: lab });
  assert.equal(f2.group.children.flatMap((g) => g.children ?? []).filter((c) => c.name === 'hit-proxy').length, 6);
  const ext = buildFloor('ext', { THREE, tier: 'low', label: lab });
  assert.equal(ext.replaceable.length, 0, 'the exterior building stays; only the sign plate is swapped');
  assert.ok(ext.sign.length >= 2);
});

test('camera framing (RN-OFFICE-005): portrait turns the floors 90° and fills ≥ 60 % width, ≥ 50 % height, uncropped; landscape and exterior unchanged', () => {
  const portrait = 390 / 844, landscape = 1280 / 800;
  assert.ok(portrait < PORTRAIT_ASPECT);
  for (const v of ['1F', '2F', '3F']) {
    for (const model of [true, false]) {
      const p = frameFor(v, portrait, { model }), l = frameFor(v, landscape, { model });
      assert.equal(p.turned, true); assert.equal(l.turned, false);
      // turned: the camera sits on the x side, the long side of the room runs up/down the screen; steeper than landscape
      assert.ok(Math.abs(p.dir[0]) > 0.3 && Math.abs(p.dir[2]) < 1e-9, `${v}: camera turned about y`);
      assert.ok(p.dir[1] > l.dir[1], `${v}: higher elevation in portrait`);
      assert.ok(Math.abs(Math.hypot(...p.dir) - 1) < 1e-9);
      const box = fitBox((model ? BOX.model : BOX.builtin)[v]);
      const pr = projectBox(box, p, portrait);
      assert.ok(pr.wShare >= 0.6, `${v} model=${model} width ${pr.wShare}`);
      assert.ok(pr.hShare >= 0.5, `${v} model=${model} height ${pr.hShare}`);
      assert.ok(pr.maxAbsX <= 1 && pr.maxAbsY <= 1, `${v} model=${model}: not cropped`);
      assert.ok(Math.abs(p.share - pr.wShare) < 1e-9);
      assert.ok(p.maxDist >= p.dist, 'the user can still zoom out from the default');
    }
    // landscape / desktop: the RN-OFFICE-004 camera, direction untouched
    assert.deepEqual(frameFor(v, landscape, { model: true }).dir.map((x) => +x.toFixed(6)), [0, +(16.2 / Math.hypot(16.2, 15)).toFixed(6), +(15 / Math.hypot(16.2, 15)).toFixed(6)]);
    assert.equal(frameFor(v, landscape, { model: true }).fov, 45);
    assert.ok(frameFor(v, landscape, { model: true }).dist >= Math.hypot(16.2, 15) * 0.85);
  }
  // the lift (x 10.2, z -8.7) lies inside the framed box, so it stays on screen
  for (const v of ['1F', '2F', '3F']) assert.ok(BOX.model[v].x1 >= 10.2 && BOX.model[v].z0 <= -8.7 || v === '3F');
  // the mounted model is framed tighter than the built-in shell
  assert.ok(frameFor('1F', portrait, { model: true }).dist < frameFor('1F', portrait).dist);
  // a narrow phone is still uncropped (aspect 0.38)
  for (const v of ['1F', '2F', '3F']) { const p = frameFor(v, 0.38, { model: true }), pr = projectBox(fitBox(BOX.model[v]), p, 0.38); assert.ok(pr.maxAbsX <= 1 && pr.maxAbsY <= 1); }
  const src = readFileSync('office/3d/lib/scene.mjs', 'utf8');
  assert.match(src, /frameFor\(view, aspectNow\(\), \{ model: !!floors\[view\]\?\.asset \}\)/, 'framing follows whether the model is mounted');
  assert.match(src, /refit\(id\); \/\/ the mounted model/, 'a model mounted after entering tightens the view unless the visitor moved the camera');
  assert.match(src, /touched = false;/, 'only a view change re-applies the default camera');
  assert.match(src, /if \(nav\.current !== id \|\| touched\) return;/, 'a touched camera is never pulled back');
  // exterior: unchanged whole-building framing
  const e = frameFor('ext', portrait), el = frameFor('ext', landscape);
  assert.equal(e.turned, false); assert.equal(e.fov, 62); assert.equal(el.fov, 45);
  assert.ok(e.share <= 0.95 && e.share >= 0.7, `exterior share ${e.share}`);
  assert.ok(el.dist >= 30);
  assert.equal(e.dir[0], 0);
  // unusable aspect values fall back to a square screen instead of NaN
  for (const a of [0, NaN, -1, undefined]) assert.ok(Number.isFinite(frameFor('2F', a).dist));
  // the screen-projection hook used by check3d exists
  assert.match(readFileSync('office/3d/app.mjs', 'utf8'), /footprint: \(\) => office\.footprint\(\)/);
});

test('performance: the low tier loads the same four files (no tier gate), budgets and CSP unchanged', () => {
  const src = readFileSync('office/3d/lib/scene.mjs', 'utf8');
  const i = src.indexOf('function requestAssets'); const body = src.slice(i, i + 900);
  assert.doesNotMatch(body, /tier/, 'no tier condition around asset loading');
  const html = readFileSync('office/3d/index.html', 'utf8');
  assert.match(html, /connect-src 'self' https:\/\/api\.github\.com;/);
  assert.doesNotMatch(html, /unsafe-eval|unsafe-inline/);
  assert.match(html, /id="assetnote"/);
  const total = manifest.assets.reduce((n, a) => n + a.bytes, 0);
  assert.ok(total < 640_000, `four files ≈ 627 KB (${total})`);
});

test('fallback note is one fixed line and is shown by app.mjs when any file fails', () => {
  const app = readFileSync('office/3d/app.mjs', 'utf8');
  assert.match(app, /onAssetFallback: assetFallback/);
  assert.match(app, /n\.textContent = FALLBACK_NOTE; n\.hidden = false;/);
  assert.match(readFileSync('office/3d/lib/assets.mjs', 'utf8'), /FALLBACK_NOTE = '素材未載入，使用內建模型'/);
});

test('furniture labels follow the loaded model: every tagged label has a target inside the model footprint; titles and lift labels stay', () => {
  const lab = () => new THREE.Sprite();
  const depth = { '1F': 12, '2F': 12, '3F': 7.2 }, half = { '1F': 8, '2F': 10, '3F': 4.2 };
  for (const id of ['1F', '2F', '3F']) {
    const f = buildFloor(id, { THREE, tier: 'low', label: lab });
    assert.deepEqual(Object.keys(f.labels).sort(), Object.keys(GLB_LABELS[id]).sort(), `${id}: tags match`);
    for (const [tag, [x, y, z]] of Object.entries(GLB_LABELS[id])) {
      const zMin = FLOOR_AT[id].z - depth[id], zMax = FLOOR_AT[id].z;
      assert.ok(Math.abs(x) <= half[id] && z >= zMin && z <= zMax && y > 1 && y < 3.6, `${id}/${tag} sits over the model (${x},${y},${z})`);
      assert.ok(f.group.children.includes(f.labels[tag]), `${id}/${tag} is a real label of the floor`);
    }
  }
  const src = readFileSync('office/3d/lib/scene.mjs', 'utf8');
  assert.match(src, /for \(const \[tag, pos\] of Object\.entries\(GLB_LABELS\[id\] \?\? \{\}\)\) f\.labels\[tag\]\?\.position\.set\(\.\.\.pos\);/);
  // the floor title and the lift label are not tagged: they belong to the building, not to the furniture
  assert.ok(!('title' in buildFloor('2F', { THREE, tier: 'low', label: lab }).labels));
});

// RN-INFRA-013: safe SVG, declarative scene, trusted renderer, content-aware outputs, production kinds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateSvg } from '../dispatch/art/svg-safe.mjs';
import { validateScene } from '../dispatch/art/scene-spec.mjs';
import { renderScene, inspectGlb } from '../dispatch/art/render.mjs';
import { checkArtOutputs } from '../dispatch/art/art-outputs.mjs';
import { decideDuty, recordDuty, authorizeClaim, dutyState } from '../dispatch/duty.mjs';
import { prepareDutyDispatch } from '../dispatch/prepare.mjs';
import { STANDING_APPROVAL } from '../dispatch/standing-duty.mjs';

const here = (p) => new URL(`../${p}`, import.meta.url);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const SIGN_SVG = readFileSync(here('dispatch/art/samples/rn101-sign-svg/signboard.svg'));
const SCENE = readFileSync(here('dispatch/art/samples/rn101-sign/scene.json'));
const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">';

test('vendored three.js files are the pinned r171 bytes (GLTFExporter differs only in its import path)', () => {
  const pins = {
    'dispatch/art/vendor/three/three.core.min.js': 'b54705636e2190fa8b8ccaa7212407340b5b4248a86fda2709a5a15798880b3e',
    'dispatch/art/vendor/three/GLTFExporter.js': 'f03e5559575a93252978e2941a64981f56a520222e39feb8be98455faa9690c4',
    'dispatch/art/vendor/three/LICENSE': '4c40a1ef62450b857c3b2aaf294936304cd552d965fbcd9d32d4c5bcf4ba4454',
  };
  for (const [p, h] of Object.entries(pins)) assert.equal(sha(readFileSync(here(p))), h, p);
  const ex = readFileSync(here('dispatch/art/vendor/three/GLTFExporter.js'), 'utf8');
  assert.equal(ex.split('\n')[27], "} from './three.core.min.js';");
  assert.ok(!/from 'three'/.test(ex));
});

test('safe SVG: the original signboard passes', () => {
  const v = validateSvg(SIGN_SVG);
  assert.equal(v.ok, true, JSON.stringify(v.errs));
  assert.equal(validateSvg(`${ok}<rect x="1" y="1" width="8" height="8" fill="#123456"/></svg>`).ok, true);
});

test('safe SVG: malicious and out-of-policy files are refused, never cleaned', () => {
  const bad = {
    script: `${ok}<script>alert(1)</script></svg>`,
    scriptNs: `${ok}<svg:script>alert(1)</svg:script></svg>`,
    onload: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"></svg>',
    onclick: `${ok}<rect width="1" height="1" onclick="x()"/></svg>`,
    foreignObject: `${ok}<foreignObject><div>x</div></foreignObject></svg>`,
    image: `${ok}<image href="https://example.test/a.png"/></svg>`,
    use: `${ok}<use href="#a"/></svg>`,
    xlink: `${ok}<a xlink:href="javascript:alert(1)"><rect/></a></svg>`,
    anchor: `${ok}<a><rect width="1" height="1"/></a></svg>`,
    style: `${ok}<style>rect{fill:url(https://example.test/x)}</style></svg>`,
    styleAttr: `${ok}<rect style="fill:red" width="1" height="1"/></svg>`,
    doctype: `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>${ok}<text>&x;</text></svg>`,
    entityRef: `${ok}<text x="1" y="1">&x;</text></svg>`,
    charRef: `${ok}<text x="1" y="1">&#106;</text></svg>`,
    cdata: `${ok}<text><![CDATA[<script>]]></text></svg>`,
    comment: `${ok}<!-- hi --></svg>`,
    pi: `${ok}<?xml-stylesheet href="x.css"?></svg>`,
    externalUrl: `${ok}<rect width="1" height="1" fill="url(https://example.test/p)"/></svg>`,
    dataUrl: `${ok}<rect width="1" height="1" fill="url(data:image/png;base64,AAA)"/></svg>`,
    danglingRef: `${ok}<rect width="1" height="1" fill="url(#missing)"/></svg>`,
    animate: `${ok}<rect width="1" height="1"><animate attributeName="href" to="javascript:x"/></rect></svg>`,
    set: `${ok}<set attributeName="onload" to="alert(1)"/></svg>`,
    noNamespace: '<svg viewBox="0 0 10 10"></svg>',
    otherNamespace: '<svg xmlns="http://example.test/ns" viewBox="0 0 10 10"></svg>',
    noViewBox: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    hugeCanvas: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100000 10"></svg>',
    hugeWidth: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="99999"></svg>',
    notSvgRoot: '<html xmlns="http://www.w3.org/2000/svg"></html>',
    twoRoots: `${ok}</svg>${ok}</svg>`,
    nested: `${ok}<svg viewBox="0 0 1 1"></svg></svg>`,
    unclosed: `${ok}<g>`,
    trailing: `${ok}</svg>junk`,
    textOutside: `${ok}hello</svg>`,
    badPath: `${ok}<path d="M0 0 L javascript:1"/></svg>`,
    badTransform: `${ok}<g transform="url(#x)"></g></svg>`,
    fontUrl: `${ok}<text font-family="url(x)">a</text></svg>`,
    duplicateAttr: `${ok}<rect width="1" width="2"/></svg>`,
    duplicateId: `${ok}<g id="a"></g><g id="a"></g></svg>`,
    bidi: `${ok}<text>\u202eabc</text></svg>`,
    nul: `${ok}<text>\u0000</text></svg>`,
    unquoted: `${ok}<rect width=1/></svg>`,
    backslash: `${ok}<rect width="1" height="1" fill="\\75rl(x)"/></svg>`,
    tooBig: `${ok}<desc>${'a'.repeat(1500)}</desc>${'<g></g>'.repeat(30000)}</svg>`,
    tooDeep: `${ok}${'<g>'.repeat(30)}${'</g>'.repeat(30)}</svg>`,
  };
  for (const [name, s] of Object.entries(bad)) assert.equal(validateSvg(s).ok, false, name);
  assert.equal(validateSvg(Buffer.from([0x3c, 0xff, 0xfe])).ok, false, 'invalid UTF-8');
});

test('scene spec: sample passes; unknown keys, URLs, textures, prototype keys and over-limit scenes are refused', () => {
  const v = validateScene(SCENE);
  assert.equal(v.ok, true, JSON.stringify(v.errs));
  const base = JSON.parse(SCENE);
  const mut = (f) => { const s = structuredClone(base); f(s); return JSON.stringify(s); };
  const bad = {
    extraTop: mut((s) => { s.script = 'x'; }),
    proto: SCENE.toString().replace('"format"', '"__proto__":{"x":1},"format"'),
    texture: mut((s) => { s.materials.navy.map = 'https://example.test/t.png'; }),
    url: mut((s) => { s.objects[0].src = 'https://example.test/m.glb'; }),
    shape: mut((s) => { s.objects[0].shape = 'gltf'; }),
    size: mut((s) => { s.objects[3].size = [1, 1]; }),
    bigCoord: mut((s) => { s.objects[3].position = [1e6, 0, 0]; }),
    nan: SCENE.toString().replace('"fov": 45', '"fov": NaN'),
    segments: mut((s) => { s.objects[1].segments = 1000; }),
    triangles: mut((s) => { s.objects = Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, shape: 'sphere', size: [0.1], segments: 48, material: 'navy' })); }),
    parentLater: mut((s) => { s.objects[0].parent = 'fig-cap'; }),
    parentMissing: mut((s) => { s.objects[0].parent = 'nope'; }),
    dupId: mut((s) => { s.objects[1].id = s.objects[0].id; }),
    material: mut((s) => { s.objects[0].material = 'missing'; }),
    colour: mut((s) => { s.materials.navy.color = 'red'; }),
    author: mut((s) => { s.author = 'someone'; }),
    original: mut((s) => { s.original = false; }),
    task: mut((s) => { s.task = 'RN-SELECT-0001'; }),
    title: mut((s) => { s.title = 'see https://example.test'; }),
    animTarget: mut((s) => { s.animations[0].tracks[0].target = 'nope'; }),
    animTimes: mut((s) => { s.animations[0].tracks[0].times = [0, 2, 1, 1.5, 2]; }),
    animLong: mut((s) => { s.animations[0].duration = 600; }),
    animProp: mut((s) => { s.animations[0].tracks[0].property = 'material.map'; }),
    animHold: mut((s) => { s.animations[0].duration = 10; }), // not representable in glTF keyframes
    animShort: mut((s) => { s.animations[0].duration = 1.5; }),
    notJson: '{"format":',
    tooBig: JSON.stringify({ ...base, title: 'x', pad: 'a'.repeat(250_000) }),
  };
  for (const [name, s] of Object.entries(bad)) assert.equal(validateScene(s).ok, false, name);
});

test('trusted renderer: deterministic GLB + PNG + manifest; GLB is embedded-only glTF 2.0', async () => {
  const a = await renderScene(SCENE); const b = await renderScene(SCENE);
  assert.equal(a.ok, true, JSON.stringify(a.errs));
  for (const f of ['scene.glb', 'preview.png', 'render-manifest.json']) assert.equal(sha(a.files[f]), sha(b.files[f]), f);
  const g = inspectGlb(a.files['scene.glb']);
  assert.equal(g.ok, true); assert.equal(g.meshes, 21); assert.equal(g.animations, 1);
  const png = a.files['preview.png'];
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 640); assert.equal(png.readUInt32BE(20), 480);
  const m = JSON.parse(a.files['render-manifest.json']);
  assert.equal(m.source.sha256, sha(SCENE)); assert.equal(m.outputs['scene.glb'].sha256, sha(a.files['scene.glb']));
  assert.equal(m.externalResources, 0); assert.equal(m.triangles, 2122);
  // committed sample outputs are exactly what the renderer produces
  for (const f of ['scene.glb', 'preview.png', 'render-manifest.json'])
    assert.equal(sha(readFileSync(here(`dispatch/art/samples/rn101-sign/${f}`))), sha(a.files[f]), `sample ${f}`);
  assert.equal((await renderScene('{"bad":1}')).ok, false);
  // an object may be called anything valid, including the old root name: its animation keeps its target node
  const renamed = JSON.parse(SCENE);
  renamed.objects.find((o) => o.id === 'fig-arm').id = 'rn-art-scene';
  renamed.animations[0].tracks[0].target = 'rn-art-scene';
  const rr = await renderScene(JSON.stringify(renamed));
  assert.equal(rr.ok, true, JSON.stringify(rr.errs));
  const gb = Buffer.from(rr.files['scene.glb']); const gj = JSON.parse(gb.subarray(20, 20 + gb.readUInt32LE(12)).toString());
  const arm = gj.nodes.findIndex((n) => n.name === 'rn-art-scene');
  assert.ok(arm >= 0 && gj.animations[0].channels.some((c) => c.target.node === arm));
  assert.ok(gj.animations[0].channels.every((c) => Number.isInteger(c.target.node)));
});

test('GLB inspection refuses external buffers, URIs, images and broken containers', async () => {
  const { files } = await renderScene(SCENE);
  const glb = Buffer.from(files['scene.glb']);
  const jl = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jl).toString());
  const rebuild = (j) => {
    let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4, 0x20)]);
    const bin = glb.subarray(20 + jl);
    const h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + t.length + bin.length, 8);
    h.writeUInt32LE(t.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
    return Buffer.concat([h, t, bin]);
  };
  assert.equal(inspectGlb(rebuild(json)).ok, true);
  assert.equal(inspectGlb(rebuild({ ...json, buffers: [{ byteLength: 1, uri: 'https://example.test/b.bin' }] })).ok, false);
  assert.equal(inspectGlb(rebuild({ ...json, images: [{ uri: 'x.png' }] })).ok, false);
  assert.equal(inspectGlb(rebuild({ ...json, extensionsUsed: ['KHR_x'] })).ok, false);
  assert.equal(inspectGlb(rebuild({ ...json, animations: [{ ...json.animations[0], channels: [{ sampler: 0, target: { path: 'rotation' } }] }] })).reason, 'GLB_ANIMATION_TARGET');
  assert.equal(inspectGlb(glb.subarray(0, 40)).ok, false);
  const wrong = Buffer.from(glb); wrong.writeUInt32LE(1, 4);
  assert.equal(inspectGlb(wrong).ok, false);
});

test('outputs: production kinds checked by content and bound to the renderer; text kinds unchanged', async () => {
  const ev = 'D-20270101-201';
  const r = await renderScene(SCENE);
  const f = (name, bytes) => ({ path: `drafts/${ev}/${name}`, size: bytes.length, bytes: Buffer.from(bytes) });
  const scene = [f('scene.json', SCENE), ...Object.entries(r.files).map(([n, b]) => f(n, b)), f('notes.md', Buffer.from('# 說明\n'))];
  assert.equal((await checkArtOutputs(scene, ev, '3d-scene')).ok, true);
  const tampered = scene.map((x) => (x.path.endsWith('.png') ? f('preview.png', Buffer.concat([x.bytes, Buffer.from('x')])) : x));
  assert.deepEqual((await checkArtOutputs(tampered, ev, '3d-scene')).errs, ['NOT_TRUSTED_RENDER:preview.png']);
  const otherGlb = scene.map((x) => (x.path.endsWith('.glb') ? f('scene.glb', Buffer.from(x.bytes).fill(0, 100, 120)) : x));
  assert.equal((await checkArtOutputs(otherGlb, ev, '3d-scene')).ok, false);
  assert.equal((await checkArtOutputs(scene.filter((x) => !x.path.endsWith('.png')), ev, '3d-scene')).ok, false, 'missing preview');
  assert.equal((await checkArtOutputs([...scene, f('extra.png', r.files['preview.png'])], ev, '3d-scene')).ok, false, 'extra binary');
  assert.equal((await checkArtOutputs(scene, ev, 'character-design')).ok, false, 'text kind refuses binaries');
  assert.equal((await checkArtOutputs(scene, ev, 'svg-artwork')).ok, false);
  assert.equal((await checkArtOutputs([f('sign.svg', SIGN_SVG), f('notes.md', Buffer.from('x'))], ev, 'svg-artwork')).ok, true);
  assert.equal((await checkArtOutputs([f('sign.svg', Buffer.from(`${ok}<script/></svg>`))], ev, 'svg-artwork')).ok, false);
  assert.equal((await checkArtOutputs([f('a.png', r.files['preview.png'])], ev, 'svg-artwork')).ok, false);
  assert.equal((await checkArtOutputs([{ path: `drafts/${ev}/../x.svg`, size: SIGN_SVG.length, bytes: SIGN_SVG }], ev, 'svg-artwork')).ok, false);
  assert.equal((await checkArtOutputs([{ path: `drafts/${ev}/sub/x.svg`, size: SIGN_SVG.length, bytes: SIGN_SVG }], ev, 'svg-artwork')).ok, false);
  assert.equal((await checkArtOutputs([{ path: `drafts/${ev}/x.svg`, size: 5, bytes: SIGN_SVG }], ev, 'svg-artwork')).ok, false, 'size mismatch');
});

test('production kinds: exact dispatch, standing grant only when named, same claim guards', () => {
  const now = '2027-01-02T00:00:00Z'; const session = 'session_maya_render_test';
  const grant = { seat: 'MAYA', approvedBy: 'NOVA', approval: STANDING_APPROVAL, activates: '2027-01-01T08:12:52Z', expires: null,
    kinds: ['character-design', 'interior-design', 'visual-assets', 'svg-artwork', '3d-scene'], dailyTasks: 4, revoked: false,
    mode: 'standing', generation: 'b'.repeat(32) };
  const inbox = { number: 11, title: '[RN-INBOX] MAYA' };
  const pre = { eventId: 'D-20270102-101', seat: 'MAYA', kind: '3d-scene', taskId: 'RN101-ART-002', subject: 'RN101 HQ signboard', now, grant,
    ledger: { entries: [] }, stop: { stop: false }, ownerAway: true, rate: { resources: { core: { remaining: 300 } } }, routineVerified: true, inbox };
  assert.equal(dutyState(grant, 'MAYA', now).open, true);
  const q = prepareDutyDispatch(pre);
  assert.equal(q.ok, true, JSON.stringify(q));
  assert.deepEqual(q.body.split('\n').slice(2), ['target: RN101-HQ', 'operation: produce-original-3d-scene', 'deliverable: scene-3d', 'subject: RN101 HQ signboard', 'ref-comment: 8277043787']);
  const s = prepareDutyDispatch({ ...pre, kind: 'svg-artwork' });
  assert.ok(s.body.includes('operation: produce-original-svg\ndeliverable: svg'));
  const c = { id: 9001, user: { login: 'ZHENJIFRUIT' }, body: q.body, created_at: now, updated_at: now };
  const opts = { seat: 'MAYA', now, session };
  for (const body of [q.body.replace('deliverable: scene-3d', 'deliverable: text-spec'), q.body.replace('8277043787', '8275426272'),
    q.body.replace('produce-original-3d-scene', 'run-script'), q.body.replace('deliverable: scene-3d', 'deliverable: js'), `${q.body}\nscript: x`])
    assert.equal(decideDuty({ entries: [] }, { ...c, body }, inbox, opts, grant).ok, false, body);
  // the current canonical grant (three text kinds) does not open production kinds
  assert.equal(prepareDutyDispatch({ ...pre, grant: { ...grant, kinds: ['character-design', 'interior-design', 'visual-assets'] } }).ok, false);
  // text kinds keep their own instruction and deliverable
  const t = prepareDutyDispatch({ ...pre, kind: 'character-design' });
  assert.ok(t.ok && t.body.includes('deliverable: text-spec') && t.body.includes('ref-comment: 8275426272'));
  const cl = recordDuty({ entries: [] }, c, inbox, 'claimed', opts, grant);
  assert.equal(cl.ok, true);
  assert.equal(authorizeClaim(cl.ledger, c.id, 'MAYA', now, grant, session).kind, '3d-scene');
  assert.equal(authorizeClaim(cl.ledger, c.id, 'MAYA', now, { ...grant, revoked: true }, session).ok, undefined);
  assert.equal(authorizeClaim(cl.ledger, c.id, 'MAYA', now, grant, 'other').reason, 'CLAIM_SESSION_MISMATCH');
});

test('rasterizer clips at the near plane: a camera standing on a large floor still sees the floor', async () => {
  const { inflateSync } = await import('node:zlib');
  const spec = { format: 'rn-art-scene/1', title: 'floor clip', task: 'RN101-ART-009', author: 'MAYA', original: true, background: '#ffffff',
    camera: { position: [0, 1, 3], target: [0, 0, 0], fov: 60 }, light: { ambient: 1, direction: [0, 1, 0], intensity: 0 },
    materials: { navy: { color: '#1f3a5f' } }, objects: [{ id: 'floor', shape: 'plane', size: [20, 20], material: 'navy' }] };
  const r = await renderScene(JSON.stringify(spec));
  assert.equal(r.ok, true, JSON.stringify(r.errs));
  const png = r.files['preview.png'];
  const idat = []; for (let o = 8; o < png.length;) { const n = png.readUInt32BE(o); const type = png.toString('ascii', o + 4, o + 8); if (type === 'IDAT') idat.push(png.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)); const row = 1 + 640 * 3;
  const px = (x, y) => [...raw.subarray(y * row + 1 + 3 * x, y * row + 4 + 3 * x)];
  assert.deepEqual(px(320, 470), [0x1f, 0x3a, 0x5f], 'floor right under the camera is drawn');
  assert.deepEqual(px(320, 5), [255, 255, 255], 'sky above the horizon stays background');
});

test('rotation keys keep full turns; malformed field types are refused without throwing', async () => {
  const s = JSON.parse(SCENE);
  s.animations = [{ name: 'spin', duration: 2, tracks: [{ target: 'fig-body', property: 'rotation', times: [0, 2], values: [[0, 0, 0], [0, 360, 0]] }] }];
  const r = await renderScene(JSON.stringify(s));
  assert.equal(r.ok, true, JSON.stringify(r.errs));
  const gb = Buffer.from(r.files['scene.glb']); const gj = JSON.parse(gb.subarray(20, 20 + gb.readUInt32LE(12)).toString());
  const sampler = gj.animations[0].samplers[gj.animations[0].channels[0].sampler];
  assert.equal(gj.accessors[sampler.input].count, 5, '0→360° becomes 4 steps of 90°');
  assert.deepEqual(gj.accessors[sampler.input].max, [2]);
  for (const bad of [{ shape: ['box'] }, { shape: 7 }, { material: ['navy'] }, { id: ['floor'] }, { parent: ['floor'] }]) {
    const m = JSON.parse(SCENE); Object.assign(m.objects[1], bad);
    assert.equal(validateScene(JSON.stringify(m)).ok, false, JSON.stringify(bad));
    assert.equal((await renderScene(JSON.stringify(m))).ok, false, JSON.stringify(bad));
  }
});

test('hostile keyframe values are refused through the normal result, never thrown', async () => {
  const s = JSON.parse(SCENE);
  s.animations[0].tracks[0].times = [0, { toString: null }];
  s.animations[0].tracks[0].values = [[0, 0, 0], [0, 0, 1]];
  assert.equal(validateScene(JSON.stringify(s)).ok, false);
  assert.equal((await renderScene(JSON.stringify(s))).ok, false);
  for (const times of [[0, '2'], [0, null], [0, [2]], [0, true]]) {
    const m = JSON.parse(SCENE); m.animations[0].tracks[1].times = times; m.animations[0].tracks[1].values = [[1, 1, 1], [1, 1, 1]];
    assert.equal(validateScene(JSON.stringify(m)).ok, false, JSON.stringify(times));
  }
});

test('keyframe times stay strictly increasing in float32; XML-only whitespace in SVG markup', async () => {
  const s = JSON.parse(SCENE);
  s.animations[0].tracks[1].times = [0, 1, 1.00000001, 2]; s.animations[0].tracks[1].values = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]];
  assert.equal(validateScene(JSON.stringify(s)).ok, false, 'sub-0.01 s gap refused');
  const spin = JSON.parse(SCENE);
  spin.animations = [{ name: 'spin', duration: 0.2, tracks: [{ target: 'fig-body', property: 'rotation', times: [0, 0.1, 0.2], values: [[0, 0, 0], [0, 720, 0], [0, 0, 0]] }] }];
  const r = await renderScene(JSON.stringify(spin));
  assert.equal(r.ok, true, JSON.stringify(r.errs));
  const gb = Buffer.from(r.files['scene.glb']); const gj = JSON.parse(gb.subarray(20, 20 + gb.readUInt32LE(12)).toString());
  const acc = gj.accessors[gj.animations[0].samplers[0].input]; const bv = gj.bufferViews[acc.bufferView];
  const off = 28 + gb.readUInt32LE(12) + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const times = new Float32Array(gb.buffer.slice(gb.byteOffset + off, gb.byteOffset + off + acc.count * 4));
  assert.equal(times.length, 17);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], `t${i}`);
  for (const ch of ['\u00a0', '\u2003', '\u3000', '\u000b']) {
    assert.equal(validateSvg(`${ok}<rect${ch}width="8" height="8"/></svg>`).ok, false, `separator ${ch.charCodeAt(0)}`);
    assert.equal(validateSvg(`${ok}<g></g${ch}></svg>`).ok, false, `end tag ${ch.charCodeAt(0)}`);
    assert.equal(validateSvg(`${ok}<rect width${ch}="8"/></svg>`).ok, false, `assign ${ch.charCodeAt(0)}`);
    assert.equal(validateSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0${ch}0 10 10"></svg>`).ok, false, `viewBox ${ch.charCodeAt(0)}`);
  }
  assert.equal(validateSvg(`${ok}<text x="1" y="1">RN\u00a0101</text></svg>`).ok, true, 'NBSP inside text content is fine');
  assert.equal(validateSvg(`${ok}\u00a0</svg>`).ok, false, 'NBSP is text, not whitespace, outside text elements');
});

test('SVG: only XML 1.0 characters are accepted', () => {
  for (const ch of ['\uFFFE', '\uFFFF', '\u0001', '\u001f', '\u000c', '\uFEFF', '\u202E', '\u2067'])
    assert.equal(validateSvg(`${ok}<text x="1" y="1">a${ch}b</text></svg>`).ok, false, `U+${ch.charCodeAt(0).toString(16)}`);
  for (const ch of ['\u00e9', '\u4e2d', '\u{1F600}', '\uFFFD', '\uE000'])
    assert.equal(validateSvg(`${ok}<text x="1" y="1">a${ch}b</text></svg>`).ok, true, `U+${ch.codePointAt(0).toString(16)}`);
});

test('GLB material and node floats have at most 6 decimals and repeated renders are byte-identical', async () => {
  const a = await renderScene(SCENE); const b = await renderScene(SCENE);
  assert.equal(a.ok, true);
  assert.ok(Buffer.from(a.files['scene.glb']).equals(Buffer.from(b.files['scene.glb'])));
  const g = Buffer.from(a.files['scene.glb']); const j = JSON.parse(g.subarray(20, 20 + g.readUInt32LE(12)).toString());
  assert.ok(j.materials.length > 0);
  const nums = [];
  const walk = (v) => { if (typeof v === 'number') nums.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(j.materials); walk(j.nodes);
  assert.ok(nums.some((n) => !Number.isInteger(n)));
  for (const n of nums) assert.equal(Number(n.toFixed(6)), n, String(n));
  for (const m of j.materials) assert.ok(m.pbrMetallicRoughness.baseColorFactor.length === 4);
  assert.equal(inspectGlb(a.files['scene.glb']).ok, true);
});

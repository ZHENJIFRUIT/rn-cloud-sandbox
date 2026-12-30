// Product desk + public scan tests. Synthetic TEST data only (fictional merchant on a reserved example host).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { demoCatalog, DEMO_POLICY, DEMO_NOW } from '../select/fixtures/make-demo.mjs';
import { png } from '../select/lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DESK = join(ROOT, 'select', 'scripts', 'product.mjs');
const SCAN = join(ROOT, 'select', 'scripts', 'scan-public.mjs');
const BUILD = join(ROOT, 'select', 'build.mjs');
const LINK = `https://${DEMO_POLICY.hosts[0]}/x1`;
function setup() {
  const d = mkdtempSync(join(tmpdir(), 'rnsel-desk-'));
  const c = demoCatalog(); c.products = c.products.slice(0, 3);
  writeFileSync(join(d, 'catalog.json'), JSON.stringify(c)); writeFileSync(join(d, 'policy.json'), JSON.stringify(DEMO_POLICY));
  writeFileSync(join(d, 'layout.json'), JSON.stringify({ schema: 'rn-select-layout/1', recommend: [c.products[0].id] }));
  mkdirSync(join(d, 'assets'));
  for (const p of c.products) {
    if (p.image) writeFileSync(join(d, p.image.src), png(2, 2, () => [200, 200, 200]));
    if (p.video) { writeFileSync(join(d, p.video.src), Buffer.from('\0\0\0\x18ftypmp42', 'latin1')); if (p.video.poster) writeFileSync(join(d, p.video.poster), png(2, 2, () => [0, 0, 0])); }
  }
  return { d, ids: c.products.map((p) => p.id) };
}
const desk = (d, ...a) => { try { return { code: 0, out: execFileSync('node', [DESK, d, ...a, '--now', DEMO_NOW], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` }; } };
const cat = (d) => JSON.parse(readFileSync(join(d, 'catalog.json'), 'utf8'));
const lay = (d) => JSON.parse(readFileSync(join(d, 'layout.json'), 'utf8'));

test('desk: add from intake (candidate, next id, image copied after checks) → verify lists it → off/on', () => {
  const { d } = setup();
  writeFileSync(join(d, 'p.png'), png(4, 4, () => [255, 0, 0]));
  const intake = { name: '測試保溫杯', category: cat(d).categories[0].id, link: LINK, tagline: '測試用商品', highlights: ['一', '二'], price: 399, priceAt: '2026-12-20', image: { file: 'p.png', alt: '測試保溫杯照片', basis: 'permitted', ref: 'TEST owner supplied 2026-12-20' } };
  writeFileSync(join(d, 'in.json'), JSON.stringify(intake));
  let r = desk(d, 'add', join(d, 'in.json'));
  assert.equal(r.code, 0, r.out);
  const added = cat(d).products.at(-1);
  assert.equal(added.status, 'candidate');
  assert.match(added.id, /^RS-\d{4}$/);
  assert.equal(added.priceAt, '2026-12-20T04:00:00Z');
  assert.ok(existsSync(join(d, added.image.src)));
  r = desk(d, 'home', 'seasonal', 'add', added.id); assert.notEqual(r.code, 0, 'candidate cannot take a home slot');
  r = desk(d, 'verify', added.id, '--by', 'CLAUDE'); assert.notEqual(r.code, 0, 'CLAUDE needs a ref'); assert.match(r.out, /REFUSED/);
  assert.equal(cat(d).products.at(-1).status, 'candidate', 'refused change not written');
  r = desk(d, 'verify', added.id, '--by', 'OWNER'); assert.equal(r.code, 0, r.out);
  assert.equal(cat(d).products.at(-1).status, 'verified');
  r = desk(d, 'home', 'seasonal', 'add', added.id); assert.equal(r.code, 0, r.out);
  assert.deepEqual(lay(d).seasonal, [added.id]);
  r = desk(d, 'off', added.id); assert.equal(r.code, 0, r.out);
  assert.equal(cat(d).products.at(-1).status, 'retired'); assert.deepEqual(lay(d).seasonal, []);
  r = desk(d, 'on', added.id); assert.equal(r.code, 0, r.out); assert.equal(cat(d).products.at(-1).status, 'verified');
  assert.match(desk(d, 'list').out, new RegExp(`${added.id}\\tverified`));
});

test('desk: changing a vouched fact clears the verification and the home slots; bad values are refused', () => {
  const { d, ids } = setup();
  let r = desk(d, 'set', ids[0], 'price=555', 'priceAt=2026-12-20');
  assert.equal(r.code, 0, r.out);
  const p = cat(d).products[0];
  assert.equal(p.status, 'candidate'); assert.equal(p.verified, undefined); assert.deepEqual(lay(d).recommend, []);
  r = desk(d, 'set', ids[1], 'link=https://evil.example/x'); assert.equal(r.code, 7); assert.match(r.out, /LINK/);
  r = desk(d, 'set', ids[1], 'name=看 https://x.example'); assert.equal(r.code, 7);
  r = desk(d, 'set', ids[1], 'rank=3'); assert.equal(r.code, 0); assert.equal(cat(d).products[1].status, 'verified', 'rank is not a vouched fact');
  r = desk(d, 'cat-add', 'cozy', '冬季保暖', 'warm'); assert.equal(r.code, 0, r.out);
  r = desk(d, 'cat-add', 'hot', '熱門'); assert.equal(r.code, 7, 'reserved id');
  r = desk(d, 'set', ids[1], 'category=cozy'); assert.equal(r.code, 0); assert.equal(cat(d).products[1].category, 'cozy');
  writeFileSync(join(d, 'fake.png'), 'not a png');
  r = desk(d, 'image', ids[1], join(d, 'fake.png'), '--alt', 'x', '--basis', 'own', '--ref', 'r'); assert.equal(r.code, 2);
  r = desk(d, 'hero', '--title', '冬日暖心選'); assert.equal(r.code, 0); assert.equal(lay(d).heroTitle, '冬日暖心選');
  r = desk(d, 'set', ids[1], 'name=dry', '--dry-run'); assert.equal(r.code, 0); assert.notEqual(cat(d).products[1].name, 'dry');
});

test('desk R1 (CODEX): replacing or removing a photo clears the verification; a verify whose asset would not build is refused', () => {
  const { d, ids } = setup();
  writeFileSync(join(d, 'n.png'), png(3, 3, () => [1, 2, 3]));
  let r = desk(d, 'image', ids[1], join(d, 'n.png'), '--alt', '新照片', '--basis', 'permitted', '--ref', 'TEST owner supplied');
  assert.equal(r.code, 0, r.out);
  let p = cat(d).products[1];
  assert.equal(p.status, 'candidate'); assert.equal(p.verified, undefined);
  assert.match(p.image.src, /^assets\/rs-\d{4}-[a-f0-9]{12}\.png$/);
  r = desk(d, 'verify', ids[2], '--by', 'OWNER'); assert.equal(r.code, 0, r.out);
  const kept = cat(d).products[2].image.src;
  r = desk(d, 'noimage', ids[2]); assert.equal(r.code, 0, r.out);
  assert.equal(cat(d).products[2].status, 'candidate');
  assert.ok(existsSync(join(d, kept)), 'R2 (CODEX): the file stays (it may be a poster or the hero elsewhere)');
  // A candidate whose photo file is missing: verifying it would break the next build → refused, nothing written.
  const c = cat(d); c.products[1].image.src = 'assets/gone.png'; writeFileSync(join(d, 'catalog.json'), JSON.stringify(c));
  r = desk(d, 'verify', ids[1], '--by', 'OWNER');
  assert.equal(r.code, 7, r.out); assert.match(r.out, /ASSET_MISSING:assets\/gone\.png/);
  assert.equal(cat(d).products[1].status, 'candidate');
});

test('desk R3 (CODEX): replacing a photo shared with another product never changes the other product\'s file', () => {
  const { d, ids } = setup();
  const c = cat(d); const shared = c.products[0].image.src; c.products[2].image.src = shared; writeFileSync(join(d, 'catalog.json'), JSON.stringify(c));
  const before = readFileSync(join(d, shared));
  writeFileSync(join(d, 'r.png'), png(5, 5, () => [9, 9, 9]));
  const r = desk(d, 'image', ids[0], join(d, 'r.png'), '--alt', '替換', '--basis', 'own', '--ref', 'TEST');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(readFileSync(join(d, shared)), before);
  const after = cat(d);
  assert.notEqual(after.products[0].image.src, shared);
  assert.equal(after.products[2].image.src, shared); assert.equal(after.products[2].status, 'verified');
});

test('desk R4 (CODEX): an icon-only catalogue without an assets folder can take its first photo', () => {
  const { d, ids } = setup();
  const c = cat(d); for (const p of c.products) { delete p.image; delete p.video; } writeFileSync(join(d, 'catalog.json'), JSON.stringify(c));
  rmSync(join(d, 'assets'), { recursive: true });
  writeFileSync(join(d, 'f.png'), png(2, 2, () => [5, 5, 5]));
  const r = desk(d, 'image', ids[0], join(d, 'f.png'), '--alt', '第一張', '--basis', 'own', '--ref', 'TEST');
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(d, cat(d).products[0].image.src)));
});

test('scan-public: built demo site is clean; a stray e-mail, foreign host, key or denied word fails', () => {
  const { d } = setup();
  const pol = { ...DEMO_POLICY, contact: 'hello@rn.example', analytics: { provider: 'cloudflare', token: '0123456789abcdef0123456789abcdef' } };
  writeFileSync(join(d, 'policy.json'), JSON.stringify(pol));
  const out = join(d, 'site');
  execFileSync('node', [BUILD, '--catalog', d, '--out', out, '--mode', 'release', '--now', DEMO_NOW], { stdio: 'ignore' });
  const scan = (...extra) => { try { return { code: 0, out: JSON.parse(execFileSync('node', [SCAN, out, '--policy', join(d, 'policy.json'), ...extra], { encoding: 'utf8' })) }; } catch (e) { return { code: e.status, out: JSON.parse(e.stdout) }; } };
  let r = scan();
  assert.equal(r.code, 0, JSON.stringify(r.out.problems));
  assert.ok(r.out.externalUrls.some((u) => u.includes('cloudflareinsights')));
  writeFileSync(join(d, 'deny.txt'), '\uFEFF分潤率\n');
  assert.equal(scan('--deny', join(d, 'deny.txt')).code, 0);
  for (const bad of ['{"api_key":"this-is-a-private-credential"}', '{"password": "private-password-value"}', "{'client_secret':'abcdefgh'}", 'owner@private.example', 'https://tracker.example/p.js', 'ghp_abcdefghijklmnopqrstuvwxyz0123', '分潤率 7%', '0912-345-678']) {
    writeFileSync(join(out, 'x.txt'), bad);
    assert.equal(scan('--deny', join(d, 'deny.txt')).code, 1, bad);
  }
});


test('RN-SELECT-SAFETY-001: desk refuses reactivation, verification and home promotion of a held SKU', () => {
  const {d, ids} = setup();
  const catalog = cat(d);
  catalog.products[0].id = 'RS-0101';
  writeFileSync(join(d,'catalog.json'),JSON.stringify(catalog));
  const layout = lay(d);
  layout.recommend = ['RS-0101'];
  writeFileSync(join(d,'layout.json'),JSON.stringify(layout));
  for (const args of [['on','RS-0101'],['verify','RS-0101','--by','OWNER'],['home','recommend','add','RS-0101']]) {
    const result = desk(d,...args);
    assert.notEqual(result.code,0,args.join(' '));
    assert.match(result.out,/SAFETY_HOLD/);
  }
  assert.equal(desk(d,'off','RS-0101').code,0);
  assert.equal(cat(d).products[0].status,'retired');
  assert.ok(!lay(d).recommend.includes('RS-0101'));
});

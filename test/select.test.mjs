// RN SELECT engine tests. Synthetic TEST data only (fictional merchant on a reserved example host).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validate, linkOk, checkPolicy, textOk, VERIFY_MAX_DAYS } from '../select/lib/catalog.mjs';
import { renderSite, esc } from '../select/lib/render.mjs';
import { build, writeOut, checkAsset } from '../select/build.mjs';
import { renameSync, rmSync, cpSync } from 'node:fs';
import { demoCatalog, writeDemo, DEMO_POLICY, DEMO_NOW } from '../select/fixtures/make-demo.mjs';
import { png } from '../select/lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = join(ROOT, 'select', 'build.mjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'rnsel-test-'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const v = (cat, mode = 'release', pol = DEMO_POLICY, now = DEMO_NOW, layout = null) => validate(cat, pol, { mode, now, layout });
const one = (patch = {}, base = demoCatalog().products[0]) => { const c = demoCatalog(); c.products = [{ ...clone(base), ...patch }]; return c; };
const cli = (args) => { try { return { code: 0, out: JSON.parse(execFileSync('node', [BUILD, ...args], { encoding: 'utf8' })) }; } catch (e) { return { code: e.status, out: JSON.parse(e.stdout) }; } };

test('100 verified products build in release; candidate/draft/retired are not listed', () => {
  const r = v(demoCatalog());
  assert.equal(r.ok, true, r.errs?.join());
  assert.equal(r.site.items.length, 100);
  assert.ok(r.site.items.every((p) => p.live && p.status === 'verified'));
  assert.deepEqual(r.site.items.slice(0, 6).map((p) => p.rank), [1, 2, 3, 4, 5, 6]);
});

test('preview adds candidates as non-live samples, never drafts or retired', () => {
  const r = v(demoCatalog(), 'preview');
  assert.equal(r.ok, true);
  assert.equal(r.site.items.length, 101);
  const sample = r.site.items.filter((p) => !p.live);
  assert.deepEqual(sample.map((p) => p.status), ['candidate']);
});

test('link policy: only https on an exact allowed host, no credentials/port, canonical, bounded', () => {
  const ok = ['https://shop.example/item/1', 'https://shop.example/a?b=c&d=e'];
  const bad = ['http://shop.example/x', 'https://shop.example.evil.test/x', 'https://evilshop.example/x', 'https://x.shop.example/x',
    'https://user:pw@shop.example/x', 'https://shop.example:8443/x', 'javascript:alert(1)', 'https://shop.example/a b', 'https://SHOP.example/x',
    'https://shop.example', `https://shop.example/${'a'.repeat(300)}`, 'https://shop.example/"x', "https://shop.example/'x", 'https://shop.example/<x>', null, 42, '//shop.example/x'];
  for (const u of ok) assert.equal(linkOk(u, DEMO_POLICY), true, u);
  for (const u of bad) assert.equal(linkOk(u, DEMO_POLICY), false, String(u));
});

test('policy must name a merchant and 1–5 plain hosts', () => {
  assert.equal(checkPolicy(DEMO_POLICY).ok, true);
  for (const p of [null, {}, { ...DEMO_POLICY, hosts: [] }, { ...DEMO_POLICY, hosts: ['*.example'] }, { ...DEMO_POLICY, hosts: ['shop.example/x'] },
    { ...DEMO_POLICY, hosts: ['localhost'] }, { ...DEMO_POLICY, hosts: ['a.example', 'a.example'] }, { ...DEMO_POLICY, merchantName: '' },
    { ...DEMO_POLICY, merchantName: 'https://x.example' }, { ...DEMO_POLICY, extra: 1 }, { ...DEMO_POLICY, schema: 'x' }]) {
    assert.equal(checkPolicy(p).ok, false, JSON.stringify(p));
  }
  assert.deepEqual(v(demoCatalog(), 'release', { ...DEMO_POLICY, hosts: [] }).errs, ['POLICY_HOSTS']);
});

test('shopper text: bounded, no control characters, no embedded links', () => {
  assert.equal(textOk('好物', 40), true);
  for (const s of ['', ' 前後空白', 'a\nb', 'x y', 'see https://x.example', 'www.x.example', 'a'.repeat(41), 5]) assert.equal(textOk(s, 40), false, String(s));
  const r = v(one({ tagline: '前往 https://evil.example 購買' }));
  assert.deepEqual(r.errs, ['RS-0001:TAGLINE']);
});

test('structure: unknown keys, duplicate ids, unknown category, bad status/type/rank all fail closed', () => {
  assert.deepEqual(v(one({ extra: 1 })).errs, ['RS-0001:SHAPE']);
  assert.deepEqual(v(one({ category: 'nope' })).errs, ['RS-0001:CATEGORY']);
  assert.deepEqual(v(one({ status: 'live' })).errs, ['RS-0001:STATUS']);
  assert.deepEqual(v(one({ type: 'ad' })).errs, ['RS-0001:TYPE']);
  assert.deepEqual(v(one({ rank: -1 })).errs, ['RS-0001:RANK']);
  assert.deepEqual(v(one({ id: 'RS-1' })).errs, ['?:ID']);
  const c = demoCatalog(); c.products[1].id = c.products[0].id;
  assert.ok(v(c).errs.includes('RS-0001:DUPLICATE_ID'));
  const big = demoCatalog(); big.products = Array.from({ length: 201 }, () => clone(big.products[0]));
  assert.deepEqual(v(big).errs, ['PRODUCTS']);
  assert.deepEqual(v({ ...demoCatalog(), x: 1 }).errs, ['CATALOG_SHAPE']);
});

test('release gate: verification by OWNER/NOVA, all checks true, not stale, not in the future, has a link', () => {
  const base = demoCatalog().products[0];
  const ver = (patch) => ({ verified: { ...base.verified, ...patch } });
  assert.deepEqual(v(one(ver({ by: 'MAYA' }))).errs, ['RS-0001:VERIFIED_SHAPE']);
  assert.deepEqual(v(one(ver({ checks: { ...base.verified.checks, media: false } }))).errs, ['RS-0001:RELEASE_CHECK_MEDIA']);
  assert.deepEqual(v(one(ver({ checks: { ...base.verified.checks, price: 'yes' } }))).errs, ['RS-0001:VERIFIED_SHAPE']);
  assert.deepEqual(v(one(ver({ at: '2026-12-22T00:00:00Z' }))).errs, ['RS-0001:RELEASE_VERIFIED_IN_FUTURE']);
  assert.deepEqual(v(one(ver({ at: '2026-11-01T00:00:00Z' }))).errs, ['RS-0001:RELEASE_VERIFIED_BEFORE_ADDED', 'RS-0001:RELEASE_VERIFICATION_STALE']);
  const stale = new Date(Date.parse(DEMO_NOW) - (VERIFY_MAX_DAYS + 1) * 86400e3).toISOString().replace('.000', '');
  assert.deepEqual(v(one({ ...ver({ at: stale }), addedAt: '2026-11-01T00:00:00Z' })).errs, ['RS-0001:RELEASE_VERIFICATION_STALE']);
  const noLink = one(); delete noLink.products[0].link;
  assert.deepEqual(v(noLink).errs, ['RS-0001:RELEASE_NO_LINK']);
  const noVer = one(); delete noVer.products[0].verified;
  assert.deepEqual(v(noVer).errs, ['RS-0001:RELEASE_NOT_VERIFIED']);
  // A broken verified product also fails the preview (one rule set, fail closed).
  assert.equal(v(one(ver({ at: '2026-12-22T00:00:00Z' })), 'preview').ok, false);
});

test('release with nothing verified is refused; preview of candidates alone is allowed', () => {
  const c = demoCatalog(); c.products = c.products.filter((p) => p.status !== 'verified');
  assert.deepEqual(v(c).errs, ['RELEASE_EMPTY']);
  assert.equal(v(c, 'preview').ok, true);
});

test('media: asset paths are confined, lower-case, image/video types only; rights recorded', () => {
  for (const src of ['../x.png', 'assets/../x.png', 'assets/X.png', 'assets/a.svg', 'assets/sub/a.png', '/assets/a.png', 'https://x.example/a.png', 'assets/a.mp4']) {
    assert.ok(v(one({ image: { ...demoCatalog().products[0].image, src } })).errs.includes('RS-0001:IMAGE_SRC'), src);
  }
  assert.deepEqual(v(one({ image: { ...demoCatalog().products[0].image, license: { basis: 'found-online', ref: 'x' } } })).errs, ['RS-0001:IMAGE_LICENSE']);
  assert.deepEqual(v(one({ video: { src: 'assets/a.png', license: { basis: 'own', ref: 'x' } } })).errs, ['RS-0001:VIDEO_SRC']);
  assert.equal(v(one({ video: { src: 'assets/clip.mp4', poster: 'assets/rs-0001.png', license: { basis: 'own', ref: 'x' } } })).ok, true);
});

test('rendering: escaped text, disclosure + CSP on every page, internal type never shown, samples have no link', () => {
  const c = demoCatalog();
  c.products[0].name = '<img src=x onerror=alert(1)>';
  c.products[100].name = 'SAMPLE-CANDIDATE';
  const r = v(c, 'preview');
  assert.equal(r.ok, true, r.errs?.join());
  const pages = renderSite(r.site);
  assert.equal(pages.length, 10 + 8 + 3 + 101); // 10 site pages, 8 categories, 3 collections, 101 products
  for (const { path, html } of pages) {
    assert.ok(!html.includes('<img src=x'), path);
    assert.ok(html.includes('本站含分潤連結'), path);
    assert.ok(html.includes('Content-Security-Policy'), path);
    assert.ok(html.includes('noindex'), path);
    assert.ok(!/\b(traffic|conversion|revenue)\b/.test(html), path);
    assert.ok(!/<iframe|<script(?![^>]*src="(\.\.\/|\/)?static\/site\.js")/.test(html), path);
    // The only forms are the site search (GET to the site's own search page).
    for (const f of html.matchAll(/<form[^>]*>/g)) assert.match(f[0], /^<form class="search[^"]*" action="(\.\.\/|\/)?search\.html" method="get" role="search">$/, path);
    for (const m of html.matchAll(/https?:\/\/[^"'\s<]+/g)) assert.match(m[0], /^https:\/\/shop\.example\/item\/RS-0\d{3}$/, `${path} ${m[0]}`);
  }
  const sample = pages.find((p) => p.path === 'p/RS-0104.html').html;
  assert.ok(sample.includes('樣本・尚未上架') && !sample.includes('shop.example'));
  const live = pages.find((p) => p.path === 'p/RS-0002.html').html;
  assert.equal(live.match(/rel="sponsored noopener"/g).length, 2);
  assert.ok(live.includes('href="https://shop.example/item/RS-0002"'));
  assert.equal(esc(`<"'&>`), '&lt;&quot;&#39;&amp;&gt;');
});

test('release pages are indexable; preview is not', () => {
  const r = build({ catalogDir: writeDemoDir(), mode: 'release', now: DEMO_NOW });
  assert.equal(r.ok, true, r.errs?.join());
  assert.ok(!r.files.get('index.html').toString().includes('noindex'));
  assert.match(r.files.get('robots.txt').toString(), /Allow: \//);
  const p = build({ catalogDir: writeDemoDir(), mode: 'preview', now: DEMO_NOW });
  assert.match(p.files.get('robots.txt').toString(), /Disallow: \//);
  assert.ok(p.files.get('index.html').toString().includes('內部預覽'));
});

function writeDemoDir() { const d = tmp(); writeDemo(d); return d; }

test('build manifest lists every file with its sha256', () => {
  const r = build({ catalogDir: writeDemoDir(), mode: 'release', now: DEMO_NOW });
  const m = JSON.parse(r.files.get('build-manifest.json'));
  assert.equal(m.live, 100);
  assert.equal(Object.keys(m.files).length, r.files.size - 1);
  for (const [p, h] of Object.entries(m.files)) assert.equal(createHash('sha256').update(r.files.get(p)).digest('hex'), h, p);
});

test('assets: missing, symlink, wrong type, oversize and escaping files are refused', () => {
  const d = writeDemoDir();
  const outside = join(tmp(), 'o.png'); writeFileSync(outside, png(2, 2, () => [0, 0, 0]));
  symlinkSync(outside, join(d, 'assets', 'link.png'));
  writeFileSync(join(d, 'assets', 'fake.png'), 'not a png');
  writeFileSync(join(d, 'assets', 'big.png'), Buffer.concat([png(2, 2, () => [0, 0, 0]), Buffer.alloc(2 * 1024 * 1024)]));
  assert.equal(checkAsset(d, 'assets/nope.png', 'image').err, 'ASSET_MISSING:assets/nope.png');
  assert.equal(checkAsset(d, 'assets/link.png', 'image').err, 'ASSET_NOT_FILE:assets/link.png');
  assert.equal(checkAsset(d, 'assets/fake.png', 'image').err, 'ASSET_TYPE:assets/fake.png');
  assert.equal(checkAsset(d, 'assets/big.png', 'image').err, 'ASSET_TOO_LARGE:assets/big.png');
  const c = JSON.parse(readFileSync(join(d, 'catalog.json'))); c.products[0].image.src = 'assets/fake.png';
  writeFileSync(join(d, 'catalog.json'), JSON.stringify(c));
  assert.deepEqual(build({ catalogDir: d, mode: 'release', now: DEMO_NOW }).errs, ['ASSET_TYPE:assets/fake.png']);
});

test('CLI: invalid catalog exits 7 and leaves the previous output untouched; refuses a non-build folder', () => {
  const d = writeDemoDir();
  const out = join(tmp(), 'site');
  assert.equal(cli(['--catalog', d, '--out', out, '--mode', 'release', '--now', DEMO_NOW]).code, 0);
  const before = readFileSync(join(out, 'build-manifest.json'), 'utf8');
  const c = JSON.parse(readFileSync(join(d, 'catalog.json'))); c.products[0].link.url = 'http://shop.example/x';
  writeFileSync(join(d, 'catalog.json'), JSON.stringify(c));
  const bad = cli(['--catalog', d, '--out', out, '--mode', 'release', '--now', DEMO_NOW]);
  assert.equal(bad.code, 7);
  assert.deepEqual(bad.out.errs, ['RS-0001:LINK']);
  assert.equal(readFileSync(join(out, 'build-manifest.json'), 'utf8'), before);
  const foreign = tmp(); writeFileSync(join(foreign, 'keep.txt'), 'x');
  assert.throws(() => writeOut(foreign, new Map([['a', Buffer.from('b')]])), /OUT_NOT_A_BUILD/);
  assert.ok(existsSync(join(foreign, 'keep.txt')));
  assert.equal(cli(['--catalog', d, '--check']).code, 7);
  assert.equal(cli(['--catalog', d]).code, 2);
});

test('the public engine names no real merchant, domain or affiliate link', () => {
  const words = [['sh', 'opee'].join(''), ['蝦', '皮'].join(''), ['shp', '.ee'].join(''), ['s.', 'sh'].join('')];
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  for (const f of [...walk(join(ROOT, 'select')), ...walk(join(ROOT, 'test'))]) {
    const t = readFileSync(f, 'utf8').toLowerCase();
    for (const w of words) assert.ok(!t.includes(w), `${f} contains a merchant reference`);
  }
});

test('100 products render quickly', () => {
  const t = performance.now();
  const r = v(demoCatalog());
  renderSite(r.site);
  assert.ok(performance.now() - t < 1500);
});

test('R1: a symlinked assets folder is refused (outside files cannot enter through it)', () => {
  const d = writeDemoDir();
  const outside = tmp();
  cpSync(join(d, 'assets'), outside, { recursive: true });
  rmSync(join(d, 'assets'), { recursive: true });
  symlinkSync(outside, join(d, 'assets'));
  assert.equal(checkAsset(d, 'assets/rs-0001.png', 'image').err, 'ASSETS_DIR');
  const r = build({ catalogDir: d, mode: 'release', now: DEMO_NOW });
  assert.equal(r.ok, false);
  assert.ok(r.errs.every((e) => e === 'ASSETS_DIR'));
});

test('R1: the previous build survives a failed switch and is replaced only after the new one is in place', () => {
  const out = join(tmp(), 'site');
  writeOut(out, new Map([['build-manifest.json', Buffer.from('{"v":1}')], ['index.html', Buffer.from('old')]]));
  let calls = 0;
  const failSecond = (a, b) => { calls++; if (calls === 2) throw new Error('EIO'); renameSync(a, b); };
  assert.throws(() => writeOut(out, new Map([['build-manifest.json', Buffer.from('{"v":2}')], ['index.html', Buffer.from('new')]]), { rename: failSecond }), /OUT_SWITCH_FAILED/);
  assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), 'old');
  assert.deepEqual(readdirSync(dirname(out)).sort(), ['site']);
  writeOut(out, new Map([['build-manifest.json', Buffer.from('{"v":3}')], ['index.html', Buffer.from('new')]]));
  assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), 'new');
  assert.deepEqual(readdirSync(dirname(out)).sort(), ['site']);
});

test('R2: catalogue media named like a site file keeps its own bytes; generated files sit outside assets/', () => {
  const d = writeDemoDir();
  const c = JSON.parse(readFileSync(join(d, 'catalog.json')));
  const mine = png(3, 3, () => [1, 2, 3]);
  for (const n of ['icon', 'site']) writeFileSync(join(d, 'assets', `${n}.png`), mine);
  c.products[0].image.src = 'assets/icon.png'; c.products[1].image.src = 'assets/site.png';
  writeFileSync(join(d, 'catalog.json'), JSON.stringify(c));
  const r = build({ catalogDir: d, mode: 'release', now: DEMO_NOW });
  assert.equal(r.ok, true, r.errs?.join());
  assert.ok(r.files.get('assets/icon.png').equals(mine));
  assert.ok(!r.files.get('static/icon.png').equals(mine));
  assert.ok([...r.files.keys()].filter((k) => k.startsWith('assets/')).every((k) => /^assets\/[a-z0-9_-]+\.(png|jpg|jpeg|webp|mp4)$/.test(k)));
  assert.ok(r.files.get('index.html').toString().includes('href="static/site.css"'));
});

test('R3: preview server answers a missing page with 404 and keeps serving', async () => {
  const site = join(tmp(), 'site');
  writeOut(site, new Map([['build-manifest.json', Buffer.from('{}')], ['index.html', Buffer.from('home')], ['404.html', Buffer.from('nf')]]));
  const { spawn } = await import('node:child_process');
  const port = 18790 + Math.floor(Math.random() * 500);
  const proc = spawn('node', [join(ROOT, 'select', 'scripts', 'serve.mjs'), site, String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((r) => proc.stdout.once('data', r));
    const miss = await fetch(`http://127.0.0.1:${port}/p/missing.html`);
    assert.equal(miss.status, 404);
    assert.equal(await miss.text(), 'nf');
    const bad = await fetch(`http://127.0.0.1:${port}/../etc/passwd`);
    assert.equal(bad.status, 404);
    const home = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(home.status, 200);
    assert.equal(await home.text(), 'home');
    assert.equal(proc.exitCode, null);
  } finally { proc.kill(); }
});

test('R4: the 404 page links from the deployment root, so it works at any URL', () => {
  for (const basePath of ['/', '/rn-select/']) {
    const r = build({ catalogDir: writeDemoDir(), mode: 'release', now: DEMO_NOW, basePath });
    assert.equal(r.ok, true, r.errs?.join());
    const nf = r.files.get('404.html').toString();
    for (const ref of ['static/site.css', 'static/site.js', 'static/icon.png', 'index.html', 'disclosure.html']) assert.ok(nf.includes(`"${basePath}${ref}"`), `${basePath} ${ref}`);
    assert.ok(!/(href|src)="(?!\/|https:|#main")/.test(nf));
    assert.ok(r.files.get('p/RS-0001.html').toString().includes('href="../static/site.css"'));
  }
  for (const basePath of ['', 'rn/', '/rn', '//evil.example/', '/a/../', '/A/', 'https://x.example/']) {
    assert.deepEqual(build({ catalogDir: writeDemoDir(), mode: 'release', now: DEMO_NOW, basePath }).errs, ['BASE_PATH'], basePath);
  }
});

// ---- Preview v2: image-first home, new arrivals, pausable carousel, video section, layout, market fields ----
import { checkLayout } from '../select/lib/catalog.mjs';
import { DEMO_LAYOUT } from '../select/fixtures/make-demo.mjs';

test('layout: validated separately; unknown ids fail, unlisted ids are skipped and reported', () => {
  const c = demoCatalog();
  assert.equal(checkLayout(null, c.products).ok, true);
  assert.equal(checkLayout(DEMO_LAYOUT, c.products).ok, true);
  for (const [bad, err] of [[{ ...DEMO_LAYOUT, x: 1 }, 'LAYOUT_SHAPE'], [{ ...DEMO_LAYOUT, schema: 'x' }, 'LAYOUT_SCHEMA'],
    [{ ...DEMO_LAYOUT, recommend: Array.from({ length: 15 }, (_, i) => `RS-${String(i + 1).padStart(4, '0')}`) }, 'LAYOUT_RECOMMEND'],
    [{ ...DEMO_LAYOUT, featured: ['RS-0001', 'RS-0001'] }, 'LAYOUT_FEATURED'], [{ ...DEMO_LAYOUT, newCount: 13 }, 'LAYOUT_NEW_COUNT'],
    [{ ...DEMO_LAYOUT, heroTitle: 'https://x.example' }, 'LAYOUT_HERO_TITLE'], [{ ...DEMO_LAYOUT, videos: ['RS-9999'] }, 'LAYOUT_UNKNOWN_ID:RS-9999']]) {
    assert.deepEqual(v(c, 'release', DEMO_POLICY, DEMO_NOW, bad).errs, [err], err);
  }
  // RS-0104 candidate, RS-0102 draft: skipped in release; candidate kept in preview.
  const lay = { ...DEMO_LAYOUT, recommend: ['RS-0001', 'RS-0104', 'RS-0102'] };
  const rel = v(c, 'release', DEMO_POLICY, DEMO_NOW, lay);
  assert.deepEqual(rel.site.home.recommend.map((p) => p.id), ['RS-0001']);
  assert.deepEqual(rel.warnings, ['LAYOUT_SKIPPED:RS-0104', 'LAYOUT_SKIPPED:RS-0102']);
  const pre = v(c, 'preview', DEMO_POLICY, DEMO_NOW, lay);
  assert.deepEqual(pre.site.home.recommend.map((p) => p.id), ['RS-0001', 'RS-0104']);
});

test('home V4: editorial 熱門推薦, new arrivals by date, seasonal from layout, offers hidden when none, video placeholder', () => {
  const r = build({ catalogDir: writeDemoDir(), mode: 'release', now: DEMO_NOW });
  assert.equal(r.ok, true, r.errs?.join());
  const html = r.files.get('index.html').toString();
  assert.ok(html.includes('編輯推薦，非銷量排行'));
  assert.ok(!/熱銷|銷量第|最暢銷|排行榜/.test(html.replace('非銷量排行', '')));
  assert.ok(html.includes('短影音準備中') && html.includes('冬日好物') && !html.includes('DEALS'));
  const sec = (en) => { const k = html.indexOf(`>${en}</span>`); return [...html.slice(k, html.indexOf('</section>', k)).matchAll(/class="card" data-id="(RS-\d{4})"/g)].map((m) => m[1]); };
  assert.deepEqual(sec('TRENDING NOW'), ['RS-0001', 'RS-0002', 'RS-0003', 'RS-0004', 'RS-0005', 'RS-0006']);
  assert.deepEqual(sec('NEW IN'), ['RS-0018', 'RS-0037', 'RS-0056', 'RS-0075', 'RS-0094', 'RS-0017']);
  assert.deepEqual(sec('SEASONAL'), ['RS-0007', 'RS-0008', 'RS-0009', 'RS-0010']);
  assert.equal(r.summary.warnings.length, 0);
  // Every category and collection has a page; the phone tab bar and the computer category bar are on every page.
  for (const f of ['c/hot.html', 'c/offers.html', 'c/season.html', 'categories.html', 'search.html', 'favorites.html', 'history.html', 'about.html', 'contact.html', 'privacy.html']) assert.ok(r.files.has(f), f);
  assert.ok(r.files.get('c/offers.html').toString().includes('目前沒有經核實的優惠活動'));
  for (const [path, buf] of r.files) if (path.endsWith('.html')) { const h = buf.toString(); assert.ok(h.includes('class="tabbar"') && h.includes('class="topnav"'), path); }
});

test('home: videos section lists only products with a video; products without an image get a labelled category tile', () => {
  const c = demoCatalog();
  c.products[2].video = { src: 'assets/clip.mp4', poster: 'assets/rs-0003.png', license: { basis: 'own', ref: 'x' } };
  delete c.products[0].image;
  const r = v(c, 'release', DEMO_POLICY, DEMO_NOW, { ...DEMO_LAYOUT, videos: ['RS-0003', 'RS-0004'] });
  assert.deepEqual(r.site.home.videos.map((p) => p.id), ['RS-0003']);
  assert.deepEqual(r.site.home.recommend.map((p) => p.id), ['RS-0001', 'RS-0002', 'RS-0003', 'RS-0004', 'RS-0005', 'RS-0006']);
  assert.deepEqual(r.warnings, ['LAYOUT_SKIPPED:RS-0004']);
  const page = renderSite(r.site).find((p) => p.path === 'p/RS-0001.html').html;
  assert.ok(page.includes('分類圖示（非商品照片）') && page.includes('商品圖片請見示範商店頁面') && !page.slice(page.indexOf('class="ph '), page.indexOf('ph-note')).includes('<defs>'));
});

test('market fields are reserved: validated, never shown, release requires the policy market', () => {
  assert.equal(v(one({ market: 'TW', currency: 'TWD', lang: 'zh-Hant-TW' })).ok, true);
  assert.deepEqual(v(one({ market: 'tw' })).errs, ['RS-0001:MARKET']);
  assert.deepEqual(v(one({ currency: 'NT$' })).errs, ['RS-0001:CURRENCY']);
  assert.deepEqual(v(one({ market: 'MY' })).errs, ['RS-0001:RELEASE_MARKET_MISMATCH']);
  assert.equal(v(one({ market: 'MY' }), 'release', { ...DEMO_POLICY, market: 'MY', currency: 'MYR' }).ok, true);
  assert.deepEqual(checkPolicy({ ...DEMO_POLICY, market: 'Taiwan' }).errs, ['POLICY_MARKET']);
  const html = renderSite(v(one({ market: 'TW', currency: 'TWD' })).site).map((p) => p.html).join('');
  assert.ok(!html.includes('TWD'));
});

// ---- V3 boutique redesign: prices, evidence-only 熱銷, AI image rule, hero image, disclosure placement ----
import { AFFILIATE_NOTE, SECTION_NOTE, disclosureText } from '../select/lib/render.mjs';

test('price: whole TWD amount, shown only on live products; candidates say 價格待核對; other currencies not shown', () => {
  for (const bad of [0, 1.5, '199', 10000000]) assert.deepEqual(v(one({ price: bad })).errs, ['RS-0001:PRICE'], String(bad));
  const c = demoCatalog();
  c.products[100].price = 999; c.products[100].priceAt = '2026-12-20T00:00:00Z'; // candidate
  const r = v(c, 'preview');
  const pages = Object.fromEntries(renderSite(r.site).map((p) => [p.path, p.html]));
  assert.ok(pages['p/RS-0001.html'].includes(`NT$${c.products[0].price.toLocaleString('en-US')}`));
  assert.ok(pages['p/RS-0104.html'].includes('價格待核對') && !pages['p/RS-0104.html'].includes('NT$999'));
  const usd = v(one({ currency: 'USD', price: 20 }));
  assert.ok(!renderSite(usd.site).some((p) => /NT\$20\b|USD|\$20/.test(p.html)));
});

test('熱銷 needs recorded sales evidence by OWNER/NOVA, a live product and evidence no older than 30 days', () => {
  const hot = { by: 'NOVA', at: '2026-12-15T00:00:00Z', basis: '商品頁顯示已售出數量，截圖存私有庫' };
  for (const bad of [{ ...hot, by: 'MAYA' }, { ...hot, at: 'x' }, { ...hot, basis: 'https://x.example' }, { ...hot, extra: 1 }, 'yes']) {
    assert.deepEqual(v(one({ hot: bad })).errs, ['RS-0001:HOT'], JSON.stringify(bad));
  }
  const show = (patch, mode = 'release', base) => { const r = v(one(patch, base), mode); return { r, html: renderSite(r.site).map((p) => p.html).join('') }; };
  const ok = show({ hot });
  assert.ok(ok.html.includes('badge-hot') && !ok.html.includes('截圖存私有庫'));
  const stale = show({ hot: { ...hot, at: '2026-11-01T00:00:00Z' } });
  assert.ok(!stale.html.includes('badge-hot'));
  assert.deepEqual(stale.r.warnings, ['RS-0001:HOT_NOT_SHOWN']);
  const future = show({ hot: { ...hot, at: '2026-12-30T00:00:00Z' } });
  assert.ok(!future.html.includes('badge-hot'));
  const cand = show({ hot }, 'preview', demoCatalog().products[100]);
  assert.ok(!cand.html.includes('badge-hot'));
});

test('generated (AI) product images: labelled 示意圖 in preview, refused in release', () => {
  const img = { ...demoCatalog().products[0].image, ai: true };
  assert.deepEqual(v(one({ image: img })).errs, ['RS-0001:RELEASE_AI_PRODUCT_IMAGE']);
  assert.deepEqual(v(one({ image: { ...img, ai: 'yes' } })).errs, ['RS-0001:IMAGE_AI']);
  const pre = v(one({ image: img }, demoCatalog().products[100]), 'preview');
  assert.equal(pre.ok, true, pre.errs?.join());
  assert.ok(renderSite(pre.site).find((p) => p.path === 'p/RS-0104.html').html.includes('badge-ai'));
});

test('hero image: layout-controlled, rights recorded, asset checked; generated scenes are captioned; default scene has no product', () => {
  const hi = { src: 'assets/hero-winter.jpg', alt: '冬日窗邊的生活情境', license: { basis: 'licensed', ref: 'stock licence #123' } };
  for (const [bad, err] of [[{ ...hi, src: 'https://x.example/a.jpg' }, 'LAYOUT_HERO_IMAGE_SRC'], [{ ...hi, license: { basis: 'found', ref: 'x' } }, 'LAYOUT_HERO_IMAGE_LICENSE'],
    [{ ...hi, src: 'assets/a.mp4' }, 'LAYOUT_HERO_IMAGE_SRC']]) {
    assert.deepEqual(v(demoCatalog(), 'release', DEMO_POLICY, DEMO_NOW, { ...DEMO_LAYOUT, heroImage: bad }).errs, [err]);
  }
  assert.deepEqual(v(demoCatalog(), 'release', DEMO_POLICY, DEMO_NOW, { ...DEMO_LAYOUT, weeklyTheme: 'x'.repeat(17) }).errs, ['LAYOUT_WEEKLY_THEME']);
  const dir = writeDemoDir();
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({ ...DEMO_LAYOUT, heroImage: hi }));
  assert.deepEqual(build({ catalogDir: dir, mode: 'release', now: DEMO_NOW }).errs, ['ASSET_MISSING:assets/hero-winter.jpg']);
  writeFileSync(join(dir, 'assets', 'hero-winter.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
  const r = build({ catalogDir: dir, mode: 'release', now: DEMO_NOW });
  assert.equal(r.ok, true, r.errs?.join());
  assert.ok(r.files.has('assets/hero-winter.jpg') && r.files.get('index.html').toString().includes('src="assets/hero-winter.jpg"'));
  assert.ok(!r.files.get('index.html').toString().includes('情境示意圖'));
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({ ...DEMO_LAYOUT, heroImage: { ...hi, ai: true } }));
  assert.ok(build({ catalogDir: dir, mode: 'release', now: DEMO_NOW }).files.get('index.html').toString().includes('情境示意圖，非實際商品'));
  const plain = renderSite(v(demoCatalog()).site)[0].html;
  const heroHtml = plain.slice(plain.indexOf('<section class="hero">'), plain.indexOf('</section>'));
  assert.ok(heroHtml.includes('hero-art') && !heroHtml.includes('<img'));
});

test('disclosure placement: no home banner; short note on product sections; standard sentence at every buy button; full text in every footer', () => {
  const r = build({ catalogDir: writeDemoDir(), mode: 'release', now: DEMO_NOW });
  assert.equal(r.ok, true, r.errs?.join());
  const full = disclosureText(DEMO_POLICY.merchantName);
  for (const [path, buf] of r.files) {
    if (!path.endsWith('.html')) continue;
    const html = buf.toString();
    const foot = html.slice(html.indexOf('<footer'));
    assert.ok(foot.includes(full) && foot.includes('disclosure.html') && foot.includes('privacy.html') && foot.includes('about.html') && foot.includes('contact.html'), path);
    if (path.startsWith('p/')) {
      // Each buy link is followed (within the same block) by the standard sentence.
      const ctas = [...html.matchAll(/rel="sponsored noopener"[^>]*>前往示範商店購買[\s\S]{0,700}?<p class="(buy|sticky)-note"[^>]*>([^<]*)/g)];
      assert.equal(ctas.length, 2, path);
      assert.ok(ctas.every((c) => c[2].startsWith(AFFILIATE_NOTE)), path);
      assert.equal((html.match(/rel="sponsored noopener"/g) ?? []).length, 2, path);
    }
  }
  const home = r.files.get('index.html').toString();
  const main = home.slice(home.indexOf('<main'), home.indexOf('</main>'));
  assert.ok(!main.includes(full));
  // 熱門推薦, 新品上架, 季節精選, 全部商品 (優惠 hidden: no recorded offer)
  assert.equal(main.split(SECTION_NOTE).length - 1, 4);
  assert.ok(main.includes('查看商品 ›') && main.includes('href="c/season.html"') && main.includes('id="all"'));
});

test('offers: recorded by OWNER/NOVA with an end time; shown only while running and fresh', () => {
  const offer = { by: 'NOVA', at: '2026-12-20T00:00:00Z', until: '2026-12-31T16:00:00Z', text: '店家限時 9 折' };
  for (const bad of [{ ...offer, by: 'CLAUDE' }, { ...offer, until: '2026-12-19T00:00:00Z' }, { ...offer, text: 'https://x.example' }, { ...offer, extra: 1 }]) {
    assert.deepEqual(v(one({ offer: bad })).errs, ['RS-0001:OFFER'], JSON.stringify(bad));
  }
  const ok = v(one({ offer }));
  assert.deepEqual(ok.site.home.offers.map((p) => p.id), ['RS-0001']);
  const pages = Object.fromEntries(renderSite(ok.site).map((p) => [p.path, p.html]));
  assert.ok(pages['index.html'].includes('DEALS') && pages['p/RS-0001.html'].includes('優惠：店家限時 9 折') && pages['c/offers.html'].includes('data-id="RS-0001"'));
  const ended = v(one({ offer: { ...offer, until: '2026-12-20T12:00:00Z' } }));
  assert.equal(ended.site.home.offers.length, 0);
  assert.deepEqual(ended.warnings, ['RS-0001:OFFER_NOT_SHOWN']);
});

test('price needs the date it was read; shown with that date; older than 30 days is hidden', () => {
  const noDate = one(); delete noDate.products[0].priceAt;
  assert.deepEqual(v(noDate).errs, ['RS-0001:PRICE_NO_DATE']);
  assert.deepEqual(v(one({ priceAt: 'yesterday' })).errs, ['RS-0001:PRICE_AT']);
  const fresh = renderSite(v(one({ priceAt: '2026-12-17T07:39:26Z' })).site).find((p) => p.path === 'p/RS-0001.html').html;
  assert.ok(fresh.includes('12/17 示範商店標價'));
  const old = v(one({ priceAt: '2026-11-01T00:00:00Z' }));
  assert.deepEqual(old.warnings, ['RS-0001:PRICE_NOT_SHOWN']);
  assert.ok(!renderSite(old.site).some((p) => p.html.includes('NT$')));
});

test('verification by CLAUDE must cite its evidence; reserved collection ids and unknown icons are refused', () => {
  const ver = { ...demoCatalog().products[0].verified, by: 'CLAUDE' };
  assert.deepEqual(v(one({ verified: ver })).errs, ['RS-0001:VERIFIED_SHAPE']);
  assert.equal(v(one({ verified: { ...ver, ref: 'owner export sha256 abc; link redirect checked' } })).ok, true);
  assert.deepEqual(v(one({ verified: { ...ver, by: 'MAYA', ref: 'x' } })).errs, ['RS-0001:VERIFIED_SHAPE']);
  for (const cat of [{ id: 'hot', name: '熱' }, { id: 'pet', name: '寵物', icon: 'dragon' }]) {
    const c = demoCatalog(); c.categories.push(cat);
    assert.ok(v(c).errs.includes('CATEGORY_ENTRY'), JSON.stringify(cat));
  }
  assert.deepEqual(checkPolicy({ ...DEMO_POLICY, contact: 'https://x.example' }).errs, ['POLICY_CONTACT']);
  assert.deepEqual(checkPolicy({ ...DEMO_POLICY, affiliateId: 'abc' }).errs, ['POLICY_AFFILIATE_ID']);
  assert.equal(checkPolicy({ ...DEMO_POLICY, affiliateId: '12345678901' }).ok, true);
  const withContact = renderSite(v(demoCatalog(), 'release', { ...DEMO_POLICY, contact: 'hello@rn.example' }).site).find((p) => p.path === 'contact.html').html;
  assert.ok(withContact.includes('hello@rn.example'));
});

test('keywords: searchable (data-hay) but never shown; bounded', () => {
  const r = v(one({ keywords: ['暖暖包', 'winter'] }));
  assert.equal(r.ok, true, r.errs?.join());
  const pages = renderSite(r.site);
  const home = pages.find((p) => p.path === 'index.html').html;
  assert.match(home, /data-hay="[^"]*暖暖包 winter"/);
  const pdp = pages.find((p) => p.path.startsWith('p/')).html;
  assert.ok(!pdp.replace(/data-hay="[^"]*"/g, '').includes('暖暖包'));
  for (const bad of [['https://x.example'], Array(11).fill('a'), ['一二三四五六七八九十一二三'], 'x']) assert.deepEqual(v(one({ keywords: bad })).errs, ['RS-0001:KEYWORDS'], JSON.stringify(bad));
});

test('contact e-mail: mailto link in every footer, 關於我們 and 聯絡我們; non-e-mail contact stays plain text', () => {
  const pages = renderSite(v(demoCatalog(), 'release', { ...DEMO_POLICY, contact: 'hello@rn.example' }).site);
  const link = '<a class="contact-mail" href="mailto:hello@rn.example">hello@rn.example</a>';
  for (const { path, html } of pages) assert.ok(html.includes(`<p class="footer-contact">客服信箱：${link}</p>`), path);
  const by = Object.fromEntries(pages.map((p) => [p.path, p.html]));
  for (const f of ['about.html', 'contact.html']) assert.equal(by[f].split(link).length - 1, 2, f);
  const plain = renderSite(v(demoCatalog(), 'release', { ...DEMO_POLICY, contact: 'LINE 官方帳號 rnselect' }).site);
  assert.ok(plain.every(({ html }) => !html.includes('mailto:') && html.includes('<strong>LINE 官方帳號 rnselect</strong>')));
  assert.ok(renderSite(v(demoCatalog()).site).every(({ html }) => !html.includes('footer-contact')));
});

test('新品 badge only for items added in the last 14 days', () => {
  const r = v(demoCatalog());
  const isNew = r.site.items.filter((p) => p.isNew).map((p) => p.addedAt.slice(0, 10));
  assert.ok(isNew.length > 0 && isNew.every((d) => d >= '2026-12-07' && d <= '2026-12-21'));
  const html = renderSite(r.site)[0].html;
  const old = r.site.items.find((p) => !p.isNew).id;
  const card = html.slice(html.indexOf(`href="p/${old}.html"`), html.indexOf('</li>', html.indexOf(`href="p/${old}.html"`)));
  assert.ok(!card.includes('badge-new'));
  assert.deepEqual(v(one({ addedAt: '2026-12-25T00:00:00Z', verified: { ...demoCatalog().products[0].verified, at: '2026-12-26T00:00:00Z' } })).errs, ['RS-0001:RELEASE_VERIFIED_IN_FUTURE']);
});

test('R1 (CODEX): saved-list pages render every card hidden until site.js reads storage', () => {
  const pages = Object.fromEntries(renderSite(v(demoCatalog()).site).map((p) => [p.path, p.html]));
  for (const f of ['favorites.html', 'history.html']) {
    const cards = pages[f].match(/<li class="card"[^>]*>/g);
    assert.equal(cards.length, 100, f);
    assert.ok(cards.every((c) => c.endsWith(' hidden>')), f);
  }
  assert.ok(!pages['index.html'].match(/<li class="card"[^>]*>/g).some((c) => c.includes(' hidden')));
});

test('analytics: off by default (nothing from other origins); Cloudflare beacon only with a valid public token, CSP and privacy text follow', () => {
  const off = renderSite(v(demoCatalog()).site);
  for (const { path, html } of off) {
    assert.ok(!html.includes('cloudflareinsights'), path);
    assert.ok(html.includes("connect-src 'none'"), path);
  }
  assert.ok(off.find((p) => p.path === 'privacy.html').html.includes('沒有使用任何瀏覽統計'));
  for (const bad of [{ provider: 'ga', token: 'a'.repeat(32) }, { provider: 'cloudflare', token: 'x' }, { provider: 'cloudflare', token: 'a'.repeat(32), extra: 1 }, 'on']) {
    assert.deepEqual(checkPolicy({ ...DEMO_POLICY, analytics: bad }).errs, ['POLICY_ANALYTICS'], JSON.stringify(bad));
  }
  const tok = '0123456789abcdef0123456789abcdef';
  const on = renderSite(v(demoCatalog(), 'release', { ...DEMO_POLICY, analytics: { provider: 'cloudflare', token: tok } }).site);
  for (const { path, html } of on) {
    assert.ok(html.includes(`<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="{&quot;token&quot;:&quot;${tok}&quot;}"></script>`), path);
    assert.equal(html.split('cloudflareinsights.com/beacon.min.js').length - 1, 1, `${path}: beacon loaded once`);
    assert.ok(html.includes("script-src 'self' https://static.cloudflareinsights.com;") && html.includes('connect-src https://cloudflareinsights.com;'), path);
  }
  assert.ok(on.find((p) => p.path === 'privacy.html').html.includes('Cloudflare Web Analytics'));
});


test('RN-SELECT-SAFETY-001: held SKU cannot reappear in any release or preview route, even if verified', () => {
  const dir = writeDemoDir();
  const catalog = JSON.parse(readFileSync(join(dir, 'catalog.json'), 'utf8'));
  const product = catalog.products[0];
  product.id = 'RS-0101';
  product.name = 'TEST-HOLD-UNIQUE';
  product.link = { url: 'https://shop.example/item/hold-unique' };
  writeFileSync(join(dir, 'catalog.json'), JSON.stringify(catalog));
  const layout = { ...DEMO_LAYOUT, recommend: ['RS-0101','RS-0002'], featured: ['RS-0101'], seasonal: ['RS-0101'] };
  writeFileSync(join(dir, 'layout.json'), JSON.stringify(layout));
  for (const mode of ['release','preview']) {
    const r = build({catalogDir:dir,mode,now:DEMO_NOW});
    assert.equal(r.ok,true,r.errs?.join());
    assert.equal(r.summary.live,99);
    assert.ok(r.summary.warnings.includes('RS-0101:SAFETY_HOLD'));
    assert.ok(!r.files.has('p/RS-0101.html'));
    for (const [path,buf] of r.files) {
      if (!path.endsWith('.html')) continue;
      const html=buf.toString();
      for (const value of ['RS-0101','TEST-HOLD-UNIQUE','hold-unique']) assert.ok(!html.includes(value),path+' '+value);
    }
    assert.ok(r.files.get('p/RS-0002.html').toString().includes('https://shop.example/item/RS-0002'));
    const manifest=JSON.parse(r.files.get('build-manifest.json'));
    assert.ok(!('p/RS-0101.html' in manifest.files));
  }
  const c=demoCatalog(); c.products=[{...c.products[0],id:'RS-0101'}];
  assert.deepEqual(v(c).errs,['RELEASE_EMPTY'],'do not publish an empty store when every product is held');
});

// RN-OFFICE-008 tests: browser-side cache — ETag / If-None-Match, 304 accounting, size limits, 5-minute reuse, banner text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeClient, collect, CACHE_PREFIX } from '../office/app/lib/github.mjs';
import { makeEtagStore, PREFIX, MAX_ENTRY, MAX_TOTAL } from '../office/app/lib/etagstore.mjs';
import { REUSE_MS, reusable, readAgeText, taipeiClock, saveRead, loadRead } from '../office/app/lib/reuse.mjs';
import { project, assertPublicSafe, STALE_MIN } from '../office/app/lib/core.mjs';
import { testSources, TEST_NOW } from '../office/fixtures/test-sources.mjs';

const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const P = `${CACHE_PREFIX}issues/2/comments`;
class Mem {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const hdr = (o) => ({ get: (k) => o[k.toLowerCase()] ?? null });
// A fake GitHub: one ETag per path (changed by bump()); honours If-None-Match.
function fakeGitHub(body = [{ id: 1 }]) {
  const calls = []; let etag = '"v1"'; let cur = body; let status = null;
  const f = async (url, init) => {
    calls.push({ url, init });
    const rate = { 'x-ratelimit-remaining': '50', 'x-ratelimit-limit': '60', 'x-ratelimit-reset': '1800000000' };
    if (status) return { status, ok: false, headers: hdr(rate), json: async () => ({}) };
    if (init.headers['if-none-match'] === etag) return { status: 304, ok: false, headers: hdr({ ...rate, etag }), json: async () => { throw new Error('304 has no body'); } };
    return { status: 200, ok: true, headers: hdr({ ...rate, etag }), json: async () => structuredClone(cur) };
  };
  f.calls = calls; f.bump = (b) => { etag = `"v${Number(etag.slice(2, -1)) + 1}"`; cur = b; }; f.fail = (s) => { status = s; };
  return f;
}

test('second read sends If-None-Match; 304 uses the cache; 200 updates it; counts are separate', async () => {
  const f = fakeGitHub([{ id: 1 }]); const store = makeEtagStore(new Mem());
  const c = makeClient({ fetchImpl: f, etagStore: store });
  assert.deepEqual(await c.get(P), [{ id: 1 }]);
  assert.equal(f.calls[0].init.headers['if-none-match'], undefined);
  assert.deepEqual(await c.get(P), [{ id: 1 }]);
  assert.equal(f.calls[1].init.headers['if-none-match'], '"v1"');
  assert.deepEqual([c.rate.calls, c.rate.calls200, c.rate.calls304], [2, 1, 1]);
  f.bump([{ id: 2 }]);
  assert.deepEqual(await c.get(P), [{ id: 2 }], '200 with a new body replaces the cache');
  assert.deepEqual(await c.get(P), [{ id: 2 }]);
  assert.equal(f.calls[3].init.headers['if-none-match'], '"v2"');
  assert.deepEqual([c.rate.calls200, c.rate.calls304], [2, 2]);
  assert.ok(f.calls.every((x) => x.init.cache === 'no-store'), 'fetch uses cache: no-store');
});

test('without etagStore the client behaves as before (no If-None-Match, no caching)', async () => {
  const f = fakeGitHub();
  const c = makeClient({ fetchImpl: f });
  await c.get(P); await c.get(P);
  assert.ok(f.calls.every((x) => x.init.headers['if-none-match'] === undefined));
  assert.equal(c.rate.calls304, 0); assert.equal(c.rate.calls200, 2); assert.equal(c.rate.calls, 2);
});

test('the cache never fills a failed source: errors stay errors; 304 without a cache entry is an error', async () => {
  const f = fakeGitHub(); const store = makeEtagStore(new Mem());
  const c = makeClient({ fetchImpl: f, etagStore: store });
  await c.get(P);
  f.fail(500);
  await assert.rejects(() => c.get(P), { code: 'HTTP_500' });
  f.fail(304);
  const c2 = makeClient({ fetchImpl: f, etagStore: makeEtagStore(new Mem()) }); // empty cache
  await assert.rejects(() => c2.get(P), { code: 'HTTP_304' });
});

test('only GETs of the public repository are cached', async () => {
  const f = fakeGitHub(); const mem = new Mem(); const c = makeClient({ fetchImpl: f, etagStore: makeEtagStore(mem) });
  await c.get('repos/someone/else/issues'); await c.get('user');
  assert.equal(mem.length, 0);
  await c.get(P);
  assert.equal(mem.length, 1);
  assert.ok([...mem.m.keys()][0].startsWith(PREFIX));
});

test('size limits: entry > 512 KB is not stored; total > 2 MB evicts the least recently used; full/broken storage never throws', async () => {
  const mem = new Mem(); const s = makeEtagStore(mem);
  assert.equal(s.set('big', { etag: '"x"', at: 1, body: 'a'.repeat(MAX_ENTRY + 10) }), false);
  assert.equal(s.get('big'), null);
  const chunk = 'b'.repeat(500 * 1024);
  for (let i = 0; i < 5; i++) assert.equal(s.set(`k${i}`, { etag: '"e"', at: 100 + i, body: chunk }), true);
  assert.ok(s.bytes() <= MAX_TOTAL, `total ${s.bytes()} ≤ 2 MB`);
  assert.equal(s.get('k0'), null, 'oldest removed'); assert.ok(s.get('k4'), 'newest kept');
  const full = { length: 0, key: () => null, getItem: () => null, setItem() { throw new Error('QuotaExceededError'); }, removeItem() { throw new Error('x'); } };
  assert.equal(makeEtagStore(full).set('a', { etag: '"e"', at: 1, body: {} }), false);
  const broken = { get length() { throw new Error('denied'); } };
  assert.equal(makeEtagStore(broken).set('a', { etag: '"e"', at: 1, body: {} }), false);
  assert.equal(makeEtagStore(broken).get('a'), null);
  // and the client keeps working on top of a broken store
  const c = makeClient({ fetchImpl: fakeGitHub([{ id: 7 }]), etagStore: makeEtagStore(broken) });
  assert.deepEqual(await c.get(P), [{ id: 7 }]);
  assert.deepEqual(await c.get(P), [{ id: 7 }]);
});

test('corrupt cache entries are ignored (no If-None-Match), not trusted', async () => {
  const mem = new Mem(); mem.setItem(PREFIX + P, '{not json');
  const f = fakeGitHub(); const c = makeClient({ fetchImpl: f, etagStore: makeEtagStore(mem) });
  assert.deepEqual(await c.get(P), [{ id: 1 }]);
  assert.equal(f.calls[0].init.headers['if-none-match'], undefined);
});

test('collect(): a second full read with unchanged data is all 304 and 0 × 200', async () => {
  const etags = new Map(); const calls = [];
  const f = async (url, init) => {
    calls.push(url);
    const body = url.includes('/issues/2/comments') ? [] : url.includes('/issues?') ? [] : url.includes('/branches/') ? { commit: { sha: 'a'.repeat(40), commit: { tree: { sha: 'b'.repeat(40) } } } } : { tree: [], truncated: false };
    const etag = `"${[...url].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7)}"`;
    const h = hdr({ etag, 'x-ratelimit-remaining': '40', 'x-ratelimit-limit': '60', 'x-ratelimit-reset': '1800000000' });
    if (init.headers['if-none-match'] === etag) return { status: 304, ok: false, headers: h, json: async () => { throw new Error('no body'); } };
    etags.set(url, etag);
    return { status: 200, ok: true, headers: h, json: async () => body };
  };
  const store = makeEtagStore(new Mem());
  const a = await collect({ repo: REPO, fetchImpl: f, etagStore: store });
  assert.ok(a.rate.calls200 >= 1, JSON.stringify(a.rate)); // (the two branches share one tree URL: its 2nd request is already a 304)
  const b = await collect({ repo: REPO, fetchImpl: f, etagStore: store });
  assert.equal(b.rate.calls200, 0);
  assert.equal(b.rate.calls304, b.rate.calls, 'every request answered 304');
  assert.equal(b.rate.calls, a.rate.calls);
});

test('15-minute reuse (= stale threshold): inside 15 minutes no request is needed, after that a read is due', () => {
  const t0 = Date.parse('2027-01-01T06:00:00Z');
  assert.equal(REUSE_MS, 900_000);
  assert.equal(REUSE_MS, STALE_MIN * 60_000, 'reuse window is tied to the stale threshold');
  assert.equal(reusable(new Date(t0).toISOString(), t0 + 60_000), true);
  assert.equal(reusable(new Date(t0).toISOString(), t0 + 899_999), true);
  assert.equal(reusable(new Date(t0).toISOString(), t0 + 900_000), false);
  assert.equal(reusable(new Date(t0).toISOString(), t0 - 1), false, 'a future time is not trusted');
  assert.equal(reusable('garbage', t0), false);
});

test('banner text: "X 分鐘前讀取（台北時間 HH:MM）"', () => {
  const t0 = Date.parse('2027-01-01T06:00:00Z'); // 14:00 Taipei
  assert.equal(taipeiClock(t0), '14:00');
  assert.equal(readAgeText(new Date(t0).toISOString(), t0 + 3 * 60_000 + 20_000), '3 分鐘前讀取（台北時間 14:00）');
  assert.equal(readAgeText(new Date(t0).toISOString(), t0), '0 分鐘前讀取（台北時間 14:00）');
  assert.equal(readAgeText(new Date(Date.parse('2027-01-01T16:30:00Z')).toISOString(), Date.parse('2027-01-01T16:34:00Z')), '4 分鐘前讀取（台北時間 00:30）');
  assert.equal(readAgeText('nope', t0), '讀取時間未知');
});

test('saved read: only a snapshot that passes assertPublicSafe; a tampered one is refused on load', () => {
  const mem = new Mem(); const s = project(testSources(), TEST_NOW);
  assert.equal(saveRead(mem, 'k', s, TEST_NOW, REPO), true);
  const valid = (x) => { try { return assertPublicSafe(x, REPO); } catch { return false; } };
  assert.equal(loadRead(mem, 'k', REPO, valid)?.savedAt, TEST_NOW);
  const o = JSON.parse(mem.getItem('k')); o.snap.team[0].work = 'mail me at a@b.co'; mem.setItem('k', JSON.stringify(o));
  assert.equal(loadRead(mem, 'k', REPO, valid), null);
  assert.equal(saveRead({ setItem() { throw new Error('full'); } }, 'k', s, TEST_NOW, REPO), false);
  assert.equal(loadRead({ getItem() { throw new Error('denied'); } }, 'k', REPO, valid), null);
});

test('page wiring: both pages pass the etagStore, reuse within 5 min, refresh forces; CSP unchanged; no inline script', () => {
  const a3 = read('office/3d/app.mjs'), oc = read('office/app/app.js');
  assert.match(a3, /collect\(\{ repo: REPO, etagStore \}\)/);
  assert.match(a3, /!force && last && reusable\(last\.savedAt, Date\.now\(\)\)/);
  assert.match(a3, /refresh\(true\)/);
  assert.match(oc, /collect\(\{ repo: REPO, etagStore \}\)/);
  assert.match(oc, /reusable\(last\.savedAt, Date\.now\(\)\)/);
  assert.match(oc, /load\('live', true\)/);
  assert.match(read('office/3d/index.html'), /id="refresh"/);
  assert.match(read('office/3d/index.html'), /connect-src 'self' https:\/\/api\.github\.com;/);
  assert.match(read('office/app/sw.js'), /lib\/etagstore\.mjs/);
  // the cache only ever sees raw GitHub responses and projected snapshots: nothing token-like is written
  assert.ok(!/token|authorization/i.test(read('office/app/lib/etagstore.mjs') + read('office/app/lib/reuse.mjs')));
  assert.match(read('office/3d/scripts/check3d.mjs'), /d\.params\.type !== 'Preflight'/, 'CORS preflights are not counted as reads');
});

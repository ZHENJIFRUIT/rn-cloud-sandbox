// RN-OFFICE-002 RN OWNER CENTER V1.0 regression tests. TEST fixtures only (office/fixtures/test-sources.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, grantState, stopState, authState, buildTasks, parseApprovals, assertPublicSafe, strictIso, projectOf, metric, SCHEMA } from '../office/app/lib/core.mjs';
import { collect, makeClient, MAX_PAGES } from '../office/app/lib/github.mjs';
import { renderView, renderNav, freshness, taipei, metricText, esc } from '../office/app/lib/render.mjs';
import { testSources, TEST_NOW, cm } from '../office/fixtures/test-sources.mjs';

const snap = (mut, now = TEST_NOW) => { const s = testSources(); mut?.(s); return project(s, now); };
const seat = (s, name) => s.team.find((m) => m.seat === name);
const task = (s, ev) => s.tasks.find((t) => t.eventId === ev);
const GRANT = () => ({ seat: 'MAYA', approvedBy: 'NOVA', approval: '9000000001', activates: '2026-12-20T00:00:00Z', expires: '2026-12-27T00:00:00Z', kinds: ['marketing-plan'], dailyTasks: 4, revoked: false });

// ---- ids, parsing, pairing ------------------------------------------------------------------------------
test('compound task ids and D- event ids are parsed exactly (no truncation to RN-TS-0001)', () => {
  const s = snap();
  const t = task(s, 'D-20261220-901');
  assert.equal(t.taskId, 'RN-TS-0001-MKT-001');
  assert.equal(t.project, 'RN-TS-0001');
  assert.equal(projectOf('RN-INFRA-008'), 'RN-INFRA-008');
  assert.equal(projectOf('RN-SH-0001-MKT-001'), 'RN-SH-0001');
});

test('ACK/DONE pairing: ledger done + public DONE receipt → completed, no mismatch flag', () => {
  const s = snap();
  assert.equal(task(s, 'D-20261220-901').state, 'completed');
  assert.equal(task(s, 'D-20261220-901').source, 'ledger');
  assert.ok(!s.flags.some((f) => f.eventId === 'D-20261220-901'));
});

test('NACK naming the event pairs with the ledger rejection', () => {
  const s = snap();
  const t = task(s, 'D-20261220-902');
  assert.equal(t.state, 'rejected');
  assert.equal(t.taskId, 'RN-TEST-002');
});

test('public DONE without a ledger done is flagged, not trusted as completion', () => {
  const s = snap((x) => { x.ledger.data.entries = x.ledger.data.entries.filter((e) => e.result !== 'done'); }, '2026-12-20T02:30:00Z');
  assert.equal(task(s, 'D-20261220-901').state, 'claimed');
  assert.ok(s.flags.some((f) => f.kind === 'DONE_RECEIPT_LEDGER_MISMATCH' && f.eventId === 'D-20261220-901'));
  assert.ok(s.owner.next.some((n) => n.text.includes('回執與帳本不一致')));
});

test('ledger done without a public receipt is flagged', () => {
  const s = snap((x) => { x.board.comments = x.board.comments.filter((c) => !c.body.includes('MKT-001 | MAYA | DONE')); });
  assert.ok(s.flags.some((f) => f.kind === 'LEDGER_WITHOUT_PUBLIC_RECEIPT' && f.eventId === 'D-20261220-901'));
});

test('duplicate ledger entries collapse; a retry (same task, new event) counts as attempt 2, not a new task', () => {
  const s = snap();
  assert.equal(s.tasks.filter((t) => t.eventId === 'D-20261220-901').length, 1);
  const retry = task(s, 'D-20261220-903');
  assert.equal(retry.state, 'pending');
  assert.equal(retry.attempts, 2);
  assert.equal(seat(s, 'MAYA').work.eventId, 'D-20261220-903');
});

test('a repeated dispatch event id is flagged and not counted twice', () => {
  const s = snap((x) => { const c = x.inboxes.issues[0].comments; c.push({ ...c[0], id: 9999999999 }); });
  assert.equal(s.tasks.filter((t) => t.eventId === 'D-20261220-901').length, 1);
  assert.ok(s.flags.some((f) => f.kind === 'DUPLICATE_DISPATCH_EVENT'));
});

test('fenced/quoted lines and strangers never create receipts', () => {
  const s = snap();
  assert.ok(!s.tasks.some((t) => t.taskId === 'RN-TEST-009'));
  const t1 = s.tasks.find((t) => t.taskId === 'RN-TEST-001');
  assert.equal(t1.state, 'completed');
  assert.equal(t1.at, '2026-12-20T01:30:00Z'); // the stranger's later DONE is ignored
});

test('a board-only ACK older than 24 h without DONE is not shown as in progress', () => {
  const s = snap((x) => { x.board.comments.push(cm(2, '2026-12-18T00:00:00Z', '【CLAUDE】\nRN-TEST-007 | CLAUDE | ACK | old')); x.board.comments.push(cm(2, '2026-12-20T07:00:00Z', '【CLAUDE】\nRN-TEST-008 | CLAUDE | ACK | fresh')); });
  assert.equal(s.tasks.find((t) => t.taskId === 'RN-TEST-007').state, 'unknown');
  assert.equal(s.tasks.find((t) => t.taskId === 'RN-TEST-008').state, 'claimed');
});

test('dispatch older than the guard window without a ledger record is unknown, never pending', () => {
  const s = snap();
  const t = task(s, 'D-20261220-904');
  assert.equal(t.state, 'unknown');
  assert.match(t.note, /30 分鐘/);
});

test('claimed past the 60-minute task budget becomes unknown with a reason', () => {
  const s = snap((x) => { x.ledger.data.entries = x.ledger.data.entries.filter((e) => e.result !== 'done'); }, '2026-12-20T03:30:00Z');
  const t = task(s, 'D-20261220-901');
  assert.equal(t.state, 'unknown');
  assert.match(t.note, /60 分鐘/);
});

test('invalid ledger payload → ledger unavailable, tasks fall back to dispatch/board evidence only', () => {
  const s = snap((x) => { x.ledger.data = { entries: 'nope' }; });
  assert.equal(task(s, 'D-20261220-901').source, 'dispatch');
  const bad = snap((x) => { x.ledger.data.entries.push({ eventId: 'D-1', result: 'done', seat: 'MAYA', at: 'x' }); });
  assert.ok(bad.flags.some((f) => f.kind === 'LEDGER_ENTRIES_IGNORED'));
});

test('project() rejects invalid input and an invalid clock', () => {
  assert.throws(() => project(null, TEST_NOW), /INVALID_SOURCES/);
  assert.throws(() => project(testSources(), 'yesterday'), /INVALID_NOW/);
  assert.throws(() => project(testSources(), '2026-02-30T00:00:00Z'), /INVALID_NOW/);
});

// ---- STOP and grant precedence ---------------------------------------------------------------------------
test('global STOP wins over a valid grant; STOP and authorisation are reported separately', () => {
  const s = snap((x) => { x.trees['rn-pilot/intake-001'].paths.push('intake/STOP'); });
  const m = seat(s, 'MAYA');
  assert.equal(m.stop.state, 'stopped_global');
  assert.equal(m.auth.state, 'authorized');
  assert.match(renderView('team', { snapshot: s, now: TEST_NOW }), /STOP 優先：目前不會執行/);
  assert.equal(s.owner.globalStop.files.length, 1);
});

test('pilot/STOP or dispatch/STOP on the ledger branch is a global STOP too', () => {
  for (const f of ['pilot/STOP', 'dispatch/STOP', 'intake/STOP']) {
    const s = snap((x) => { x.trees['rn-pilot/dispatch-001'].paths.push(f); });
    assert.equal(seat(s, 'MAYA').stop.state, 'stopped_global', f);
  }
});

test('seat STOP stops only that seat', () => {
  const s = snap();
  assert.equal(seat(s, 'CLAUDE').stop.state, 'stopped_seat');
  assert.equal(seat(s, 'MAYA').stop.state, 'clear');
});

test('revoked, expired, not-yet-active and malformed grants never authorise', () => {
  const at = '2026-12-21T00:00:00Z';
  assert.equal(grantState({ ...GRANT(), revoked: true }, 'MAYA', at).reason, 'REVOKED');
  assert.equal(grantState(GRANT(), 'MAYA', '2026-12-26T23:56:00Z').reason, 'EXPIRED'); // 5-minute write margin
  assert.equal(grantState(GRANT(), 'MAYA', '2026-12-19T23:59:59Z').reason, 'NOT_YET_ACTIVE');
  assert.equal(grantState({ ...GRANT(), expires: '2026-12-28T00:00:01Z' }, 'MAYA', at).reason, 'BAD_GRANT'); // > 7 days
  assert.equal(grantState({ ...GRANT(), expires: '2026-02-30T00:00:00Z' }, 'MAYA', at).reason, 'BAD_GRANT');
  assert.equal(grantState({ ...GRANT(), extra: 1 }, 'MAYA', at).reason, 'BAD_GRANT');
  assert.equal(grantState(GRANT(), 'CLAUDE', at).reason, 'BAD_GRANT');
  assert.equal(grantState(GRANT(), 'MAYA', at).open, true);
  const s = snap((x) => { x.grants.MAYA.grant.revoked = true; });
  assert.equal(seat(s, 'MAYA').auth.state, 'not_authorized');
  assert.equal(seat(s, 'MAYA').auth.reason, 'REVOKED');
});

test('unreadable sources make STOP/authorisation unknown, never clear/authorized', () => {
  const s = snap((x) => { x.trees['rn-pilot/intake-001'] = { ok: false, error: 'HTTP_502' }; });
  assert.equal(seat(s, 'MAYA').stop.state, 'unknown');
  assert.equal(seat(s, 'MAYA').auth.state, 'unknown');
  assert.equal(s.owner.globalStop.known, false);
  const g = snap((x) => { x.grants.MAYA = { ok: false, error: 'INVALID_JSON' }; });
  assert.equal(seat(g, 'MAYA').auth.reason, 'GRANT_UNREADABLE');
  // A STOP seen on the readable branch is still certain.
  const t = snap((x) => { x.trees['rn-pilot/intake-001'] = { ok: false, error: 'HTTP_502' }; x.trees['rn-pilot/dispatch-001'].paths.push('pilot/STOP'); });
  assert.equal(seat(t, 'MAYA').stop.state, 'stopped_global');
});

test('no grant: window file is left to the guard (unknown); nothing at all → not authorised', () => {
  const s = snap((x) => { x.trees['rn-pilot/intake-001'].paths = []; delete x.grants.MAYA; x.trees['rn-pilot/dispatch-001'].paths.push('dispatch/WINDOW.json'); });
  assert.equal(seat(s, 'MAYA').auth.reason, 'WINDOW_PRESENT_NOT_EVALUATED');
  assert.equal(seat(s, 'MAYA').auth.state, 'unknown');
  const n = snap((x) => { x.trees['rn-pilot/intake-001'].paths = []; delete x.grants.MAYA; });
  assert.equal(seat(n, 'MAYA').auth.state, 'not_authorized');
  assert.equal(seat(n, 'NOVA').auth.state, 'not_applicable');
});

// ---- owner view, liveness, zero vs unknown --------------------------------------------------------------
test('approvals: only structured lines; latest state per id; none vs not verified vs unavailable', () => {
  const s = snap();
  assert.equal(s.owner.approvals.status, 'verified');
  assert.deepEqual(s.owner.approvals.items.map((a) => a.id), ['A-TEST-001']);
  const none = snap((x) => { x.board.comments = x.board.comments.filter((c) => !c.body.includes('A-TEST-001')); });
  assert.equal(none.owner.approvals.status, 'verified');
  assert.equal(none.owner.approvals.items.length, 0);
  assert.match(renderView('home', { snapshot: none, now: TEST_NOW }), /已驗證：目前沒有待批准事項/);
  const prose = snap((x) => { x.board.comments = x.board.comments.filter((c) => !c.body.includes('RN-APPROVAL')); x.board.comments.push(cm(2, '2026-12-20T07:00:00Z', '【NOVA】請 Owner 批准部署（prose only）')); });
  assert.equal(prose.owner.approvals.status, 'not_verified');
  assert.match(renderView('home', { snapshot: prose, now: TEST_NOW }), /不代表「沒有待批准」/);
  const down = snap((x) => { x.board = { ok: false, error: 'HTTP_500' }; });
  assert.equal(down.owner.approvals.status, 'unavailable');
  assert.equal(parseApprovals([cm(2, TEST_NOW, 'RN-APPROVAL | A-X-001 | REQUESTED | NOVA', 'someone-else')]).seen, 0);
});

test('event-driven seats are never "offline": liveness is how they are woken, not heartbeat age', () => {
  const s = snap(null, '2027-01-30T00:00:00Z');
  const html = renderView('team', { snapshot: s, now: '2027-01-30T00:00:00Z' });
  assert.ok(!/已離線|OFFLINE|offline/.test(html));
  assert.match(html, /事件喚醒的角色沒有心跳不代表離線/);
  assert.equal(seat(s, 'MAYA').route.mode, 'wake');
});

test('revenue and RN SELECT: not connected is never rendered as 0; a real 0 is', () => {
  const s = snap();
  const html = renderView('revenue', { snapshot: s, now: TEST_NOW });
  assert.match(html, /未連接/);
  assert.ok(!/<dd>0<\/dd>/.test(html));
  assert.equal(metricText(metric('value', 0)), '0');
  assert.equal(metricText(metric('unknown', 5)), '未知');
  assert.equal(metricText({ status: 'value', value: '12' }), '未知'); // non-numbers are not shown as numbers
  const p = renderView('projects', { snapshot: s, now: TEST_NOW });
  assert.match(p, /目標，不是成果/);
});

test('times are shown in Asia/Taipei (UTC 16:30 → next day 00:30)', () => {
  assert.equal(taipei('2026-12-20T16:30:00Z'), '12/21 00:30');
  assert.equal(taipei('not a time'), '未知');
});

test('freshness: stale after 15 minutes, offline always stale, never "current"', () => {
  const s = snap();
  assert.equal(freshness(s, { now: '2026-12-20T08:10:00Z' }).level, 'fresh');
  assert.equal(freshness(s, { now: '2026-12-20T08:16:00Z' }).level, 'stale');
  assert.equal(freshness(s, { now: '2026-12-20T08:01:00Z', offline: true }).level, 'stale');
  const html = renderView('home', { snapshot: s, now: TEST_NOW, offline: true, loadError: 'NETWORK' });
  assert.match(html, /離線：顯示上次資料/);
  assert.match(html, /讀取失敗：NETWORK/);
  assert.match(renderView('home', { snapshot: null, now: TEST_NOW }), /尚無資料/);
});

test('source errors are surfaced per source and in next actions', () => {
  const s = snap((x) => { x.inboxes = { ok: false, error: 'RATE_LIMITED' }; });
  assert.equal(s.sources.find((y) => y.id === 'inboxes').error, 'RATE_LIMITED');
  const html = renderView('home', { snapshot: s, now: TEST_NOW });
  assert.match(html, /部分來源無法讀取/);
  assert.match(html, /RATE_LIMITED/);
});

// ---- public safety, rendering safety ----------------------------------------------------------------------
test('snapshot carries no comment text and passes the public leak check; leaks are caught', () => {
  const s = snap();
  assert.equal(s.schema, SCHEMA);
  assert.ok(!JSON.stringify(s).includes('RN-DISPATCH'));
  assert.ok(!JSON.stringify(s).includes('TEST only'));
  assert.ok(assertPublicSafe(s, s.repo));
  for (const bad of ['https://shop.example/affiliate?id=1', 'see rn-assets-private', 'ghp_' + 'a'.repeat(30), 'a@b.co', '0912-345-678', 'https://evil.example/x']) {
    assert.throws(() => assertPublicSafe({ x: bad }, s.repo), /PUBLIC_LEAK/, bad);
  }
});

test('no live private data in public fixtures', () => {
  const fx = readFileSync(new URL('../office/fixtures/test-sources.mjs', import.meta.url), 'utf8');
  assert.match(fx, /TEST FIXTURE/);
  for (const re of [/shopee|蝦皮/i, /rn-assets-private/, /ghp_|github_pat_/, /@[a-z0-9-]+\.[a-z]{2,}/i]) assert.ok(!re.test(fx), String(re));
});

test('rendering escapes text and links only into the public sandbox repo', () => {
  assert.equal(esc('<img src=x onerror=1>'), '&lt;img src=x onerror=1&gt;');
  const s = snap();
  s.owner.next.push({ level: 'warn', text: '<script>x</script>', url: 'javascript:alert(1)' });
  const html = renderView('home', { snapshot: s, now: TEST_NOW });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(/href="https:\/\/github\.com\/ZHENJIFRUIT\/rn-cloud-sandbox\//.test(html));
});

test('read-only UI: no form, no write verbs, nav marks the current view', () => {
  const s = snap();
  const all = ['home', 'team', 'projects', 'revenue'].map((v) => renderView(v, { snapshot: s, now: TEST_NOW })).join('');
  assert.ok(!/<form|<input|method=|<button/.test(all));
  const nav = renderNav('team');
  assert.equal((nav.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(nav, /href="#team" class="tab" aria-current="page"/);
  const app = readFileSync(new URL('../office/app/app.js', import.meta.url), 'utf8') + readFileSync(new URL('../office/app/lib/github.mjs', import.meta.url), 'utf8');
  assert.ok(!/method:\s*['"](POST|PUT|PATCH|DELETE)/i.test(app));
});

test('mobile shell: viewport-fit, safe areas, 44px+ targets, manifest, CSP blocks third parties', () => {
  const html = readFileSync(new URL('../office/app/index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../office/app/styles.css', import.meta.url), 'utf8');
  const man = JSON.parse(readFileSync(new URL('../office/app/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /lang="zh-Hant-TW"/);
  assert.match(html, /connect-src 'self' https:\/\/api\.github\.com;/);
  assert.match(html, /noindex/);
  for (const side of ['top', 'bottom', 'left', 'right']) assert.match(css, new RegExp(`safe-area-inset-${side}`));
  assert.match(css, /--tap: 48px/);
  assert.match(css, /\.tab \{ min-height: 60px/);
  assert.equal(man.display, 'standalone');
  assert.ok(man.icons.some((i) => i.sizes === '180x180'));
});

// ---- collector (stubbed fetch) ------------------------------------------------------------------------------
const res = (status, body, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body });
function stubFetch(routes) {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url, opts }); for (const [re, fn] of routes) if (re.test(url)) return fn(url); return res(404, {}); };
  f.calls = calls;
  return f;
}
const branch = (c, t) => res(200, { commit: { sha: c.repeat(40), commit: { tree: { sha: t.repeat(40) } } } });
const tree = (paths, truncated = false) => res(200, { truncated, tree: paths.map((p, i) => ({ path: p, type: 'blob', sha: String(i).padStart(40, '0') })) });
const blob = (obj) => res(200, { encoding: 'base64', content: Buffer.from(JSON.stringify(obj)).toString('base64') });

test('collector: GET only, no token in the browser path, each source isolated, 404 vs error kept apart', async () => {
  const f = stubFetch([
    [/issues\/2\/comments/, () => res(200, [{ id: 1, user: { login: 'ZHENJIFRUIT' }, created_at: TEST_NOW, body: 'x', html_url: 'https://github.com/ZHENJIFRUIT/rn-cloud-sandbox/issues/2#c1' }])],
    [/issues\?state=all/, () => res(500, {})],
    [/branches\/rn-pilot%2Fintake-001/, () => branch('1', 'a')],
    [/branches\/rn-pilot%2Fdispatch-001/, () => branch('2', 'b')],
    [/trees\/a{40}/, () => tree(['intake/STOP', 'duty/MAYA.json'])],
    [/trees\/b{40}/, () => tree(['dispatch/ledger.json'])],
    [/blobs\/0{40}/, () => blob({ entries: [] })],
    [/blobs\/0{39}1/, () => blob(GRANT())],
  ]);
  const src = await collect({ repo: 'ZHENJIFRUIT/rn-cloud-sandbox', fetchImpl: f, now: () => TEST_NOW });
  assert.equal(src.board.ok, true);
  assert.deepEqual(src.inboxes, { ok: false, error: 'HTTP_500' });
  assert.equal(src.ledger.ok, true);
  assert.equal(src.grants.MAYA.ok, true);
  assert.ok(f.calls.every((c) => !c.opts.method || c.opts.method === 'GET'));
  assert.ok(f.calls.every((c) => !c.opts.headers.authorization));
  const s = project(src, TEST_NOW);
  assert.equal(seat(s, 'MAYA').stop.state, 'stopped_global');
});

test('collector: truncated tree, invalid payload, rate limit and pagination limits are errors, never partial data', async () => {
  const trunc = stubFetch([[/branches\//, () => branch('1', 'a')], [/trees\//, () => tree(['intake/STOP'], true)]]);
  const s1 = await collect({ repo: 'o/r', fetchImpl: trunc });
  assert.equal(s1.trees['rn-pilot/intake-001'].error, 'TRUNCATED');
  const bad = stubFetch([[/issues\/2\/comments/, () => res(200, { not: 'a list' })]]);
  assert.equal((await collect({ repo: 'o/r', fetchImpl: bad })).board.error, 'INVALID_PAYLOAD');
  const limited = stubFetch([[/./, () => res(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '60' })]]);
  const s3 = await collect({ repo: 'o/r', fetchImpl: limited });
  assert.equal(s3.board.error, 'RATE_LIMITED');
  assert.equal(s3.rate.remaining, 0);
  const net = await collect({ repo: 'o/r', fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(net.board.error, 'NETWORK');
  const endless = stubFetch([[/issues\/2\/comments/, () => res(200, Array.from({ length: 100 }, (_, i) => ({ id: i })))]]);
  assert.equal((await collect({ repo: 'o/r', fetchImpl: endless })).board.error, 'TRUNCATED');
  assert.equal(endless.calls.filter((c) => /issues\/2\/comments/.test(c.url)).length, MAX_PAGES);
});

test('collector: server-side token is sent only when given explicitly', async () => {
  const f = stubFetch([]);
  await makeClient({ fetchImpl: f, token: 'T' }).get('x').catch(() => {});
  assert.equal(f.calls[0].opts.headers.authorization, 'Bearer T');
});

test('strictIso rejects roll-over dates and non-UTC forms', () => {
  assert.equal(strictIso('2026-02-30T00:00:00Z'), null);
  assert.equal(strictIso('2026-12-20T08:00:00+08:00'), null);
  assert.ok(strictIso('2026-12-20T08:00:00Z'));
});

// ---- CODEX R1 (942b076) regressions --------------------------------------------------------------------------
test('R1 P1: dispatch tree unreadable → authorisation unknown even with a valid grant; UI says STOP unknown, not "STOP wins"', () => {
  const s = snap((x) => { x.trees['rn-pilot/dispatch-001'] = { ok: false, error: 'NETWORK' }; });
  const m = seat(s, 'MAYA');
  assert.equal(m.stop.state, 'unknown');
  assert.equal(m.auth.state, 'unknown');
  const html = renderView('team', { snapshot: s, now: TEST_NOW });
  assert.ok(!html.includes('STOP 優先'));
  assert.match(html, /STOP 狀態未知/);
});

test('R1 P2: ledger entry or receipt for another seat/task never completes this event', () => {
  const s = snap((x) => { for (const e of x.ledger.data.entries) if (e.eventId === 'D-20261220-901') { e.seat = 'CLAUDE'; e.taskId = 'RN-OTHER-999'; } });
  const t = task(s, 'D-20261220-901');
  assert.notEqual(t.state, 'completed');
  assert.ok(s.flags.some((f) => f.kind === 'LEDGER_IDENTITY_CONFLICT'));
  const r = snap((x) => { x.board.comments.push(cm(2, '2026-12-20T07:55:00Z', '【CLAUDE】\nRN-OTHER-999 | CLAUDE | DONE | event D-20261220-903')); });
  assert.equal(task(r, 'D-20261220-903').state, 'pending');
  assert.ok(r.flags.some((f) => f.kind === 'RECEIPT_IDENTITY_CONFLICT' && f.eventId === 'D-20261220-903'));
  // The event-only NACK form stays supported.
  assert.equal(task(snap(), 'D-20261220-902').state, 'rejected');
});

test('R1 P2: a malformed grant contributes only validated scalars to the snapshot', () => {
  const s = snap((x) => { x.grants.MAYA.grant.expires = { copy: 'secret business text', card: '4111 1111 1111 1111' }; x.grants.MAYA.grant.approval = { x: 1 }; });
  const m = seat(s, 'MAYA');
  assert.equal(m.auth.reason, 'BAD_GRANT');
  assert.deepEqual(m.auth.grant, { approval: null, activates: '2026-12-20T00:00:00Z', expires: null });
  assert.ok(!JSON.stringify(s).includes('secret business text'));
  assert.ok(!JSON.stringify(s).includes('4111'));
});

test('R1 P2: collection health — nothing usable is a failure; partial is usable but not complete', async () => {
  const { collectionHealth } = await import('../office/app/lib/core.mjs');
  const net = await collect({ repo: 'o/r', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.deepEqual(collectionHealth(net), { any: false, all: false });
  const part = testSources(); part.inboxes = { ok: false, error: 'HTTP_500' };
  assert.deepEqual(collectionHealth(part), { any: true, all: false });
  assert.deepEqual(collectionHealth(testSources()), { any: true, all: true });
  const app = readFileSync(new URL('../office/app/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(!health\.any\) throw/);
  assert.match(app, /if \(complete\) save\(s\)/);
});

test('R1 P2: malformed tree entries make the source unavailable instead of hiding a STOP', async () => {
  const bad = stubFetch([[/branches\//, () => branch('1', 'a')], [/trees\//, () => res(200, { truncated: false, tree: [{ path: 'intake/STOP', sha: '0'.repeat(40) }] })]]);
  const src = await collect({ repo: 'o/r', fetchImpl: bad });
  assert.equal(src.trees['rn-pilot/intake-001'].error, 'INVALID_PAYLOAD');
  const noFlag = stubFetch([[/branches\//, () => branch('1', 'a')], [/trees\//, () => res(200, { tree: [] })]]);
  assert.equal((await collect({ repo: 'o/r', fetchImpl: noFlag })).trees['rn-pilot/intake-001'].error, 'INVALID_PAYLOAD');
});

test('R1 P2: an invalid ledger structure is reported as an unavailable source, not 正常', async () => {
  const f = stubFetch([[/branches\/rn-pilot%2Fdispatch-001/, () => branch('2', 'b')], [/trees\/b{40}/, () => tree(['dispatch/ledger.json'])], [/blobs\//, () => blob({ entries: 'nope' })]]);
  const src = await collect({ repo: 'o/r', fetchImpl: f });
  assert.equal(src.ledger.error, 'INVALID_PAYLOAD');
  const s = snap((x) => { x.ledger.data = { entries: 'nope' }; });
  assert.equal(s.sources.find((y) => y.id === 'ledger').error, 'INVALID_PAYLOAD');
  assert.ok(s.owner.next.some((n) => n.text.includes('派工帳本')));
});

// ---- CODEX R2 (5f82561) regressions --------------------------------------------------------------------------
test('R2 P2: malformed ledger taskId/kind are dropped, never copied into the snapshot', () => {
  const s = snap((x) => { x.inboxes = { ok: false, error: 'HTTP_500' }; x.ledger.data.entries[0].taskId = { copy: 'secret business text', card: '4111 1111 1111 1111' }; x.ledger.data.entries[1].kind = 'Bad Kind!'; });
  assert.ok(!JSON.stringify(s).includes('secret business text'));
  assert.ok(!JSON.stringify(s).includes('Bad Kind'));
  assert.ok(s.flags.some((f) => f.kind === 'LEDGER_ENTRIES_IGNORED'));
});

test('R2 P2: a public DONE for an event the ledger does not have stays unknown even when dispatches are unreadable', () => {
  const s = snap((x) => { x.inboxes = { ok: false, error: 'HTTP_500' }; x.board.comments.push(cm(2, '2026-12-20T07:55:00Z', '【MAYA】\nRN-TS-0001-MKT-001 | MAYA | DONE | event D-20261220-903')); });
  const t = task(s, 'D-20261220-903');
  assert.equal(t.state, 'unknown');
  assert.match(t.note, /帳本沒有此事件紀錄/);
  // Historical board-only tasks (no event id) keep their board state.
  assert.equal(s.tasks.find((x) => x.taskId === 'RN-TEST-001').state, 'completed');
});

test('R2 P2: an observed global STOP is shown on Home even if the other tree is unreadable', () => {
  const s = snap((x) => { x.trees['rn-pilot/intake-001'] = { ok: false, error: 'HTTP_502' }; x.trees['rn-pilot/dispatch-001'].paths.push('pilot/STOP'); });
  const html = renderView('home', { snapshot: s, now: TEST_NOW });
  assert.match(html, /全域 STOP 啟用中/);
  assert.match(html, /pilot\/STOP/);
  assert.ok(!html.includes('全域 STOP：未知'));
});

// ---- CODEX R3 (1873ea9) regression -----------------------------------------------------------------------------
test('R3 P2: malformed kinds, dailyTasks or a non-scalar approval never authorise (parity with duty.mjs)', () => {
  const at = '2026-12-21T00:00:00Z';
  for (const bad of [{ kinds: null }, { kinds: [] }, { kinds: ['marketing-plan', 'marketing-plan'] }, { kinds: ['publish'] }, { kinds: [1] },
    { dailyTasks: { invalid: true } }, { dailyTasks: 0 }, { dailyTasks: 5 }, { dailyTasks: 2.5 }, { approval: ['9000000001'] }, { approval: { x: 1 } }]) {
    assert.equal(grantState({ ...GRANT(), ...bad }, 'MAYA', at).reason, 'BAD_GRANT', JSON.stringify(bad));
  }
  assert.equal(grantState({ ...GRANT(), approval: 9000000001 }, 'MAYA', at).open, true);
  assert.equal(grantState({ ...GRANT(), seat: 'DOT' }, 'DOT', at).reason, 'BAD_GRANT'); // no duty kinds for DOT
  assert.equal(grantState(GRANT(), 'MAYA', '2026-12-26T23:55:00Z').reason, 'EXPIRED'); // boundary matches the guard (>=)
  const s = snap((x) => { x.grants.MAYA.grant.kinds = null; });
  assert.equal(seat(s, 'MAYA').auth.state, 'not_authorized');
});

// ---- CODEX R4 (178e1ce) regressions --------------------------------------------------------------------------
test('R4 P2: an unread grant file makes the collection incomplete (last good snapshot is kept)', async () => {
  const { collectionHealth } = await import('../office/app/lib/core.mjs');
  const x = testSources(); x.grants.MAYA = { ok: false, error: 'NETWORK' };
  assert.deepEqual(collectionHealth(x), { any: true, all: false });
  const s = project(x, TEST_NOW);
  assert.ok(s.owner.next.some((n) => n.text.includes('值班授權檔無法讀取')));
});

test('R4 P2: project totals count a retried task once, in the state of its latest attempt', () => {
  const s = snap();
  const p = s.projects.find((y) => y.id === 'RN-TS-0001');
  assert.equal(p.total, 1);
  assert.equal(p.events, 2);
  assert.deepEqual(p.byState, { pending: 1 });
  assert.match(renderView('projects', { snapshot: s, now: TEST_NOW }), /共 1 項任務（2 次派工，含重試）/);
  assert.equal(s.tasks.filter((t) => t.taskId === 'RN-TS-0001-MKT-001').length, 2); // history keeps both attempts
});

// ---- CODEX R5 (46001ae) regressions --------------------------------------------------------------------------
test('R5 P2: the server-side collector never overwrites a snapshot with an incomplete collection', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync: wf, readFileSync: rf } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(`${tmpdir()}/rnoc-`);
  const out = `${dir}/snapshot.json`;
  wf(out, 'GOOD');
  const fx = `${dir}/down.json`;
  const down = testSources(); down.board = { ok: false, error: 'NETWORK' };
  wf(fx, JSON.stringify(down));
  let code = 0;
  try { execFileSync(process.execPath, ['office/collect.mjs', '--fixture', fx, '--out', out, '--now', TEST_NOW], { stdio: 'pipe' }); } catch (e) { code = e.status; }
  assert.equal(code, 3);
  assert.equal(rf(out, 'utf8'), 'GOOD');
  execFileSync(process.execPath, ['office/collect.mjs', '--fixture', 'office/fixtures/test-sources.mjs', '--out', out, '--now', TEST_NOW], { stdio: 'pipe' });
  assert.equal(JSON.parse(rf(out, 'utf8')).complete, true);
  assert.equal(snap((x) => { x.board = { ok: false, error: 'NETWORK' }; }).complete, false);
  assert.match(readFileSync(new URL('../office/app/app.js', import.meta.url), 'utf8'), /else complete = s\.complete === true;/);
});

test('R5 P2: the latest attempt is chosen by dispatch order, so a late result of an older attempt cannot hide the retry', () => {
  const s = snap((x) => { for (const e of x.ledger.data.entries) if (e.eventId === 'D-20261220-901' && e.result === 'done') e.at = '2026-12-20T07:55:00.000Z'; });
  const p = s.projects.find((y) => y.id === 'RN-TS-0001');
  assert.deepEqual(p.byState, { pending: 1 });
  assert.equal(p.total, 1);
});

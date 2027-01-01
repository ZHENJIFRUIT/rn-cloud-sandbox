// RN-INFRA-008 duty grant, quota, outputs, public lint, publish approval, atomic ledger. Fictional fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dutyState, decideDuty, recordDuty, quotaOk, checkOutputs, lintPublic, DUTY_MAX_DAYS, TASK_MAX_MIN, DUTY_WRITE_MARGIN_MIN, MIN_REST_REMAINING } from '../dispatch/duty.mjs';
import { stopState, readGrant, authState, atomicWrite, listFiles, LEDGER_BRANCH } from '../dispatch/dispatch.mjs';
import { authorizePublish, simulatePublish, exclusiveConsumer, APPROVAL_MAX_HOURS } from '../dispatch/publish.mjs';

const INBOX = { number: 11, title: '[RN-INBOX] MAYA' };
const T0 = '2026-03-01T00:00:00Z';
const at = (min) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const GRANT = { seat: 'MAYA', approvedBy: 'NOVA', approval: '7000000001', activates: T0, expires: at(7 * 1440), kinds: ['product-research', 'copy-assets', 'marketing-plan', 'data-analysis'], dailyTasks: 4, revoked: false };
let n = 5000;
const cmt = (body, created = at(60), over = {}) => ({ id: ++n, user: { login: 'ZHENJIFRUIT' }, body, created_at: created, updated_at: created, ...over });
const D = (ev, task = 'RN-SH-0001-MKT-001', kind = 'product-research', seat = 'MAYA') => `【NOVA｜DISPATCH｜test】\nRN-DISPATCH | ${ev} | ${seat} | ${kind} | ${task}`;
const opts = (now = at(61)) => ({ now, seat: 'MAYA', session: 's', note: '' });
const claim = (l, c, now = at(61), g = GRANT) => { const r = recordDuty(l, c, INBOX, 'claimed', opts(now), g); assert.equal(r.ok, true, JSON.stringify(r)); return r.ledger; };
const close = (l, c, result, now) => { const r = recordDuty(l, c, INBOX, result, opts(now), GRANT); assert.equal(r.ok, true, JSON.stringify(r)); return r.ledger; };
const empty = { entries: [] };

test('grant: valid grant opens; window max 6 h is untouched; grant max is 7 days', () => {
  assert.equal(dutyState(GRANT, 'MAYA', at(1)).open, true);
  assert.equal(DUTY_MAX_DAYS, 7);
  assert.equal(dutyState({ ...GRANT, expires: at(7 * 1440 + 1) }, 'MAYA', at(1)).reason, 'BAD_DUTY');
});

test('grant fails closed: missing, revoked, expired, not yet active, bad shape, other seat, extra key, kind outside whitelist, cap above 4', () => {
  assert.equal(dutyState(null, 'MAYA', at(1)).reason, 'NO_DUTY');
  assert.equal(dutyState({ ...GRANT, revoked: true }, 'MAYA', at(1)).reason, 'DUTY_REVOKED');
  assert.equal(dutyState({ ...GRANT, revoked: 'no' }, 'MAYA', at(1)).reason, 'DUTY_REVOKED');
  assert.equal(dutyState(GRANT, 'MAYA', at(-1)).reason, 'DUTY_NOT_ACTIVE');
  assert.equal(dutyState(GRANT, 'MAYA', at(7 * 1440 - DUTY_WRITE_MARGIN_MIN)).reason, 'DUTY_EXPIRED');
  assert.equal(dutyState(GRANT, 'MAYA', at(7 * 1440 - DUTY_WRITE_MARGIN_MIN - 1)).open, true);
  assert.equal(dutyState(GRANT, 'CLAUDE', at(1)).reason, 'BAD_DUTY');
  assert.equal(dutyState({ ...GRANT, seat: 'CLAUDE' }, 'CLAUDE', at(1)).reason, 'BAD_DUTY');
  for (const bad of ['BAD', [], { ...GRANT, extra: 1 }, { ...GRANT, approvedBy: 'MAYA' }, { ...GRANT, approval: 'x' }, { ...GRANT, kinds: ['copy-draft'] },
    { ...GRANT, kinds: [] }, { ...GRANT, kinds: ['copy-assets', 'copy-assets'] }, { ...GRANT, dailyTasks: 5 }, { ...GRANT, dailyTasks: 0 },
    { ...GRANT, expires: T0 }, { ...GRANT, activates: '2026-03-01' }, { ...GRANT, expires: '2026-03-02T25:00:00Z' }, { ...GRANT, activates: '2026-02-30T00:00:00Z' }]) {
    assert.equal(dutyState(bad, 'MAYA', at(1)).reason, 'BAD_DUTY', JSON.stringify(bad));
  }
  const { revoked, ...missing } = GRANT; assert.equal(dutyState(missing, 'MAYA', at(1)).reason, 'BAD_DUTY');
});

test('duty: Owner identity, inbox, seat, kind whitelist, edit, replay and dedupe all reuse the base checks', () => {
  const c = cmt(D('D-20260301-001'));
  assert.equal(decideDuty(empty, c, INBOX, opts(), GRANT).ok, true);
  assert.equal(decideDuty(empty, c, INBOX, opts(), GRANT).mode, 'duty');
  assert.equal(decideDuty(empty, { ...c, user: { login: 'someone' } }, INBOX, opts(), GRANT).reason, 'AUTHOR_NOT_ALLOWED');
  assert.equal(decideDuty(empty, c, { number: 10, title: '[RN-INBOX] CLAUDE' }, opts(), GRANT).reason, 'SEAT_DOES_NOT_MATCH_INBOX');
  assert.equal(decideDuty(empty, cmt(D('D-20260301-002', 'RN-X-001', 'copy-draft')), INBOX, opts(), GRANT).reason, 'KIND_NOT_ALLOWED_FOR_SEAT');
  assert.equal(decideDuty(empty, cmt(D('D-20260301-002', 'RN-X-001', 'ack-smoke')), INBOX, opts(), GRANT).reason, 'KIND_NOT_ALLOWED_FOR_SEAT');
  const narrow = { ...GRANT, kinds: ['marketing-plan'] };
  assert.equal(decideDuty(empty, c, INBOX, opts(), narrow).reason, 'KIND_NOT_ALLOWED_FOR_SEAT');
  assert.equal(decideDuty(empty, { ...c, updated_at: at(62) }, INBOX, opts(), GRANT).reason, 'EDITED_COMMENT');
  assert.equal(decideDuty(empty, c, INBOX, opts(at(60 + 31)), GRANT).reason, 'STALE_REPLAY');
  const l = claim(empty, c);
  assert.equal(decideDuty(l, c, INBOX, opts(at(62)), GRANT).reason, 'DUPLICATE');
  assert.equal(decideDuty(l, cmt(D('D-20260301-001', 'RN-X-002')), INBOX, opts(at(62)), GRANT).reason, 'DUPLICATE');
  assert.equal(decideDuty(empty, c, INBOX, opts(), { ...GRANT, revoked: true }).reason, 'DUTY_REVOKED');
});

test('duty: long task ids like RN-SH-0001-MKT-001 parse; the window flow still accepts the old ids', () => {
  const d = decideDuty(empty, cmt(D('D-20260301-003', 'RN-SH-0001-MKT-001')), INBOX, opts(), GRANT);
  assert.equal(d.taskId, 'RN-SH-0001-MKT-001');
  assert.equal(decideDuty(empty, cmt(D('D-20260301-004', 'RN-SH-0001-MKT')), INBOX, opts(), GRANT).reason, 'NO_DISPATCH_LINE');
});

test('duty: one task at a time; 4 tasks per Taipei day; retries and in-task revisions do not count', () => {
  let l = empty; let t = 60;
  const run = (ev, task, result = 'done') => { const c = cmt(D(ev, task), at(t)); l = claim(l, c, at(t + 1)); l = close(l, c, result, at(t + 10)); t += 20; return c; };
  const busyC = cmt(D('D-20260301-010', 'RN-T-010'), at(t));
  l = claim(l, busyC, at(t + 1));
  assert.equal(decideDuty(l, cmt(D('D-20260301-011', 'RN-T-011'), at(t + 2)), INBOX, opts(at(t + 3)), GRANT).reason, 'SEAT_BUSY');
  l = close(l, busyC, 'done', at(t + 5)); t += 20;
  run('D-20260301-012', 'RN-T-012', 'failed');
  run('D-20260301-013', 'RN-T-012'); // retry of the failed task: not a new task
  run('D-20260301-014', 'RN-T-014');
  run('D-20260301-015', 'RN-T-015'); // 4th distinct task of the day (010, 012, 014, 015)
  assert.equal(decideDuty(l, cmt(D('D-20260301-016', 'RN-T-016'), at(t)), INBOX, opts(at(t + 1)), GRANT).reason, 'DAILY_CAP');
  assert.equal(decideDuty(l, cmt(D('D-20260301-017', 'RN-T-014'), at(t)), INBOX, opts(at(t + 1)), GRANT).reason, 'TASK_ALREADY_DONE');
  // next Taipei day (T0 = 08:00 Taipei; +16 h = next day 00:00 Taipei)
  const next = 16 * 60;
  assert.equal(decideDuty(l, cmt(D('D-20260302-001', 'RN-T-016'), at(next)), INBOX, opts(at(next + 1)), GRANT).ok, true);
});

test('duty: attempts per task are bounded (original + 1 retry), and a timed-out claim frees the seat but counts', () => {
  let l = empty;
  const c1 = cmt(D('D-20260301-020', 'RN-T-020'), at(60));
  l = claim(l, c1, at(61)); // never closed
  assert.equal(decideDuty(l, cmt(D('D-20260301-021', 'RN-T-020'), at(61 + TASK_MAX_MIN - 5)), INBOX, opts(at(61 + TASK_MAX_MIN - 1)), GRANT).reason, 'SEAT_BUSY');
  const c2 = cmt(D('D-20260301-022', 'RN-T-020'), at(61 + TASK_MAX_MIN + 1));
  const d2 = decideDuty(l, c2, INBOX, opts(at(61 + TASK_MAX_MIN + 2)), GRANT);
  assert.equal(d2.ok, true); assert.equal(d2.retry, true);
  l = claim(l, c2, at(61 + TASK_MAX_MIN + 2));
  l = close(l, c2, 'failed', at(61 + TASK_MAX_MIN + 5));
  assert.equal(decideDuty(l, cmt(D('D-20260301-023', 'RN-T-020'), at(200)), INBOX, opts(at(201)), GRANT).reason, 'ATTEMPT_CAP');
  // the timed-out claim cannot be closed as done any more (only as failed)
  assert.equal(recordDuty(l, c1, INBOX, 'done', opts(at(61 + TASK_MAX_MIN + 30)), GRANT).reason, 'TASK_TIME_LIMIT');
  let l2 = claim(empty, c1, at(61));
  assert.equal(recordDuty(l2, c1, INBOX, 'done', opts(at(61 + TASK_MAX_MIN + 1)), GRANT).reason, 'TASK_TIME_LIMIT');
  l2 = close(l2, c1, 'failed', at(61 + TASK_MAX_MIN + 1));
  assert.equal(recordDuty(l2, c1, INBOX, 'failed', opts(at(61 + TASK_MAX_MIN + 2)), GRANT).reason, 'DUPLICATE');
});

test('duty: free quota exhausted stops the seat for the rest of the Taipei day', () => {
  const c = cmt(D('D-20260301-030', 'RN-T-030'));
  let l = claim(empty, c);
  const q = recordDuty(l, c, INBOX, 'quota', opts(at(62)), GRANT); assert.equal(q.ok, true); l = q.ledger;
  l = close(l, c, 'failed', at(63));
  assert.equal(recordDuty(l, c, INBOX, 'quota', opts(at(64)), GRANT).reason, 'DUPLICATE');
  assert.equal(decideDuty(l, cmt(D('D-20260301-031', 'RN-T-031'), at(64)), INBOX, opts(at(65)), GRANT).reason, 'FREE_QUOTA_EXHAUSTED');
  assert.equal(decideDuty(l, cmt(D('D-20260302-001', 'RN-T-031'), at(16 * 60)), INBOX, opts(at(16 * 60 + 1)), GRANT).ok, true);
  assert.equal(quotaOk({ resources: { core: { remaining: MIN_REST_REMAINING } } }), true);
  assert.equal(quotaOk({ resources: { core: { remaining: MIN_REST_REMAINING - 1 } } }), false);
  assert.equal(quotaOk(null), false);
});

test('duty: every write needs an open grant — revoked or expired grants block claims, done and failure receipts', () => {
  const c = cmt(D('D-20260301-040', 'RN-T-040'));
  const l = claim(empty, c);
  for (const g of [{ ...GRANT, revoked: true }, { ...GRANT, expires: at(62) }, null]) {
    for (const r of ['claimed', 'done', 'failed', 'quota', 'rejected', 'blocked']) assert.equal(recordDuty(l, c, INBOX, r, opts(at(70)), g).code, 3, `${r} ${JSON.stringify(g)}`);
  }
});

test('duty: invalid dispatches are rejected once; capped ones blocked once; silent ones never recorded', () => {
  const bad = cmt(D('D-20260301-050', 'RN-T-050', 'copy-draft'));
  const r = recordDuty(empty, bad, INBOX, 'rejected', opts(), GRANT); assert.equal(r.ok, true);
  assert.equal(r.ledger.entries[0].note, 'KIND_NOT_ALLOWED_FOR_SEAT');
  assert.equal(recordDuty(r.ledger, bad, INBOX, 'rejected', opts(), GRANT).reason, 'DUPLICATE');
  assert.equal(recordDuty(empty, cmt('【MAYA】own'), INBOX, 'rejected', opts(), GRANT).code, 8);
  assert.equal(recordDuty(empty, cmt(D('D-20260301-051', 'RN-T-051')), INBOX, 'rejected', opts(), GRANT).reason, 'NOT_INVALID');
  const c = cmt(D('D-20260301-052', 'RN-T-052')); const l = claim(empty, c);
  const busy = cmt(D('D-20260301-053', 'RN-T-053'), at(61));
  const b = recordDuty(l, busy, INBOX, 'blocked', opts(at(62)), GRANT); assert.equal(b.ok, true); assert.equal(b.ledger.entries.at(-1).note, 'SEAT_BUSY');
  assert.equal(recordDuty(b.ledger, busy, INBOX, 'blocked', opts(at(62)), GRANT).reason, 'NOT_CAPPED');
});

test('STOP order: global STOP, then seat STOP, then grant; an unreadable canonical file is STOP', () => {
  const none = () => false;
  const remote = (map) => (p) => { for (const [k, v] of Object.entries(map)) if (p.includes(`/contents/${k}?`)) { if (v === 'throw') throw new Error('x'); return v; } return 'absent'; };
  assert.equal(stopState({ exists: none, remote: remote({}), seat: 'MAYA' }).stop, false);
  assert.match(stopState({ exists: none, remote: remote({ 'intake/STOP': 'present' }), seat: 'MAYA' }).why, /canonical intake\/STOP present/);
  assert.match(stopState({ exists: none, remote: remote({ 'intake/STOP-MAYA': 'present' }), seat: 'MAYA' }).why, /STOP-MAYA present/);
  assert.equal(stopState({ exists: none, remote: remote({ 'intake/STOP-CLAUDE': 'present' }), seat: 'MAYA' }).stop, false, 'another seat STOP does not stop MAYA');
  assert.equal(stopState({ exists: none, remote: remote({ 'intake/STOP-CLAUDE': 'present' }), seat: 'CLAUDE' }).stop, true);
  assert.equal(stopState({ exists: none, remote: remote({ 'intake/STOP-MAYA': 'throw' }), seat: 'MAYA' }).stop, true);
  assert.equal(stopState({ exists: none, remote: remote({ 'intake/STOP-MAYA': 'weird' }), seat: 'MAYA' }).stop, true);
  assert.equal(stopState({ exists: (p) => p.endsWith('dispatch/STOP-MAYA'), remote: remote({}), seat: 'MAYA' }).stop, true);
  assert.equal(stopState({ exists: (p) => p.endsWith('dispatch/STOP-MAYA'), remote: remote({}), seat: 'CLAUDE' }).stop, false);
  const go = { stop: false };
  assert.equal(authState({ seat: 'MAYA', now: at(1), stop: { stop: true, why: 'x' }, grantRead: { state: 'present', grant: GRANT }, win: null }).reason, 'STOP');
  assert.equal(authState({ seat: 'MAYA', now: at(1), stop: go, grantRead: { state: 'present', grant: GRANT }, win: null }).mode, 'duty');
  assert.equal(authState({ seat: 'MAYA', now: at(1), stop: go, grantRead: { state: 'present', grant: 'BAD' }, win: null }).reason, 'BAD_DUTY');
  const WIN = { approvedBy: 'NOVA', opens: at(0), closes: at(120), allow: { MAYA: ['D-20260301-099'] }, order: ['D-20260301-099'] };
  assert.equal(authState({ seat: 'MAYA', now: at(1), stop: go, grantRead: { state: 'present', grant: { ...GRANT, revoked: true } }, win: WIN }).reason, 'DUTY_REVOKED', 'an invalid grant never falls back to the window');
  assert.equal(authState({ seat: 'MAYA', now: at(1), stop: go, grantRead: { state: 'absent' }, win: WIN }).reason, 'NO_DUTY', 'MAYA grant deletion cannot reopen a previous window');
  assert.equal(authState({ seat: 'CLAUDE', now: at(1), stop: go, grantRead: { state: 'absent' }, win: null }).reason, 'NO_DUTY', 'CLAUDE stays stopped without a grant');
  const WINC = { ...WIN, allow: { CLAUDE: ['D-20260301-099'] } };
  assert.equal(authState({ seat: 'CLAUDE', now: at(1), stop: go, grantRead: { state: 'absent' }, win: WINC }).reason, 'NO_DUTY', 'RN-INFRA-014: an old window never reopens CLAUDE');
});

test('readGrant: 404 → absent; content decoded; junk → BAD; other errors throw (caller: STOP)', () => {
  const e404 = Object.assign(new Error('x'), { stderr: 'gh: Not Found (HTTP 404)' });
  assert.deepEqual(readGrant('MAYA', () => { throw e404; }), { state: 'absent' });
  const b64 = Buffer.from(JSON.stringify(GRANT)).toString('base64').replace(/(.{20})/g, '$1\n');
  assert.deepEqual(readGrant('MAYA', () => b64).grant, GRANT);
  assert.equal(readGrant('MAYA', () => Buffer.from('{nope').toString('base64')).grant, 'BAD');
  assert.throws(() => readGrant('MAYA', () => { throw Object.assign(new Error('x'), { stderr: 'HTTP 502' }); }));
  let seen; readGrant('MAYA', (a) => { seen = a; return b64; });
  assert.match(seen[1], /contents\/duty\/MAYA\.json\?ref=rn-pilot\/intake-001$/);
});

test('outputs: private drafts only, small text files, no traversal or links', () => {
  const ev = 'D-20260301-060';
  assert.equal(checkOutputs([{ path: `drafts/${ev}/report.md`, size: 10 }], ev).ok, true);
  for (const [files, err] of [
    [[], 'NO_OUTPUT'], [[{ path: `drafts/${ev}/a.mp4`, size: 1 }], 'BAD_TYPE'], [[{ path: `drafts/${ev}/../x.md`, size: 1 }], 'BAD_PATH'],
    [[{ path: `drafts/D-20260301-061/a.md`, size: 1 }], 'BAD_PATH'], [[{ path: `drafts/${ev}/sub/a.md`, size: 1 }], 'BAD_PATH'],
    [[{ path: `drafts/${ev}/a.md`, size: 2_000_000 }], 'FILE_TOO_BIG'], [Array.from({ length: 9 }, (_, i) => ({ path: `drafts/${ev}/a${i}.md`, size: 1 })), 'TOO_MANY_FILES'],
    [Array.from({ length: 4 }, (_, i) => ({ path: `drafts/${ev}/a${i}.md`, size: 900_000 })), 'TOTAL_TOO_BIG'], [[{ path: `drafts/${ev}/a.md`, size: Infinity }], 'FILE_TOO_BIG']]) {
    assert.ok(checkOutputs(files, ev).errs.some((e) => e.startsWith(err)), err);
  }
  const d = mkdtempSync(join(tmpdir(), 'out-')); mkdirSync(join(d, 'x')); writeFileSync(join(d, 'x', 'a.md'), 'hi'); symlinkSync('/etc/hosts', join(d, 'link.md'));
  const files = listFiles(d);
  assert.equal(files.find((f) => f.path === 'link.md').size, Infinity, 'symlinks are never uploaded');
});

test('public lint: receipts pass; links, shop names, private paths, e-mail and phone numbers fail', () => {
  assert.equal(lintPublic('RN-SH-0001-MKT-001 | MAYA | DONE | branch maya/D-20260301-001 | sha256 ab12 | https://github.com/ZHENJIFRUIT/rn-cloud-sandbox/issues/2').ok, true);
  for (const t of ['see https://s.example.tw/abc', '蝦皮 link', 'shopee', 'https://github.com/ZHENJIFRUIT/rn-assets-private/blob/main/x', 'mail a@b.co', '0912-345-678', 'http://github.com/ZHENJIFRUIT/rn-cloud-sandbox']) {
    assert.equal(lintPublic(t).ok, false, t);
  }
});

const SHA = 'a'.repeat(64);
const PA = { approvalId: 'PA-20260301-001', approvedBy: 'OWNER', approval: '7000000002', contentSha256: SHA, platform: 'youtube-shorts', account: 'demo_handle', issued: T0, expires: at(24 * 60), singleUse: true };
const REQ = { contentSha256: SHA, platform: 'youtube-shorts', account: 'demo_handle' };

test('publish approval: bound to hash, platform, account, validity and single use; STOP first', () => {
  assert.equal(authorizePublish(PA, REQ, { now: at(1), stop: false, used: [] }).ok, true);
  assert.equal(authorizePublish(PA, REQ, { now: at(1), stop: true, used: [] }).reason, 'STOP');
  assert.equal(authorizePublish(PA, { ...REQ, contentSha256: 'b'.repeat(64) }, { now: at(1), used: [] }).reason, 'CONTENT_HASH_MISMATCH');
  assert.equal(authorizePublish(PA, { ...REQ, platform: 'tiktok' }, { now: at(1), used: [] }).reason, 'PLATFORM_MISMATCH');
  assert.equal(authorizePublish(PA, { ...REQ, account: 'other' }, { now: at(1), used: [] }).reason, 'ACCOUNT_MISMATCH');
  assert.equal(authorizePublish(PA, REQ, { now: at(24 * 60), used: [] }).reason, 'APPROVAL_EXPIRED');
  assert.equal(authorizePublish(PA, REQ, { now: at(-1), used: [] }).reason, 'NOT_YET_VALID');
  assert.equal(authorizePublish(PA, REQ, { now: at(1), used: ['PA-20260301-001'] }).reason, 'APPROVAL_ALREADY_USED');
  for (const bad of [null, { ...PA, extra: 1 }, { ...PA, approvedBy: 'NOVA' }, { ...PA, singleUse: false }, { ...PA, platform: 'x' }, { ...PA, account: ' ' },
    { ...PA, expires: at(APPROVAL_MAX_HOURS * 60 + 1) }, { ...PA, contentSha256: 'A'.repeat(64) },
    { ...PA, expires: '2026-99-99T00:00:00Z' }, { ...PA, issued: '2026-13-01T00:00:00Z' }, { ...PA, expires: '2026-03-01T24:00:00Z' }, { ...PA, issued: '2026-02-29T00:00:00Z' }]) {
    assert.notEqual(authorizePublish(bad, REQ, { now: at(1), used: [] }).ok, true, JSON.stringify(bad));
  }
});

test('publish simulation: marks the approval used first, never authorises twice, notice is public-safe and says SIMULATED', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'pa-')), 'used');
  const consume = exclusiveConsumer(dir);
  const r = simulatePublish(PA, REQ, { now: at(1), stop: false, used: [] }, consume);
  assert.equal(r.ok, true); assert.equal(r.receipt.mode, 'SIMULATED');
  assert.match(r.notice, /SIMULATED/); assert.doesNotMatch(r.notice, /demo_handle/);
  assert.equal(simulatePublish(PA, REQ, { now: at(2), stop: false, used: [] }, consume).reason, 'APPROVAL_ALREADY_USED', 'the marker wins even if the caller passes an empty used list');
  assert.equal(simulatePublish({ ...PA, approvalId: 'PA-20260301-002' }, REQ, { now: at(2), stop: false, used: [] }, () => { throw new Error('disk'); }).reason, 'CONSUME_FAILED');
  assert.equal(simulatePublish({ ...PA, approvalId: 'PA-20260301-003' }, REQ, { now: at(2), stop: true, used: [] }, consume).reason, 'STOP');
  const src = readFileSync(new URL('../dispatch/publish.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bfetch\(|https?:\/\/|execFile|spawn\(/, 'the simulator has no network or process calls');
});

test('publish simulation: 8 concurrent processes with one approval — exactly one receipt (O_EXCL marker)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pac-'));
  const worker = join(root, 'w.mjs');
  writeFileSync(worker, `import { simulatePublish, exclusiveConsumer } from ${JSON.stringify(new URL('../dispatch/publish.mjs', import.meta.url).href)};
process.stdout.write(JSON.stringify(simulatePublish(${JSON.stringify(PA)}, ${JSON.stringify(REQ)}, { now: '${at(1)}', stop: false, used: [] }, exclusiveConsumer(${JSON.stringify(join(root, 'used'))}))));`);
  const rs = await Promise.all(Array.from({ length: 8 }, () => new Promise((res) => {
    const p = spawn(process.execPath, [worker]); let o = ''; p.stdout.on('data', (b) => { o += b; }); p.on('close', () => res(JSON.parse(o)));
  })));
  assert.equal(rs.filter((r) => r.ok).length, 1, JSON.stringify(rs));
  assert.ok(rs.filter((r) => !r.ok).every((r) => r.reason === 'APPROVAL_ALREADY_USED'));
});

// ---- Atomic ledger: real git, a real bare remote, real concurrent processes.
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function remoteWithLedger() {
  const root = mkdtempSync(join(tmpdir(), 'cas-'));
  const bare = join(root, 'remote.git'); git(root, 'init', '-q', '--bare', bare);
  const seed = join(root, 'seed'); git(root, 'clone', '-q', bare, seed);
  git(seed, 'config', 'user.email', 't@example.invalid'); git(seed, 'config', 'user.name', 't');
  mkdirSync(join(seed, 'dispatch')); writeFileSync(join(seed, 'dispatch', 'ledger.json'), '{"entries":[]}\n');
  git(seed, 'add', '.'); git(seed, 'commit', '-q', '-m', 'seed'); git(seed, 'push', '-q', 'origin', `HEAD:${LEDGER_BRANCH}`);
  return { root, bare };
}

test('atomic ledger: a stale clone cannot overwrite a newer ledger (push is compare-and-swap)', () => {
  const { root, bare } = remoteWithLedger();
  const clones = ['a', 'b'].map((x) => { const d = join(root, x); git(root, 'clone', '-q', '-b', LEDGER_BRANCH, bare, d); git(d, 'config', 'user.email', 't@example.invalid'); git(d, 'config', 'user.name', x); return d; });
  const write = (d, c) => atomicWrite({ git: (a) => git(d, ...a), ledgerPath: join(d, 'dispatch', 'ledger.json'), gate: () => ({ ok: true, mode: 'duty', grant: GRANT }), message: 'm',
    mutate: (l) => recordDuty(l, c, INBOX, 'claimed', opts(), GRANT) });
  const c1 = cmt(D('D-20260301-070', 'RN-T-070')); const c2 = cmt(D('D-20260301-071', 'RN-T-071'));
  assert.equal(write(clones[0], c1).ok, true);
  const r2 = write(clones[1], c2); // clone b has never seen a's claim: the fetch-and-decide sees it → SEAT_BUSY
  assert.equal(r2.reason, 'SEAT_BUSY');
  const ledger = JSON.parse(git(clones[0], 'show', `origin/${LEDGER_BRANCH}:dispatch/ledger.json`));
  assert.equal(ledger.entries.length, 1);
  const refused = atomicWrite({ git: (a) => git(clones[1], ...a), ledgerPath: join(clones[1], 'dispatch', 'ledger.json'), gate: () => ({ ok: false, code: 3, reason: 'STOP' }), message: 'm',
    mutate: (l) => ({ ok: true, ledger: { entries: [...l.entries, { x: 1 }] } }) });
  assert.equal(refused.reason, 'STOP', 'the gate runs after the decision and before the write');
  // CODEX R1 P1: STOP raised while committing → the push never happens.
  let calls = 0; const pushed = [];
  const lateStop = atomicWrite({ git: (a) => { if (a[0] === 'push') pushed.push(a); return git(clones[1], ...a); }, ledgerPath: join(clones[1], 'dispatch', 'ledger.json'), message: 'm',
    gate: () => (++calls === 1 ? { ok: true } : { ok: false, code: 3, reason: 'STOP' }), mutate: (l) => ({ ok: true, ledger: { entries: [...l.entries, { x: 2 }] } }) });
  assert.equal(lateStop.reason, 'STOP'); assert.equal(pushed.length, 0);
  assert.equal(JSON.parse(git(clones[0], 'show', `origin/${LEDGER_BRANCH}:dispatch/ledger.json`)).entries.length, 1);
});

test('atomic ledger: 6 concurrent sessions race for one seat — exactly one claim lands, none is lost', async () => {
  const { root, bare } = remoteWithLedger();
  const worker = join(root, 'worker.mjs');
  const dutyUrl = new URL('../dispatch/duty.mjs', import.meta.url).href; const dispUrl = new URL('../dispatch/dispatch.mjs', import.meta.url).href;
  writeFileSync(worker, `import { execFileSync } from 'node:child_process'; import { join } from 'node:path';
import { recordDuty } from ${JSON.stringify(dutyUrl)}; import { atomicWrite } from ${JSON.stringify(dispUrl)};
const [d, id, ev] = process.argv.slice(2);
const git = (a) => execFileSync('git', a, { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const G = ${JSON.stringify(GRANT)}; const c = { id: Number(id), user: { login: 'ZHENJIFRUIT' }, body: '【NOVA｜DISPATCH｜t】\\nRN-DISPATCH | ' + ev + ' | MAYA | product-research | RN-T-' + id, created_at: '${at(60)}', updated_at: '${at(60)}' };
const r = atomicWrite({ git, ledgerPath: join(d, 'dispatch', 'ledger.json'), gate: () => ({ ok: true, mode: 'duty', grant: G }), message: 'm ' + id, tries: 8,
  mutate: (l) => recordDuty(l, c, { number: 11, title: '[RN-INBOX] MAYA' }, 'claimed', { now: '${at(61)}', seat: 'MAYA', session: 's' + id }, G) });
process.stdout.write(JSON.stringify(r));`);
  const dirs = Array.from({ length: 6 }, (_, i) => { const d = join(root, `w${i}`); git(root, 'clone', '-q', '-b', LEDGER_BRANCH, bare, d); git(d, 'config', 'user.email', 't@example.invalid'); git(d, 'config', 'user.name', `w${i}`); return d; });
  const results = await Promise.all(dirs.map((d, i) => new Promise((res) => {
    const p = spawn(process.execPath, [worker, d, String(9000 + i), `D-20260301-${String(80 + i).padStart(3, '0')}`]);
    let o = ''; p.stdout.on('data', (b) => { o += b; }); p.on('close', () => res(JSON.parse(o)));
  })));
  const ok = results.filter((r) => r.ok);
  assert.equal(ok.length, 1, JSON.stringify(results));
  assert.ok(results.filter((r) => !r.ok).every((r) => ['SEAT_BUSY', 'LEDGER_CONTENTION'].includes(r.reason)), JSON.stringify(results));
  const check = join(root, 'check'); git(root, 'clone', '-q', '-b', LEDGER_BRANCH, bare, check);
  const ledger = JSON.parse(readFileSync(join(check, 'dispatch', 'ledger.json'), 'utf8'));
  assert.equal(ledger.entries.filter((e) => e.result === 'claimed').length, 1);
});

test('MAYA routine tool config: web tools allowed, schedule/agent/notify/subscribe tools blocked, no overlap', async () => {
  const { readFileSync } = await import('node:fs');
  const cfg = JSON.parse(readFileSync(new URL('../dispatch/ROUTINE-MAYA-TOOLS.json', import.meta.url), 'utf8'));
  const allowed = new Set(cfg.allowed_tools);
  const blocked = new Set(cfg.disallowed_tools);
  for (const t of ['WebSearch', 'WebFetch', 'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep']) assert.ok(allowed.has(t), t);
  for (const t of ['Agent', 'CronCreate', 'CronDelete', 'PushNotification', 'Monitor', 'ScheduleWakeup', 'SendMessage',
    'mcp__claude-code-remote__add_repo', 'mcp__claude-code-remote__subscribe_pr_activity']) assert.ok(blocked.has(t), t);
  for (const t of cfg.required_tools) assert.ok(!blocked.has(t), `required tool blocked: ${t}`);
  for (const t of allowed) assert.ok(!blocked.has(t), `in both lists: ${t}`);
  assert.deepEqual(cfg.mcp_connections, []);
});

// Fictional fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStatus, declaredAuthor, parseEvents, gh, HEARTBEAT_FRESH_MIN, MAX_PAGES } from '../infra/rnstatus.mjs';

const OWNER = { login: 'ZHENJIFRUIT' };
const STRANGER = { login: 'someone-else' };
const BOT = { login: 'chatgpt-codex-connector[bot]' };
let n = 0;
const c = (user, at, body) => ({ id: ++n, user, created_at: at, body, html_url: `https://example.test/c/${n}`, source: 'issue#2' });
const seat = (st, s) => st.seats.find((x) => x.seat === s);

test('declared author comes from the leading 【】 heading only', () => {
  assert.equal(declaredAuthor('【本機 CLAUDE】hello'), 'CLAUDE');
  assert.equal(declaredAuthor('【NOVA｜RN-ABC-001｜x】'), 'NOVA');
  assert.equal(declaredAuthor('text 【CLAUDE】'), null);
  assert.equal(declaredAuthor('【CLAUDEX】'), null);
});

test('no evidence at all → every seat UNKNOWN, tasks NO_RECEIPT', () => {
  const st = buildStatus([c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】 please ack')], '2026-01-01T01:00:00Z');
  assert.deepEqual(st.tasks.map((t) => t.id), ['RN-ABC-001']);
  for (const s of ['CLAUDE', 'CODEX', 'DOT', 'MAYA']) {
    assert.equal(seat(st, s).liveness, 'UNKNOWN');
    assert.equal(seat(st, s).last_activity, null);
    assert.equal(seat(st, s).tasks[0].state, 'NO_RECEIPT');
  }
  assert.equal(seat(st, 'NOVA').last_activity.identity, 'SELF_DECLARED');
});

test('receipt is credited to its seat; a later verb wins', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】'),
    c(OWNER, '2026-01-01T00:05:00Z', 'RN-ABC-001 | CLAUDE | ACK | now'),
    c(OWNER, '2026-01-01T00:30:00Z', '【CLAUDE 雲端】\nRN-ABC-001 | CLAUDE | DONE | ok'),
  ], '2026-01-01T01:00:00Z');
  const t = seat(st, 'CLAUDE').tasks[0];
  assert.equal(t.state, 'DONE');
  assert.equal(seat(st, 'CLAUDE').last_activity.at, '2026-01-01T00:30:00Z');
  assert.equal(seat(st, 'DOT').tasks[0].state, 'NO_RECEIPT');
});

test('a comment headed by one seat cannot answer for another (flagged, not credited)', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】'),
    c(OWNER, '2026-01-01T00:05:00Z', '【本機 CLAUDE】\nRN-ABC-001 | CLAUDE | ACK\nRN-ABC-001 | DOT | ACK'),
  ], '2026-01-01T01:00:00Z');
  assert.equal(seat(st, 'DOT').tasks[0].state, 'NO_RECEIPT');
  assert.equal(seat(st, 'CLAUDE').tasks[0].state, 'ACK');
  assert.deepEqual(st.flags.map((f) => f.kind), ['RECEIPT_SEAT_MISMATCH']);
});

test('bot account is platform-verified and may only speak for its own seat', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】'),
    c(BOT, '2026-01-01T00:02:00Z', 'RN-ABC-001 | CODEX | ACK\nRN-ABC-001 | MAYA | ACK'),
  ], '2026-01-01T01:00:00Z');
  assert.equal(seat(st, 'CODEX').tasks[0].identity, 'PLATFORM_VERIFIED');
  assert.equal(seat(st, 'MAYA').tasks[0].state, 'NO_RECEIPT');
});

test('heartbeat freshness uses GitHub created_at, not the claimed time', () => {
  const comments = [c(OWNER, '2026-01-01T00:00:00Z', 'RN-HB | CLAUDE | 2026-01-01T05:00:00Z | cloud-schedule | cse_x')];
  const fresh = buildStatus(comments, `2026-01-01T01:${String(HEARTBEAT_FRESH_MIN - 60).padStart(2, '0')}:00Z`);
  assert.equal(seat(fresh, 'CLAUDE').liveness, 'ONLINE');
  const stale = buildStatus(comments, '2026-01-01T03:00:00Z');
  assert.equal(seat(stale, 'CLAUDE').liveness, 'OFFLINE');
  assert.equal(seat(stale, 'CLAUDE').last_heartbeat.evidence, 'cse_x');
});

test('heartbeat posted under another seat heading is ignored and flagged', () => {
  const ev = parseEvents([c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-002｜x】\nRN-HB | DOT | 2026-01-01T00:00:00Z | x | y')]);
  assert.equal(ev.heartbeats[0].consistent, false);
  const st = buildStatus([c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-002｜x】\nRN-HB | DOT | 2026-01-01T00:00:00Z | x | y')], '2026-01-01T00:10:00Z');
  assert.equal(seat(st, 'DOT').liveness, 'UNKNOWN');
});

test('CODEX R1 P1: a headless comment naming several seats credits nobody', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】'),
    c(OWNER, '2026-01-01T00:05:00Z', 'RN-ABC-001 | CLAUDE | DONE\nRN-ABC-001 | DOT | DONE\nRN-HB | CLAUDE | x | y | z\nRN-HB | DOT | x | y | z'),
    c(OWNER, '2026-01-01T00:06:00Z', 'RN-HB | CLAUDE | x | y | z\nRN-HB | MAYA | x | y | z'),
  ], '2026-01-01T00:10:00Z');
  for (const s of ['CLAUDE', 'DOT', 'MAYA']) {
    assert.equal(seat(st, s).liveness, 'UNKNOWN');
    assert.equal(seat(st, s).last_activity, null);
    assert.equal(seat(st, s).tasks[0].state, 'NO_RECEIPT');
  }
  assert.equal(st.flags.filter((f) => f.kind === 'AMBIGUOUS_MULTI_SEAT_COMMENT_IGNORED').length, 2);
});

test('CODEX R1 P1: fenced and quoted protocol examples are not events', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】'),
    c(BOT, '2026-01-01T00:05:00Z', 'Example:\n```\nRN-ABC-001 | CODEX | DONE\nRN-HB | CODEX | x | y | z\n```\n~~~\nRN-ABC-001 | CODEX | ACK\n~~~\n> RN-HB | CODEX | x | y | z'),
  ], '2026-01-01T00:10:00Z');
  assert.equal(seat(st, 'CODEX').tasks[0].state, 'NO_RECEIPT');
  assert.equal(seat(st, 'CODEX').liveness, 'UNKNOWN');
  assert.equal(seat(st, 'CODEX').last_activity.identity, 'PLATFORM_VERIFIED');
});

test('CODEX R1 P2: only the configured Owner account may write self-declared events or tasks', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【NOVA｜RN-ABC-001｜go】'),
    c(STRANGER, '2026-01-01T00:01:00Z', '【NOVA｜RN-ABC-999｜fake】'),
    c(STRANGER, '2026-01-01T00:05:00Z', '【MAYA】\nRN-ABC-001 | MAYA | DONE\nRN-HB | MAYA | x | y | z'),
  ], '2026-01-01T00:10:00Z');
  assert.deepEqual(st.tasks.map((t) => t.id), ['RN-ABC-001']);
  assert.equal(seat(st, 'MAYA').tasks[0].state, 'NO_RECEIPT');
  assert.equal(seat(st, 'MAYA').liveness, 'UNKNOWN');
  assert.equal(seat(st, 'MAYA').last_activity, null);
  assert.equal(st.flags.filter((f) => f.kind === 'UNTRUSTED_AUTHOR_IGNORED').length, 2);
  const custom = buildStatus([c(STRANGER, '2026-01-01T00:05:00Z', '【MAYA】\nRN-HB | MAYA | x | y | z')], '2026-01-01T00:10:00Z', { owners: ['someone-else'] });
  assert.equal(seat(custom, 'MAYA').liveness, 'ONLINE');
});

test('a task mention that is not the leading NOVA heading does not open a task', () => {
  const st = buildStatus([c(OWNER, '2026-01-01T00:00:00Z', '【本機 CLAUDE】quoting 【NOVA｜RN-ABC-777｜x】')], '2026-01-01T00:10:00Z');
  assert.deepEqual(st.tasks, []);
});

test('CODEX R2 P2: a heartbeat without channel or evidence does not count', () => {
  const st = buildStatus([
    c(OWNER, '2026-01-01T00:00:00Z', '【MAYA】\nRN-HB | MAYA | 2026-01-01T00:00:00Z | cloud |   '),
    c(OWNER, '2026-01-01T00:01:00Z', '【DOT】\nRN-HB | DOT | 2026-01-01T00:00:00Z |  | cse_1'),
  ], '2026-01-01T00:10:00Z');
  assert.equal(seat(st, 'MAYA').liveness, 'UNKNOWN');
  assert.equal(seat(st, 'DOT').liveness, 'UNKNOWN');
  assert.equal(st.flags.filter((f) => f.kind === 'HEARTBEAT_MISSING_EVIDENCE_IGNORED').length, 2);
});

test('CODEX R3 P2: pagination reads past page 19 and refuses truncated history', async () => {
  const pages = (total) => async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    const start = (page - 1) * 100;
    const items = Array.from({ length: Math.max(0, Math.min(100, total - start)) }, (_, i) => ({ id: start + i }));
    return { ok: true, json: async () => items };
  };
  const got = await gh('repos/x/y/issues/2/comments', pages(1901));
  assert.equal(got.length, 1901);
  assert.equal(got.at(-1).id, 1900);
  await assert.rejects(gh('repos/x/y/issues/2/comments', pages(MAX_PAGES * 100 + 1)), /truncated/);
  await assert.rejects(gh('p', async () => ({ ok: false, status: 403 })), /403/);
});

test('RN-INFRA-002: an owner task issue "[RN→CLAUDE] id" is a task; a stranger\'s is not; neither is activity', () => {
  const ti = (user, num, title) => ({ id: num, user, created_at: '2026-01-01T00:00:00Z', body: title, html_url: `https://example.test/i/${num}`, source: `task-issue#${num}`, task_issue: true });
  const st = buildStatus([
    ti(OWNER, 10, '[RN→CLAUDE] RN-TST-010 smoke'),
    ti(STRANGER, 11, '[RN→CLAUDE] RN-TST-011 fake'),
    ti(OWNER, 12, '[RN→NOBODY] RN-TST-012 x'),
    c(OWNER, '2026-01-01T00:05:00Z', '【CLAUDE 雲端】\nRN-TST-010 | CLAUDE | ACK | t | x\nRN-HB | CLAUDE | t | claude-cloud/issues.opened | session cse_1'),
  ], '2026-01-01T00:10:00Z');
  assert.deepEqual(st.tasks.map((t) => [t.id, t.assignee]), [['RN-TST-010', 'CLAUDE']]);
  assert.equal(seat(st, 'CLAUDE').tasks[0].state, 'ACK');
  assert.equal(seat(st, 'CLAUDE').liveness, 'ONLINE');
  assert.equal(seat(st, 'NOVA').last_activity, null);
});

// Fictional fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStatus, declaredAuthor, parseEvents, HEARTBEAT_FRESH_MIN } from '../infra/rnstatus.mjs';

const OWNER = { login: 'owner-account' };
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
  const kinds = st.flags.map((f) => f.kind).sort();
  assert.deepEqual(kinds, ['MULTI_SEAT_RECEIPTS_IN_ONE_COMMENT', 'RECEIPT_SEAT_MISMATCH']);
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

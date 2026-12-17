// RN cloud sandbox guard: stop switch, daily and per-feature caps, duplicate-event protection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, capacity, taipeiDay, DAILY_CAP, FEATURE_CAP } from '../scripts/guard.mjs';

const at = (h, day = '2026-12-16') => `${day}T${String(h).padStart(2, '0')}:00:00Z`;
const req = (kind, sha, now = at(2)) => ({ kind, sha, now });

test('STOP file wins over everything', () => {
  assert.equal(decide({ rounds: [] }, req('codex-review', 'abcdef1'), true).reason, 'STOP');
});

test('bad input is refused', () => {
  for (const r of [req('deploy', 'abcdef1'), req('codex-review', 'xyz'), req('codex-review', 'abcdef1', 'nope')]) assert.equal(decide({ rounds: [] }, r, false).code, 2);
});

test('duplicate event (same kind and commit, short or full sha) is refused', () => {
  const ledger = { rounds: [{ kind: 'codex-review', sha: 'abcdef1234', at: at(1) }] };
  assert.equal(decide(ledger, req('codex-review', 'abcdef1'), false).reason, 'DUPLICATE');
  assert.equal(decide(ledger, req('codex-review', 'abcdef1234567890'), false).reason, 'DUPLICATE');
  assert.equal(decide(ledger, req('claude-fix', 'abcdef1'), false).ok, true, 'a different kind on the same commit is a different round');
});

test(`at most ${DAILY_CAP} rounds per Asia/Taipei day`, () => {
  const rounds = Array.from({ length: DAILY_CAP }, (_, i) => ({ kind: i % 2 ? 'claude-fix' : 'codex-review', sha: `aaaaaa${i}`, at: at(i) }));
  assert.equal(decide({ rounds }, req('claude-fix', 'bbbbbbb', at(10)), false).reason, 'DAILY_CAP');
  // 2026-12-16T16:00Z is already 2026-12-17 in Taipei
  assert.equal(taipeiDay('2026-12-16T16:00:00Z'), '2026-12-17');
  assert.equal(decide({ rounds }, req('claude-fix', 'bbbbbbb', '2026-12-16T16:00:00Z'), false).ok, true);
});

test(`at most ${FEATURE_CAP} Codex review rounds per feature`, () => {
  const rounds = Array.from({ length: FEATURE_CAP }, (_, i) => ({ kind: 'codex-review', sha: `cccccc${i}`, at: at(1, `2026-12-1${i}`) }));
  assert.equal(decide({ rounds }, req('codex-review', 'ddddddd', at(1, '2026-12-20')), false).reason, 'FEATURE_CAP');
});

test('capacity needs room for a fix and its review request', () => {
  const day = (n) => Array.from({ length: n }, (_, i) => ({ kind: 'claude-fix', sha: `eeeeee${i}`, at: at(i) }));
  assert.equal(capacity({ rounds: day(4) }, at(10), false).ok, true);
  assert.equal(capacity({ rounds: day(5) }, at(10), false).reason, 'DAILY_CAP');
  assert.equal(capacity({ rounds: [] }, at(10), true).reason, 'STOP');
  const reviews = Array.from({ length: FEATURE_CAP }, (_, i) => ({ kind: 'codex-review', sha: `ffffff${i}`, at: at(1, `2026-12-0${i + 1}`) }));
  assert.equal(capacity({ rounds: reviews }, at(10), false).reason, 'FEATURE_CAP');
});

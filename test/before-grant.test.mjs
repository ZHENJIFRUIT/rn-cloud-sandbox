// A dispatch posted while the seat was revoked (or under an earlier grant generation) must stay dead after a new
// standing grant is issued. Found in the real RN-INFRA-013 revocation test (2027-01-01, event D-20270101-009).
import test from 'node:test';
import assert from 'node:assert/strict';
import { decideDuty, recordDuty } from '../dispatch/duty.mjs';
import { prepareDutyDispatch } from '../dispatch/prepare.mjs';
import { STANDING_APPROVAL } from '../dispatch/standing-duty.mjs';

const inbox = { number: 11, title: '[RN-INBOX] MAYA' };
const grant = (activates, generation) => ({ seat: 'MAYA', approvedBy: 'NOVA', approval: STANDING_APPROVAL, activates,
  expires: null, kinds: ['svg-artwork', '3d-scene'], dailyTasks: 4, revoked: false, mode: 'standing', generation });
const body = (g, now) => prepareDutyDispatch({ eventId: 'D-20270102-009', seat: 'MAYA', kind: '3d-scene', taskId: 'RN101-ART-004',
  subject: 'RN101 six AI staff figures', now, grant: g, ledger: { entries: [] }, stop: { stop: false }, ownerAway: true,
  rate: { resources: { core: { remaining: 4000 } } }, routineVerified: true, inbox }).body;
const comment = (b, at) => ({ id: 91, user: { login: 'ZHENJIFRUIT' }, body: b, created_at: at, updated_at: at });

test('standing grant ignores dispatches posted before it became active (stale, silent)', () => {
  const g1 = grant('2027-01-02T00:00:00Z', 'a'.repeat(32));
  const b = body(g1, '2027-01-02T01:58:00Z');
  // posted at 01:58 while the seat was revoked, re-issued at 02:00 as g2, handled at 02:03 (well inside the replay window)
  const g2 = grant('2027-01-02T02:00:00Z', 'b'.repeat(32));
  const d = decideDuty({ entries: [] }, comment(b, '2027-01-02T01:58:00Z'), inbox, { now: '2027-01-02T02:03:00Z', seat: 'MAYA' }, g2);
  assert.equal(d.ok, false); assert.equal(d.code, 6); assert.equal(d.reason, 'BEFORE_GRANT');
  assert.equal(recordDuty({ entries: [] }, comment(b, '2027-01-02T01:58:00Z'), inbox, 'claimed',
    { now: '2027-01-02T02:03:00Z', seat: 'MAYA', session: 'session_before_grant_test' }, g2).ok, false);
  // the same dispatch posted after the new grant is accepted
  assert.equal(decideDuty({ entries: [] }, comment(b, '2027-01-02T02:01:00Z'), inbox, { now: '2027-01-02T02:03:00Z', seat: 'MAYA' }, g2).ok, true);
  // a comment without a parsable time is refused
  assert.equal(decideDuty({ entries: [] }, comment(b, 'not-a-time'), inbox, { now: '2027-01-02T02:03:00Z', seat: 'MAYA' }, g2).ok, false);
});

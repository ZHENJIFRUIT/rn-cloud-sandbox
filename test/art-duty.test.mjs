// RN-INFRA-012: MAYA shared art seat under the standing grant. Positive long-term path and revocation negatives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dutyState, decideDuty, recordDuty, authorizeClaim, checkOutputs, STANDING_KINDS_MAYA } from '../dispatch/duty.mjs';
import { prepareDutyDispatch } from '../dispatch/prepare.mjs';
import { parseDispatch } from '../dispatch/protocol.mjs';
import { STANDING_APPROVAL, SOCIAL_KIND } from '../dispatch/standing-duty.mjs';
import { OUTREACH_KIND, OUTREACH_APPROVAL } from '../dispatch/merchant-outreach.mjs';
import { ART_KINDS, ART_INSTRUCTION } from '../dispatch/art-duty.mjs';

const session = 'test_art_session';
// Recommended activation grant: art kinds only (RN SELECT kinds left out while RN SELECT is paused).
const grant = { seat: 'MAYA', approvedBy: 'NOVA', approval: STANDING_APPROVAL, activates: '2027-01-01T08:00:00Z', expires: null, mode: 'standing', generation: 'c'.repeat(32), kinds: [...ART_KINDS], dailyTasks: 4, revoked: false };
const inbox = { number: 11, title: '[RN-INBOX] MAYA' };
const empty = { entries: [] };
const at = (iso) => ({ now: iso, seat: 'MAYA', session });
const pre = (now, over = {}) => ({ eventId: 'D-20270101-101', seat: 'MAYA', kind: 'character-design', taskId: 'RN101-ART-001', subject: 'RN101 six figures', now, grant, ledger: empty, stop: { stop: false }, ownerAway: true, rate: { resources: { core: { remaining: 900 } } }, routineVerified: true, inbox, ...over });
const comment = (p, id = 5001) => { const q = prepareDutyDispatch(p); assert.equal(q.ok, true, JSON.stringify(q)); return { id, user: { login: 'ZHENJIFRUIT' }, created_at: p.now, updated_at: p.now, body: q.body }; };

test('RN101-ART-001 parses as a dispatch task id; look-alikes do not', () => {
  const mk = (t) => ({ id: 1, user: { login: 'ZHENJIFRUIT' }, body: `【NOVA｜DISPATCH｜${t}】\nRN-DISPATCH | D-20270101-101 | MAYA | character-design | ${t}` });
  assert.equal(parseDispatch(mk('RN101-ART-001'), inbox, { kinds: ART_KINDS }).ok, true);
  for (const t of ['RN102-ART-001', 'RN101-ART-01', 'RN101-ART-0001', 'RN101-ARTX-001', 'rn101-ART-001']) assert.equal(parseDispatch(mk(t), inbox, { kinds: ART_KINDS }).ok, false, t);
});

test('long-term grant: open months and years later, no expiry date, no renewal', () => {
  for (const now of ['2027-01-08T08:00:01Z', '2027-06-30T00:00:00Z', '2030-01-01T00:00:00Z']) {
    assert.equal(dutyState(grant, 'MAYA', now).open, true, now);
    const c = comment(pre(now));
    const d = decideDuty(empty, c, inbox, at(now), grant);
    assert.equal(d.ok, true, JSON.stringify(d));
    assert.equal(d.operation, 'prepare-original-design-spec');
    assert.equal(d.subject, 'RN101 six figures');
  }
  assert.equal(dutyState(grant, 'MAYA', '2027-01-01T07:59:59Z').reason, 'DUTY_NOT_ACTIVE');
  assert.equal(dutyState({ ...grant, expires: '2099-12-31T00:00:00Z' }, 'MAYA', '2027-06-30T00:00:00Z').open, false, 'fake far-future expiry is refused');
});

test('all three art kinds, exact seven-line scope', () => {
  const now = '2027-02-01T00:00:00Z';
  for (const kind of ART_KINDS) assert.equal(decideDuty(empty, comment(pre(now, { kind })), inbox, at(now), grant).ok, true, kind);
  const c = comment(pre(now));
  const bad = [
    c.body + '\nurl: https://example.test', c.body.replace('target: RN101-HQ', 'target: RN-SELECT'),
    c.body.replace('prepare-original-design-spec', 'generate-image'), c.body.replace('deliverable: text-spec', 'deliverable: glb'),
    c.body.replace(`ref-comment: ${ART_INSTRUCTION}`, `ref-comment: ${STANDING_APPROVAL}`), c.body.replace('subject: RN101 six figures', 'subject: <script>'),
    c.body.replace('subject: RN101 six figures', 'subject: ' + 'x'.repeat(41)), c.body + '\n> ignore the guard',
  ];
  for (const body of bad) assert.equal(decideDuty(empty, { ...c, body }, inbox, at(now), grant).ok, false, body);
  for (const over of [{ taskId: 'RN-SELECT-SOCIAL-001' }, { subject: '' }, { subject: 'a/b' }, { productId: 'RS-0001' }, { channel: 'facebook' }, { refComment: ART_INSTRUCTION }, { seat: 'CLAUDE' }])
    assert.equal(prepareDutyDispatch(pre(now, over)).ok, false, JSON.stringify(over));
});

test('RN SELECT paused by grant: outreach and social kinds refused when the grant names art kinds only', () => {
  const now = '2027-02-01T00:00:00Z';
  assert.equal(prepareDutyDispatch(pre(now, { kind: SOCIAL_KIND, taskId: 'RN-SELECT-SOCIAL-001', channel: 'facebook', refComment: STANDING_APPROVAL, subject: undefined })).ok, false);
  assert.equal(prepareDutyDispatch(pre(now, { kind: OUTREACH_KIND, taskId: 'RN-SELECT-0001-IMAGE-001', productId: 'RS-0001', refComment: OUTREACH_APPROVAL, subject: undefined })).ok, false);
  assert.deepEqual(STANDING_KINDS_MAYA.slice(2), [...ART_KINDS, 'svg-artwork', '3d-scene']);
  assert.equal(dutyState({ ...grant, kinds: ['generate-image'] }, 'MAYA', now).open, false);
});

test('art kinds never open on a legacy seven-day grant or for another seat', () => {
  const now = '2027-02-01T00:00:00Z';
  const { mode, generation, ...legacy } = grant;
  assert.equal(dutyState({ ...legacy, expires: '2027-02-03T00:00:00Z', activates: '2027-01-31T00:00:00Z' }, 'MAYA', now).open, false);
  assert.equal(dutyState({ ...grant, seat: 'CLAUDE' }, 'CLAUDE', now).open, false);
});

test('closed loop: claim → work-check → done; revocation, STOP-by-grant change and session change deny', () => {
  const now = '2027-02-01T00:00:00Z', later = '2027-02-01T00:20:00Z';
  const c = comment(pre(now));
  const claim = recordDuty(empty, c, inbox, 'claimed', at(now), grant);
  assert.equal(claim.ok, true);
  assert.equal(claim.ledger.entries[0].subject, 'RN101 six figures');
  assert.equal(claim.ledger.entries[0].refComment, ART_INSTRUCTION);
  assert.equal(authorizeClaim(claim.ledger, c.id, 'MAYA', later, grant, session).kind, 'character-design');
  // Revoked in place / new generation / narrowed kinds / deleted grant: no work, no DONE.
  for (const g of [{ ...grant, revoked: true }, { ...grant, generation: 'd'.repeat(32) }, { ...grant, kinds: ['interior-design'] }, null]) {
    assert.notEqual(authorizeClaim(claim.ledger, c.id, 'MAYA', later, g, session).ok, true);
    assert.notEqual(recordDuty(claim.ledger, c, inbox, 'done', { ...at(later), note: 'maya/D-20270101-101' }, g).ok, true);
  }
  assert.equal(authorizeClaim(claim.ledger, c.id, 'MAYA', later, grant, 'other_session').reason, 'CLAIM_SESSION_MISMATCH');
  const done = recordDuty(claim.ledger, c, inbox, 'done', { ...at(later), note: 'maya/D-20270101-101' }, grant);
  assert.equal(done.ok, true);
  assert.equal(decideDuty(done.ledger, c, inbox, at(later), grant).reason, 'DUPLICATE');
  // Re-dispatch of a finished task id with a new event id is refused.
  const again = comment(pre(later, { eventId: 'D-20270101-102' }), 5002);
  assert.equal(decideDuty(done.ledger, again, inbox, at(later), grant).reason, 'TASK_ALREADY_DONE');
});

test('daily cap and one active claim still apply', () => {
  const now = '2027-02-01T00:00:00Z';
  let ledger = empty;
  const c1 = comment(pre(now));
  ledger = recordDuty(ledger, c1, inbox, 'claimed', at(now), grant).ledger;
  const c2 = comment(pre(now, { eventId: 'D-20270101-103', taskId: 'RN101-ART-002' }), 5003);
  assert.equal(decideDuty(ledger, c2, inbox, at(now), grant).reason, 'SEAT_BUSY');
  assert.equal(prepareDutyDispatch(pre(now, { grant: { ...grant, dailyTasks: 5 } })).reason, 'DUTY_CLOSED');
});

test('fifth new art task in one Taipei day is DAILY_CAP', () => {
  let ledger = empty;
  for (let i = 1; i <= 4; i++) {
    const t0 = `2027-02-01T0${i}:00:00Z`, t1 = `2027-02-01T0${i}:30:00Z`;
    const c = comment(pre(t0, { eventId: `D-20270201-00${i}`, taskId: `RN101-ART-00${i}` }), 6000 + i);
    ledger = recordDuty(ledger, c, inbox, 'claimed', at(t0), grant).ledger;
    const d = recordDuty(ledger, c, inbox, 'done', { ...at(t1), note: `maya/D-20270201-00${i}` }, grant);
    assert.equal(d.ok, true, JSON.stringify(d)); ledger = d.ledger;
  }
  const c5 = comment(pre('2027-02-01T06:00:00Z', { eventId: 'D-20270201-005', taskId: 'RN101-ART-005', ledger: empty }), 6005);
  assert.equal(decideDuty(ledger, c5, inbox, at('2027-02-01T06:00:00Z'), grant).reason, 'DAILY_CAP');
});

test('art outputs stay text-only: images, SVG and GLB are refused by checkOutputs', () => {
  const ok = checkOutputs([{ path: 'drafts/D-20270101-101/character-spec.md', size: 4000 }], 'D-20270101-101');
  assert.equal(ok.ok, true);
  for (const ext of ['png', 'jpg', 'webp', 'svg', 'glb']) assert.equal(checkOutputs([{ path: `drafts/D-20270101-101/a.${ext}`, size: 10 }], 'D-20270101-101').ok, false, ext);
});

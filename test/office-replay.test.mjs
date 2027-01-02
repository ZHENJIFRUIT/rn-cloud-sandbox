// RN-OFFICE-009: offline replay of the real 2027-01-01 public ledger and the two standing grants.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, grantState, authState, buildTasks, projectOf, assertPublicSafe, SEATS } from '../office/app/lib/core.mjs';
import { parseEvents, SEATS as RS_SEATS } from '../infra/rnstatus.mjs';
import { freshness } from '../office/app/lib/render.mjs';
import { fromSnapshot } from '../office/3d/lib/model.mjs';
import { REPLAY_NOW, REPLAY_ENTRIES, REPLAY_GRANTS } from '../office/fixtures/replay-2027-01-01.mjs';

const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const CANON = 'rn-pilot/intake-001';
const LEDGER = 'rn-pilot/dispatch-001';
const ok = (extra = {}) => ({ ok: true, fetchedAt: REPLAY_NOW, ...extra });
function sources({ canonPaths = ['duty/CLAUDE.json', 'duty/MAYA.json'], ledgerPaths = ['dispatch/ledger.json'], grants = REPLAY_GRANTS } = {}) {
  return {
    repo: REPO, collectedAt: REPLAY_NOW,
    board: ok({ comments: [] }), inboxes: ok({ issues: [] }),
    ledger: ok({ data: { entries: structuredClone(REPLAY_ENTRIES) } }),
    trees: { [CANON]: ok({ paths: canonPaths }), [LEDGER]: ok({ paths: ledgerPaths }) },
    grants: Object.fromEntries(Object.entries(grants).map(([k, v]) => [k, ok({ grant: structuredClone(v) })])),
  };
}
const seatOf = (snap, s) => snap.team.find((m) => m.seat === s);

test('six seats including MUSE are projected; MUSE has no heartbeat and stays unknown', () => {
  const snap = project(sources(), REPLAY_NOW);
  assert.deepEqual(snap.team.map((m) => m.seat), ['NOVA', 'CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE']);
  assert.deepEqual(SEATS, snap.team.map((m) => m.seat));
  assert.ok(RS_SEATS.includes('MUSE'));
  const muse = seatOf(snap, 'MUSE');
  assert.equal(muse.work.state, 'unknown');
  assert.equal(muse.auth.state, 'not_applicable');
  assert.equal(muse.route.mode, 'none');
  assert.equal(fromSnapshot(snap, REPLAY_NOW).seats.find((s) => s.seat === 'MUSE').anim, 'unknown');
});

test('RN101-ART-008 parses from ledger, board receipts and project ids', () => {
  const snap = project(sources(), REPLAY_NOW);
  const t = snap.tasks.find((x) => x.taskId === 'RN101-ART-008');
  assert.ok(t, 'RN101-ART-008 is in the snapshot');
  assert.equal(t.seat, 'MAYA');
  assert.equal(t.project, 'RN101-ART-008');
  assert.equal(projectOf('RN-OFFICE-007'), 'RN-OFFICE-007');
  const ev = parseEvents([{ id: 1, user: { login: 'ZHENJIFRUIT' }, created_at: REPLAY_NOW, body: 'RN101-ART-008 | MAYA | DONE | x', html_url: 'u' }]);
  assert.equal(ev.receipts[0].task, 'RN101-ART-008');
});

test('RN-OFFICE-007 and RN-OFFICE-008 are projected from the real ledger for CLAUDE', () => {
  const snap = project(sources(), REPLAY_NOW);
  for (const id of ['RN-OFFICE-007', 'RN-OFFICE-008']) {
    const t = snap.tasks.find((x) => x.taskId === id);
    assert.ok(t, id);
    assert.equal(t.seat, 'CLAUDE');
    assert.equal(t.source, 'ledger');
  }
  assert.equal(buildTasks(sources(), REPLAY_NOW).flags.filter((f) => f.kind === 'LEDGER_ENTRIES_IGNORED').length, 0, 'no real ledger entry is dropped');
});

test('current standing grants (CLAUDE 20/day, MAYA 8/day, expires null) are authorized, not BAD_GRANT', () => {
  const snap = project(sources(), REPLAY_NOW);
  for (const s of ['CLAUDE', 'MAYA']) {
    const a = seatOf(snap, s).auth;
    assert.equal(a.state, 'authorized', s);
    assert.equal(a.reason, 'OPEN');
    assert.equal(a.grantMode, 'standing');
    assert.equal(a.grant.expires, null);
  }
  assert.equal(REPLAY_GRANTS.CLAUDE.dailyTasks, 20);
  assert.equal(REPLAY_GRANTS.MAYA.dailyTasks, 8);
  assert.equal(snap.owner.next.some((n) => /到期/.test(n.text)), false, 'no expiry warning for a grant that has none');
});

test('display never widens the guard: wrong approval, extra kind, cap, expiry, missing generation → BAD_GRANT', () => {
  const g = () => structuredClone(REPLAY_GRANTS.CLAUDE);
  const reason = (mut, seat = 'CLAUDE') => { const x = g(); mut(x); return grantState(x, seat, REPLAY_NOW).reason; };
  assert.equal(reason(() => {}), 'OPEN');
  assert.equal(reason((x) => { x.approval = '8277137437'; }), 'BAD_GRANT');
  assert.equal(reason((x) => { x.kinds.push('storefront-compliance'); }), 'BAD_GRANT');
  assert.equal(reason((x) => { x.kinds = ['svg-artwork']; }), 'BAD_GRANT');
  assert.equal(reason((x) => { x.dailyTasks = 21; }), 'BAD_GRANT');
  assert.equal(reason((x) => { x.expires = '2027-02-01T00:00:00Z'; }), 'BAD_GRANT');
  assert.equal(reason((x) => { x.generation = 'ABC'; }), 'BAD_GRANT');
  assert.equal(reason((x) => { delete x.generation; }), 'BAD_GRANT');
  assert.equal(reason((x) => { x.extra = 1; }), 'BAD_GRANT');
  assert.equal(reason(() => {}, 'MAYA'), 'BAD_GRANT', 'a CLAUDE grant is not a MAYA grant');
  assert.equal(reason((x) => { x.mode = 'window'; }), 'BAD_GRANT');
  assert.equal(grantState(g(), 'NOVA', REPLAY_NOW).reason, 'BAD_GRANT');
  assert.equal(grantState(g(), 'CLAUDE', '2027-01-01T00:00:00Z').reason, 'NOT_YET_ACTIVE');
});

test('STOP, revoke and unknown: STOP wins, revoked/missing never authorise, unreadable is unknown', () => {
  const stopped = project(sources({ ledgerPaths: ['dispatch/ledger.json', 'dispatch/STOP'] }), REPLAY_NOW);
  assert.equal(seatOf(stopped, 'CLAUDE').stop.state, 'stopped_global');
  assert.equal(stopped.owner.globalStop.files.length > 0, true);
  const seatStop = project(sources({ canonPaths: ['duty/CLAUDE.json', 'duty/MAYA.json', 'intake/STOP-CLAUDE'] }), REPLAY_NOW);
  assert.equal(seatOf(seatStop, 'CLAUDE').stop.state, 'stopped_seat');
  assert.equal(seatOf(seatStop, 'MAYA').stop.state, 'clear');
  const revokedGrants = structuredClone(REPLAY_GRANTS); revokedGrants.CLAUDE.revoked = true;
  assert.equal(seatOf(project(sources({ grants: revokedGrants }), REPLAY_NOW), 'CLAUDE').auth.reason, 'REVOKED');
  assert.equal(seatOf(project(sources({ canonPaths: ['duty/MAYA.json'] }), REPLAY_NOW), 'CLAUDE').auth.reason, 'NO_GRANT');
  const unreadable = sources(); unreadable.grants.CLAUDE = { ok: false, error: 'HTTP_500' };
  assert.equal(authState(unreadable, 'CLAUDE', REPLAY_NOW).state, 'unknown');
  const noTree = sources(); noTree.trees[CANON] = { ok: false, error: 'HTTP_403' };
  const s = project(noTree, REPLAY_NOW);
  assert.equal(seatOf(s, 'CLAUDE').auth.state, 'unknown');
  assert.equal(seatOf(s, 'CLAUDE').stop.state, 'unknown');
  assert.equal(s.complete, false);
});

test('source read failure: ledger down → no task is claimed from memory, everything unknown, snapshot incomplete', () => {
  const src = sources(); src.ledger = { ok: false, error: 'HTTP_403' };
  const snap = project(src, REPLAY_NOW);
  assert.equal(snap.tasks.length, 0);
  assert.equal(snap.complete, false);
  for (const m of snap.team) assert.equal(m.work.state, 'unknown', m.seat);
  assert.ok(snap.owner.next.some((n) => /無法讀取/.test(n.text)));
});

test('stale cache is labelled stale and never treated as working now', () => {
  const snap = project(sources(), REPLAY_NOW);
  const later = '2027-01-02T09:00:00Z';
  assert.equal(freshness(snap, { now: later }).level, 'stale');
  assert.equal(freshness(snap, { now: later, offline: true }).level, 'stale');
  assert.equal(fromSnapshot(snap, later).stale, true);
  // Re-projecting at a later clock: a claim older than the task budget is unknown, not "working".
  const src = sources(); src.ledger.data.entries = [{ at: '2027-01-01T20:00:00.000Z', result: 'claimed', seat: 'CLAUDE', eventId: 'D-20270101-099', taskId: 'RN-OFFICE-007', kind: 'dev-task' }];
  const t = project(src, REPLAY_NOW).tasks[0];
  assert.equal(t.state, 'unknown');
  assert.equal(seatOf(project(src, REPLAY_NOW), 'CLAUDE').open, 0);
});

test('failed and DONE tasks are history: DONE is not review-passed, and a failure is not hidden', () => {
  const snap = project(sources(), REPLAY_NOW);
  assert.ok(snap.tasks.some((t) => t.state === 'completed'));
  for (const t of snap.tasks) assert.equal(t.review, 'not_verified', t.eventId);
  const src = sources(); src.ledger.data.entries.push({ at: '2027-01-02T03:00:00.000Z', result: 'failed', seat: 'CLAUDE', eventId: 'D-20270102-090', taskId: 'RN-OFFICE-009', kind: 'dev-task' });
  const f = project(src, REPLAY_NOW).tasks.find((t) => t.eventId === 'D-20270102-090');
  assert.equal(f.state, 'failed');
  assert.equal(seatOf(project(src, REPLAY_NOW), 'CLAUDE').open, 0);
  assert.equal(/approved|reviewed|passed/i.test(JSON.stringify([snap.tasks, snap.team])), false);
});

test('the replay snapshot is public-safe and carries no session or grant fingerprint', () => {
  const snap = project(sources(), REPLAY_NOW);
  assert.equal(assertPublicSafe(snap, REPO), true);
  const txt = JSON.stringify(snap);
  assert.equal(/session|fingerprint|cse_/.test(txt), false);
});

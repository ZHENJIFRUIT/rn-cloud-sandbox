// RN-OFFICE-010: real task timeline, DOT/MUSE relay history, "current vs history" display. Offline; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, parseRelay, hasAllSeats, assertPublicSafe, SEATS } from '../office/app/lib/core.mjs';
import { renderView } from '../office/app/lib/render.mjs';
import { fromSnapshot, timelineRows, relayView } from '../office/3d/lib/model.mjs';
import { REPLAY2_NOW, REPLAY2_ENTRIES } from '../office/fixtures/replay-2027-01-02.mjs';

const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const CANON = 'rn-pilot/intake-001';
const LEDGER = 'rn-pilot/dispatch-001';
const NOW = REPLAY2_NOW;
const ok = (extra = {}) => ({ ok: true, fetchedAt: NOW, ...extra });
let n = 8000000000;
const cm = (at, body, login = 'ZHENJIFRUIT') => { const id = ++n; return { id, user: { login }, created_at: at, updated_at: at, body, html_url: `https://github.com/${REPO}/issues/2#issuecomment-${id}` }; };
const rpt = (task, seat, at) => `RN-REPORT | ${task} | ${seat} | SOURCE_READ | ${at} | page`;
const nova = (lines) => `【NOVA｜RN101 DOT／MUSE 回報中繼 V1｜啟動】\n${lines}`;
function sources({ comments = [], entries = REPLAY2_ENTRIES, inboxes = ok({ issues: [] }), ledger } = {}) {
  return {
    repo: REPO, collectedAt: NOW,
    board: ok({ comments }), inboxes,
    ledger: ledger ?? ok({ data: { entries: structuredClone(entries) } }),
    trees: { [CANON]: ok({ paths: [] }), [LEDGER]: ok({ paths: ['dispatch/ledger.json'] }) },
    grants: {},
  };
}
const seatOf = (snap, s) => snap.team.find((m) => m.seat === s);
const taskOf = (snap, ev) => snap.tasks.find((t) => t.eventId === ev);

// ---- timeline from the real ledger ----
test('RN101-ART-009: first attempt FAILED (real ledger), redispatch D-20270102-003 claimed then done; neither is "working"', () => {
  const snap = project(sources(), NOW);
  const a = taskOf(snap, 'D-20270102-002'), b = taskOf(snap, 'D-20270102-003');
  assert.equal(a.state, 'failed');
  assert.equal(a.timeline.claimed.at, '2027-01-02T05:07:11.317Z');
  assert.equal(a.timeline.terminal.state, 'failed');
  assert.equal(a.timeline.terminal.at, '2027-01-02T05:07:23.410Z');
  assert.equal(a.timeline.working, false);
  assert.equal(b.timeline.claimed.at, '2027-01-02T05:27:16.333Z');
  assert.equal(b.timeline.terminal.state, 'completed');
  assert.equal(b.timeline.phase, 'completed');
  assert.equal(b.timeline.working, false);
  assert.equal(b.attempts, 2);
  // every known step carries its own time and a public source link
  for (const t of [a, b]) for (const k of ['claimed', 'terminal']) assert.match(t.timeline[k].url, /^https:\/\/github\.com\/ZHENJIFRUIT\/rn-cloud-sandbox\//);
  assertPublicSafe(snap, REPO);
});

test('a historical terminal record never makes a seat look like it is working; terminal is not review or deployment', () => {
  const snap = project(sources(), NOW);
  const maya = seatOf(snap, 'MAYA');
  assert.equal(maya.work.state, 'completed');
  assert.equal(maya.work.timeline.working, false);
  assert.equal(fromSnapshot(snap, NOW).seats.find((s) => s.seat === 'MAYA').anim, 'idle');
  assert.ok(snap.tasks.every((t) => t.review === 'not_verified'));
  const rows = timelineRows(maya.work.timeline);
  assert.match(rows.find((r) => r.label === '終態').text, /非審查、非部署/);
});

test('a live ledger claim is the only "working"; it times out to unknown after 60 minutes', () => {
  const open = REPLAY2_ENTRIES.filter((e) => e.eventId === 'D-20270102-003' && e.result === 'claimed');
  const snap = project(sources({ entries: open }), NOW);
  const t = taskOf(snap, 'D-20270102-003');
  assert.equal(t.state, 'claimed');
  assert.equal(t.timeline.working, true);
  assert.equal(t.timeline.terminal.status, 'absent');
  assert.equal(fromSnapshot(snap, NOW).seats.find((s) => s.seat === 'MAYA').anim, 'working');
  const late = project(sources({ entries: open }), '2027-01-02T07:00:00Z');
  assert.equal(taskOf(late, 'D-20270102-003').state, 'unknown');
  assert.equal(taskOf(late, 'D-20270102-003').timeline.working, false);
});

test('waiting → claimed → done come from the dispatch comment and the ledger, each with its own time; missing data stays unknown', () => {
  const dispatch = cm('2027-01-02T05:00:00Z', '【NOVA｜DISPATCH｜TEST】\nRN-DISPATCH | D-20270102-010 | CLAUDE | dev-task | RN-OFFICE-010');
  const inboxes = ok({ issues: [{ number: 10, title: '[RN-INBOX] CLAUDE', comments: [dispatch] }] });
  const waiting = project(sources({ entries: [], inboxes }), '2027-01-02T05:10:00Z');
  const w = taskOf(waiting, 'D-20270102-010');
  assert.equal(w.state, 'pending');
  assert.equal(w.timeline.dispatch.at, '2027-01-02T05:00:00Z');
  assert.equal(w.timeline.dispatch.url, dispatch.html_url);
  assert.equal(w.timeline.claimed.status, 'absent');
  // ledger unreadable: no claim can be confirmed → unknown, never "waiting" or "working"
  const blind = project(sources({ entries: [], inboxes, ledger: { ok: false, error: 'HTTP_500' } }), '2027-01-02T05:10:00Z');
  const u = taskOf(blind, 'D-20270102-010');
  assert.equal(u.state, 'unknown');
  assert.equal(u.timeline.claimed.status, 'unknown');
  assert.equal(u.timeline.terminal.status, 'unknown');
  assert.match(timelineRows(u.timeline)[1].text, /未知/);
  // dispatch source unreadable but ledger has the event: dispatch step is unknown, not invented
  const noInbox = project(sources({ inboxes: { ok: false, error: 'HTTP_500' } }), NOW);
  assert.equal(taskOf(noInbox, 'D-20270102-003').timeline.dispatch.status, 'unknown');
});

// ---- relay ----
const DOT_OLD = rpt('RN101-RES-001', 'DOT', '2027-01-01T07:09:50Z');
test('DOT old report is shown as history with its id, source time and board link; it is never activity or working', () => {
  const c = cm('2027-01-02T05:28:13Z', nova(DOT_OLD));
  const snap = project(sources({ comments: [c] }), NOW);
  const dot = seatOf(snap, 'DOT');
  assert.deepEqual({ s: dot.relay.status, id: dot.relay.taskId, src: dot.relay.sourceAt, url: dot.relay.url }, { s: 'read', id: 'RN101-RES-001', src: '2027-01-01T07:09:50Z', url: c.html_url });
  assert.equal(dot.lastActivity, null);
  assert.equal(dot.work.state, 'unknown');
  assert.equal(dot.open, 0);
  const seat = fromSnapshot(snap, NOW).seats.find((s) => s.seat === 'DOT');
  assert.equal(seat.anim, 'unknown');
  assert.match(seat.relay.text, /RN101-RES-001/);
  assert.match(seat.relay.text, /非執行證明/);
  assert.equal(seat.relay.url, c.html_url);
  assert.ok(!snap.flags.some((f) => /^RELAY_/.test(f.kind)));
  assert.ok(!JSON.stringify(snap).includes('chatgpt.com'), 'no page url');
});

test('MUSE with no report is 未接入／未知 in both 2D and 3D; a failed board read is 未知, never "none read"', () => {
  const snap = project(sources(), NOW);
  assert.equal(seatOf(snap, 'MUSE').relay.status, 'none');
  assert.match(relayView('MUSE', seatOf(snap, 'MUSE').relay).text, /未接入／未知/);
  assert.match(renderView('team', { snapshot: snap, now: NOW }), /未接入／未知：尚無 NOVA 已讀的來源報告/);
  const down = project({ ...sources(), board: { ok: false, error: 'HTTP_500' } }, NOW);
  assert.equal(seatOf(down, 'DOT').relay.status, 'unavailable');
  assert.match(relayView('DOT', seatOf(down, 'DOT').relay).text, /看板無法讀取/);
  assert.equal(relayView('CLAUDE', null), null);
});

test('relay parser: duplicates, wrong seat, fake / future / rolled-over / fractional timestamps, strangers, quotes are rejected', () => {
  const at = '2027-01-02T05:28:13Z';
  const { relay, flags } = parseRelay([
    cm(at, nova(DOT_OLD)),
    cm('2027-01-02T05:30:00Z', nova(DOT_OLD)),                                          // duplicate (seat/task/source time)
    cm(at, nova(rpt('RN101-BIZ-002', 'DOT', '2027-01-01T07:00:00Z'))),                  // MUSE task id on the DOT seat
    cm(at, nova(rpt('RN101-RES-002', 'DOT', '2027-01-03T00:00:00Z'))),                  // source time after the comment
    cm(at, nova(rpt('RN101-RES-003', 'DOT', '2027-02-30T00:00:00Z'))),                  // rolled-over date
    cm(at, nova('RN-REPORT | RN101-RES-004 | DOT | SOURCE_READ | 2027-01-01T07:00:00.000Z | page')), // fraction not allowed
    cm(at, nova('RN-REPORT | RN101-RES-005 | DOT | DONE | 2027-01-01T07:00:00Z | page')),            // not SOURCE_READ
    cm(at, nova(rpt('RN101-RES-006', 'DOT', '2027-01-01T07:00:00Z')), 'someone-else'),               // not the owner account
    cm(at, `【DOT】\n${rpt('RN101-RES-007', 'DOT', '2027-01-01T07:00:00Z')}`),                        // not a NOVA heading
    cm(at, nova('```\n' + rpt('RN101-RES-008', 'DOT', '2027-01-01T07:00:00Z') + '\n```\n> ' + rpt('RN101-RES-009', 'DOT', '2027-01-01T07:00:00Z'))),
  ]);
  assert.equal(relay.DOT.taskId, 'RN101-RES-001');
  assert.equal(relay.DOT.reports, 1);
  assert.equal(relay.MUSE.status, 'none');
  const kinds = flags.map((f) => f.kind);
  for (const k of ['RELAY_DUPLICATE', 'RELAY_SEAT_MISMATCH', 'RELAY_FUTURE_TIME', 'RELAY_BAD_TIME', 'RELAY_UNPARSEABLE', 'RELAY_UNTRUSTED_AUTHOR']) assert.ok(kinds.includes(k), k);
  assert.ok(flags.every((f) => Object.keys(f).every((key) => ['kind', 'url', 'at'].includes(key))), 'flags carry no report text');
});

test('an older source report never replaces a newer one, in either comment order; MUSE and DOT are independent', () => {
  const older = cm('2027-01-02T06:00:00Z', nova(rpt('RN101-RES-001', 'DOT', '2027-01-01T07:00:00Z')));
  const newer = cm('2027-01-02T05:00:00Z', nova(rpt('RN101-RES-002', 'DOT', '2027-01-02T04:00:00Z')));
  const muse = cm('2027-01-02T05:10:00Z', nova(rpt('RN101-BIZ-002', 'MUSE', '2027-01-02T05:00:00Z')));
  for (const order of [[older, newer, muse], [newer, older, muse]]) {
    const { relay } = parseRelay(order);
    assert.equal(relay.DOT.taskId, 'RN101-RES-002');
    assert.equal(relay.DOT.reports, 2);
    assert.equal(relay.MUSE.taskId, 'RN101-BIZ-002');
  }
});

test('SOURCE_READ never animates, even when fresh and recent; only the ledger can make a seat work', () => {
  const c = cm('2027-01-02T05:39:00Z', nova(`${rpt('RN101-RES-002', 'DOT', '2027-01-02T05:38:00Z')}\n${rpt('RN101-BIZ-002', 'MUSE', '2027-01-02T05:38:30Z')}`));
  const snap = project(sources({ comments: [c] }), NOW);
  for (const seat of ['DOT', 'MUSE']) {
    assert.equal(seatOf(snap, seat).relay.status, 'read');
    assert.equal(seatOf(snap, seat).lastActivity, null);
    const s = fromSnapshot(snap, NOW).seats.find((x) => x.seat === seat);
    assert.equal(s.anim, 'unknown');
    assert.equal(s.tone, 'unknown');
  }
  assert.equal(snap.tasks.length, taskCount(), 'relay adds no task / ACK / claim');
  function taskCount() { return project(sources(), NOW).tasks.length; }
});

// ---- current vs history ----
test('stale snapshot: STOP / authorisation / work say 目前未知 in 3D and 2D; the old values survive only as labelled history', () => {
  const snap = project(sources(), NOW);
  const later = '2027-01-02T06:30:00Z'; // 50 minutes after generation
  const m = fromSnapshot(snap, later);
  assert.equal(m.stale, true);
  for (const s of m.seats) {
    assert.equal(s.anim, 'unknown');
    assert.equal(s.work, '目前未知');
    assert.equal(s.stop, '目前未知');
    assert.equal(s.auth, '目前未知');
    assert.equal(s.stopped, false);
    assert.match(s.history.label, /^歷史資料（讀取 /);
  }
  assert.equal(m.seats.find((s) => s.seat === 'MAYA').history.work, '已完成');
  const html = renderView('team', { snapshot: snap, now: later });
  assert.match(html, /目前未知/);
  assert.match(html, /歷史資料（讀取/);
  assert.ok(!/無 STOP/.test(html.replace(/<details[\s\S]*?<\/details>/g, '')), 'no "無 STOP" outside the history block');
  const home = renderView('home', { snapshot: snap, now: later });
  assert.ok(!home.includes('全域 STOP：未啟用'));
  assert.match(home, /全域 STOP：目前未知/);
  // offline / load error behave the same even when the snapshot itself is young
  assert.match(renderView('team', { snapshot: snap, now: NOW, offline: true }), /目前未知/);
  assert.match(renderView('team', { snapshot: snap, now: NOW, loadError: 'HTTP_500' }), /目前未知/);
  // and a fresh one shows real states
  assert.ok(!/目前未知/.test(renderView('team', { snapshot: snap, now: NOW })));
});

test('an old five-seat cache is not treated as the current six-seat team', () => {
  const snap = project(sources(), NOW);
  assert.equal(hasAllSeats(snap), true);
  assert.equal(SEATS.length, 6);
  const old = structuredClone(snap);
  old.team = old.team.filter((m) => m.seat !== 'MUSE');
  assert.equal(hasAllSeats(old), false);
  const m = fromSnapshot(old, NOW);
  assert.equal(m.mode, 'none');
  assert.equal(m.seats.length, 6);
  assert.ok(m.seats.every((s) => s.anim === 'unknown' && s.work === '未知'));
  assert.match(m.banner, /席位不完整/);
  assert.match(renderView('team', { snapshot: old, now: NOW }), /尚無資料/);
  // a reordered or duplicated team is not accepted either
  const dup = structuredClone(snap); dup.team[5] = dup.team[4];
  assert.equal(hasAllSeats(dup), false);
});

test('the projection stays public-safe with relay and timeline fields', () => {
  const c = cm('2027-01-02T05:28:13Z', nova(DOT_OLD));
  const snap = project(sources({ comments: [c] }), NOW);
  assert.equal(assertPublicSafe(snap, REPO), true);
  assert.deepEqual(Object.keys(snap.relay), ['DOT', 'MUSE']);
  assert.ok(!Object.keys(snap.relay.DOT).some((k) => /page|body|text/i.test(k)));
});

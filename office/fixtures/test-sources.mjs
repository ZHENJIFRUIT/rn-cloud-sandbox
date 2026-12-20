// TEST FIXTURE — synthetic data only. Every id, time and line below is invented for tests and the offline preview.
// It contains no real task, business content, link, account, metric or person. Comment ids 9xxxxxxxxx do not exist.
export const TEST_NOW = '2026-12-20T08:00:00Z';
const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
let n = 9000000000;
const url = (issue, id) => `https://github.com/${REPO}/issues/${issue}#issuecomment-${id}`;
export const cm = (issue, at, body, login = 'ZHENJIFRUIT', edited = null) => { const id = ++n; return { id, user: { login }, created_at: at, updated_at: edited ?? at, body, html_url: url(issue, id) }; };
const dispatch = (issue, at, ev, seat, kind, task) => cm(issue, at, `【NOVA｜DISPATCH｜TEST】\nRN-DISPATCH | ${ev} | ${seat} | ${kind} | ${task}`);

export function testSources() {
  n = 9000000000;
  return {
    repo: REPO,
    collectedAt: TEST_NOW,
    board: {
      ok: true,
      fetchedAt: TEST_NOW,
      comments: [
        cm(2, '2026-12-20T01:00:00Z', '【NOVA｜RN-TEST-001｜TEST 任務】TEST only'),
        cm(2, '2026-12-20T01:01:00Z', '【CLAUDE】\nRN-TEST-001 | CLAUDE | ACK | TEST'),
        cm(2, '2026-12-20T01:30:00Z', '【CLAUDE】\nRN-TEST-001 | CLAUDE | DONE | TEST'),
        cm(2, '2026-12-20T02:00:30Z', '【MAYA 雲端】\nRN-TS-0001-MKT-001 | MAYA | ACK | 2026-12-20T02:00:30Z | event D-20261220-901 comment 1 | duty | claim TEST'),
        cm(2, '2026-12-20T02:05:00Z', '【MAYA 雲端】\nRN-TS-0001-MKT-001 | MAYA | DONE | 2026-12-20T02:05:00Z | event D-20261220-901 | TEST'),
        cm(2, '2026-12-20T03:00:20Z', '【MAYA 雲端】\nD-20261220-902 | MAYA | NACK | KIND_NOT_ALLOWED_FOR_SEAT'),
        cm(2, '2026-12-20T04:00:00Z', '【NOVA｜TEST】example only:\n```\nRN-TEST-009 | DOT | DONE | fenced, must be ignored\n```\n> RN-TEST-009 | DOT | ACK | quoted, must be ignored'),
        cm(2, '2026-12-20T05:00:00Z', '【NOVA｜TEST】\nRN-APPROVAL | A-TEST-001 | REQUESTED | NOVA'),
        cm(2, '2026-12-20T05:10:00Z', '【NOVA｜TEST】\nRN-APPROVAL | A-TEST-002 | REQUESTED | CLAUDE'),
        cm(2, '2026-12-20T05:20:00Z', '【NOVA｜TEST】\nRN-APPROVAL | A-TEST-002 | APPROVED | OWNER'),
        cm(2, '2026-12-20T06:00:00Z', 'RN-TEST-001 | CLAUDE | DONE | from a stranger, ignored', 'someone-else'),
      ],
    },
    inboxes: {
      ok: true,
      fetchedAt: TEST_NOW,
      issues: [
        { number: 11, title: '[RN-INBOX] MAYA', comments: [
          dispatch(11, '2026-12-20T02:00:00Z', 'D-20261220-901', 'MAYA', 'marketing-plan', 'RN-TS-0001-MKT-001'),
          dispatch(11, '2026-12-20T03:00:00Z', 'D-20261220-902', 'MAYA', 'copy-draft', 'RN-TEST-002'),
          dispatch(11, '2026-12-20T07:50:00Z', 'D-20261220-903', 'MAYA', 'marketing-plan', 'RN-TS-0001-MKT-001'),
        ] },
        { number: 10, title: '[RN-INBOX] CLAUDE', comments: [
          dispatch(10, '2026-12-20T06:00:00Z', 'D-20261220-904', 'CLAUDE', 'ack-smoke', 'RN-TEST-003'),
        ] },
      ],
    },
    ledger: {
      ok: true,
      fetchedAt: TEST_NOW,
      commit: 'a'.repeat(40),
      data: { entries: [
        { at: '2026-12-20T02:00:25.000Z', result: 'claimed', seat: 'MAYA', commentId: 1, eventId: 'D-20261220-901', taskId: 'RN-TS-0001-MKT-001', kind: 'marketing-plan', note: 'TEST' },
        { at: '2026-12-20T02:04:59.000Z', result: 'done', seat: 'MAYA', commentId: 1, eventId: 'D-20261220-901', taskId: 'RN-TS-0001-MKT-001', kind: 'marketing-plan', note: 'TEST' },
        { at: '2026-12-20T02:04:59.000Z', result: 'done', seat: 'MAYA', commentId: 1, eventId: 'D-20261220-901', taskId: 'RN-TS-0001-MKT-001', kind: 'marketing-plan', note: 'TEST duplicate' },
        { at: '2026-12-20T03:00:10.000Z', result: 'rejected', seat: 'MAYA', commentId: 2, eventId: 'D-20261220-902', taskId: null, note: 'KIND_NOT_ALLOWED_FOR_SEAT' },
      ] },
    },
    trees: {
      'rn-pilot/intake-001': { ok: true, fetchedAt: TEST_NOW, commit: 'b'.repeat(40), paths: ['intake/STOP-CLAUDE', 'duty/MAYA.json', 'intake/intake.mjs'] },
      'rn-pilot/dispatch-001': { ok: true, fetchedAt: TEST_NOW, commit: 'c'.repeat(40), paths: ['dispatch/STOP-CLAUDE', 'dispatch/ledger.json', 'dispatch/dispatch.mjs'] },
    },
    grants: {
      MAYA: { ok: true, grant: { seat: 'MAYA', approvedBy: 'NOVA', approval: '9000000001', activates: '2026-12-20T00:00:00Z', expires: '2026-12-27T00:00:00Z', kinds: ['marketing-plan'], dailyTasks: 4, revoked: false } },
    },
    rate: { calls: 0 },
  };
}
export default testSources;

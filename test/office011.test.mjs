// RN-OFFICE-011: task card, MANAGER naming, reception, visitor, contact slot, NOVA public-data query. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, assertPublicSafe, parseResult } from '../office/app/lib/core.mjs';
import { renderView } from '../office/app/lib/render.mjs';
import { taskCard, allCards, taskName, durationMin, completedOf, recordsOf, resultText, TASK_NAMES } from '../office/app/lib/taskcard.mjs';
import { cardHtml } from '../office/app/lib/cardhtml.mjs';
import { sanitizeNick, createVisitor, enter, restore, leave, contactSlots, CONTACT_CONFIG, MANAGER, RECEPTION } from '../office/3d/lib/visitor.mjs';
import { ask, draftState } from '../office/3d/lib/novaboard.mjs';
import { floorTitle } from '../office/3d/lib/labels.mjs';
import { REPLAY2_NOW, REPLAY2_ENTRIES } from '../office/fixtures/replay-2027-01-02.mjs';

const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox', CANON = 'rn-pilot/intake-001', LEDGER = 'rn-pilot/dispatch-001';
const NOW = REPLAY2_NOW;
const ok = (x = {}) => ({ ok: true, fetchedAt: NOW, ...x });
const src = (entries = REPLAY2_ENTRIES, extra = {}) => ({ repo: REPO, collectedAt: NOW, board: ok({ comments: [] }), inboxes: ok({ issues: [] }), ledger: ok({ data: { entries: structuredClone(entries) } }),
  trees: { [CANON]: ok({ paths: [] }), [LEDGER]: ok({ paths: ['dispatch/ledger.json'] }) }, grants: {}, ...extra });
const snap = () => project(src(), NOW);

test('task card: real 009 event replay has name, three times, duration, ledger-only completion', () => {
  const c = taskCard(snap(), 'CLAUDE', NOW);
  assert.equal(c.taskId, 'RN-OFFICE-009');
  assert.equal(c.name, TASK_NAMES['RN-OFFICE-009'].name);
  assert.notEqual(c.name, c.taskId);
  assert.equal(c.claimedAt, '2027-01-02T05:07:05.299Z');
  assert.equal(c.terminalAt, '2027-01-02T05:11:53.142Z');
  assert.equal(c.durationMin, 4.8);
  assert.match(c.state, /非審查、非部署/);
  assert.equal(c.next.status, 'none'); // sources complete, nothing pending
  assert.match(c.outcome, /不推算/); // this replay has no board receipt
  assert.match(c.progress, /^第 3／3 步/);
});
test('task card: an unregistered id shows 名稱未確認, never the id; ART-009 keeps its latest attempt', () => {
  const s = snap(), m = s.team.find((x) => x.seat === 'MAYA'), t = s.tasks.find((x) => x.eventId === m.work.eventId);
  assert.equal(taskCard(s, 'MAYA', NOW).name, '真實工作狀態圖例');
  m.work.taskId = t.taskId = 'RN101-ART-999';
  const c = taskCard(s, 'MAYA', NOW);
  assert.equal(c.name, '名稱未確認'); assert.equal(c.registered, false);
  assert.equal(c.durationMin, 1.0);
  assert.match(c.summary, /SVG 美術作品/);
});
test('task card: one real time only → duration 未知; missing/forged ids and kinds never become names', () => {
  assert.equal(durationMin('2027-01-02T05:00:00Z', null), null);
  assert.equal(durationMin('2027-01-02T05:10:00Z', '2027-01-02T05:00:00Z'), null);
  const open = REPLAY2_ENTRIES.filter((e) => e.eventId === 'D-20270102-001' && e.result === 'claimed');
  const c = taskCard(project(src(open), '2027-01-02T05:10:00Z'), 'CLAUDE', '2027-01-02T05:10:00Z');
  assert.match(c.durationText, /^未知/); assert.equal(c.state, '執行中');
  assert.equal(taskName('__proto__', 'constructor').name, '名稱未確認');
  assert.equal(taskName('RN-FAKE-999', '<script>').name, '名稱未確認');
  assert.equal(taskName('toString').registered, false);
});
test('task card: no data / stale snapshot is unknown or history, never current', () => {
  assert.equal(taskCard(null, 'CLAUDE', NOW), null);
  assert.deepEqual(allCards(null, NOW), []);
  const c = taskCard(snap(), 'CLAUDE', '2027-01-02T09:00:00Z');
  assert.equal(c.stale, true); assert.equal(c.state, '目前未知'); assert.match(c.note, /歷史/); assert.equal(c.next.status, 'unknown');
});
test('task card: next task only from a real pending dispatch; incomplete sources → unknown', () => {
  const s = snap();
  const t = s.tasks.find((x) => x.seat === 'CLAUDE');
  s.tasks.push({ ...t, eventId: 'D-20270102-009', taskId: 'RN-OFFICE-010', state: 'pending', dispatchUrl: `https://github.com/${REPO}/issues/10#issuecomment-1`, kind: 'dev-task' });
  const c = taskCard(s, 'CLAUDE', NOW);
  assert.equal(c.next.status, 'pending'); assert.match(c.next.text, /待接單/);
  const bad = project(src(REPLAY2_ENTRIES, { inboxes: { ok: false, error: 'HTTP_500' } }), NOW);
  assert.equal(taskCard(bad, 'CLAUDE', NOW).next.status, 'unknown');
});
test('task card html: escaped, no leak, no raw html, registry strings are public-safe', () => {
  const c = taskCard(snap(), 'CLAUDE', NOW);
  c.name = '<img src=x onerror=alert(1)>';
  const h = cardHtml(c);
  assert.ok(!h.includes('<img')); assert.match(h, /&lt;img/);
  assert.doesNotThrow(() => assertPublicSafe({ TASK_NAMES }, REPO));
  assert.doesNotThrow(() => assertPublicSafe(allCards(snap(), NOW), REPO));
  for (const v of Object.values(TASK_NAMES)) assert.ok(!/收益|commission|shopee|蝦皮|@/i.test(v.name + v.summary));
});
test('2D team view shows the task card', () => {
  const html = renderView('team', { snapshot: snap(), now: NOW });
  assert.match(html, /任務卡/); assert.match(html, /耗時/);
});

test('MANAGER: public floor title and 3F label say MANAGER, no 董事長 left in the public UI', () => {
  assert.equal(floorTitle('3F'), 'RN 101｜3F MANAGER ROOM');
  for (const f of ['office/3d/lib/labels.mjs', 'office/3d/lib/build.mjs', 'office/3d/app.mjs', 'office/3d/index.html']) assert.ok(!/董事長|Chairman|Director/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/chairman's desk.*|'chairman'/g, '')), f);
});
test('reception is a fixed NPC, not a working employee, with no heartbeat', () => {
  assert.equal(RECEPTION.isAiSeat, false); assert.equal(RECEPTION.heartbeat, false); assert.equal(RECEPTION.fixed, true);
  assert.deepEqual(RECEPTION.links.map((l) => l.floor), ['2F', '3F']);
  const seats = project(src(), NOW).team.map((m) => m.seat);
  assert.ok(!seats.includes(RECEPTION.id));
});
test('visitor: safe nickname, tag says 訪客, cannot impersonate seats/MANAGER, cleared on leave', () => {
  assert.equal(createVisitor('小明').visitor.label, '小明｜訪客');
  assert.equal(createVisitor('').visitor.label, '訪客');
  for (const bad of ['<b>x</b>', 'NOVA', 'n o v a', 'ＭＡＮＡＧＥＲ', 'claude_2', '董事長', '接待員', 'RN 101', 'a@b.co', '0912345678', 'https x', '一二三四五六七八九十一二三']) assert.equal(sanitizeNick(bad).ok, false, bad);
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  assert.equal(enter(st, 'Amy').ok, true); assert.equal(restore(st).visitor.nick, 'Amy');
  leave(st); assert.equal(restore(st).ok, false); assert.equal(mem.size, 0);
  const v = createVisitor('Amy').visitor;
  assert.equal(v.isAiSeat, false); assert.equal(v.verified, false); assert.equal(v.counts, false);
  assert.equal(enter(st, 'Amy', 'mint').visitor.look, 'mint'); assert.equal(restore(st).visitor.look, 'mint');
  assert.equal(createVisitor('Amy', '<script>').visitor.look, 'sky', 'unknown look falls back');
  mem.set('rn101-visitor', '{"nick":"NOVA"}'); assert.equal(restore(st).ok, false, 'a tampered store cannot impersonate a seat');
  assert.equal(enter({ setItem() { throw new Error('full'); } }, 'Amy').ok, true);
});
test('MANAGER ROOM: RIVER｜MANAGER, the approved support mailbox is a mailto link, other services are reserved without action', () => {
  assert.equal(MANAGER.plate, 'RIVER｜MANAGER');
  const s = contactSlots();
  assert.deepEqual(s.map((x) => x.label), ['公司客服信箱', '專案諮詢', '商業合作', '預約']);
  assert.equal(s[0].status, 'configured');
  assert.ok(s[0].href.startsWith(`mailto:${CONTACT_CONFIG.supportMailbox}?subject=`));
  for (const x of s.slice(1)) { assert.equal(x.status, 'reserved'); assert.equal(x.href, null); assert.match(x.text, /尚未開放/); }
  for (const cfg of [{ supportMailbox: null, approvedBy: 'x' }, { supportMailbox: 'a@b.co', approvedBy: null }, { supportMailbox: 'a@b.co?bcc=z@z.co', approvedBy: 'x' }]) { const u = contactSlots(cfg)[0]; assert.equal(u.status, 'unset'); assert.equal(u.href, null); }
  // The address lives in the contact slot only, never in the task data.
  assert.ok(!JSON.stringify(snap()).includes('@'));
});
test('results: only strict fields of the seat\'s own DONE receipt, only when the ledger closed the event; labelled 自述', () => {
  const sha = 'a'.repeat(40);
  const line = (extra = '') => `RN-OFFICE-009 | CLAUDE | DONE | 2027-01-02T05:11:56Z | event D-20270102-001 | tests 169/169 | branch rn-pilot/claude-D-20270102-001 | PR #42 head ${sha} | CODEX clean fix rounds 0${extra} | draft only, not merged`;
  assert.deepEqual(parseResult(line()), { testsPass: 169, testsTotal: 169, pr: 42, head: sha, codexClean: true, fixRounds: 0 });
  assert.equal(parseResult('RN-OFFICE-009 | CLAUDE | DONE | tests many | PR #x | CODEX clean-ish | <b>files 3</b>'), null);
  const c = (body, login = 'ZHENJIFRUIT') => ({ id: 1, user: { login }, created_at: '2027-01-02T05:11:57Z', updated_at: '2027-01-02T05:11:57Z', html_url: `https://github.com/${REPO}/issues/2#issuecomment-1`, body });
  const withBoard = (comments, entries) => project(src(entries, { board: ok({ comments }) }), NOW);
  const good = withBoard([c(`【CLAUDE 雲端】\n${line()}`)]);
  const card = taskCard(good, 'CLAUDE', NOW);
  assert.match(card.outcome, /測試 169\/169｜PR #42｜CODEX 審查無重大問題（回報自述）/); // the receipt is longer than 200 characters
  assert.equal(card.prUrl, `https://github.com/${REPO}/pull/42`);
  assert.doesNotThrow(() => assertPublicSafe(good, REPO));
  assert.match(cardHtml(card), /查看成果 PR/);
  assert.equal(recordsOf(good, 'CODEX').rows.length, 1);
  // a stranger, another seat's heading, or an event the ledger has not closed → no result
  assert.match(taskCard(withBoard([c(`【CLAUDE 雲端】\n${line()}`, 'someone')]), 'CLAUDE', NOW).outcome, /不推算/);
  assert.match(taskCard(withBoard([c(`【MAYA 雲端】\n${line()}`)]), 'CLAUDE', NOW).outcome, /不推算/);
  const open = withBoard([c(`【CLAUDE 雲端】\n${line()}`)], REPLAY2_ENTRIES.filter((e) => e.eventId === 'D-20270102-001' && e.result === 'claimed'));
  assert.ok(open.tasks.every((t) => t.result === null));
  assert.equal(resultText({ testsPass: '<b>' }), null);
});
test('completed list and records come from the ledger / dispatches; a seat without records gets none', () => {
  const s = snap(), done = completedOf(s, 'MAYA');
  assert.deepEqual(done.map((d) => [d.taskId, d.at, d.durationMin]), [['RN101-ART-009', '2027-01-02T05:28:18.466Z', 1]]);
  assert.equal(recordsOf(s, 'NOVA').rows.length, 0);
  assert.equal(recordsOf(s, 'MUSE'), null);
  assert.ok(!cardHtml(taskCard(s, 'MUSE', NOW)).includes('<h4>'));
});
test('NOVA board: answers only from snapshot with cache time; no data / unknown / unsupported honest; draft never sent', () => {
  const s = snap();
  const a = ask(s, '查 RN-OFFICE-009', NOW);
  assert.equal(a.ai, false); assert.match(a.title, /非即時 AI 對話/); assert.match(a.text, /資料讀取時間 01\/02\s13:40（台北）/); assert.match(a.text, /已完成（帳本終態，非審查、非部署）/);
  assert.equal(ask(s, 'RN-NOPE-123', NOW).kind, 'unknown');
  assert.equal(ask(null, '員工進度', NOW).kind, 'nodata');
  assert.match(ask(s, '員工進度', NOW).text, /CLAUDE/);
  assert.equal(ask(s, '今天天氣如何', NOW).kind, 'unsupported');
  assert.match(ask(s, '員工進度', '2027-01-02T09:00:00Z').text, /已過期/);
  assert.equal(ask(s, '完成成果', NOW).kind, 'results'); assert.equal(ask(s, '工作分配', NOW).kind, 'team'); assert.equal(ask(s, '目前專案進度', NOW).kind, 'progress');
  assert.match(ask(s, 'dot', NOW).text, /工作狀態未知/);
  const rq = ask(s, '我想新增需求', NOW); assert.equal(rq.kind, 'request'); assert.match(rq.text, /不能把需求送給 NOVA/); assert.doesNotMatch(rq.text, /已收到|已派工|已送出/);
  for (const q of ['完成成果', '工作分配', 'RN-OFFICE-009']) for (const x of ask(s, q, NOW).sources) assert.ok(x.url.startsWith(`https://github.com/${REPO}/`));
  const d = draftState('改顏色'); assert.equal(d.sent, false); assert.match(d.notice, /尚未送出/);
  const html = readFileSync(new URL('../office/3d/app.mjs', import.meta.url), 'utf8');
  assert.ok(!/fetch\([^)]*nova|method:\s*'POST'/i.test(html));
});

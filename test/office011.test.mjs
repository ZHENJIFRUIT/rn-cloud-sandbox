// RN-OFFICE-011: task card, MANAGER naming, reception, visitor, contact slot, NOVA public-data query. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, assertPublicSafe } from '../office/app/lib/core.mjs';
import { renderView } from '../office/app/lib/render.mjs';
import { taskCard, allCards, taskName, durationMin, TASK_NAMES } from '../office/app/lib/taskcard.mjs';
import { cardHtml } from '../office/app/lib/cardhtml.mjs';
import { sanitizeNick, createVisitor, enter, restore, leave, moveTo, contactSlots, RECEPTION } from '../office/3d/lib/visitor.mjs';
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
  assert.match(c.outcome, /不推算/);
});
test('task card: ART-009 unregistered → 名稱未確認 with real failed→redispatch history, duration from the latest attempt', () => {
  const c = taskCard(snap(), 'MAYA', NOW);
  assert.equal(c.name, '名稱未確認'); assert.equal(c.registered, false);
  assert.equal(c.taskId, 'RN101-ART-009');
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
  assert.equal(createVisitor('').visitor.label, '訪客｜訪客');
  for (const bad of ['<b>x</b>', 'NOVA', 'n o v a', 'ＭＡＮＡＧＥＲ', 'claude_2', '董事長', 'a@b.co', '0912345678', 'https x', '一二三四五六七八九十一二三']) assert.equal(sanitizeNick(bad).ok, false, bad);
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  assert.equal(enter(st, 'Amy').ok, true); assert.equal(restore(st).visitor.nick, 'Amy');
  leave(st); assert.equal(restore(st).ok, false); assert.equal(mem.size, 0);
  const v = createVisitor('Amy').visitor;
  assert.equal(v.isAiSeat, false); assert.equal(v.verified, false); assert.equal(v.counts, false);
  const m = moveTo(v, '2F', 99, -99); assert.equal(m.floor, '2F'); assert.ok(m.x <= 4 && m.z >= -2);
});
test('MANAGER ROOM contact: unset, no address invented, no href', () => {
  const s = contactSlots();
  assert.deepEqual(s.map((x) => x.label), ['公司客服信箱', '聯絡 MANAGER']);
  for (const x of s) { assert.equal(x.status, 'unset'); assert.equal(x.href, null); assert.ok(!/@|mailto/.test(x.text)); }
});
test('NOVA board: answers only from snapshot with cache time; no data / unknown / unsupported honest; draft never sent', () => {
  const s = snap();
  const a = ask(s, '查 RN-OFFICE-009', NOW);
  assert.equal(a.ai, false); assert.match(a.title, /非即時 AI 對話/); assert.match(a.text, /資料快取時間 2027-01-02T05:40:00Z/); assert.match(a.text, /completed/);
  assert.equal(ask(s, 'RN-NOPE-123', NOW).kind, 'unknown');
  assert.equal(ask(null, '員工進度', NOW).kind, 'nodata');
  assert.match(ask(s, '員工進度', NOW).text, /CLAUDE/);
  assert.equal(ask(s, '今天天氣如何', NOW).kind, 'unsupported');
  assert.match(ask(s, '員工進度', '2027-01-02T09:00:00Z').text, /已過期/);
  const d = draftState('改顏色'); assert.equal(d.sent, false); assert.match(d.notice, /尚未送出/);
  const html = readFileSync(new URL('../office/3d/app.mjs', import.meta.url), 'utf8');
  assert.ok(!/fetch\([^)]*nova|method:\s*'POST'/i.test(html));
});

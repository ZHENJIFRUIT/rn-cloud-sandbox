// RN-OFFICE-011 P0 — real task card (pure; no DOM, no network). Input: a validated snapshot (rn-owner-center/1).
// Every field comes from a structured snapshot field or the controlled public name registry below. Free text from
// comments is never used; a task id never replaces the name; unknown stays 未知. Completed is a ledger result only:
// not reviewed, not deployed. An old snapshot is history, never the present.
import { STALE_MIN } from './core.mjs';

// Controlled public task-name registry: id → { name, summary }. Source: NOVA dispatch board, recorded here by the
// RN-OFFICE-011 task. Only public-safe technical names. An id that is not listed shows 名稱未確認.
export const REGISTRY_SOURCE = '受控公開任務名稱映射（RN-OFFICE-011 登記）';
export const TASK_NAMES = Object.freeze({
  'RN-OFFICE-008': { name: '總部資料快取 15 分鐘重用', summary: '重用最近一次讀取，減少 GitHub 呼叫。' },
  'RN-OFFICE-009': { name: '六席真實任務與常設授權投影', summary: '把派工、帳本與常設授權投影到辦公室畫面。' },
  'RN-OFFICE-010': { name: '真實任務時間軸與歷史／現在顯示', summary: '顯示派工、接單、終態時間，區分現況與歷史。' },
  'RN-OFFICE-011': { name: '任務卡、接待與 NOVA 公開資料查詢', summary: '任務卡、MANAGER 命名、接待人偶、訪客人偶與 NOVA 黑板查詢。' },
});
export const KIND_LABEL = Object.freeze({
  'dev-task': '開發任務', 'ack-smoke': '接單冒煙測試', 'svg-artwork': 'SVG 美術作品', 'character-design': '角色設計',
  'interior-design': '室內設計', 'visual-assets': '視覺素材', '3d-scene': '3D 場景', 'social-draft': '社群草稿', 'merchant-outreach': '商家接洽',
});
const STATE_TEXT = { pending: '待接單', claimed: '執行中', completed: '已完成（帳本終態，非審查、非部署）', blocked: '受阻', rejected: '已拒絕', failed: '失敗', unknown: '未知' };
const TASK_ID = /^RN(?:101)?-[A-Z]+-\d{3,4}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ms = (s) => (typeof s === 'string' && ISO.test(s) ? Date.parse(s) : NaN);
const GH = /^https:\/\/github\.com\/ZHENJIFRUIT\/rn-cloud-sandbox\//;
const safeUrl = (u) => (typeof u === 'string' && GH.test(u) ? u : null);

export function taskName(taskId, kind) {
  const hit = typeof taskId === 'string' && Object.hasOwn(TASK_NAMES, taskId) ? TASK_NAMES[taskId] : null;
  if (hit) return { name: hit.name, summary: hit.summary, registered: true, source: REGISTRY_SOURCE, mappedId: taskId };
  const k = typeof kind === 'string' && Object.hasOwn(KIND_LABEL, kind) ? KIND_LABEL[kind] : null;
  return { name: '名稱未確認', summary: k ? `任務類型：${k}（帳本欄位）` : '沒有已登記的公開簡述', registered: false, source: null, mappedId: null };
}
export const durationMin = (fromIso, toIso) => {
  const a = ms(fromIso), b = ms(toIso);
  return Number.isNaN(a) || Number.isNaN(b) || b < a ? null : Math.round(((b - a) / 60000) * 10) / 10;
};

// card for one seat; returns null for a seat with no snapshot record.
export function taskCard(snap, seat, nowIso) {
  const m = snap?.team?.find?.((x) => x?.seat === seat);
  if (!m) return null;
  const gen = ms(snap.generatedAt), now = ms(nowIso);
  const stale = Number.isNaN(gen) || Number.isNaN(now) || now - gen > STALE_MIN * 60_000;
  const w = m.work ?? {};
  const taskId = typeof w.taskId === 'string' && TASK_ID.test(w.taskId) ? w.taskId : null;
  const t = (snap.tasks ?? []).find((x) => x && x.eventId && x.eventId === w.eventId && x.seat === seat) ?? null;
  const nm = taskName(taskId, t?.kind);
  const tl = w.timeline ?? null;
  const at = (s) => (s?.status === 'known' && !Number.isNaN(ms(s.at)) ? s.at : null);
  const dispatchAt = at(tl?.dispatch), claimedAt = at(tl?.claimed), terminalAt = at(tl?.terminal);
  const dur = durationMin(claimedAt, terminalAt); // needs two real moments
  const state = STATE_TEXT[w.state] ?? '未知';
  // Next task: only a real, not yet executed dispatch of the same seat (pending). Source complete and none → 未派發; else 未知.
  const pending = (snap.tasks ?? []).filter((x) => x && x.seat === seat && x.state === 'pending' && x.eventId !== w.eventId && safeUrl(x.dispatchUrl));
  const srcOk = (id) => snap.sources?.some?.((s) => s.id === id && s.ok === true);
  let next;
  if (stale) next = { status: 'unknown', text: '目前未知（資料已過期）' };
  else if (pending.length) { const p = pending[0]; const n = taskName(p.taskId, p.kind); next = { status: 'pending', text: `${n.name}${p.taskId ? `（${p.taskId}）` : ''}｜待接單`, url: safeUrl(p.dispatchUrl) }; }
  else if (snap.complete !== false && srcOk('inboxes') && srcOk('ledger')) next = { status: 'none', text: '未派發（來源完整，沒有待執行的派工）' };
  else next = { status: 'unknown', text: '未知（來源不完整，無法確認是否有下一筆）' };
  const evidence = safeUrl(w.url) ?? safeUrl(tl?.terminal?.url) ?? safeUrl(tl?.claimed?.url) ?? safeUrl(tl?.dispatch?.url);
  const card = {
    seat, taskId, name: nm.name, summary: nm.summary, registered: nm.registered, nameSource: nm.source,
    kind: typeof t?.kind === 'string' && Object.hasOwn(KIND_LABEL, t.kind) ? KIND_LABEL[t.kind] : null,
    state: stale ? '目前未知' : state, stale,
    dispatchAt, claimedAt, terminalAt, durationMin: dur,
    durationText: dur == null ? '未知（需要接單與終態兩個真實時間）' : `${dur} 分鐘`,
    outcome: w.state === 'completed' && terminalAt ? '帳本終態：完成（成果數量快照未提供，不推算）' : '成果數量：無資料',
    next, evidence,
    note: stale ? `資料已過期，以下為歷史（讀取 ${snap.generatedAt ?? '未知'}），不代表現在` : '',
  };
  if (!taskId) card.name = w.state === 'unknown' || !w.state ? '無任務紀錄' : '名稱未確認';
  return card;
}
export const allCards = (snap, nowIso) => (snap?.team ?? []).map((m) => taskCard(snap, m.seat, nowIso)).filter(Boolean);

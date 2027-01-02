// RN-OFFICE-011 — NOVA 公開資料查詢（非即時 AI 對話）. Pure: answers come only from the snapshot already loaded and carry
// their source and cache time. No model, no network, no posting. The design-change draft is never sent.
import { taskCard, allCards, taskName } from '../../app/lib/taskcard.mjs';
export const TITLE = 'NOVA 公開資料查詢｜非即時 AI 對話';
const TASK_RE = /\bRN(?:101)?-[A-Z]+-\d{3,4}\b/;
const src = (snap) => (snap?.generatedAt ? `資料快取時間 ${snap.generatedAt}` : '無快取時間');
export function ask(snap, question, nowIso) {
  const q = String(question ?? '').slice(0, 200);
  const base = { title: TITLE, ai: false };
  if (!snap || !Array.isArray(snap.team)) return { ...base, kind: 'nodata', text: '無資料：目前沒有可讀取的公開快照，無法回答。', sources: [] };
  const cards = allCards(snap, nowIso);
  const stale = cards.length > 0 && cards[0].stale;
  const tail = `${src(snap)}${stale ? '｜已過期，以下為歷史' : ''}`;
  const id = TASK_RE.exec(q)?.[0];
  if (id) {
    const hit = (snap.tasks ?? []).filter((t) => t.taskId === id);
    if (!hit.length) return { ...base, kind: 'unknown', text: `快照中沒有 ${id} 的紀錄（未知，不代表不存在）。${tail}`, sources: [] };
    const lines = hit.map((t) => { const c = taskCard(snap, t.seat, nowIso); const n = taskName(t.taskId, t.kind); return `${n.name}｜${t.seat}｜帳本／看板狀態：${t.state}｜${t.at ?? '未知'}`; });
    return { ...base, kind: 'task', text: `${lines.join('\n')}\n${tail}`, sources: hit.map((t) => t.url).filter(Boolean) };
  }
  if (/待辦|派工|下一/.test(q)) {
    const p = (snap.tasks ?? []).filter((t) => t.state === 'pending');
    return { ...base, kind: 'pending', text: `${p.length ? p.map((t) => `${t.seat}：${taskName(t.taskId, t.kind).name}（待接單）`).join('\n') : '快照中沒有待接單的派工。'}\n${tail}`, sources: p.map((t) => t.dispatchUrl).filter(Boolean) };
  }
  if (/員工|席|進度|狀態|誰/.test(q)) {
    return { ...base, kind: 'team', text: `${cards.map((c) => `${c.seat}：${c.state}｜${c.name}`).join('\n')}\n${tail}`, sources: cards.map((c) => c.evidence).filter(Boolean) };
  }
  return { ...base, kind: 'unsupported', text: `這裡只能查：任務號（例：RN-OFFICE-010）、待辦、員工進度。不能聊天或回答其他問題。\n${tail}`, sources: [] };
}
export const DRAFT_NOTICE = '設計修改草稿：尚未送出、不會上傳，只可複製。';
export const draftState = (text) => ({ text: String(text ?? '').slice(0, 2000), sent: false, notice: DRAFT_NOTICE });

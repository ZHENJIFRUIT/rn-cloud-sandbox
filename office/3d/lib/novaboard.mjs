// RN-OFFICE-011 — NOVA 黑板：公開資料查詢（非即時 AI 對話）. Pure: every answer is assembled from the snapshot already loaded and
// carries its read time and source links. No model, no network, no posting. A change request is a local draft only.
import { taskCard, allCards, taskName, completedOf } from '../../app/lib/taskcard.mjs';
export const TITLE = 'NOVA 黑板｜公開資料查詢（非即時 AI 對話）';
export const INTRO = '這裡只用已載入的公開任務紀錄回答，不是 AI 生成。可以問：專案進度、工作分配、完成成果、待辦，或輸入任務編號。';
export const QUICK = Object.freeze(['目前專案進度', '工作分配', '完成成果', '待辦派工', 'RN-OFFICE-011', '我要提出修改需求']);
const TASK_RE = /\bRN(?:101)?-[A-Z]+-\d{3,4}\b/;
const SEAT_RE = /\b(NOVA|CLAUDE|CODEX|MAYA|DOT|MUSE)\b/;
const TPE = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const at = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? `${TPE.format(new Date(t))}（台北）` : '時間未知'; };
const STATE = { pending: '待接單', claimed: '執行中', completed: '已完成（帳本終態，非審查、非部署）', blocked: '受阻', rejected: '已拒絕', failed: '失敗' };
const links = (rows) => rows.filter((r) => r.url).slice(0, 6);
const mins = (m) => (m == null ? '耗時未知' : `${m} 分鐘`);

// → { title, ai: false, kind, text, sources: [{ text, url }] }
export function ask(snap, question, nowIso) {
  const q = String(question ?? '').normalize('NFKC').slice(0, 200).toUpperCase();
  const base = { title: TITLE, ai: false };
  if (/修改|新增|需求|設計|建議|想要|希望/.test(q) && !TASK_RE.test(q)) {
    return { ...base, kind: 'request', text: '這個黑板目前不能把需求送給 NOVA。請在下方草稿欄寫好內容，複製後自行寄到公司客服信箱；沒有寄出就沒有人會收到。', sources: [] };
  }
  if (!snap || !Array.isArray(snap.team)) return { ...base, kind: 'nodata', text: '無資料：目前沒有可讀取的公開紀錄，無法回答。', sources: [] };
  const cards = allCards(snap, nowIso);
  const stale = cards.length > 0 && cards[0].stale;
  const tail = `資料讀取時間 ${at(snap.generatedAt)}${stale ? '｜已過期，以上為歷史，不代表現在' : ''}${snap.complete === false ? '｜部分來源讀取失敗' : ''}`;
  const reply = (kind, lines, sources = []) => ({ ...base, kind, text: `${lines.join('\n')}\n${tail}`, sources: links(sources) });
  const tasks = (snap.tasks ?? []).filter(Boolean);

  const id = TASK_RE.exec(q)?.[0];
  if (id) {
    const hit = tasks.filter((t) => t.taskId === id);
    if (!hit.length) return reply('unknown', [`公開紀錄中沒有 ${id}（未知，不代表不存在）。`]);
    const n = taskName(id, hit[0].kind);
    const done = completedOf(snap).filter((c) => c.taskId === id);
    return reply('task', [`${n.name}（${id}）`, n.summary, ...hit.map((t) => {
      const d = done.find((c) => c.at === t.timeline?.terminal?.at && c.seat === t.seat);
      return `${t.seat}：${STATE[t.state] ?? '未知'}｜${at(t.at)}${d ? `｜${mins(d.durationMin)}${d.result ? `｜${d.result}` : ''}` : ''}`;
    })], hit.map((t) => ({ text: `${t.seat} ${STATE[t.state]?.split('（')[0] ?? '未知'}`, url: t.url })));
  }
  const seat = SEAT_RE.exec(q)?.[1];
  if (seat) {
    const c = taskCard(snap, seat, nowIso);
    const body = c.taskId || c.claimedAt ? [`${seat}：${c.name}${c.taskId ? `（${c.taskId}）` : ''}`, `狀態：${c.state}`, `進度：${c.progress}`, `成果：${c.outcome}`, `下一筆：${c.next.text}`] : [`${seat}：沒有帳本任務紀錄，工作狀態未知。`];
    if (c.records) body.push(c.records.heading, ...c.records.rows.slice(0, 3).map((r) => `・${r.text}｜${at(r.at)}`));
    return reply('seat', body, [{ text: `${seat} 證據`, url: c.evidence }, ...(c.records?.rows ?? []).slice(0, 3)]);
  }
  if (/待辦|派工|下一|等待/.test(q)) {
    const p = tasks.filter((t) => t.state === 'pending');
    return reply('pending', p.length ? p.map((t) => `${t.seat}：${taskName(t.taskId, t.kind).name}（待接單）`) : ['公開紀錄中沒有待接單的派工。'], p.map((t) => ({ text: `${t.seat} 派工`, url: t.dispatchUrl })));
  }
  if (/成果|完成|交付|作品/.test(q)) {
    const d = completedOf(snap).slice(0, 6);
    return reply('results', d.length ? ['最近完成（帳本終態，新到舊）：', ...d.map((c) => `・${c.seat}｜${c.name}｜${at(c.at)}｜${mins(c.durationMin)}${c.result ? `｜${c.result}` : ''}`)] : ['公開紀錄中沒有已完成的任務。'], d.map((c) => ({ text: c.taskId ?? c.seat, url: c.prUrl ?? c.url })));
  }
  if (/分配|員工|誰|席|團隊|狀態/.test(q)) return reply('team', cards.map((c) => `${c.seat}：${c.state}｜${c.name}`), cards.map((c) => ({ text: c.seat, url: c.evidence })));
  if (/進度|專案|總部|目前/.test(q)) {
    const open = tasks.filter((t) => t.state === 'claimed' || t.state === 'pending');
    const last = completedOf(snap)[0];
    return reply('progress', [
      open.length ? `進行中或待接單 ${open.length} 筆：` : '目前沒有進行中或待接單的任務。',
      ...open.map((t) => `・${t.seat}｜${taskName(t.taskId, t.kind).name}｜${STATE[t.state]}`),
      last ? `最近完成：${last.seat}｜${last.name}｜${at(last.at)}` : '沒有已完成的紀錄。',
    ], [...open.map((t) => ({ text: t.taskId ?? t.seat, url: t.url })), ...(last ? [{ text: last.taskId ?? last.seat, url: last.prUrl ?? last.url }] : [])]);
  }
  return reply('unsupported', ['這個問題不在公開紀錄的查詢範圍，我不會猜答案。', '可以查：專案進度、工作分配、完成成果、待辦派工、員工名稱或任務編號。']);
}
export const DRAFT_NOTICE = '草稿只在這個畫面，尚未送出。複製後請自行寄到公司客服信箱；日後接通安全通訊後才會直接交給 NOVA。';
export const draftState = (text) => ({ text: String(text ?? '').slice(0, 2000), sent: false, notice: DRAFT_NOTICE });

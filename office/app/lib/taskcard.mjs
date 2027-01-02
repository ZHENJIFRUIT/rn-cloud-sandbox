// RN-OFFICE-011 P0 — real task card (pure; no DOM, no network). Input: a validated snapshot (rn-owner-center/1).
// Every field comes from a structured snapshot field or the controlled public name registry below. Free text from
// comments is never used; a task id never replaces the name; unknown stays 未知. Completed is a ledger result only:
// not reviewed, not deployed. An old snapshot is history, never the present.
import { STALE_MIN } from './core.mjs';

// Controlled public task-name registry: id → { name, summary }. Source: NOVA dispatch board, recorded here by the
// RN-OFFICE-011 task (NOVA dispatch headings on issue #2 and the public art briefs). Only public-safe technical names. An id that is not listed shows 名稱未確認.
export const REGISTRY_SOURCE = '受控公開任務名稱映射（RN-OFFICE-011 登記）';
export const TASK_NAMES = Object.freeze({
  'RN-OFFICE-002': { name: '手機營運儀表板', summary: '唯讀、手機優先的團隊與待辦儀表板。' },
  'RN-OFFICE-003': { name: 'RN 101 大樓 3D 場景', summary: '外觀與三層樓的第一版 3D 場景。' },
  'RN-OFFICE-004': { name: '原創 3D 作品放進總部', summary: '把 MAYA 的原創 3D 作品掛進各樓層。' },
  'RN-OFFICE-005': { name: 'iPhone 直向構圖', summary: '各樓層在直向手機上填滿畫面。' },
  'RN-OFFICE-006': { name: '樓層標題與標籤避讓', summary: '標籤不被牆擋住，也不互相重疊。' },
  'RN-OFFICE-007': { name: '標籤邊界與讀取限流顯示', summary: '標籤邊界情況、載入檢查與 GitHub 限流提示。' },
  'RN-OFFICE-008': { name: '總部資料快取 15 分鐘重用', summary: '重用最近一次讀取，減少 GitHub 呼叫。' },
  'RN-OFFICE-009': { name: '六席真實任務與常設授權投影', summary: '把派工、帳本與常設授權投影到辦公室畫面。' },
  'RN-OFFICE-010': { name: '真實任務時間軸與歷史／現在顯示', summary: '顯示派工、接單、終態時間，區分現況與歷史。' },
  'RN-OFFICE-011': { name: '互動式總部：接待、訪客、任務卡與 NOVA 黑板', summary: 'MANAGER ROOM、接待員、訪客人偶、真實任務卡與 NOVA 公開資料查詢。' },
  'RN-INFRA-013': { name: 'MAYA 美術生產能力升級', summary: '讓 MAYA 交付 SVG 與 3D 作品的受控產線。' },
  'RN-INFRA-015': { name: '3D 作品輸出一致性', summary: '同一份設計在不同環境產生相同檔案。' },
  'RN101-ART-002': { name: 'RN 101 品牌 Logo', summary: '原創 SVG 標誌。' },
  'RN101-ART-003': { name: 'RN 101 外牆立體招牌', summary: '原創 3D 招牌。' },
  'RN101-ART-004': { name: '六位 AI 員工 3D 人物', summary: '六席的原創 3D 造型。' },
  'RN101-ART-005': { name: '1F 接待大廳 3D 設計', summary: '大廳、接待櫃台與等候區。' },
  'RN101-ART-006': { name: '3F MANAGER ROOM 3D 設計', summary: '三樓辦公室的原創 3D 場景。' },
  'RN101-ART-007': { name: '2F AI 員工辦公區與會議室 3D 設計', summary: '工位、NOVA 指揮台與會議室。' },
  'RN101-ART-008': { name: '外牆招牌與員工人物修正版', summary: '修正招牌字距與人物比例。' },
  'RN101-ART-009': { name: '真實工作狀態圖例', summary: '六席共用狀態的原創 SVG 圖例。' },
  'RN101-RES-001': { name: 'RN 101 研究報告', summary: 'DOT 的研究報告（NOVA 已讀來源）。' },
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

// One line for a completed event's own DONE receipt (core.mjs parseResult). Self-declared: 回報（自述）. null = nothing stated.
export function resultText(r) {
  if (!r || typeof r !== 'object') return null;
  const n = (x) => Number.isInteger(x) && x >= 0;
  const p = [];
  if (n(r.testsPass) && n(r.testsTotal)) p.push(`測試 ${r.testsPass}/${r.testsTotal}`);
  if (n(r.pr)) p.push(`PR #${r.pr}`);
  if (r.codexClean === true) p.push('CODEX 審查無重大問題');
  if (n(r.files)) p.push(`交付 ${r.files} 個檔案`);
  return p.length ? `${p.join('｜')}（回報自述）` : null;
}
const prUrl = (r) => (Number.isInteger(r?.pr) ? `https://github.com/ZHENJIFRUIT/rn-cloud-sandbox/pull/${r.pr}` : null);
const title = (t) => { const n = taskName(t.taskId, t.kind); return n.registered ? n.name : n.summary.startsWith('任務類型') ? `名稱未確認（${KIND_LABEL[t.kind]}）` : '名稱未確認'; };
// Completed ledger events of one seat, newest first. Only records with a real terminal time.
export function completedOf(snap, seat) {
  return (snap?.tasks ?? []).filter((t) => t && (!seat || t.seat === seat) && t.state === 'completed' && t.eventId && t.timeline?.terminal?.status === 'known' && !Number.isNaN(ms(t.timeline.terminal.at)))
    .sort((a, b) => ms(b.timeline.terminal.at) - ms(a.timeline.terminal.at))
    .map((t) => ({
      seat: t.seat, taskId: typeof t.taskId === 'string' && TASK_ID.test(t.taskId) ? t.taskId : null, name: title(t), at: t.timeline.terminal.at,
      durationMin: durationMin(t.timeline.claimed?.status === 'known' ? t.timeline.claimed.at : null, t.timeline.terminal.at),
      result: resultText(t.result), url: safeUrl(t.result?.url) ?? safeUrl(t.url), prUrl: prUrl(t.result), codexClean: t.result?.codexClean === true, pr: t.result?.pr ?? null,
    }));
}
// Seats whose work is not a ledger task: what the public records do show. NOVA = dispatch comments it wrote; CODEX =
// reviews that the developing seat reported; DOT / MUSE = the last source report NOVA read. Never a work state.
export function recordsOf(snap, seat) {
  if (seat === 'NOVA') {
    const d = (snap?.tasks ?? []).filter((t) => t && safeUrl(t.dispatchUrl) && !Number.isNaN(ms(t.dispatchAt))).sort((a, b) => ms(b.dispatchAt) - ms(a.dispatchAt));
    return { heading: `統籌派工紀錄（公開收件匣共 ${d.length} 筆）`, rows: d.slice(0, 5).map((t) => ({ text: `派給 ${t.seat}：${title(t)}`, at: t.dispatchAt, url: safeUrl(t.dispatchUrl) })) };
  }
  if (seat === 'CODEX') {
    const d = completedOf(snap).filter((t) => t.codexClean && t.prUrl);
    return { heading: `審查紀錄（由開發席回報，共 ${d.length} 筆）`, rows: d.slice(0, 5).map((t) => ({ text: `PR #${t.pr} ${t.name}：無重大問題`, at: t.at, url: t.prUrl })) };
  }
  const r = snap?.team?.find?.((x) => x?.seat === seat)?.relay;
  if ((seat === 'DOT' || seat === 'MUSE') && r?.status === 'read') return { heading: 'NOVA 已讀的來源報告（歷史紀錄，非執行證明）', rows: [{ text: taskName(r.taskId).name, at: ms(r.sourceAt) ? r.sourceAt : null, url: safeUrl(r.url) }] };
  return null;
}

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
  // Progress = how many of the three recorded steps exist. Never a percentage of the work itself.
  const steps = [dispatchAt, claimedAt, terminalAt].filter(Boolean).length;
  const progress = stale ? '目前未知（以下為歷史）' : !tl ? '未知（沒有派工事件）'
    : w.state === 'claimed' ? `第 2／3 步：已接單、執行中${claimedAt && durationMin(claimedAt, snap.generatedAt) != null ? `，讀取時已 ${durationMin(claimedAt, snap.generatedAt)} 分鐘` : ''}`
      : w.state === 'pending' ? '第 1／3 步：已派工、等待接單' : terminalAt ? `第 3／3 步：${STATE_TEXT[w.state] ?? '已結束'}` : `未知（${steps}／3 步有紀錄）`;
  const res = w.state === 'completed' && terminalAt ? resultText(t?.result) : null;
  const card = {
    progress, prUrl: res ? prUrl(t.result) : null, completed: completedOf(snap, seat).filter((x) => x.at !== terminalAt).slice(0, 5), records: recordsOf(snap, seat),
    seat, taskId, name: nm.name, summary: nm.summary, registered: nm.registered, nameSource: nm.source,
    kind: typeof t?.kind === 'string' && Object.hasOwn(KIND_LABEL, t.kind) ? KIND_LABEL[t.kind] : null,
    state: stale ? '目前未知' : state, stale,
    dispatchAt, claimedAt, terminalAt, durationMin: dur,
    durationText: dur == null ? '未知（需要接單與終態兩個真實時間）' : `${dur} 分鐘`,
    outcome: res ?? (w.state === 'completed' && terminalAt ? '帳本終態：完成（回執沒有寫成果數量，不推算）' : w.state === 'claimed' || w.state === 'pending' ? '尚未完成，沒有成果紀錄' : '無資料'),
    next, evidence,
    note: stale ? `資料已過期，以下為歷史（讀取 ${snap.generatedAt ?? '未知'}），不代表現在` : '',
  };
  if (!taskId) card.name = w.state === 'unknown' || !w.state ? '無任務紀錄' : '名稱未確認';
  return card;
}
export const allCards = (snap, nowIso) => (snap?.team ?? []).map((m) => taskCard(snap, m.seat, nowIso)).filter(Boolean);

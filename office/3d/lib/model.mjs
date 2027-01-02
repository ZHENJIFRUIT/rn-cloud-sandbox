// RN 101 3D HQ (RN101-3D-001) — pure view model. No DOM, no network, no Three.js: tested in test/office3d.test.mjs.
// Input: an RN OWNER CENTER snapshot (office/app/lib/core.mjs project(), schema rn-owner-center/1) that already
// passed assertPublicSafe. Output: what each figure in the 3D office does and what its status box says.
// Rules:
//  - A figure only animates from a verifiable record in the snapshot. No record → 未知 (grey, still, "?").
//  - STOP wins over any work state; an unreadable STOP is shown as 未知, never as 無 STOP.
//  - A handoff (document carried from the NOVA desk to a seat) is drawn only for a task that has a real dispatch
//    comment (dispatchUrl) in the snapshot. Nothing else ever produces a handoff.
//  - Simulation mode is a separate, explicitly requested build of the model: every label says 模擬 and the result
//    carries mode 'sim'. It is never mixed with real data.
import { hasAllSeats } from '../../app/lib/core.mjs';

export const SEATS_3D = ['NOVA', 'CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE'];
export const ROLE = {
  NOVA: '總指揮', CLAUDE: '開發', CODEX: '審查', MAYA: '營運與內容', DOT: '研究', MUSE: '產品研究',
};
export const HANDOFF_ANIM_H = 24; // a handoff newer than this (vs snapshot time) is animated; older ones are only listed
export const STALE_MIN = 15;

const WORK = {
  claimed: { anim: 'working', text: '執行中', tone: 'busy' },
  pending: { anim: 'waiting', text: '待接單', tone: 'wait' },
  completed: { anim: 'idle', text: '已完成', tone: 'ok' },
  blocked: { anim: 'alert', text: '受阻', tone: 'bad' },
  failed: { anim: 'alert', text: '失敗', tone: 'bad' },
  rejected: { anim: 'alert', text: '已拒絕', tone: 'bad' },
  unknown: { anim: 'unknown', text: '未知', tone: 'unknown' },
};
const STOP = {
  stopped_global: '全域 STOP', stopped_seat: '角色 STOP', clear: '無 STOP', unknown: 'STOP 未知',
};
const AUTH = {
  authorized: '已授權', not_authorized: '未授權', not_applicable: '不適用', unknown: '授權未知',
};
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ms = (s) => (typeof s === 'string' && ISO.test(s) ? Date.parse(s) : NaN);
const GH = /^https:\/\/github\.com\/ZHENJIFRUIT\/rn-cloud-sandbox\//;
const safeUrl = (u) => (typeof u === 'string' && GH.test(u) ? u : null);

export function taipei(iso) {
  const t = ms(iso);
  if (Number.isNaN(t)) return '未知';
  return new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const STEP_TEXT = { completed: '完成', failed: '失敗', rejected: '已拒絕', blocked: '受阻' };
// RN-OFFICE-010: the event timeline of a seat's current task, as display rows. Every row is a real record with its own
// UTC-derived time and a public source link; a missing record says 無紀錄, an unreadable source says 未知. A terminal
// row is a ledger result, not a review and not a deployment.
export function timelineRows(tl) {
  if (!tl || typeof tl !== 'object') return [];
  const row = (label, st, word) => {
    if (!st || st.status === 'unknown' || !st.status) return { label, text: `${label}：未知（來源無法讀取）`, url: null, known: false };
    if (st.status === 'absent') return { label, text: `${label}：尚無紀錄`, url: null, known: false };
    return { label, text: `${word ?? label}　${taipei(st.at)}`, url: safeUrl(st.url), known: !Number.isNaN(ms(st.at)) };
  };
  const rows = [row('等待', tl.dispatch, '已派工（等待）'), row('已接單', tl.claimed, '已接單')];
  const t = tl.terminal;
  rows.push(row('終態', t, t?.status === 'known' ? `${STEP_TEXT[t.state] ?? '結束'}（帳本終態，非審查、非部署）` : '終態'));
  return rows;
}
// DOT / MUSE: NOVA's history record that a source report was read. Never activity, never working.
export function relayView(seat, relay) {
  if (seat !== 'DOT' && seat !== 'MUSE') return null;
  if (!relay || relay.status === 'unavailable') return { text: '未知：看板無法讀取，不顯示任何已讀報告', url: null, known: false };
  if (relay.status !== 'read' || !/^RN101-(RES|BIZ)-\d{3}$/.test(relay.taskId ?? '') || Number.isNaN(ms(relay.sourceAt))) return { text: '未接入／未知：尚無 NOVA 已讀的來源報告', url: null, known: false };
  return { text: `最後已讀報告 ${relay.taskId}｜來源時間 ${taipei(relay.sourceAt)}｜歷史紀錄（NOVA 自述已讀來源，非執行證明）`, url: safeUrl(relay.url), known: true };
}

function unknownSeat(seat, why) {
  return {
    seat, role: ROLE[seat], anim: 'unknown', tone: 'unknown', work: '未知', task: null, stop: '未知', auth: '未知',
    stopped: false, last: '未知', url: null, note: why, timeline: [], relay: relayView(seat, null), history: null,
  };
}

// snap: a validated snapshot, or null when nothing could be loaded.
export function fromSnapshot(snap, nowIso) {
  const now = ms(nowIso);
  // A cache from before MUSE (five seats) or otherwise incomplete is never the current team: everything is 未知.
  if (snap && Array.isArray(snap.team) && !hasAllSeats(snap)) {
    return { mode: 'none', banner: '快取資料席位不完整（舊版）：不作為目前資料，所有人顯示未知', stale: true, seats: SEATS_3D.map((s) => unknownSeat(s, '快取資料席位不完整，目前未知')), handoffs: [], globalStop: '未知', generatedAt: null };
  }
  if (!snap || !Array.isArray(snap.team)) {
    return { mode: 'none', banner: '無資料：所有人顯示未知', stale: true, seats: SEATS_3D.map((s) => unknownSeat(s, '沒有可讀取的資料')), handoffs: [], globalStop: '未知', generatedAt: null };
  }
  const gen = ms(snap.generatedAt);
  const stale = Number.isNaN(gen) || Number.isNaN(now) || now - gen > STALE_MIN * 60_000;
  const seats = SEATS_3D.map((seat) => {
    const m = snap.team.find((x) => x && x.seat === seat);
    if (!m) return unknownSeat(seat, '此角色尚未接入資料來源');
    const w = WORK[m.work?.state] ?? WORK.unknown;
    const stopState = STOP[m.stop?.state] ? m.stop.state : 'unknown';
    const stopped = stopState === 'stopped_global' || stopState === 'stopped_seat';
    const authState = AUTH[m.auth?.state] ? m.auth.state : 'unknown';
    const now3 = {
      work: w.text, stop: STOP[stopState], auth: AUTH[authState],
      last: m.lastActivity?.at ? `${taipei(m.lastActivity.at)}${m.lastActivity.identity === 'SELF_DECLARED' ? '（自述）' : ''}` : '未知',
    };
    const base = {
      seat,
      role: ROLE[seat],
      task: typeof m.work?.taskId === 'string' ? m.work.taskId : (typeof m.work?.eventId === 'string' ? m.work.eventId : null),
      url: safeUrl(m.work?.url) ?? safeUrl(m.lastActivity?.url),
      timeline: timelineRows(m.work?.timeline),
      relay: relayView(seat, m.relay),
    };
    // An old snapshot is history, not the present: no animation, no "no STOP", no old ACK as "now".
    if (stale) {
      return {
        ...base, anim: 'unknown', tone: 'unknown', work: '目前未知', stop: '目前未知', auth: '目前未知', stopped: false, last: '目前未知',
        note: '資料已過期或讀取失敗：目前狀態未知',
        history: { label: `歷史資料（讀取 ${taipei(snap.generatedAt)}）`, ...now3 },
      };
    }
    return {
      ...base,
      anim: stopped ? 'stopped' : w.anim,
      tone: stopped ? 'stop' : w.tone,
      ...now3,
      stopped,
      history: null,
      note: m.work?.state === 'unknown' || !WORK[m.work?.state] ? (m.work?.note || '沒有可驗證的任務紀錄') : (m.work?.note || ''),
    };
  });
  const handoffs = (Array.isArray(snap.tasks) ? snap.tasks : [])
    // Recency is the dispatch comment's own time (dispatchAt), never the task's last activity: a late result of an
    // old dispatch is not a new handoff. No dispatch time → listed, never animated.
    .filter((t) => t && safeUrl(t.dispatchUrl) && SEATS_3D.includes(t.seat) && t.seat !== 'NOVA')
    .map((t) => ({
      from: 'NOVA', to: t.seat, eventId: t.eventId ?? null, taskId: t.taskId ?? null, at: Number.isNaN(ms(t.dispatchAt)) ? null : t.dispatchAt, url: t.dispatchUrl,
      animate: !Number.isNaN(gen) && !Number.isNaN(ms(t.dispatchAt)) && gen - ms(t.dispatchAt) <= HANDOFF_ANIM_H * 3600_000 && ms(t.dispatchAt) <= gen + 60_000,
    }))
    .sort((a, b) => (ms(b.at) || 0) - (ms(a.at) || 0));
  const gs = snap.owner?.globalStop;
  // An observed global STOP is certain even if another source failed; 未知 only when none was seen and a source failed.
  const globalStop = gs?.files?.length ? `全域 STOP（${gs.files.length} 個檔案）` : (!gs?.known ? '全域 STOP 未知' : '無全域 STOP');
  const banner = `真實資料｜快照時間 ${taipei(snap.generatedAt)}${stale ? '｜已過期' : ''}${snap.complete === false ? '｜部分來源讀取失敗' : ''}`;
  return { mode: 'real', banner, stale, seats, handoffs, globalStop, generatedAt: snap.generatedAt };
}

// Demonstration only. Requested explicitly (?sim=1); never cached, never written anywhere.
export function simulate(nowIso) {
  const cycle = ['working', 'waiting', 'idle', 'alert', 'stopped', 'unknown'];
  const text = { working: '執行中', waiting: '待接單', idle: '已完成', alert: '受阻', stopped: '角色 STOP', unknown: '未知' };
  const tone = { working: 'busy', waiting: 'wait', idle: 'ok', alert: 'bad', stopped: 'stop', unknown: 'unknown' };
  const seats = SEATS_3D.map((seat, i) => {
    const a = cycle[i % cycle.length];
    return {
      seat, role: ROLE[seat], anim: a, tone: tone[a], work: `模擬：${text[a]}`, task: 'SIM-TASK', stop: '模擬', auth: '模擬',
      stopped: a === 'stopped', last: '模擬', url: null, note: '模擬模式：不是真實狀態',
    };
  });
  const handoffs = ['CLAUDE', 'MAYA'].map((to) => ({ from: 'NOVA', to, eventId: 'SIM', taskId: 'SIM-TASK', at: nowIso, url: null, animate: true }));
  return { mode: 'sim', banner: '模擬模式｜以下全部為示範動畫，不是真實狀態', stale: false, seats, handoffs, globalStop: '模擬', generatedAt: null };
}

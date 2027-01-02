// RN OWNER CENTER V1.0 — pure HTML rendering (strings in, strings out; testable in Node). Traditional Chinese.
// Read-only: no view renders a control that posts, approves, spends, writes STOP or runs a task.
import { STALE_MIN, hasAllSeats } from './core.mjs';
import { taskCard } from './taskcard.mjs';
import { cardHtml } from './cardhtml.mjs';

export const VIEWS = [
  { id: 'home', label: '首頁', icon: '⌂' },
  { id: 'team', label: '團隊', icon: '◉' },
  { id: 'projects', label: '專案', icon: '▦' },
  { id: 'revenue', label: '收益', icon: '＄' },
];
export const WORK = { pending: '待接單', claimed: '進行中', completed: '已完成', blocked: '受阻', rejected: '已拒絕', failed: '失敗', unknown: '未知' };
export const STOP = { clear: '無 STOP', stopped_global: '全域 STOP', stopped_seat: '角色 STOP', unknown: '未知（來源無法讀取）' };
export const AUTH = { authorized: '已授權', not_authorized: '未授權', unknown: '未知', not_applicable: '不適用' };
const REASON = {
  OPEN: '值班授權有效', NO_GRANT: '沒有授權', REVOKED: '授權已撤銷', EXPIRED: '授權已到期', NOT_YET_ACTIVE: '授權尚未生效',
  BAD_GRANT: '授權格式不符', BAD_CLOCK: '時鐘錯誤', GRANT_UNREADABLE: '授權檔無法讀取', SOURCE_UNAVAILABLE: '來源無法讀取',
  WINDOW_PRESENT_NOT_EVALUATED: '有測試窗口檔（由守門程式判定）', NO_GUARDED_ROUTE: '無受控派工管道',
};
const IDENTITY = { SELF_DECLARED: '自述（共用 Owner 帳號）', PLATFORM_VERIFIED: '平台驗證（機器人帳號）', LEDGER: '帳本（守門程式寫入）' };
const METRIC = { not_connected: '未連接', unknown: '未知', unavailable: '無法讀取' };

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TPE = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function taipei(iso) {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '未知';
  const p = Object.fromEntries(TPE.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
}
export function age(iso, nowIso) {
  const m = Math.floor((Date.parse(nowIso) - Date.parse(iso ?? '')) / 60000);
  if (!Number.isFinite(m)) return '未知';
  if (m < 1) return '剛剛';
  if (m < 60) return `${m} 分鐘前`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} 小時前`;
  return `${Math.floor(m / 1440)} 天前`;
}
// Only links into the public sandbox repository are rendered as links.
const link = (url, text, repo) => (typeof url === 'string' && repo && url.startsWith(`https://github.com/${repo}/`)
  ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));
const badge = (cls, text) => `<span class="badge ${esc(cls)}">${esc(text)}</span>`;
export const metricText = (m) => (m && m.status === 'value' && typeof m.value === 'number' ? String(m.value) : METRIC[m?.status] ?? '未知');

export function freshness(snap, { now, offline = false }) {
  if (!snap) return { level: 'none', text: '尚無資料' };
  const mins = (Date.parse(now) - Date.parse(snap.generatedAt)) / 60000;
  if (offline) return { level: 'stale', text: `離線：顯示上次資料（${taipei(snap.generatedAt)} 產生，可能已過期）` };
  if (!Number.isFinite(mins) || mins > STALE_MIN) return { level: 'stale', text: `資料已過期：${age(snap.generatedAt, now)}產生（超過 ${STALE_MIN} 分鐘）` };
  return { level: 'fresh', text: `資料更新於 ${taipei(snap.generatedAt)}（${age(snap.generatedAt, now)}）` };
}

// RN-OFFICE-010: a snapshot that is stale, offline or came with a read error is history, not the present.
export const isCurrent = (snap, st) => !!snap && !st.offline && !st.loadError && freshness(snap, st).level === 'fresh';
const NOW_UNKNOWN = '目前未知';
const STEP = { completed: '完成', failed: '失敗', rejected: '已拒絕', blocked: '受阻' };
export function timelineHtml(tl, repo) {
  if (!tl || typeof tl !== 'object') return '<span class="muted">沒有事件時間軸（無派工事件）</span>';
  const step = (label, st, word) => (!st || st.status === 'unknown' || !st.status ? `<li>${esc(label)}：未知（來源無法讀取）</li>`
    : st.status === 'absent' ? `<li>${esc(label)}：尚無紀錄</li>`
      : `<li>${link(st.url, `${word}　${taipei(st.at)}（台北）`, repo)}<span class="muted">　${esc(String(st.at ?? '').slice(0, 19))}Z</span></li>`);
  return `<ul class="timeline">${step('等待', tl.dispatch, '已派工（等待）')}${step('已接單', tl.claimed, '已接單')}${step('終態', tl.terminal, `${STEP[tl.terminal?.state] ?? '結束'}（帳本終態，非審查、非部署）`)}</ul>`;
}
export function relayHtml(seat, relay, repo) {
  if (seat !== 'DOT' && seat !== 'MUSE') return '';
  const body = !relay || relay.status === 'unavailable' ? '未知：看板無法讀取，不顯示任何已讀報告'
    : relay.status !== 'read' ? '未接入／未知：尚無 NOVA 已讀的來源報告'
      : `${esc(relay.taskId)}｜來源時間 ${esc(taipei(relay.sourceAt))}（台北）｜${link(relay.url, '看板來源留言', repo)}<br><span class="muted">歷史紀錄：NOVA 自述已讀取來源報告，不是 ACK、心跳或正在工作</span>`;
  return `<dt>最後已讀報告</dt><dd>${body}</dd>`;
}

function banners(snap, st) {
  const out = [];
  const f = freshness(snap, st);
  out.push(`<div class="banner ${f.level}" role="status">${esc(f.text)}</div>`);
  if (st.loadError) out.push(`<div class="banner error" role="alert">讀取失敗：${esc(st.loadError)}${snap ? '（以下為上次成功讀取的資料）' : ''}</div>`);
  const bad = (snap?.sources ?? []).filter((s) => !s.ok && s.id !== 'private');
  if (bad.length) out.push(`<div class="banner error" role="alert">部分來源無法讀取：${esc(bad.map((s) => s.label).join('、'))}；相關欄位顯示「未知」</div>`);
  return out.join('');
}

function home(s, st, cur) {
  const r = s.repo;
  const gs = s.owner.globalStop;
  // A STOP that was seen is shown even if another source is unreadable; only "no STOP" needs every source.
  const stopCard = !cur ? `${badge('unknown', `全域 STOP：${NOW_UNKNOWN}`)}<p class="muted">歷史資料（讀取 ${esc(taipei(s.generatedAt))}）：${gs.files.length ? '當時有全域 STOP' : gs.known ? '當時未見全域 STOP' : '當時來源無法讀取'}。</p>` : gs.files.length ? `${badge('stop', '全域 STOP 啟用中')}<ul>${gs.files.map((f) => `<li>${esc(f.branch)}：${esc(f.path)}</li>`).join('')}</ul>${gs.known ? '' : '<p class="muted">另有來源無法讀取。</p>'}`
    : !gs.known ? badge('unknown', '全域 STOP：未知（來源無法讀取）')
      : badge('ok', '全域 STOP：未啟用');
  const ap = s.owner.approvals;
  const apBody = ap.status === 'unavailable' ? '<p>無法讀取看板，待批准事項未知。</p>'
    : ap.status === 'not_verified' ? '<p>沒有可驗證的結構化待批准紀錄。看板文字不作推定，所以這不代表「沒有待批准」。</p>'
      : ap.items.length ? `<ul>${ap.items.map((a) => `<li>${link(a.url, `${a.id}（${a.by} 提出，${taipei(a.at)}）`, r)}</li>`).join('')}</ul>`
        : '<p>已驗證：目前沒有待批准事項。</p>';
  const next = s.owner.next.length ? `<ul class="next">${s.owner.next.map((n) => `<li class="${esc(n.level)}">${link(n.url, n.text, r)}</li>`).join('')}</ul>` : '<p>沒有從已驗證紀錄推導出的下一步。</p>';
  const chips = s.team.map((m) => (cur ? `<li><a class="chip" href="#team">${esc(m.seat)} ${badge(m.work.state, WORK[m.work.state])} ${badge(m.stop.state === 'clear' ? 'ok' : m.stop.state === 'unknown' ? 'unknown' : 'stop', STOP[m.stop.state])}</a></li>` : `<li><a class="chip" href="#team">${esc(m.seat)} ${badge('unknown', NOW_UNKNOWN)}</a></li>`)).join('');
  const srcs = s.sources.map((x) => `<li>${link(x.url, x.label, r)}：${x.ok ? `正常（${taipei(x.fetchedAt)}${x.commit ? `，${esc(x.commit.slice(0, 7))}` : ''}）` : x.error === 'NOT_CONNECTED' ? '未連接' : `無法讀取（${esc(x.error)}）`}</li>`).join('');
  return `<section aria-labelledby="h-stop" class="card"><h2 id="h-stop">緊急 STOP</h2>${stopCard}<p class="muted">本頁唯讀：無法在此啟用或解除 STOP。</p></section>
<section aria-labelledby="h-ap" class="card"><h2 id="h-ap">待 Owner 批准</h2>${apBody}</section>
<section aria-labelledby="h-next" class="card"><h2 id="h-next">下一步</h2>${next}</section>
<section aria-labelledby="h-team" class="card"><h2 id="h-team">團隊概況</h2><ul class="chips">${chips}</ul></section>
<section aria-labelledby="h-src" class="card"><h2 id="h-src">資料來源</h2><ul class="src">${srcs}</ul></section>`;
}

function team(s, cur, now) {
  const r = s.repo;
  return s.team.map((m) => {
    const w = m.work;
    const g = m.auth.grant;
    const act = m.lastActivity ? `${link(m.lastActivity.url, `${taipei(m.lastActivity.at)}（${age(m.lastActivity.at, s.generatedAt)}，以資料產生時間計）`, r)}<br><span class="muted">${esc(IDENTITY[m.lastActivity.identity] ?? m.lastActivity.identity)}</span>` : '未知（讀取的來源中沒有紀錄）';
    return `<section class="card seat" aria-labelledby="seat-${esc(m.seat)}"><h2 id="seat-${esc(m.seat)}">${esc(m.seat)}</h2>
<dl>
<dt>工作狀態</dt><dd>${cur ? `${badge(w.state, WORK[w.state])} ${w.taskId || w.eventId ? link(w.url, [w.taskId, w.eventId].filter(Boolean).join('｜'), r) : ''}${w.note ? `<br><span class="muted">${esc(w.note)}</span>` : ''}${m.open > 1 ? `<br>進行中／待接單共 ${m.open} 筆` : ''}` : `${badge('unknown', NOW_UNKNOWN)}`}</dd>
<dt>STOP</dt><dd>${cur ? `${badge(m.stop.state === 'clear' ? 'ok' : m.stop.state === 'unknown' ? 'unknown' : 'stop', STOP[m.stop.state])}${m.stop.files.length ? `<br><span class="muted">${esc(m.stop.files.map((f) => f.path).join('、'))}</span>` : ''}` : badge('unknown', NOW_UNKNOWN)}</dd>
<dt>授權</dt><dd>${cur ? `${badge(m.auth.state === 'authorized' ? 'ok' : m.auth.state === 'not_applicable' ? 'na' : m.auth.state === 'unknown' ? 'unknown' : 'stop', AUTH[m.auth.state])} ${esc(REASON[m.auth.reason] ?? m.auth.reason ?? '')}${g ? `<br><span class="muted">${esc(taipei(g.activates))} 至 ${g.expires ? esc(taipei(g.expires)) : '無期限'}（台北），批准 ${esc(g.approval)}</span>` : ''}${m.stop.state.startsWith('stopped') && m.auth.state === 'authorized' ? '<br><strong>STOP 優先：目前不會執行</strong>' : ''}${m.stop.state === 'unknown' ? '<br><strong>STOP 狀態未知：無法確認是否可執行</strong>' : ''}` : badge('unknown', NOW_UNKNOWN)}</dd>
<dt>任務卡</dt><dd>${cardHtml(taskCard(s, m.seat, now))}</dd>
<dt>任務時間軸</dt><dd>${timelineHtml(w.timeline, r)}</dd>
${relayHtml(m.seat, m.relay, r)}
<dt>最後活動</dt><dd>${act}</dd>
<dt>喚醒方式</dt><dd>${esc(m.route.label)}${m.route.mode === 'wake' ? '<br><span class="muted">事件喚醒的角色沒有心跳不代表離線</span>' : ''}</dd>
</dl>${cur ? '' : `<details class="history" open><summary>歷史資料（讀取 ${esc(taipei(s.generatedAt))}，不代表現在）</summary><p>工作：${esc(WORK[w.state])}｜STOP：${esc(STOP[m.stop.state])}｜授權：${esc(AUTH[m.auth.state])}</p></details>`}</section>`;
  }).join('');
}

function projects(s) {
  const r = s.repo;
  const sel = s.rnSelect;
  const rows = s.projects.map((p) => `<li><strong>${esc(p.id)}</strong> 共 ${p.total} 項任務${p.events > p.total ? `（${p.events} 次派工，含重試）` : ''}：${Object.entries(p.byState).map(([k, v]) => `${esc(WORK[k] ?? k)} ${v}`).join('、')}${p.latestAt ? `<span class="muted">（最新 ${esc(taipei(p.latestAt))}）</span>` : ''}</li>`).join('');
  const recent = s.tasks.slice(0, 20).map((t) => `<li>${badge(t.state, WORK[t.state])} ${link(t.url, [t.taskId ?? '（無任務編號）', t.eventId].filter(Boolean).join('｜'), r)} <span class="muted">${esc(t.seat ?? '')} ${esc(taipei(t.at))}${t.attempts > 1 ? `，第 ${t.attempts} 次派工` : ''}${t.note ? `，${esc(t.note)}` : ''}</span></li>`).join('');
  return `<section class="card" aria-labelledby="h-sel"><h2 id="h-sel">RN SELECT 選品</h2>
<dl class="metrics"><dt>候選</dt><dd>${metricText(sel.candidate)}</dd><dt>已驗證</dt><dd>${metricText(sel.verified)}</dd><dt>已上架</dt><dd>${metricText(sel.listed)}</dd><dt>目標</dt><dd>${esc(sel.target)}（目標，不是成果）</dd></dl>
<p class="muted">${esc(sel.note)}</p></section>
<section class="card" aria-labelledby="h-proj"><h2 id="h-proj">專案（只計已驗證紀錄）</h2>${rows ? `<ul>${rows}</ul>` : '<p>沒有可驗證的專案紀錄。</p>'}</section>
<section class="card" aria-labelledby="h-tasks"><h2 id="h-tasks">最近任務</h2>${recent ? `<ul class="tasks">${recent}</ul>` : '<p>沒有任務紀錄。</p>'}</section>`;
}

function revenue(s) {
  const v = s.revenue;
  return `<section class="card" aria-labelledby="h-rev"><h2 id="h-rev">收益</h2>
<dl class="metrics"><dt>點擊</dt><dd>${metricText(v.clicks)}</dd><dt>有效訂單</dt><dd>${metricText(v.eligibleOrders)}</dd><dt>核准佣金</dt><dd>${metricText(v.approvedCommission)}</dd><dt>實際結算</dt><dd>${metricText(v.settled)}</dd><dt>幣別</dt><dd>${esc(v.currency ?? '未知')}</dd><dt>資料時間</dt><dd>${esc(v.asOf ? taipei(v.asOf) : '未知')}</dd></dl>
<p class="muted">${esc(v.note)}。不顯示預估或推算數字。</p></section>`;
}

export function renderView(view, st) {
  const s = st.snapshot && hasAllSeats(st.snapshot) ? st.snapshot : null; // an old five-seat cache is never the current team
  const head = banners(s, st);
  if (!s) return `${head}<section class="card"><h2>尚無資料</h2><p>請按「重新整理」或「即時讀取 GitHub」。</p></section>`;
  const cur = isCurrent(s, st);
  const body = view === 'team' ? team(s, cur, st.now ?? s.generatedAt) : view === 'projects' ? projects(s) : view === 'revenue' ? revenue(s) : home(s, st, cur);
  return head + body;
}

export function renderNav(current) {
  return VIEWS.map((v) => `<a href="#${v.id}" class="tab"${v.id === current ? ' aria-current="page"' : ''}><span aria-hidden="true">${esc(v.icon)}</span><span>${esc(v.label)}</span></a>`).join('');
}

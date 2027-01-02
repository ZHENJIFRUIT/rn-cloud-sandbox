// RN 101 3D HQ — browser glue. Read-only: GET requests only, no token, no writes. Cache (RN-OFFICE-008): public GET ETags
// (If-None-Match → 304; without a token GitHub may still count it) and the last good structured snapshot, reused for 15 minutes.
// Data: ../app/snapshot.json (built server-side by office/collect.mjs) or, when that file is absent, a live
// unauthenticated read of the public sandbox repo from this browser. ?sim=1 shows the labelled simulation instead.
import { createOffice } from './lib/scene.mjs';
import { VIEW_IDS, VIEW_LABEL, KEY_TO_VIEW } from './lib/floors.mjs';
import { fromSnapshot, simulate } from './lib/model.mjs';
import { project, assertPublicSafe, collectionHealth, hasAllSeats, SCHEMA } from '../app/lib/core.mjs';
import { collect } from '../app/lib/github.mjs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createAssetLoader, FALLBACK_NOTE } from './lib/assets.mjs';
import { floorTitle } from './lib/labels.mjs';
import { taskCard, allCards } from '../app/lib/taskcard.mjs';
import { cardHtml } from '../app/lib/cardhtml.mjs';
import { RECEPTION, enter, restore, leave, contactSlots } from './lib/visitor.mjs';
import { ask, TITLE as NOVA_TITLE, draftState } from './lib/novaboard.mjs';
import { makeEtagStore } from '../app/lib/etagstore.mjs';
import { REUSE_MS, reusable, readAgeText } from '../app/lib/reuse.mjs';
import { detectRateLimit, limitedModel, saveLast, loadLast, rememberLimit, clearLimit, limitedUntil } from './lib/ratelimit.mjs';

const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const SIM = new URLSearchParams(location.search).get('sim') === '1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let model = null;
let source = '';
let limit = null; // { resetAt } while GitHub's anonymous read limit is used up (RN-OFFICE-007)
const store = (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();
const etagStore = store ? makeEtagStore(store) : null; // no localStorage → no cache, the page works as before
let readAt = null; // ISO time of the real read on screen
let reused = false; // true while the screen shows a read made < 15 minutes ago without any API request
let rate = null; // { calls200, calls304, ... } of the last live read

function valid(s) {
  if (!s || s.schema !== SCHEMA || s.repo !== REPO || !hasAllSeats(s)) return false;
  try { return assertPublicSafe(s, REPO); } catch { return false; }
}

async function loadSnapshot(force = false) {
  limit = null; reused = false;
  try {
    const res = await fetch('../app/snapshot.json', { cache: 'no-store' });
    if (res.ok) { const s = await res.json(); if (valid(s)) { source = '伺服器快照'; return s; } }
  } catch { /* fall through to a live read */ }
  // Limited earlier and the reset time has not come: no read at all (no automatic retry while limited).
  const until = store ? limitedUntil(store, Date.now()) : null;
  if (until) { limit = { resetAt: until }; return null; }
  // Read successfully less than 15 minutes ago in this browser → show that read, send no request. The refresh button forces a read.
  const last = store ? loadLast(store, REPO, valid) : null;
  if (!force && last && reusable(last.savedAt, Date.now())) { source = '瀏覽器即時讀取公開 GitHub'; readAt = last.savedAt; reused = true; return last.snap; }
  try {
    const src = await collect({ repo: REPO, etagStore });
    rate = src.rate ?? null;
    const rl = detectRateLimit(src);
    if (rl.limited) { limit = { resetAt: rl.resetAt }; if (store) rememberLimit(store, rl.resetAt); return null; }
    if (store) clearLimit(store);
    if (!collectionHealth(src).any) return null;
    const now = new Date().toISOString();
    const s = project(src, now);
    assertPublicSafe(s, REPO);
    source = '瀏覽器即時讀取公開 GitHub'; readAt = now;
    if (store && src.complete !== false && collectionHealth(src).all) saveLast(store, s, now, REPO);
    return s;
  } catch { return null; }
}

// MAYA GLB works: only files listed in assets/MANIFEST.json, size + sha256 checked before parsing, failures final.
// Any failure keeps the built-in model and shows one small line in the corner.
const assets = createAssetLoader({
  fetchFn: (u, init) => fetch(u, init),
  subtle: globalThis.crypto?.subtle,
  parse: (buf) => new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej)),
});
function assetFallback() { const n = $('assetnote'); n.textContent = FALLBACK_NOTE; n.hidden = false; }
let office;
try {
  office = createOffice($('c'), { onPick: (seat) => showSheet(seat), assets, onAssetFallback: assetFallback });
} catch (e) {
  $('banner').textContent = `此裝置無法啟動 3D（${e?.message ?? e}）`;
  throw e;
}
window.__rn101 = { stats: () => office.stats(), anchors: () => office.anchors(), footprint: () => office.footprint(), model: () => model, focus: (v) => goView(v), labelBoxes: () => office.labelBoxes(), read: () => ({ reused, readAt, rate, reuseMs: REUSE_MS }) };

// Bottom buttons: 外觀 / 1F / 2F / 3F (keys 1–4). Labels show only on 2F, where the figures are.
$('views').innerHTML = VIEW_IDS.map((id, i) => `<button type="button" data-v="${id}" aria-keyshortcuts="${i + 1}" aria-pressed="${id === 'ext'}">${esc(VIEW_LABEL[id])}</button>`).join('');
function goView(id) {
  if (!office.focus(id)) return;
  for (const b of $('views').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === id));
  $('sheet').hidden = true; openSeat = null;
  document.body.classList.toggle('lab-off', id !== '2F');
  showTitle(id);
}
// RN-OFFICE-006: the floor title follows the current view; the exterior shows none. It sits just under the banner.
function showTitle(id) {
  const t = $('floortitle'), txt = floorTitle(id);
  t.textContent = txt; t.hidden = !txt;
  t.style.top = `${Math.round($('bar').getBoundingClientRect().bottom + 6)}px`;
}
$('views').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) goView(b.dataset.v); });
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const v = KEY_TO_VIEW[e.key]; if (v) goView(v); });
document.body.classList.add('lab-off');

// Status boxes follow the figures.
const labels = {};
function drawLabels() {
  if (!model) return;
  for (const s of model.seats) {
    if (!labels[s.seat]) { const d = document.createElement('div'); d.className = 'lab'; labels[s.seat] = d; $('labels').append(d); }
    labels[s.seat].className = `lab t-${s.tone}`;
    labels[s.seat].innerHTML = `<b>${esc(s.seat)}</b><span class="full"> ${esc(s.work)}${s.stopped ? ' <i>STOP</i>' : ''}</span>${s.stopped ? '<i class="short">■</i>' : ''}`;
  }
  const was = document.body.classList.contains('compact');
  document.body.classList.remove('compact');
  for (const [k, d] of Object.entries(labels)) fullW[k] = d.offsetWidth;
  document.body.classList.toggle('compact', was);
}
const fullW = {};
function placeLabels() {
  requestAnimationFrame(placeLabels);
  if (document.hidden) return;
  if (!model) { feedLayout(); return; }
  const a = office.anchors(); // empty unless 2F is the current view
  // Full status boxes when they fit; when any two would overlap (zoomed out, narrow phone) every box shrinks to
  // name + colour, and the full text comes back on zoom-in or in the tap sheet.
  const boxes = Object.keys(labels).filter((k) => a[k]?.visible).map((k) => ({ x: a[k].x, y: a[k].y, w: fullW[k] ?? 120 }));
  feedLayout(a);
  const overlap = boxes.some((p, i) => boxes.some((q, j) => j > i && Math.abs(p.x - q.x) < (p.w + q.w) / 2 + 4 && Math.abs(p.y - q.y) < 24));
  document.body.classList.toggle('compact', overlap);
  for (const [seat, d] of Object.entries(labels)) {
    const p = a[seat];
    d.style.display = p?.visible ? '' : 'none'; // no anchor → hidden
    if (p) d.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
  }
}
requestAnimationFrame(placeLabels);
// The 3D labels keep clear of the banner, the floor buttons, the floor title and the status boxes (which have the top priority).
function feedLayout() {
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, w: r.width, h: r.height }; };
  const fixed = [];
  const top = `${Math.round($('bar').getBoundingClientRect().bottom + 6)}px`; // the banner can wrap after a data refresh
  if ($('floortitle').style.top !== top) $('floortitle').style.top = top;
  if (!$('floortitle').hidden) fixed.push(rect($('floortitle')));
  if (!document.body.classList.contains('lab-off')) for (const d of Object.values(labels)) if (d.style.display !== 'none' && d.offsetWidth) fixed.push(rect(d));
  office.setLayout({ bounds: { x0: 0, y0: $('bar').getBoundingClientRect().bottom + 2, x1: innerWidth, y1: $('views').getBoundingClientRect().top - 2 }, fixed });
}
addEventListener('resize', () => showTitle(office.stats().view));
// RN-OFFICE-007: the banner can grow or shrink after a data refresh (loading → several lines of real data); the title follows it.
if (typeof ResizeObserver === 'function') new ResizeObserver(() => showTitle(office.stats().view)).observe($('bar'));

let openSeat = null;
function showSheet(seat) {
  openSeat = seat;
  const s = model?.seats.find((x) => x.seat === seat);
  if (!s) return;
  const hand = model.handoffs.filter((h) => h.to === seat).slice(0, 3);
  $('sheet').innerHTML = `
    <button type="button" class="close" aria-label="關閉">×</button>
    <h2>${esc(s.seat)}<small>｜${esc(s.role)}</small></h2>
    ${model.mode === 'sim' ? '<p class="sim">模擬模式：不是真實狀態</p>' : ''}
    <dl>
      <dt>工作</dt><dd>${esc(s.work)}${s.task ? `（${esc(s.task)}）` : ''}</dd>
      <dt>STOP</dt><dd>${esc(s.stop)}</dd>
      <dt>授權</dt><dd>${esc(s.auth)}</dd>
      <dt>最後活動</dt><dd>${esc(s.last)}</dd>
      ${s.note ? `<dt>說明</dt><dd>${esc(s.note)}</dd>` : ''}
      ${s.timeline?.length ? `<dt>任務時間軸</dt><dd><ul class="tl">${s.timeline.map((r) => `<li>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.text)}</a>` : esc(r.text)}</li>`).join('')}</ul></dd>` : ''}
      ${s.relay ? `<dt>最後已讀報告</dt><dd>${esc(s.relay.text)}${s.relay.url ? ` <a href="${esc(s.relay.url)}" target="_blank" rel="noopener noreferrer">看板來源</a>` : ''}</dd>` : ''}
      ${s.history ? `<dt>${esc(s.history.label)}</dt><dd>工作：${esc(s.history.work)}｜${esc(s.history.stop)}｜${esc(s.history.auth)}｜最後活動 ${esc(s.history.last)}</dd>` : ''}
    </dl>
    ${cardHtml(taskCard(lastSnap, seat, new Date().toISOString()))}
    ${s.url ? `<p><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">查看證據（GitHub）</a></p>` : '<p class="muted">沒有可連結的證據</p>'}
    ${hand.length ? `<h3>NOVA 交接紀錄</h3><ul>${hand.map((h) => `<li>${esc(h.taskId ?? h.eventId)}${h.url ? ` <a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">派工</a>` : ''}</li>`).join('')}</ul>` : ''}`;
  $('sheet').hidden = false;
  $('sheet').querySelector('.close').addEventListener('click', () => { $('sheet').hidden = true; openSeat = null; });
}

let lastSnap = null;
// A reused read says how old it is (recomputed on every apply, i.e. every minute); a fresh live read shows its 200/304 counts.
function sourceText() {
  if (reused && readAt) return `${source}｜${readAgeText(readAt, Date.now())}`;
  return rate && source.includes('即時') ? `${source}｜本次 GitHub 回應 200：${rate.calls200 ?? 0} 次，304：${rate.calls304 ?? 0} 次` : source;
}
function apply() {
  const nowIso = new Date().toISOString();
  model = SIM ? simulate(nowIso) : limit ? limitedModel(store ? loadLast(store, REPO, valid) : null, limit.resetAt, nowIso) : fromSnapshot(lastSnap, nowIso);
  office.update(model);
  drawLabels();
  document.body.classList.toggle('sim', model.mode === 'sim');
  $('banner').textContent = `${model.banner}${source && model.mode === 'real' && !model.limited ? `｜${sourceText()}` : ''}｜${model.globalStop}`;
  // An open detail sheet is re-rendered from the new model so it never shows an older STOP or authorisation.
  if (openSeat && !$('sheet').hidden) showSheet(openSeat);
}
async function refresh(force = false) {
  if (SIM) source = '模擬'; else lastSnap = await loadSnapshot(force);
  apply();
}
// 重新整理: forced read, but as conditional requests (If-None-Match), not a full re-download.
let busy = false;
$('refresh').addEventListener('click', async () => { if (busy || SIM) return; busy = true; $('refresh').disabled = true; try { await refresh(true); } finally { busy = false; $('refresh').disabled = false; } });
await refresh();
// Snapshot mode re-reads once every 5 minutes while visible; the live path is not repeated (60 requests/hour).
// Freshness is re-evaluated every minute from the data already loaded, so an old live read turns 已過期 on time.
if (!SIM) {
  setInterval(() => { if (!document.hidden && source === '伺服器快照') refresh(); }, 5 * 60_000);
  setInterval(() => { if (!document.hidden) apply(); }, 60_000);
}

// RN-OFFICE-011 panels: task cards, visitor, NOVA public-data query, MANAGER contact. Everything is escaped text; nothing is sent anywhere.
const vstore = (() => { try { return globalThis.sessionStorage ?? null; } catch { return null; } })();
let visitor = vstore ? restore(vstore) : { ok: false };
function showVisitorTag() {
  let t = $('vtag');
  if (!visitor.ok) { t?.remove(); return; }
  if (!t) { t = document.createElement('div'); t.id = 'vtag'; t.className = 'visitor-tag'; document.body.append(t); }
  t.textContent = visitor.visitor.label;
}
showVisitorTag();
function panel(html) { $('panel').innerHTML = `<button type="button" class="close" aria-label="關閉">×</button>${html}`; $('panel').hidden = false; $('panel').querySelector('.close').addEventListener('click', () => { $('panel').hidden = true; }); }
function openPanel(kind) {
  const nowIso = new Date().toISOString();
  if (kind === 'cards') return panel(`<h2>任務卡</h2>${allCards(lastSnap, nowIso).map((c) => `<h3>${esc(c.seat)}</h3>${cardHtml(c)}`).join('') || '<p>無資料：所有席位未知。</p>'}`);
  if (kind === 'manager') return panel(`<h2>MANAGER ROOM 聯絡</h2><dl>${contactSlots().map((s) => `<dt>${esc(s.label)}</dt><dd>${esc(s.text)}</dd>`).join('')}</dl><p class="muted">不收集資料、不寄送；Owner 批准公開客服信箱後才會接通。</p>`);
  if (kind === 'visitor') {
    panel(`<h2>訪客入場</h2><p>${esc(RECEPTION.name)}（${esc(RECEPTION.status)}）：${esc(RECEPTION.intro)}</p>
      ${visitor.ok ? `<p>目前：${esc(visitor.visitor.label)}（僅存在本機分頁）</p><button type="button" class="act" id="vleave">退出並清除</button>` : `<label>暱稱（選填，最多 12 字，請勿填真名或聯絡方式）<input id="vnick" maxlength="12" autocomplete="off"></label><button type="button" class="act" id="venter">入場</button><p id="verr" class="muted"></p>`}
      <p class="muted">匿名本機原型：不上傳、不計入 AI 席、不跨裝置。</p>`);
    $('venter')?.addEventListener('click', () => { const r = enter(vstore ?? { setItem() {} }, $('vnick').value); if (!r.ok) { $('verr').textContent = `暱稱不可用（${r.reason}）`; return; } visitor = r; showVisitorTag(); $('panel').hidden = true; });
    $('vleave')?.addEventListener('click', () => { if (vstore) leave(vstore); visitor = { ok: false }; showVisitorTag(); $('panel').hidden = true; });
    return;
  }
  if (kind === 'nova') {
    panel(`<h2>${esc(NOVA_TITLE)}</h2><p class="muted">只根據已載入的公開快照回答，附來源與快取時間；不是 AI。</p>
      <input id="nq" maxlength="200" placeholder="例：RN-OFFICE-010、待辦、員工進度"><button type="button" class="act" id="nask">查詢</button><pre id="nans"></pre>
      <h3>提出設計修改（草稿）</h3><textarea id="nd" rows="3" maxlength="2000"></textarea><p class="muted">${esc(draftState('').notice)}</p><button type="button" class="act" id="ncopy">複製草稿</button>`);
    $('nask').addEventListener('click', () => { const r = ask(lastSnap, $('nq').value, new Date().toISOString()); $('nans').textContent = `${r.text}${r.sources.length ? `\n來源：${r.sources.join(' ')}` : ''}`; });
    $('ncopy').addEventListener('click', () => { try { navigator.clipboard?.writeText(draftState($('nd').value).text); } catch { /* copy unavailable */ } });
  }
}
$('dock').addEventListener('click', (e) => { const b = e.target.closest('button[data-p]'); if (b) openPanel(b.dataset.p); });

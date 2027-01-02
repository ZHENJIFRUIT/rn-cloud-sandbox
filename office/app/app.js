// RN OWNER CENTER V1.0 — browser glue. Read-only: GET requests only, no token, no writes anywhere.
// Data: ./snapshot.json (produced server-side by office/collect.mjs) or, on request or when no snapshot exists,
// a live read of the public sandbox repository from this browser (unauthenticated, 60 requests/hour per IP).
// The last good snapshot is kept in localStorage and is always shown labelled as offline/stale, never as current.
import { renderView, renderNav, VIEWS } from './lib/render.mjs';
import { project, assertPublicSafe, collectionHealth, hasAllSeats, SCHEMA } from './lib/core.mjs';
import { collect } from './lib/github.mjs';
import { makeEtagStore } from './lib/etagstore.mjs';
import { reusable, readAgeText, saveRead, loadRead } from './lib/reuse.mjs';

const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const KEY = 'rnoc:last';
const READ_KEY = 'rnoc:read'; // last successful live read + its time (RN-OFFICE-008: reused for 15 minutes, no API request)
const AUTO_MS = 5 * 60_000;
const store = (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();
const etagStore = store ? makeEtagStore(store) : null;
const st = { snapshot: null, offline: false, loadError: null, mode: '', rate: null, busy: false, readAt: null, reused: false };
const $ = (id) => document.getElementById(id);
const view = () => (VIEWS.some((v) => `#${v.id}` === location.hash) ? location.hash.slice(1) : 'home');

function valid(s) {
  if (!s || s.schema !== SCHEMA || s.repo !== REPO || !hasAllSeats(s) || !Array.isArray(s.sources)) return false;
  try { return assertPublicSafe(s, REPO); } catch { return false; }
}
function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or disabled */ } }
function cached() { try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return valid(s) ? s : null; } catch { return null; } }

function draw() {
  const v = view();
  $('main').innerHTML = renderView(v, { ...st, now: new Date().toISOString() });
  $('nav').innerHTML = renderNav(v);
  const rate = st.rate?.remaining != null ? `，GitHub 剩餘額度 ${st.rate.remaining}/${st.rate.limit}` : '';
  const counts = st.rate && !st.reused ? `，本次回應 200：${st.rate.calls200 ?? 0} 次、304：${st.rate.calls304 ?? 0} 次` : '';
  const age = st.reused && st.readAt ? `，${readAgeText(st.readAt, Date.now())}` : '';
  $('mode').textContent = `${st.mode}${age}${rate}${counts}${st.busy ? '，讀取中…' : ''}`;
  for (const b of [$('refresh'), $('live')]) b.disabled = st.busy;
}

async function fromSnapshot() {
  const res = await fetch('snapshot.json', { cache: 'no-store' });
  if (res.status === 404) return 'missing';
  if (!res.ok) throw new Error(`snapshot HTTP ${res.status}`);
  const s = await res.json();
  if (!valid(s)) throw new Error('snapshot 格式或內容檢查不通過');
  return s;
}

async function fromLive() {
  const src = await collect({ repo: REPO, etagStore });
  st.rate = src.rate;
  const health = collectionHealth(src);
  // Nothing usable: a failure, so the last good snapshot stays on screen labelled offline/error.
  if (!health.any) throw new Error(navigator.onLine === false ? '網路無法連線' : '即時讀取失敗：所有來源都無法讀取');
  const s = project(src, new Date().toISOString());
  assertPublicSafe(s, REPO);
  return { s, complete: health.all };
}

async function load(kind, force = false) {
  if (st.busy) return;
  st.busy = true; draw();
  try {
    let s = kind === 'live' ? null : await fromSnapshot();
    let complete = true;
    if (s === 'missing') kind = 'live';
    st.reused = false;
    const last = kind === 'live' && !force && store ? loadRead(store, READ_KEY, REPO, valid) : null;
    if (last && reusable(last.savedAt, Date.now())) { s = last.snap; complete = true; st.readAt = last.savedAt; st.reused = true; } // read < 15 minutes ago: no request
    else if (kind === 'live') { ({ s, complete } = await fromLive()); st.readAt = new Date().toISOString(); }
    else complete = s.complete === true;
    st.snapshot = s; st.offline = false; st.loadError = null;
    st.mode = kind === 'live' ? '來源：瀏覽器即時讀取公開 GitHub' : '來源：伺服器快照 snapshot.json';
    // A partial read (live or snapshot) is shown with its failed sources flagged, but never replaces the last
    // complete snapshot kept for offline use.
    if (complete) save(s);
    if (complete && kind === 'live' && !st.reused && store) saveRead(store, READ_KEY, s, st.readAt, REPO);
  } catch (e) {
    const last = st.snapshot ?? cached();
    st.snapshot = last; st.offline = true;
    st.loadError = e instanceof TypeError ? '網路無法連線' : (e?.message ?? String(e));
    st.mode = last ? '離線：顯示上次成功讀取的資料' : '無資料';
  } finally {
    st.busy = false; draw();
  }
}

$('refresh').addEventListener('click', () => load(st.mode.includes('即時') ? 'live' : 'snapshot', true)); // buttons force a read (conditional requests)
$('live').addEventListener('click', () => load('live', true));
addEventListener('hashchange', () => { draw(); $('main').focus({ preventScroll: true }); scrollTo(0, 0); });
addEventListener('online', () => load('snapshot'));
// Snapshot mode refreshes itself while visible (one request); live mode never auto-refreshes (rate limit).
setInterval(() => { if (document.visibilityState === 'visible' && st.mode.includes('快照')) load('snapshot'); else draw(); }, AUTO_MS);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const boot = cached();
if (boot) { st.snapshot = boot; st.offline = true; st.mode = '顯示上次資料，正在更新…'; }
draw();
load('snapshot');

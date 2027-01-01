// RN 101 3D HQ (RN-OFFICE-007) — what the page shows when GitHub's anonymous read limit (60/hour/IP) is used up.
// Pure: no DOM, no network; the storage object is passed in. Rules:
//  - limited = some source failed with RATE_LIMITED (collect() sets that only for HTTP 403/429 with x-ratelimit-remaining 0);
//  - the banner says when reading works again (Taipei time, from x-ratelimit-reset) and that no real state can be read;
//  - with a snapshot this same browser read successfully before, that snapshot may be shown, clearly marked
//    "上次成功讀取：時間｜可能已過期"; without one every seat is 未知. Nothing is ever guessed, simulated or animated;
//  - no automatic retry while limited: the reset time is remembered, and a page load before it does not read again.
import { fromSnapshot } from './model.mjs';
import { assertPublicSafe } from '../../app/lib/core.mjs';

export const KEY_SNAP = 'rn101.lastSnapshot';
export const KEY_LIMIT = 'rn101.limitReset';
const MAX_STORED = 400_000; // characters; larger than this is not stored

// Reset time as HH:MM in Taipei; '未知時間' when the header was missing or broken.
export function resetClock(resetEpochSec) {
  const n = Number(resetEpochSec);
  if (!Number.isFinite(n) || n <= 0) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(n * 1000)).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}

// src: the object collect() returns. → { limited, resetAt (epoch s or null) }
export function detectRateLimit(src) {
  let limited = false;
  const walk = (v, depth) => {
    if (limited || depth > 6 || !v || typeof v !== 'object') return;
    if (v.ok === false && v.error === 'RATE_LIMITED') { limited = true; return; }
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(src, 0);
  const reset = Number(src?.rate?.reset);
  return { limited, resetAt: limited && Number.isFinite(reset) && reset > 0 ? reset : null };
}

export function limitBanner(resetAt) {
  const c = resetClock(resetAt);
  return `GitHub 公開讀取已達每小時上限，約 ${c ?? '未知時間'} 恢復（台北時間）；目前無法讀取真實狀態`;
}

// Model while limited. last = { savedAt, snap } or null. Figures never move: anim is forced to 'unknown' and no handoff animates.
export function limitedModel(last, resetAt, nowIso) {
  const base = limitBanner(resetAt);
  if (!last?.snap) {
    const m = fromSnapshot(null, nowIso);
    return { ...m, limited: true, banner: base };
  }
  const m = fromSnapshot(last.snap, nowIso);
  return {
    ...m, limited: true, stale: true,
    banner: `${base}｜上次成功讀取：${lastReadText(last.savedAt)}｜可能已過期`,
    seats: m.seats.map((s) => ({ ...s, anim: 'unknown' })),
    handoffs: m.handoffs.map((h) => ({ ...h, animate: false })),
  };
}
export function lastReadText(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '時間未知';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`; // fixed layout, independent of the browser's locale data
}

// ---- same-browser memory of the last good read (structured snapshot only; must pass assertPublicSafe) ----
export function saveLast(storage, snap, nowIso, repo) {
  try {
    assertPublicSafe(snap, repo);
    const text = JSON.stringify({ savedAt: nowIso, snap });
    if (text.length > MAX_STORED) return false;
    storage.setItem(KEY_SNAP, text);
    return true;
  } catch { return false; }
}
export function loadLast(storage, repo, isValid) {
  try {
    const o = JSON.parse(storage.getItem(KEY_SNAP) ?? 'null');
    if (!o || typeof o.savedAt !== 'string' || !Number.isFinite(Date.parse(o.savedAt)) || !o.snap) return null;
    if (!isValid(o.snap)) return null;
    assertPublicSafe(o.snap, repo);
    return { savedAt: o.savedAt, snap: o.snap };
  } catch { return null; }
}
export function rememberLimit(storage, resetAt) { try { if (resetAt) storage.setItem(KEY_LIMIT, String(resetAt)); } catch { /* ignore */ } }
export function clearLimit(storage) { try { storage.removeItem(KEY_LIMIT); } catch { /* ignore */ } }
// A page load before the remembered reset time does not read GitHub again. → reset epoch s, or null when reading is allowed.
export function limitedUntil(storage, nowMs) {
  try {
    const r = Number(storage.getItem(KEY_LIMIT));
    return Number.isFinite(r) && r * 1000 > nowMs ? r : null;
  } catch { return null; }
}

// RN-OFFICE-008 — "read within the last 15 minutes (the stale threshold) → show that read, send no API request". Pure: storage is passed in.
// What is kept is the structured, projected snapshot (it must pass assertPublicSafe), never a raw response, and only a read
// that succeeded. The banner always says how old it is; the 15-minute stale rule stays with the snapshot's own time.
import { assertPublicSafe, STALE_MIN } from './core.mjs';

// Owner decision 2027-01-01: reuse up to the stale threshold, so a reused read is never shown stale and anonymous
// visitors (60 requests/hour/IP; an unauthenticated 304 may still count) read GitHub at most once per 15 minutes.
export const REUSE_MS = STALE_MIN * 60_000;
const MAX_STORED = 400_000;

export function taipeiClock(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}
// A read is reusable while 0 ≤ age < REUSE_MS (15 minutes) (a timestamp in the future is not trusted).
export function reusable(savedAtIso, nowMs) {
  const t = Date.parse(savedAtIso);
  return Number.isFinite(t) && nowMs - t >= 0 && nowMs - t < REUSE_MS;
}
export function readAgeText(savedAtIso, nowMs) {
  const t = Date.parse(savedAtIso);
  if (!Number.isFinite(t)) return '讀取時間未知';
  return `${Math.max(0, Math.floor((nowMs - t) / 60_000))} 分鐘前讀取（台北時間 ${taipeiClock(t)}）`;
}
export function saveRead(storage, key, snap, nowIso, repo) {
  try {
    assertPublicSafe(snap, repo);
    const text = JSON.stringify({ savedAt: nowIso, snap });
    if (text.length > MAX_STORED) return false;
    storage.setItem(key, text);
    return true;
  } catch { return false; }
}
export function loadRead(storage, key, repo, isValid) {
  try {
    const o = JSON.parse(storage.getItem(key) ?? 'null');
    if (!o || typeof o.savedAt !== 'string' || !Number.isFinite(Date.parse(o.savedAt)) || !o.snap || !isValid(o.snap)) return null;
    assertPublicSafe(o.snap, repo);
    return { savedAt: o.savedAt, snap: o.snap };
  } catch { return null; }
}

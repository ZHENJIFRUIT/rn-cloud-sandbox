// RN-INFRA-008 seat duty grant (pure; no I/O). A duty grant lets ONE seat take routine work for at most 7 days
// without a NOVA test window. It does not touch the window (still max 6 h) and never overrides STOP: the CLI
// checks the global emergency STOP, then the seat's own STOP, then authorisation (duty grant, else window).
//
// The grant is read ONLY from the canonical branch rn-pilot/intake-001, path duty/<SEAT>.json, over REST. A copy
// in the working tree is ignored. Revoke: delete the file, set "revoked": true, or create intake/STOP-<SEAT>.
//   { "seat": "MAYA", "approvedBy": "NOVA", "approval": "<issue #2 comment id>",
//     "activates": "<ISO>", "expires": "<ISO>", "kinds": [...], "dailyTasks": 4, "revoked": false }
// Fail closed: any unknown key, missing field, bad time, too-long span, kind outside the seat whitelist or cap
// above the seat maximum makes the grant invalid, and an invalid grant never falls back to the window.
import { baseChecks, taipeiDay } from './protocol.mjs';

export const DUTY_MAX_DAYS = 7;
export const DUTY_KINDS = { MAYA: ['product-research', 'copy-assets', 'marketing-plan', 'data-analysis'] };
export const DUTY_DAILY_TASKS = { MAYA: 4 };
// One original attempt plus one retry per task id. A retry (same task id, new event id) is not a new task and
// does not count toward the daily cap; it is only allowed after the earlier attempt failed or timed out.
export const DUTY_ATTEMPTS_PER_TASK = 2;
// Wall-clock budget per task, claim to done. Revisions inside the task happen in this budget, not as new claims.
export const TASK_MAX_MIN = 60;
export const DUTY_WRITE_MARGIN_MIN = 5;
// Free GitHub REST quota floor: below it the seat records "quota" and stops for the rest of the Taipei day.
export const MIN_REST_REMAINING = 200;
const GRANT_KEYS = ['seat', 'approvedBy', 'approval', 'activates', 'expires', 'kinds', 'dailyTasks', 'revoked'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
// A real UTC instant written in canonical form: the shape matches AND it round-trips (no 2026-02-30 roll-over).
export function strictIso(v) {
  if (typeof v !== 'string' || !ISO.test(v)) return false;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return false;
  const [d, f = ''] = v.slice(0, -1).split('.');
  return new Date(t).toISOString() === `${d}.${f.padEnd(3, '0')}Z`;
}

export function dutyState(g, seat, now) {
  if (g == null) return { open: false, code: 3, reason: 'NO_DUTY' };
  const bad = { open: false, code: 3, reason: 'BAD_DUTY' };
  if (typeof g !== 'object' || Array.isArray(g)) return bad;
  const keys = Object.keys(g);
  if (keys.length !== GRANT_KEYS.length || !GRANT_KEYS.every((k) => keys.includes(k))) return bad;
  if (g.revoked !== false) return { open: false, code: 3, reason: 'DUTY_REVOKED' };
  const allowed = DUTY_KINDS[seat];
  if (!allowed || g.seat !== seat || g.approvedBy !== 'NOVA' || !/^\d{6,}$/.test(`${g.approval}`)) return bad;
  if (!strictIso(g.activates) || !strictIso(g.expires)) return bad;
  const a = Date.parse(g.activates); const e = Date.parse(g.expires); const t = Date.parse(now);
  if (Number.isNaN(a) || Number.isNaN(e) || Number.isNaN(t) || e <= a || e - a > DUTY_MAX_DAYS * 86400_000) return bad;
  if (!Array.isArray(g.kinds) || !g.kinds.length || !g.kinds.every((k) => allowed.includes(k)) || new Set(g.kinds).size !== g.kinds.length) return bad;
  if (!Number.isInteger(g.dailyTasks) || g.dailyTasks < 1 || g.dailyTasks > DUTY_DAILY_TASKS[seat]) return bad;
  if (t < a) return { open: false, code: 3, reason: 'DUTY_NOT_ACTIVE' };
  if (t >= e - DUTY_WRITE_MARGIN_MIN * 60_000) return { open: false, code: 3, reason: 'DUTY_EXPIRED' };
  return { open: true };
}

const dutyEntries = (ledger, seat) => (ledger.entries ?? []).filter((e) => e.seat === seat && e.mode === 'duty');
const closedIds = (mine) => new Set(mine.filter((e) => e.result === 'done' || e.result === 'failed').map((e) => e.commentId));

export function decideDuty(ledger, comment, inbox, { now, seat }, grant) {
  const s = dutyState(grant, seat, now);
  if (!s.open) return s;
  const p = baseChecks(ledger, comment, inbox, { now, seat, kinds: grant.kinds, mode: 'duty' });
  if (!p.ok) return p;
  const mine = dutyEntries(ledger, seat);
  const day = taipeiDay(now); const t = Date.parse(now);
  if (mine.some((e) => e.result === 'quota' && taipeiDay(e.at) === day)) return { ok: false, code: 4, reason: 'FREE_QUOTA_EXHAUSTED', eventId: p.eventId };
  const claims = mine.filter((e) => e.result === 'claimed');
  const closed = closedIds(mine);
  const done = new Set(mine.filter((e) => e.result === 'done').map((e) => e.commentId));
  // One task at a time per seat: an unclosed claim younger than the task budget keeps the seat busy.
  if (claims.some((c) => !closed.has(c.commentId) && t - Date.parse(c.at) < TASK_MAX_MIN * 60_000)) return { ok: false, code: 4, reason: 'SEAT_BUSY', eventId: p.eventId };
  const earlier = claims.filter((c) => c.taskId === p.taskId);
  if (earlier.some((c) => done.has(c.commentId))) return { ok: false, code: 5, reason: 'TASK_ALREADY_DONE', eventId: p.eventId };
  if (earlier.length >= DUTY_ATTEMPTS_PER_TASK) return { ok: false, code: 5, reason: 'ATTEMPT_CAP', eventId: p.eventId };
  if (!earlier.length) {
    const first = new Map();
    for (const c of claims) if (!first.has(c.taskId)) first.set(c.taskId, c.at);
    const today = [...first.values()].filter((at) => taipeiDay(at) === day).length;
    if (today >= grant.dailyTasks) return { ok: false, code: 4, reason: 'DAILY_CAP', eventId: p.eventId };
  }
  return { ...p, retry: earlier.length > 0 };
}

// Append-only. Every write needs an open grant (a revoked or expired grant blocks even failure receipts).
export function recordDuty(ledger, comment, inbox, result, { now, seat, session = 'unknown', note = '' }, grant) {
  const s = dutyState(grant, seat, now);
  if (!s.open) return s;
  const entries = ledger.entries ?? [];
  const base = { at: now, seat, mode: 'duty', grant: `${grant.approval}`, session, note };
  const add = (e) => ({ ok: true, code: 0, ledger: { entries: [...entries, { ...base, ...e }] } });
  if (result === 'claimed') {
    const d = decideDuty(ledger, comment, inbox, { now, seat }, grant);
    if (!d.ok) return d;
    return add({ result, commentId: d.commentId, eventId: d.eventId, taskId: d.taskId, kind: d.kind, retry: d.retry });
  }
  if (result === 'done' || result === 'failed') {
    const mine = dutyEntries(ledger, seat);
    const claim = mine.find((e) => e.result === 'claimed' && e.commentId === comment?.id);
    if (!claim) return { ok: false, code: 2, reason: 'NO_CLAIM' };
    if (closedIds(mine).has(claim.commentId)) return { ok: false, code: 6, reason: 'DUPLICATE' };
    if (result === 'done' && Date.parse(now) - Date.parse(claim.at) > TASK_MAX_MIN * 60_000) return { ok: false, code: 5, reason: 'TASK_TIME_LIMIT' };
    return add({ result, commentId: claim.commentId, eventId: claim.eventId, taskId: claim.taskId, kind: claim.kind });
  }
  if (result === 'quota') {
    if (dutyEntries(ledger, seat).some((e) => e.result === 'quota' && taipeiDay(e.at) === taipeiDay(now))) return { ok: false, code: 6, reason: 'DUPLICATE' };
    return add({ result, commentId: comment?.id ?? null, eventId: null, taskId: null });
  }
  if (result === 'blocked') {
    const d = decideDuty(ledger, comment, inbox, { now, seat }, grant);
    if (![4, 5].includes(d.code)) return { ok: false, code: 2, reason: 'NOT_CAPPED' };
    return add({ result, commentId: comment.id, eventId: d.eventId ?? null, taskId: null, note: d.reason });
  }
  if (result === 'rejected') {
    if (entries.some((e) => e.commentId === comment?.id)) return { ok: false, code: 6, reason: 'DUPLICATE' };
    const d = baseChecks(ledger, comment, inbox, { now, seat, kinds: grant.kinds, mode: 'duty' });
    if (d.code !== 7) return { ok: false, code: d.code === 0 ? 2 : d.code, reason: d.code === 0 ? 'NOT_INVALID' : d.reason };
    return add({ result, commentId: comment.id, eventId: d.eventId ?? null, taskId: null, note: d.reason });
  }
  return { ok: false, code: 2, reason: 'USAGE' };
}

// GitHub REST /rate_limit body → is the free quota still above the floor?
export function quotaOk(rate) {
  const r = rate?.resources?.core?.remaining;
  return Number.isInteger(r) && r >= MIN_REST_REMAINING;
}

// Seat outputs go to the PRIVATE repo only, as small text files under drafts/<eventId>/.
export const OUTPUT_LIMITS = { files: 8, fileBytes: 1_000_000, totalBytes: 3_000_000, ext: ['.md', '.txt', '.csv', '.json'] };
export function checkOutputs(files, eventId) {
  const errs = [];
  if (!/^D-\d{8}-\d{3}$/.test(eventId ?? '')) errs.push('BAD_EVENT_ID');
  if (!files.length) errs.push('NO_OUTPUT');
  if (files.length > OUTPUT_LIMITS.files) errs.push('TOO_MANY_FILES');
  let total = 0;
  for (const f of files) {
    total += f.size;
    const name = f.path.slice(`drafts/${eventId}/`.length);
    if (!f.path.startsWith(`drafts/${eventId}/`) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) errs.push(`BAD_PATH:${f.path}`);
    else if (!OUTPUT_LIMITS.ext.some((x) => name.endsWith(x))) errs.push(`BAD_TYPE:${name}`);
    if (f.size > OUTPUT_LIMITS.fileBytes) errs.push(`FILE_TOO_BIG:${name}`);
  }
  if (total > OUTPUT_LIMITS.totalBytes) errs.push('TOTAL_TOO_BIG');
  return { ok: !errs.length, errs };
}

// Text bound for the PUBLIC board: no links except this repository, no shop or affiliate references, no e-mail
// addresses or phone numbers. Business content stays private; the board gets receipts, names and hashes only.
export function lintPublic(text) {
  const errs = [];
  for (const m of `${text}`.matchAll(/https?:\/\/[^\s)>\]]+/gi)) {
    if (!/^https:\/\/github\.com\/ZHENJIFRUIT\/rn-cloud-sandbox(\/|$)/.test(m[0])) errs.push(`LINK:${m[0].slice(0, 40)}`);
  }
  if (/shopee|蝦皮|shp\.ee|affiliate|分潤連結\s*[:：]\s*\S/i.test(text)) errs.push('SHOP_OR_AFFILIATE');
  if (/rn-assets-private\/(blob|tree|releases\/download)/i.test(text)) errs.push('PRIVATE_PATH');
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) errs.push('EMAIL');
  if (/(?<!\d)09\d{2}[- ]?\d{3}[- ]?\d{3}(?!\d)/.test(text)) errs.push('PHONE');
  return { ok: !errs.length, errs };
}

// Seat duty grants (pure; no I/O). Legacy grants allow at most 7 days. RN-INFRA-011 adds one scoped MAYA standing grant
// (no expiry, revocable); RN-INFRA-012 adds the text-only art kinds to its whitelist.
// Neither touches the window (still max 6 h) or overrides STOP: the CLI
// checks the global emergency STOP, then the seat's own STOP, then authorisation (duty grant, else window).
//
// The grant is read ONLY from the canonical branch rn-pilot/intake-001, path duty/<SEAT>.json, over REST. A copy
// in the working tree is ignored. Revoke: delete the file, set "revoked": true, or create intake/STOP-<SEAT>.
//   { "seat": "MAYA", "approvedBy": "NOVA", "approval": "<issue #2 comment id>",
//     "activates": "<ISO>", "expires": "<ISO>", "kinds": [...], "dailyTasks": 4, "revoked": false }
// Standing MAYA grant uses mode:"standing", generation:"<32 lowercase hex>", expires:null and exact Owner approval.
// Never reuse a generation after revocation or change; revoke in place and use a fresh generation on reissue.
// Fail closed: any unknown key, missing field, bad time, too-long span, kind outside the seat whitelist or cap
// above the seat maximum makes the grant invalid, and an invalid grant never falls back to the window.
import { createHash } from 'node:crypto';
import { baseChecks, liveLines, taipeiDay } from './protocol.mjs';
import { OUTREACH_APPROVAL, OUTREACH_KIND, outreachScope } from './merchant-outreach.mjs';
import { STANDING_APPROVAL, SOCIAL_KIND, socialScope } from './standing-duty.mjs';
import { ALL_ART_KINDS, artScope } from './art-duty.mjs';
import { CLAUDE_STANDING_APPROVAL, STANDING_KINDS_CLAUDE, claudeStandingScope, workBranch } from './claude-standing.mjs';

export const DUTY_MAX_DAYS = 7;
export const DUTY_KINDS = { MAYA: ['product-research', 'copy-assets', 'marketing-plan', 'data-analysis', OUTREACH_KIND], CLAUDE: ['ack-smoke', 'storefront-compliance'] };
export const DUTY_DAILY_TASKS = { MAYA: 8, CLAUDE: 20 }; // MAYA 8 (standing art grants only, see dutyState) and CLAUDE 20: Owner decisions 2027-01-01
// One original attempt plus one retry per task id. A retry (same task id, new event id) is not a new task and
// does not count toward the daily cap; it is only allowed after the earlier attempt failed or timed out.
export const DUTY_ATTEMPTS_PER_TASK = 2;
// Wall-clock budget per task, claim to done. Revisions inside the task happen in this budget, not as new claims.
export const TASK_MAX_MIN = 60;
export const DUTY_WRITE_MARGIN_MIN = 5;
// Free GitHub REST quota floor: below it the seat records "quota" and stops for the rest of the Taipei day.
export const MIN_REST_REMAINING = 200;
// Standing MAYA whitelist: RN-INFRA-011 kinds plus RN-INFRA-012 art kinds. The canonical grant names the subset
// actually enabled (RN SELECT kinds stay out of it while RN SELECT is paused).
export const STANDING_KINDS_MAYA = [OUTREACH_KIND, SOCIAL_KIND, ...ALL_ART_KINDS];
// RN-INFRA-014: the same standing architecture for CLAUDE, with its own Owner approval and development whitelist.
export const STANDING = {
  MAYA: { approval: STANDING_APPROVAL, kinds: STANDING_KINDS_MAYA },
  CLAUDE: { approval: CLAUDE_STANDING_APPROVAL, kinds: STANDING_KINDS_CLAUDE },
};
const GRANT_KEYS = ['seat', 'approvedBy', 'approval', 'activates', 'expires', 'kinds', 'dailyTasks', 'revoked'];
const STANDING_KEYS = [...GRANT_KEYS,'mode','generation'];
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
  const standing = g.mode === 'standing';
  const expected = standing ? STANDING_KEYS : GRANT_KEYS;
  if (keys.length !== expected.length || !expected.every((k) => keys.includes(k))) return bad;
  if (g.revoked !== false) return { open: false, code: 3, reason: 'DUTY_REVOKED' };
  const allowed = standing ? (Object.hasOwn(STANDING, seat) ? STANDING[seat].kinds : null) : DUTY_KINDS[seat];
  if (!allowed || g.seat !== seat || g.approvedBy !== 'NOVA' || (typeof g.approval !== 'string' || !/^\d{6,}$/.test(g.approval))) return bad;
  if (!strictIso(g.activates) || !strictIso(now)) return bad;
  const a = Date.parse(g.activates); const t = Date.parse(now);
  const e = standing ? Infinity : Date.parse(g.expires);
  if (standing) {
    if (!Object.hasOwn(STANDING, seat) || g.approval !== STANDING[seat].approval || g.expires !== null ||
        typeof g.generation !== 'string' || !/^[a-f0-9]{32}$/.test(g.generation)) return bad;
  } else if (!strictIso(g.expires) || !Number.isFinite(e) || e <= a || e - a > DUTY_MAX_DAYS * 86400_000) return bad;
  if (!Array.isArray(g.kinds) || !g.kinds.length || !g.kinds.every((k) => allowed.includes(k)) || new Set(g.kinds).size !== g.kinds.length) return bad;
  if (!Number.isInteger(g.dailyTasks) || g.dailyTasks < 1 || g.dailyTasks > DUTY_DAILY_TASKS[seat]) return bad;
  // Above 4 a day only for standing art work: any other MAYA grant (window grants, outreach, social) stays at 4.
  if (seat === 'MAYA' && g.dailyTasks > 4 && (!standing || !g.kinds.every((k) => ALL_ART_KINDS.includes(k)))) return bad;
  // This time-limited special grant cannot also reopen other duty kinds.
  if (!standing && g.kinds.includes(OUTREACH_KIND) && (seat !== 'MAYA' || g.approval !== OUTREACH_APPROVAL || g.kinds.length !== 1 || g.dailyTasks > 4)) return bad;
  if (t < a) return { open: false, code: 3, reason: 'DUTY_NOT_ACTIVE' };
  if (t >= e - DUTY_WRITE_MARGIN_MIN * 60_000) return { open: false, code: 3, reason: 'DUTY_EXPIRED' };
  return { open: true };
}

// The entire validated grant is bound to the claim, not just its approval comment.
// Fixed key order makes object serialization stable; any authorization field change invalidates it.
export function grantFingerprint(g) {
  return createHash('sha256').update(JSON.stringify((g.mode === 'standing' ? STANDING_KEYS : GRANT_KEYS).map((k) => [k, g[k]]))).digest('hex');
}
export function validSession(session) {
  return typeof session === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(session) && !/^(unknown|null|undefined)$/i.test(session);
}
function claimBinding(claim, grant, session, now) {
  const at = Date.parse(claim.at), t = Date.parse(now);
  if (claim.grant !== grant.approval || claim.grantFingerprint !== grantFingerprint(grant)
      || !grant.kinds.includes(claim.kind) || !Number.isFinite(at) || at < Date.parse(grant.activates)
      || (grant.mode !== 'standing' && at >= Date.parse(grant.expires)) || !Number.isFinite(t) || at > t) {
    return { ok: false, code: 3, reason: 'CLAIM_GRANT_CHANGED' };
  }
  if (!validSession(session) || !validSession(claim.session) || claim.session !== session)
    return { ok: false, code: 3, reason: 'CLAIM_SESSION_MISMATCH' };
  return { ok: true };
}

const dutyEntries = (ledger, seat) => (ledger.entries ?? []).filter((e) => e.seat === seat && e.mode === 'duty');
const closedIds = (mine) => new Set(mine.filter((e) => e.result === 'done' || e.result === 'failed').map((e) => e.commentId));

// RN-INFRA-009 initial operational contract. A CLAUDE compliance dispatch is a draft-only
// product suspension, not permission to deploy, log in, change money or execute arbitrary instructions.
export function complianceScope(comment, p) {
  if (p.kind !== 'storefront-compliance') return { ok: true };
  const lines = liveLines(comment.body).filter((l) => l.trim());
  const rest = lines.filter((l) => !/^\s*【NOVA｜DISPATCH｜/.test(l) && !/^\s*RN-DISPATCH\s*\|/.test(l));
  const ref = rest.filter((l) => /^ref-comment: [1-9]\d{5,}$/.test(l));
  const product = rest.filter((l) => /^product: RS-\d{4}$/.test(l));
  if (p.seat !== 'CLAUDE' || !/^RN-SELECT-(?:SAFETY-)?\d{3,4}$/.test(p.taskId)
      || rest.length !== 4 || ref.length !== 1 || product.length !== 1
      || rest.filter((l) => l === 'target: RN-SELECT').length !== 1
      || rest.filter((l) => l === 'operation: suspend-product').length !== 1) {
    return { ok: false, code: 7, reason: 'INVALID_COMPLIANCE_SCOPE', eventId: p.eventId };
  }
  return { ok: true, operation: 'suspend-product', productId: product[0].slice(9), refComment: ref[0].slice(13) };
}

function dutyBaseChecks(ledger, comment, inbox, { now, seat }, grant) {
  const p = baseChecks(ledger, comment, inbox, { now, seat, kinds: grant.kinds, mode: 'duty' });
  if (!p.ok) return p;
  const scope = complianceScope(comment, p);
  if (!scope.ok) return scope;
  const outreach = outreachScope(comment, p, grant);
  if (!outreach.ok) return outreach;
  const social = socialScope(comment,p,grant);
  if (!social.ok) return social;
  const art = artScope(comment, p, grant);
  if (!art.ok) return art;
  const dev = claudeStandingScope(comment, p, grant);
  return dev.ok ? { ...p, ...scope, ...outreach, ...social, ...art, ...dev } : dev;
}

export function decideDuty(ledger, comment, inbox, { now, seat }, grant) {
  const s = dutyState(grant, seat, now);
  if (!s.open) return s;
  const p = dutyBaseChecks(ledger, comment, inbox, { now, seat }, grant);
  if (!p.ok) return p;
  // A standing grant only answers dispatches posted after it became active: a dispatch queued while the seat was
  // revoked (or under an earlier generation) must not come back to life when a new grant is issued (stale, silent).
  if (grant.mode === 'standing') {
    const posted = Date.parse(comment?.created_at);
    if (!Number.isFinite(posted) || posted < Date.parse(grant.activates)) return { ok: false, code: 6, reason: 'BEFORE_GRANT', eventId: p.eventId };
  }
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
  if (!validSession(session)) return { ok: false, code: 3, reason: 'SESSION_REQUIRED' };
  const base = { at: now, seat, mode: 'duty', grant: grant.approval, grantFingerprint: grantFingerprint(grant), session, note };
  const add = (e) => ({ ok: true, code: 0, ledger: { entries: [...entries, { ...base, ...e }] } });
  if (result === 'claimed') {
    const d = decideDuty(ledger, comment, inbox, { now, seat }, grant);
    if (!d.ok) return d;
    return add({ result, commentId: d.commentId, eventId: d.eventId, taskId: d.taskId, kind: d.kind, retry: d.retry, ...(d.operation ? { operation: d.operation, ...(d.productId ? {productId:d.productId} : {}), ...(d.channel ? {channel:d.channel} : {}), ...(d.subject ? {subject:d.subject} : {}), ...(d.base ? {base:d.base} : {}), refComment: d.refComment } : {}) });
  }
  if (result === 'done' || result === 'failed') {
    const mine = dutyEntries(ledger, seat);
    const claim = mine.find((e) => e.result === 'claimed' && e.commentId === comment?.id);
    if (!claim) return { ok: false, code: 2, reason: 'NO_CLAIM' };
    const binding = claimBinding(claim, grant, session, now);
    if (!binding.ok) return binding;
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
    const d = dutyBaseChecks(ledger, comment, inbox, { now, seat }, grant);
    if (d.code !== 7) return { ok: false, code: d.code === 0 ? 2 : d.code, reason: d.code === 0 ? 'NOT_INVALID' : d.reason };
    return add({ result, commentId: comment.id, eventId: d.eventId ?? null, taskId: null, note: d.reason });
  }
  return { ok: false, code: 2, reason: 'USAGE' };
}

// Revalidate a live claim before a worker makes a draft-side effect. A renewed grant cannot
// silently inherit an earlier claim. The CLI reads the ledger and STOP from GitHub first.
export function authorizeClaim(ledger, commentId, seat, now, grant, session) {
  const s = dutyState(grant, seat, now);
  if (!s.open) return s;
  const mine = dutyEntries(ledger, seat);
  const c = mine.find((e) => e.result === 'claimed' && e.commentId === commentId);
  if (!c) return { ok: false, code: 3, reason: 'NO_CLAIM' };
  const binding = claimBinding(c, grant, session, now);
  if (!binding.ok) return binding;
  if (closedIds(mine).has(commentId)) return { ok: false, code: 3, reason: 'CLAIM_CLOSED' };
  const age = Date.parse(now) - Date.parse(c.at);
  if (!Number.isFinite(age) || age < 0 || age >= (TASK_MAX_MIN - DUTY_WRITE_MARGIN_MIN) * 60_000) {
    return { ok: false, code: 3, reason: 'TASK_TIME_LIMIT' };
  }
  return { ok: true, code: 0, reason: 'CLAIM_OPEN', eventId: c.eventId, taskId: c.taskId, kind: c.kind, productId: c.productId, channel: c.channel, subject: c.subject, refComment: c.refComment,
    ...(c.base ? { base: c.base, workBranch: workBranch(c.eventId) } : {}) };
}

// Coordinator relay validates durable completed draft handoff against the current canonical grant.
// This does not grant the coordinator the worker's session; it checks recorded equal sessions.
// Relay still must verify private draft commit, seller, sender, reservation, STOP and live provider capability.
export function authorizeOutreachHandoff(ledger, eventId, now, grant) {
  const state = dutyState(grant, 'MAYA', now);
  if (!state.open || !grant.kinds.includes(OUTREACH_KIND)) return {ok:false, reason:'OUTREACH_GRANT_CLOSED'};
  if (!Array.isArray(ledger?.entries)) return {ok:false, reason:'LEDGER_UNREADABLE'};
  const same = dutyEntries(ledger,'MAYA').filter(e=>e.eventId===eventId);
  const claims = same.filter(e=>e.result==='claimed');
  const done = same.filter(e=>e.result==='done');
  if (claims.length!==1 || done.length!==1 || same.some(e=>e.result==='failed')) return {ok:false,reason:'HANDOFF_INCOMPLETE'};
  const c=claims[0], d=done[0];
  if (c.kind!==OUTREACH_KIND || d.kind!==OUTREACH_KIND || c.commentId!==d.commentId ||
      c.taskId!==d.taskId || c.refComment!==OUTREACH_APPROVAL || c.operation!=='prepare-photo-rights-request' ||
      c.grantFingerprint!==d.grantFingerprint || d.grant!==grant.approval || c.session!==d.session ||
      !claimBinding(c, grant, d.session, now).ok || !strictIso(d.at) || Date.parse(d.at)<Date.parse(c.at) ||
      Date.parse(d.at)>Date.parse(now) || Date.parse(d.at)-Date.parse(c.at)>TASK_MAX_MIN*60000 ||
      d.note!=='maya/'+eventId) return {ok:false,reason:'HANDOFF_BINDING_MISMATCH'};
  return {ok:true,kind:c.kind,productId:c.productId,eventId,grantFingerprint:c.grantFingerprint,privateBranch:d.note};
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

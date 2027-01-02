// RN OWNER CENTER V1.0 — read-only projection (pure; no I/O). Runs in Node (tests, collector) and the browser.
// Input: the raw sources github.mjs collected (or a TEST fixture). Output: one snapshot the UI renders.
//
// Rules this file enforces (RN-OFFICE-002-PLAN.md):
// - Nothing is inferred from silence or prose. No evidence → 'unknown'; a source that failed → 'unavailable'.
// - Work state and STOP/authorisation are separate fields. STOP wins over any grant; a revoked, expired or not yet
//   active grant never authorises; an unreadable source makes authorisation 'unknown' (never 'authorized').
// - Event-driven seats are not "offline" because no heartbeat arrived; liveness is reported as how they are woken.
// - Unknown / not connected is never shown as numeric zero. Targets are not achievements.
// - The snapshot carries structured fields only (ids, states, times, public links), never comment text, so it
//   cannot carry business copy, links or private material. assertPublicSafe() checks that before anything ships.
import { parseEvents, liveLines, declaredAuthor, TASK_ID, EVENT_ID } from '../../../infra/rnstatus.mjs';

export const SCHEMA = 'rn-owner-center/1';
export const SEATS = ['NOVA', 'CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE'];
export const OWNERS = ['ZHENJIFRUIT'];
export const CANON_BRANCH = 'rn-pilot/intake-001';
export const LEDGER_BRANCH = 'rn-pilot/dispatch-001';
export const STALE_MIN = 15;           // a snapshot older than this is labelled stale
export const DISPATCH_WINDOW_MIN = 30; // the guard refuses dispatches older than this (protocol MAX_AGE_MIN)
export const TASK_MAX_MIN = 60;        // duty task budget (duty.mjs TASK_MAX_MIN)
export const DUTY_MAX_DAYS = 7;
export const DUTY_WRITE_MARGIN_MIN = 5;
// Mirrors dispatch/duty.mjs DUTY_KINDS / DUTY_DAILY_TASKS: a seat without an entry can never hold a duty grant.
export const DUTY_KINDS = { MAYA: ['product-research', 'copy-assets', 'marketing-plan', 'data-analysis'] };
export const DUTY_DAILY_TASKS = { MAYA: 4, CLAUDE: 20 };
// Standing grants (mode "standing", expires null, generation, exact Owner approval). Display only: the guard decides.
// Kinds mirror the guard's STANDING whitelists exactly (duty.mjs STANDING); a kind outside them is BAD_GRANT, never authorised.
export const STANDING_GRANTS = {
  CLAUDE: { approval: '8277137436', kinds: ['ack-smoke', 'dev-task'], maxDaily: 20 },
  MAYA: { approval: '8273459174', kinds: ['merchant-outreach', 'social-draft', 'character-design', 'interior-design', 'visual-assets', 'svg-artwork', '3d-scene'], maxDaily: 8 },
};
export const EXPIRY_WARN_H = 24;
export const BOARD_ACK_OPEN_H = 24;  // a board-only ACK (no ledger) older than this without a closing receipt is not "in progress"
export const RN_SELECT_TARGET = 100;
// How each seat is really reached today (mirrors dispatch/protocol.mjs ROUTES; liveness is never a heartbeat age).
export const ROUTES = {
  NOVA: { mode: 'manual', label: '手動（Owner 開啟對話）', guarded: false },
  CLAUDE: { mode: 'wake', label: '事件喚醒（[RN-INBOX] CLAUDE 留言）', guarded: true },
  CODEX: { mode: 'relay', label: '由 PR 留言請求審查', guarded: false },
  MAYA: { mode: 'wake', label: '事件喚醒（[RN-INBOX] MAYA 留言）', guarded: true },
  DOT: { mode: 'none', label: '未接入（無可驗證管道）', guarded: false },
  MUSE: { mode: 'none', label: '未接入（無可驗證管道，無心跳不代表離線）', guarded: false },
};
const STANDING_KEYS = ['seat', 'approvedBy', 'approval', 'activates', 'expires', 'kinds', 'dailyTasks', 'revoked', 'mode', 'generation'];
const GRANT_KEYS = ['seat', 'approvedBy', 'approval', 'activates', 'expires', 'kinds', 'dailyTasks', 'revoked'];
const GLOBAL_STOPS = { [CANON_BRANCH]: ['intake/STOP'], [LEDGER_BRANCH]: ['dispatch/STOP', 'intake/STOP', 'pilot/STOP'] };
const LEDGER_STATE = { claimed: 'claimed', done: 'completed', rejected: 'rejected', failed: 'failed', blocked: 'blocked', quota: 'blocked' };
const VERB_STATE = { ACK: 'claimed', DONE: 'completed', NACK: 'rejected', BLOCKED: 'blocked', FAILED: 'failed' };
const DISPATCH_RE = new RegExp(String.raw`^\s*RN-DISPATCH\s*\|\s*(${EVENT_ID})\s*\|\s*([A-Z]+)\s*\|\s*([a-z0-9-]+)\s*\|\s*(${TASK_ID})\s*$`);
const APPROVAL_RE = /^\s*RN-APPROVAL\s*\|\s*([A-Z0-9][A-Z0-9-]{2,40})\s*\|\s*(REQUESTED|APPROVED|DENIED|WITHDRAWN)\s*\|\s*([A-Z]+)\s*$/;
const TASK_RE = new RegExp(String.raw`^${TASK_ID}$`);
const KIND_RE = /^[a-z0-9-]{1,40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export const strictIso = (s) => {
  if (typeof s !== 'string' || !ISO_RE.test(s)) return null;
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 19) === s.slice(0, 19) ? t : null; // rejects 2026-02-30 roll-over
};
export const projectOf = (taskId) => (/^(RN(?:101)?-[A-Z]+-\d{3,4})/.exec(taskId ?? '') ?? [])[1] ?? null;
// A snapshot (or cache) must list all six seats in order; an older five-seat cache is never shown as the current team.
export const hasAllSeats = (s) => Array.isArray(s?.team) && s.team.length === SEATS.length && SEATS.every((x, i) => s.team[i]?.seat === x);
const later = (a, b) => (!a ? b : !b ? a : (a.at >= b.at ? a : b));
const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000;

// A metric is a number only when a verified source supplied it; otherwise its status says why it is missing.
export const metric = (status, value = null, extra = {}) => ({ status, value: status === 'value' ? value : null, ...extra });

// Mirrors dispatch/duty.mjs dutyState (the guard stays authoritative; this only displays it).
export function grantState(g, seat, nowIso) {
  const now = Date.parse(nowIso);
  if (g == null) return { open: false, reason: 'NO_GRANT' };
  if (typeof g !== 'object' || Array.isArray(g)) return { open: false, reason: 'BAD_GRANT' };
  const keys = Object.keys(g);
  const standing = g.mode === 'standing';
  const expected = standing ? STANDING_KEYS : GRANT_KEYS;
  if (keys.length !== expected.length || !expected.every((k) => keys.includes(k))) return { open: false, reason: 'BAD_GRANT' };
  if (g.revoked !== false) return { open: false, reason: 'REVOKED' };
  const std = standing && Object.hasOwn(STANDING_GRANTS, seat) ? STANDING_GRANTS[seat] : null;
  const allowed = standing ? std?.kinds : DUTY_KINDS[seat];
  const approvalOk = (typeof g.approval === 'string' || typeof g.approval === 'number') && /^\d{6,}$/.test(String(g.approval));
  if (!allowed || g.seat !== seat || g.approvedBy !== 'NOVA' || !approvalOk) return { open: false, reason: 'BAD_GRANT' };
  if (standing && (String(g.approval) !== std.approval || g.expires !== null || typeof g.generation !== 'string' || !/^[a-f0-9]{32}$/.test(g.generation))) return { open: false, reason: 'BAD_GRANT' };
  if (!Array.isArray(g.kinds) || !g.kinds.length || !g.kinds.every((k) => typeof k === 'string' && allowed.includes(k)) || new Set(g.kinds).size !== g.kinds.length) return { open: false, reason: 'BAD_GRANT' };
  const cap = standing ? std.maxDaily : DUTY_DAILY_TASKS[seat];
  if (!Number.isInteger(g.dailyTasks) || g.dailyTasks < 1 || g.dailyTasks > cap) return { open: false, reason: 'BAD_GRANT' };
  const a = strictIso(g.activates);
  if (a == null) return { open: false, reason: 'BAD_GRANT' };
  let e = Infinity;
  if (!standing) {
    e = strictIso(g.expires);
    if (e == null || !(e > a) || e - a > DUTY_MAX_DAYS * 86400_000) return { open: false, reason: 'BAD_GRANT' };
  }
  if (!Number.isFinite(now)) return { open: false, reason: 'BAD_CLOCK' };
  if (now < a) return { open: false, reason: 'NOT_YET_ACTIVE' };
  if (now >= e - DUTY_WRITE_MARGIN_MIN * 60000) return { open: false, reason: 'EXPIRED' };
  return { open: true, reason: 'OPEN', mode: standing ? 'standing' : 'legacy' };
}

const okTree = (src, branch) => src.trees?.[branch]?.ok === true && Array.isArray(src.trees[branch].paths);

// STOP is reported on its own: which switches exist, from which branch. Unreadable branch → unknown.
export function stopState(src, seat) {
  const files = [];
  let unknown = false;
  for (const branch of [CANON_BRANCH, LEDGER_BRANCH]) {
    if (!okTree(src, branch)) { unknown = true; continue; }
    const paths = new Set(src.trees[branch].paths);
    for (const f of GLOBAL_STOPS[branch]) if (paths.has(f)) files.push({ branch, path: f, scope: 'global' });
    const seatFile = branch === CANON_BRANCH ? `intake/STOP-${seat}` : `dispatch/STOP-${seat}`;
    if (paths.has(seatFile)) files.push({ branch, path: seatFile, scope: 'seat' });
  }
  const global = files.some((f) => f.scope === 'global');
  const seatStop = files.some((f) => f.scope === 'seat');
  // A STOP we did see is certain even if another branch was unreadable; "no STOP" needs every branch.
  const state = global ? 'stopped_global' : seatStop ? 'stopped_seat' : unknown ? 'unknown' : 'clear';
  return { state, files };
}

export function authState(src, seat, nowIso) {
  if (!ROUTES[seat].guarded) return { state: 'not_applicable', reason: 'NO_GUARDED_ROUTE' };
  // The guard reads STOP and grants from both branches; without both, no verdict is given (never 'authorized').
  if (!okTree(src, CANON_BRANCH) || !okTree(src, LEDGER_BRANCH)) return { state: 'unknown', reason: 'SOURCE_UNAVAILABLE' };
  const paths = new Set(src.trees[CANON_BRANCH].paths);
  if (paths.has(`duty/${seat}.json`)) {
    const g = src.grants?.[seat];
    if (!g || g.ok !== true) return { state: 'unknown', reason: 'GRANT_UNREADABLE' };
    const st = grantState(g.grant, seat, nowIso);
    // Only validated scalars leave this function: a malformed grant must not carry arbitrary content to the snapshot.
    const gg = g.grant && typeof g.grant === 'object' && !Array.isArray(g.grant) ? g.grant : {};
    const okA = strictIso(gg.activates) != null;
    const okE = strictIso(gg.expires) != null; // standing grants: expires is null, which is shown as no expiry, never as a date
    const okP = typeof gg.approval === 'string' || typeof gg.approval === 'number' ? /^\d{6,}$/.test(String(gg.approval)) : false;
    const view = okA || okE || okP ? { approval: okP ? String(gg.approval) : null, activates: okA ? gg.activates : null, expires: okE ? gg.expires : null } : null;
    const gmode = gg.mode === 'standing' ? 'standing' : 'legacy';
    return st.open ? { state: 'authorized', mode: 'duty', reason: st.reason, grant: view, grantMode: gmode } : { state: 'not_authorized', mode: 'duty', reason: st.reason, grant: view, grantMode: gmode };
  }
  // No grant: the guard falls back to the test window, which is evaluated only by the guard itself.
  if (!okTree(src, LEDGER_BRANCH)) return { state: 'unknown', reason: 'SOURCE_UNAVAILABLE' };
  if (new Set(src.trees[LEDGER_BRANCH].paths).has('dispatch/WINDOW.json')) return { state: 'unknown', mode: 'window', reason: 'WINDOW_PRESENT_NOT_EVALUATED' };
  return { state: 'not_authorized', reason: 'NO_GRANT' };
}

// Dispatches: NOVA-headed comments on a seat's own [RN-INBOX] issue, one RN-DISPATCH line, owner account.
export function parseDispatches(inboxes) {
  const out = [];
  const flags = [];
  for (const issue of inboxes ?? []) {
    const m = /^\[RN-INBOX\] ([A-Z]+)$/.exec(issue.title ?? '');
    if (!m || !SEATS.includes(m[1])) continue;
    for (const c of issue.comments ?? []) {
      if (!OWNERS.includes(c.user?.login) || !/^\s*【NOVA｜DISPATCH｜/.test(c.body ?? '')) continue;
      const lines = liveLines(c.body).map((l) => DISPATCH_RE.exec(l)).filter(Boolean);
      if (lines.length !== 1) { flags.push({ kind: 'DISPATCH_UNPARSEABLE', url: c.html_url, at: c.created_at }); continue; }
      const [, eventId, seat, kind, taskId] = lines[0];
      if (seat !== m[1]) { flags.push({ kind: 'DISPATCH_WRONG_INBOX', url: c.html_url, at: c.created_at, eventId }); continue; }
      out.push({ eventId, seat, kind, taskId, at: c.created_at, url: c.html_url, commentId: c.id, edited: (c.updated_at ?? c.created_at) !== c.created_at });
    }
  }
  return { dispatches: out, flags };
}

// Owner approvals come only from structured lines; prose never counts as a request or an approval.
export function parseApprovals(comments) {
  const byId = new Map();
  let seen = 0;
  for (const c of comments ?? []) {
    if (!OWNERS.includes(c.user?.login)) continue;
    for (const line of liveLines(c.body)) {
      const m = APPROVAL_RE.exec(line);
      if (!m) continue;
      seen++;
      const rec = { id: m[1], state: m[2], by: m[3], at: c.created_at, url: c.html_url };
      byId.set(m[1], later(byId.get(m[1]), rec));
    }
  }
  return { seen, latest: [...byId.values()] };
}

// RN-OFFICE-010: NOVA's relay of DOT / MUSE source reports (board #2). One strict line per report:
//   RN-REPORT | RN101-RES-NNN | DOT | SOURCE_READ | YYYY-MM-DDTHH:mm:ssZ | page      (RES ↔ DOT, BIZ ↔ MUSE)
// It records that NOVA READ a source report at that source time. It is a self-declared history record: never an ACK,
// CLAIM or heartbeat, never "working", never a ledger write. Only the owner account with a NOVA heading is read; the
// source time must be strict UTC (no fraction) and not later than the comment itself. Page ids, private URLs and report
// text are never part of the snapshot: only the report id, the two times and the public board comment link.
export const RELAY_SEATS = { RES: 'DOT', BIZ: 'MUSE' };
const RELAY_LINE = /^\s*RN-REPORT\b/;
const RELAY_RE = /^\s*RN-REPORT\s*\|\s*(RN101-(RES|BIZ)-\d{3})\s*\|\s*(DOT|MUSE)\s*\|\s*SOURCE_READ\s*\|\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s*\|\s*page\s*$/;
export function parseRelay(comments) {
  const flags = [];
  const seen = new Set();
  const best = {};
  for (const c of comments ?? []) {
    const lines = liveLines(c.body).filter((l) => RELAY_LINE.test(l));
    if (!lines.length) continue;
    const ref = { url: c.html_url ?? null, at: c.created_at ?? null };
    if (!OWNERS.includes(c.user?.login) || declaredAuthor(c.body) !== 'NOVA') { flags.push({ kind: 'RELAY_UNTRUSTED_AUTHOR', ...ref }); continue; }
    const postedMs = strictIso(c.created_at);
    for (const line of lines) {
      const m = RELAY_RE.exec(line);
      if (!m) { flags.push({ kind: 'RELAY_UNPARSEABLE', ...ref }); continue; }
      const [, taskId, prefix, seat, sourceAt] = m;
      if (RELAY_SEATS[prefix] !== seat) { flags.push({ kind: 'RELAY_SEAT_MISMATCH', ...ref }); continue; }
      const srcMs = strictIso(sourceAt);
      if (srcMs == null) { flags.push({ kind: 'RELAY_BAD_TIME', ...ref }); continue; }
      if (postedMs == null || srcMs > postedMs) { flags.push({ kind: 'RELAY_FUTURE_TIME', ...ref }); continue; }
      const key = `${seat}|${taskId}|${sourceAt}`;
      if (seen.has(key)) { flags.push({ kind: 'RELAY_DUPLICATE', ...ref }); continue; }
      seen.add(key);
      const rec = { seat, taskId, sourceAt, postedAt: c.created_at, url: c.html_url ?? null, ms: srcMs };
      // An older source time never replaces a newer one, whatever the comment order.
      if (!best[seat] || rec.ms > best[seat].ms) best[seat] = rec;
    }
  }
  const count = (seat) => [...seen].filter((k) => k.startsWith(`${seat}|`)).length;
  const out = {};
  for (const seat of ['DOT', 'MUSE']) {
    const b = best[seat];
    out[seat] = b ? { status: 'read', taskId: b.taskId, sourceAt: b.sourceAt, postedAt: b.postedAt, url: b.url, reports: count(seat), kind: 'SOURCE_READ', selfDeclared: true } : { status: 'none' };
  }
  return { relay: out, flags };
}
export const relayOf = (src) => {
  if (!src.board?.ok || !Array.isArray(src.board.comments)) return { relay: { DOT: { status: 'unavailable' }, MUSE: { status: 'unavailable' } }, flags: [] };
  return parseRelay(src.board.comments);
};

function validLedger(src) {
  const l = src.ledger;
  return l?.ok === true && l.data && typeof l.data === 'object' && Array.isArray(l.data.entries);
}

const TERMINAL_STATES = ['completed', 'rejected', 'failed', 'blocked'];
const PHASE = { pending: 'waiting', claimed: 'working', completed: 'completed', rejected: 'rejected', failed: 'failed', blocked: 'blocked', unknown: 'unknown' };
// RN-OFFICE-010: per event, the three real moments — dispatch comment, ledger claim, ledger terminal record — each with its
// own UTC time and source link. 'known' = a record exists; 'absent' = the source was read and has none; 'unknown' = the
// source could not be read. A terminal state is not a review and not a deployment; only a live (not yet closed, not
// timed out) ledger claim is 'working'. Nothing is inferred from a self-declared line.
function timelineOf(e, state, { ledgerOk, inboxOk, ledgerUrl }) {
  const none = (ok) => ({ status: ok ? 'absent' : 'unknown', at: null, url: null });
  const dispatch = e.dispatch ? { status: 'known', at: e.dispatch.at, url: e.dispatch.url } : none(inboxOk);
  const claims = e.ledger.filter((x) => x.result === 'claimed').sort((a, b) => (a.at < b.at ? -1 : 1));
  const claimed = claims.length ? { status: 'known', at: claims[0].at, url: ledgerUrl } : none(ledgerOk);
  const fin = e.ledger.filter((x) => TERMINAL_STATES.includes(LEDGER_STATE[x.result])).reduce(later, null);
  const terminal = fin ? { status: 'known', at: fin.at, url: ledgerUrl, state: LEDGER_STATE[fin.result] } : none(ledgerOk);
  return { dispatch, claimed, terminal, phase: PHASE[state] ?? 'unknown', working: state === 'claimed' && claimed.status === 'known' && terminal.status !== 'known' };
}

// RN-OFFICE-011: what a DONE receipt itself states, field by field with strict shapes (numbers, a PR number, a commit id).
// Anything else on the line is ignored. Self-declared by the seat, so every display says 回報（自述）.
export function parseResult(line) {
  const out = {};
  for (const part of String(line ?? '').split('|').slice(3).map((x) => x.trim())) {
    let m;
    if ((m = /^tests (\d{1,5})\/(\d{1,5})$/.exec(part))) { out.testsPass = Number(m[1]); out.testsTotal = Number(m[2]); }
    else if ((m = /^PR #(\d{1,6}) head ([0-9a-f]{40})$/.exec(part))) { out.pr = Number(m[1]); out.head = m[2]; }
    else if ((m = /^CODEX clean(?: fix rounds (\d{1,2}))?$/.exec(part))) { out.codexClean = true; out.fixRounds = m[1] == null ? null : Number(m[1]); }
    else if ((m = /^files (\d{1,4})$/.exec(part))) out.files = Number(m[1]);
  }
  return Object.keys(out).length ? out : null;
}

// One record per dispatch event (ledger first, it is what the guard wrote), plus board-only receipts for tasks
// that predate the ledger. Retries share a task id with a new event id; duplicates of one event collapse.
export function buildTasks(src, nowIso) {
  const flags = [];
  const { dispatches, flags: df } = parseDispatches(src.inboxes?.ok ? src.inboxes.issues : []);
  flags.push(...df);
  const board = src.board?.ok && Array.isArray(src.board.comments) ? parseEvents(src.board.comments, { owners: OWNERS }) : null;
  const ledgerOk = validLedger(src);
  // Only well-formed scalar fields are accepted: anything else in the ledger never reaches the snapshot.
  const entries = ledgerOk ? src.ledger.data.entries.filter((e) => e && typeof e === 'object' && typeof e.eventId === 'string' && /^D-\d{8}-\d{3}$/.test(e.eventId)
    && SEATS.includes(e.seat) && typeof e.result === 'string' && LEDGER_STATE[e.result] && typeof e.at === 'string' && strictIso(e.at.replace(/\.\d+Z$/, 'Z')) != null
    && (e.taskId == null || (typeof e.taskId === 'string' && TASK_RE.test(e.taskId))) && (e.kind == null || (typeof e.kind === 'string' && KIND_RE.test(e.kind)))) : [];
  if (ledgerOk && entries.length !== src.ledger.data.entries.length) flags.push({ kind: 'LEDGER_ENTRIES_IGNORED', count: src.ledger.data.entries.length - entries.length });
  const events = new Map();
  const ev = (id) => { if (!events.has(id)) events.set(id, { eventId: id, seat: null, taskId: null, kind: null, dispatch: null, ledger: [], receipts: [] }); return events.get(id); };
  for (const d of dispatches) {
    const e = ev(d.eventId);
    if (e.dispatch) { flags.push({ kind: 'DUPLICATE_DISPATCH_EVENT', eventId: d.eventId, url: d.url }); continue; }
    Object.assign(e, { seat: d.seat, taskId: d.taskId, kind: d.kind, dispatch: d });
  }
  for (const x of entries) {
    const e = ev(x.eventId);
    // An entry must describe the same seat and (when it names one) the same task as the event it joins.
    if ((e.seat && x.seat !== e.seat) || (e.taskId && x.taskId && x.taskId !== e.taskId)) { flags.push({ kind: 'LEDGER_IDENTITY_CONFLICT', eventId: x.eventId }); continue; }
    e.seat ??= x.seat; e.taskId ??= x.taskId ?? null; e.kind ??= x.kind ?? null;
    const dup = e.ledger.some((y) => y.result === x.result && y.at === x.at);
    if (!dup) e.ledger.push({ result: x.result, at: x.at, seat: x.seat });
  }
  // Board receipts naming an event (NACK) or carrying "event D-…" attach to that event; others stay per task.
  const boardOnly = new Map();
  const bodyOf = new Map((board ? src.board.comments : []).map((c) => [c.id, c.body]));
  const fullLine = (r) => liveLines(bodyOf.get(r.comment_id)).find((l) => l.trim().slice(0, 200) === r.line) ?? r.line; // parseEvents keeps 200 characters
  for (const r of board?.receipts ?? []) {
    if (!r.consistent) continue;
    const evId = /^D-\d{8}-\d{3}$/.test(r.task) ? r.task : (/\bevent (D-\d{8}-\d{3})\b/.exec(r.line) ?? [])[1];
    const rec = { verb: r.verb, at: r.at, url: r.url, identity: r.identity, seat: r.seat, result: r.verb === 'DONE' ? parseResult(fullLine(r)) : null };
    if (evId && events.has(evId)) {
      const e = events.get(evId);
      // Same seat, and either the line names the event itself (NACK of a refused dispatch) or the event's task.
      const sameTask = r.task === evId || !e.taskId || r.task === e.taskId;
      if (r.seat !== e.seat || !sameTask) { flags.push({ kind: 'RECEIPT_IDENTITY_CONFLICT', eventId: evId, url: r.url }); continue; }
      e.receipts.push(rec); continue;
    }
    if (evId) { const e = ev(evId); e.seat ??= r.seat; e.receipts.push(rec); continue; }
    const key = `${r.task}|${r.seat}`;
    if (!boardOnly.has(key)) boardOnly.set(key, { taskId: r.task, seat: r.seat, receipts: [] });
    boardOnly.get(key).receipts.push(rec);
  }
  const tasks = [];
  for (const e of events.values()) {
    const lastL = e.ledger.reduce(later, null);
    const lastR = e.receipts.reduce(later, null);
    let state = 'unknown';
    let note = '';
    let at = e.dispatch?.at ?? null;
    let url = e.dispatch?.url ?? null;
    if (lastL) {
      state = LEDGER_STATE[lastL.result]; at = lastL.at;
      if (state === 'claimed' && minutes(lastL.at, nowIso) > TASK_MAX_MIN) { state = 'unknown'; note = `已接單超過 ${TASK_MAX_MIN} 分鐘未結案`; }
    } else if (e.dispatch) {
      if (!ledgerOk) note = '帳本無法讀取，無法確認是否已接單';
      else if (minutes(e.dispatch.at, nowIso) <= DISPATCH_WINDOW_MIN) { state = 'pending'; note = '已派工，等待接單'; }
      else note = `派工超過 ${DISPATCH_WINDOW_MIN} 分鐘無帳本紀錄（無法再接單）`;
    } else if (lastR) {
      // An event is confirmed only by the ledger: a public receipt alone (dispatch source down or missing) is unknown.
      at = lastR.at; url = lastR.url; note = `看板回執 ${lastR.verb}（自述），帳本沒有此事件紀錄`;
    }
    if (lastR) url = lastR.url;
    // Pairing checks: the public receipt and the ledger must agree.
    const finalL = lastL && ['completed', 'rejected', 'failed'].includes(LEDGER_STATE[lastL.result]);
    if (finalL && (!lastR || VERB_STATE[lastR.verb] !== LEDGER_STATE[lastL.result])) flags.push({ kind: 'LEDGER_WITHOUT_PUBLIC_RECEIPT', eventId: e.eventId });
    if (lastR && ledgerOk && !lastL) flags.push({ kind: 'RECEIPT_WITHOUT_LEDGER', eventId: e.eventId, url: lastR.url });
    if (lastR && lastL && VERB_STATE[lastR.verb] === 'completed' && LEDGER_STATE[lastL.result] !== 'completed') flags.push({ kind: 'DONE_RECEIPT_LEDGER_MISMATCH', eventId: e.eventId, url: lastR.url });
    const timeline = timelineOf(e, state, { ledgerOk, inboxOk: src.inboxes?.ok === true, ledgerUrl: `https://github.com/${src.repo}/blob/${LEDGER_BRANCH}/dispatch/ledger.json` });
    // Results are shown only when the ledger also closed the event as completed.
    const done = state === 'completed' ? e.receipts.filter((r) => r.verb === 'DONE').reduce(later, null) : null;
    const result = done?.result ? { ...done.result, url: done.url } : null;
    tasks.push({ review: 'not_verified', timeline, result, eventId: e.eventId, taskId: e.taskId, project: projectOf(e.taskId), seat: e.seat, kind: e.kind, state, note, at, url, source: lastL ? 'ledger' : e.dispatch ? 'dispatch' : 'board', dispatchUrl: e.dispatch?.url ?? null, dispatchAt: e.dispatch?.at ?? null });
  }
  for (const b of boardOnly.values()) {
    const lastR = b.receipts.reduce(later, null);
    let state = VERB_STATE[lastR.verb];
    let note = '僅有看板回執（自述）';
    if (state === 'claimed' && minutes(lastR.at, nowIso) > BOARD_ACK_OPEN_H * 60) { state = 'unknown'; note = `看板 ACK 超過 ${BOARD_ACK_OPEN_H} 小時沒有結案回執（自述）`; }
    tasks.push({ review: 'not_verified', eventId: null, taskId: b.taskId, project: projectOf(b.taskId), seat: b.seat, kind: null, timeline: null, state, note, at: lastR.at, url: lastR.url, source: 'board', dispatchUrl: null, dispatchAt: null });
  }
  // Attempts: the same task id dispatched under several event ids is a retry, not several tasks.
  const attempts = new Map();
  for (const t of tasks) if (t.eventId && t.taskId) attempts.set(`${t.taskId}|${t.seat}`, (attempts.get(`${t.taskId}|${t.seat}`) ?? 0) + 1);
  for (const t of tasks) t.attempts = t.eventId && t.taskId ? attempts.get(`${t.taskId}|${t.seat}`) : 1;
  tasks.sort((a, b) => (a.at ?? '') < (b.at ?? '') ? 1 : -1);
  return { tasks, flags, board, ledgerOk };
}

// Whether a collection produced anything usable, and whether every source succeeded (app.js keeps the last good
// snapshot unless a new one is complete; a collection with no usable source is a failure, not "fresh" data).
export function collectionHealth(src) {
  const parts = [src?.board, src?.inboxes, src?.ledger, src?.trees?.[CANON_BRANCH], src?.trees?.[LEDGER_BRANCH]];
  const ok = parts.map((x) => x?.ok === true);
  // Every grant file the canonical tree lists must also have been read, or authorisation is incomplete.
  const grantsOk = !okTree(src ?? {}, CANON_BRANCH) || src.trees[CANON_BRANCH].paths
    .filter((p) => /^duty\/[A-Z]+\.json$/.test(p)).every((p) => src.grants?.[p.slice(5, -5)]?.ok === true);
  return { any: ok.some(Boolean), all: ok.every(Boolean) && validLedger(src) && grantsOk };
}

function sourceList(src) {
  const s = [];
  const push = (id, label, x, url) => s.push({ id, label, ok: x?.ok === true, fetchedAt: x?.fetchedAt ?? null, error: x?.ok === true ? null : (x?.error ?? 'NOT_COLLECTED'), url, commit: x?.commit ?? null });
  const repo = `https://github.com/${src.repo}`;
  push('board', '任務看板 issue #2', src.board, `${repo}/issues/2`);
  push('inboxes', '派工收件匣 [RN-INBOX]', src.inboxes, `${repo}/issues?q=%5BRN-INBOX%5D`);
  push('ledger', `派工帳本 ${LEDGER_BRANCH}`, src.ledger?.ok && !validLedger(src) ? { ok: false, error: 'INVALID_PAYLOAD' } : src.ledger, `${repo}/blob/${LEDGER_BRANCH}/dispatch/ledger.json`);
  push('canon', `STOP／授權 ${CANON_BRANCH}`, src.trees?.[CANON_BRANCH], `${repo}/tree/${CANON_BRANCH}`);
  push('tree', `STOP ${LEDGER_BRANCH}`, src.trees?.[LEDGER_BRANCH], `${repo}/tree/${LEDGER_BRANCH}`);
  s.push({ id: 'private', label: '私有業務資料（選品、收益）', ok: false, fetchedAt: null, error: 'NOT_CONNECTED', url: null, commit: null });
  return s;
}

export function project(src, nowIso) {
  if (!src || typeof src !== 'object' || typeof src.repo !== 'string') throw new Error('INVALID_SOURCES');
  if (strictIso(String(nowIso).replace(/\.\d+Z$/, 'Z')) == null) throw new Error('INVALID_NOW');
  const { tasks, flags, board } = buildTasks(src, nowIso);
  const rl = relayOf(src);
  flags.push(...rl.flags);
  const sources = sourceList(src);
  const team = SEATS.map((seat) => {
    const mine = tasks.filter((t) => t.seat === seat);
    const current = mine.find((t) => ['pending', 'claimed'].includes(t.state)) ?? mine[0] ?? null;
    const acts = [];
    for (const a of board?.activity ?? []) if (a.seat === seat) acts.push({ at: a.at, url: a.url, identity: a.identity, source: 'board' });
    for (const t of mine) if (t.source === 'ledger') acts.push({ at: t.at, url: t.url, identity: 'LEDGER', source: 'ledger' });
    const last = acts.reduce(later, null);
    return {
      seat,
      route: ROUTES[seat],
      work: current ? { state: current.state, taskId: current.taskId, eventId: current.eventId, at: current.at, url: current.url, note: current.note, timeline: current.timeline ?? null } : { state: 'unknown', note: ROUTES[seat].mode === 'none' ? '尚未接入可驗證管道，沒有可驗證的任務紀錄' : '沒有可驗證的任務紀錄' },
      open: mine.filter((t) => ['pending', 'claimed'].includes(t.state)).length,
      stop: stopState(src, seat),
      auth: authState(src, seat, nowIso),
      lastActivity: last,
      relay: rl.relay[seat] ?? null, // DOT / MUSE only: NOVA's history record of a source-report read (never activity)
    };
  });
  // Owner view.
  const ap = parseApprovals(src.board?.ok ? src.board.comments : []);
  const pendingApprovals = ap.latest.filter((a) => a.state === 'REQUESTED');
  const approvals = !src.board?.ok ? { status: 'unavailable', items: [] }
    : ap.seen === 0 ? { status: 'not_verified', items: [] }
      : { status: 'verified', items: pendingApprovals };
  const next = [];
  for (const a of pendingApprovals) next.push({ level: 'action', text: `待 Owner 批准：${a.id}（${a.by} 提出）`, url: a.url });
  for (const t of tasks.filter((x) => x.state === 'pending')) next.push({ level: 'info', text: `${t.seat} 有派工等待接單：${t.taskId ?? t.eventId}`, url: t.dispatchUrl });
  for (const t of tasks.filter((x) => x.state === 'unknown' && x.source === 'ledger')) next.push({ level: 'warn', text: `${t.seat}｜${t.taskId ?? t.eventId}：${t.note}`, url: t.url });
  for (const m of team) {
    if (m.auth.state === 'authorized' && m.auth.grant?.expires) {
      const h = (Date.parse(m.auth.grant.expires) - Date.parse(nowIso)) / 3600_000;
      if (h <= EXPIRY_WARN_H) next.push({ level: 'warn', text: `${m.seat} 值班授權將在 ${Math.max(0, Math.round(h))} 小時內到期`, url: sources.find((s) => s.id === 'canon').url });
    }
  }
  for (const m of team.filter((x) => x.auth.reason === 'GRANT_UNREADABLE')) next.push({ level: 'warn', text: `${m.seat} 值班授權檔無法讀取，授權狀態未知`, url: sources.find((x) => x.id === 'canon').url });
  for (const s of sources.filter((x) => !x.ok && x.id !== 'private')) next.push({ level: 'warn', text: `資料來源無法讀取：${s.label}（${s.error}）`, url: s.url });
  for (const f of flags.filter((x) => ['DONE_RECEIPT_LEDGER_MISMATCH', 'RECEIPT_WITHOUT_LEDGER'].includes(x.kind))) next.push({ level: 'warn', text: `回執與帳本不一致：${f.eventId}`, url: f.url ?? null });
  const globalStop = team.find((m) => m.seat === 'MAYA').stop.files.filter((f) => f.scope === 'global');
  // Projects: only verified records; RN SELECT business counts need the private adapter.
  // Project totals count each task once (task id + seat) in the state of its LATEST ATTEMPT. Attempts are ordered by
  // dispatch chronology — event ids D-YYYYMMDD-NNN are issued in order — never by last activity, so a late result
  // of an older attempt cannot hide the current retry.
  const projects = new Map();
  const latest = new Map();
  const newerAttempt = (a, b) => ((a.eventId ?? '') >= (b.eventId ?? '') ? a : b);
  for (const t of tasks) {
    const key = t.taskId ? `${t.taskId}|${t.seat}` : `event|${t.eventId}`;
    const p = t.project ?? '（未編號）';
    if (!projects.has(p)) projects.set(p, { id: p, tasks: [], events: 0 });
    projects.get(p).events++;
    latest.set(key, latest.has(key) ? newerAttempt(latest.get(key), t) : t);
  }
  for (const t of latest.values()) projects.get(t.project ?? '（未編號）').tasks.push(t);
  for (const p of projects.values()) p.tasks.sort((a, b) => ((a.at ?? '') < (b.at ?? '') ? 1 : -1));
  const notConnected = { status: 'not_connected' };
  return {
    schema: SCHEMA,
    generatedAt: nowIso,
    complete: collectionHealth(src).all, // false: some source failed; consumers must not replace a complete snapshot
    repo: src.repo,
    collectedAt: src.collectedAt ?? null,
    sources,
    owner: { approvals, next, globalStop: { known: okTree(src, CANON_BRANCH) && okTree(src, LEDGER_BRANCH), files: globalStop } },
    team,
    relay: rl.relay,
    tasks,
    projects: [...projects.values()].map((p) => ({ id: p.id, total: p.tasks.length, events: p.events, byState: p.tasks.reduce((m, t) => ({ ...m, [t.state]: (m[t.state] ?? 0) + 1 }), {}), latestAt: p.tasks[0]?.at ?? null })),
    rnSelect: { target: RN_SELECT_TARGET, candidate: notConnected, verified: notConnected, listed: notConnected, note: '選品數需經核准的私有資料路徑；目標不是成果' },
    revenue: {
      clicks: notConnected, eligibleOrders: notConnected, approvedCommission: notConnected, settled: notConnected,
      currency: null, asOf: null, note: '未接入私有收益資料：顯示「未連接」，不是 0',
    },
    flags,
  };
}

// The public build may only carry technical status. Any of these in a snapshot is a leak and fails the build.
const LEAKS = [
  [/shopee|蝦皮|affiliate|分潤連結|佣金連結/i, 'SHOP_OR_AFFILIATE'],
  [/rn-assets-private/i, 'PRIVATE_REPO'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|\bsk-[A-Za-z0-9]{20,}/, 'TOKEN'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, 'EMAIL'],
  [/(?:\+?886[-\s]?|\b0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}\b/, 'PHONE'],
];
export function assertPublicSafe(obj, repo) {
  const errs = [];
  const walk = (v, path) => {
    if (typeof v === 'string') {
      for (const [re, code] of LEAKS) if (re.test(v)) errs.push(`${code} at ${path}`);
      if (/^https?:\/\//.test(v) && !v.startsWith(`https://github.com/${repo}`)) errs.push(`FOREIGN_URL at ${path}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(obj, '$');
  if (errs.length) throw new Error(`PUBLIC_LEAK: ${errs.slice(0, 5).join('; ')}`);
  return true;
}

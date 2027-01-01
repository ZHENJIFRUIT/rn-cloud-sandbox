#!/usr/bin/env node
// RN-INFRA-006/008 dispatch guard CLI for a seat's cloud routine (REST only; GraphQL is blocked there).
//   find   --seat SEAT                                   → id of the oldest unprocessed dispatch comment
//   check  --seat SEAT --comment-id N                    → exit 0 only if it may run
//   stop   --seat SEAT                                   → exit 0 if nothing stops this seat and it is authorised, else 3
//   record --seat SEAT --comment-id N --result R [--session S] [--note T] [--push]
//          R: claimed|done|rejected|blocked (window and duty), failed|quota (duty only)
//          --push: atomic — fetch the ledger branch, decide on the fetched ledger, commit, plain push; a rejected
//          (non-fast-forward) push means someone else wrote first, so it fetches and decides again (max 4 tries).
//   work-check --seat SEAT --comment-id N               → validates this runtime's current duty claim
//   duty records and work-check use CLAUDE_CODE_REMOTE_SESSION_ID; --session cannot override it.
//   quota  --seat SEAT                                   → exit 0 if the free REST quota is above the floor, else 4
//   lint-public  --file F                                → exit 0 if F is safe for the public board, else 7
//   check-outputs --dir D --event E [--kind K]           → exit 0 if D/drafts/E/* is within the output limits, else 7
//                                                          (RN-INFRA-013: svg-artwork / 3d-scene are checked by content)
//   work-check ... --dir D                               → also checks D/drafts/<claimed event>/* for the CLAIMED kind
//   check-dev-diff --base B                              → exit 0 if HEAD's change against origin/B avoids denied paths
//                                                          (RN-INFRA-014 dev-task: no ledger, STOP, intake/, duty/, .github/), else 7
// Gate, in this order, at start, after every network call and immediately before every write:
//   1. global emergency STOP: dispatch/STOP, intake/STOP, pilot/STOP in the tree, or canonical intake/STOP on
//      rn-pilot/intake-001 (REST). Stops every seat.
//   2. seat STOP: dispatch/STOP-<SEAT> in the tree, or canonical intake/STOP-<SEAT>. Stops that seat only.
//   3. authorisation: canonical duty/<SEAT>.json present → that grant must be open (duty.mjs; never falls back);
//      absent → MAYA fails closed; other seats may use the original NOVA test window (protocol.mjs).
// Any unreadable canonical file counts as STOP (fail closed). Exit: 0 ok, 2 usage/fetch, 3 STOP or not authorised,
// 4 cap/busy/quota, 5 attempt or time cap, 6 duplicate/stale, 7 invalid (answer once), 8 not for this runner.
import { readFileSync, writeFileSync, existsSync, readdirSync, lstatSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { MAX_AGE_MIN, windowState, gatedDecide, gatedRecord } from './protocol.mjs';
import { checkDevPaths, devBaseOk } from './claude-standing.mjs';
import { dutyState, decideDuty, recordDuty, authorizeClaim, grantFingerprint, validSession, quotaOk, checkOutputs, lintPublic } from './duty.mjs';

export const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
export const CANON = 'rn-pilot/intake-001';
export const LEDGER_BRANCH = 'rn-pilot/dispatch-001';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const LEDGER = join(ROOT, 'dispatch', 'ledger.json');
export const WINDOW = join(ROOT, 'dispatch', 'WINDOW.json');
export function loadWindow(path = WINDOW) { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } }

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const ghJson = (path) => JSON.parse(sh('gh', ['api', path]));

// exists(path) → boolean; remote(path) → 'present' | 'absent' (throws on any other failure)
export function stopState({ exists = existsSync, remote, seat } = {}) {
  // pilot/STOP is the repository-wide switch (README: automation stops whenever it exists on the branch).
  if (['dispatch/STOP', 'intake/STOP', 'pilot/STOP'].some((f) => exists(join(ROOT, f)))) return { stop: true, why: 'local STOP file' };
  if (seat && exists(join(ROOT, `dispatch/STOP-${seat}`))) return { stop: true, why: `local seat STOP-${seat}` };
  const files = ['intake/STOP', ...(seat ? [`intake/STOP-${seat}`] : [])];
  for (const f of files) {
    let r;
    try { r = remote(`repos/${REPO}/contents/${f}?ref=${CANON}`); } catch { return { stop: true, why: `canonical ${f} unreadable (fail closed)` }; }
    if (r === 'present') return { stop: true, why: `canonical ${f} present` };
    if (r !== 'absent') return { stop: true, why: `canonical ${f} state unknown (fail closed)` };
  }
  return { stop: false, why: 'no STOP' };
}

// 'present' on 200, 'absent' only on an explicit HTTP 404; anything else throws (→ STOP, fail closed).
export function remoteStop(path, run = (args) => sh('gh', args)) {
  try { run(['api', path, '--jq', '.path']); return 'present'; } catch (e) {
    if (/\(HTTP 404\)/.test(`${e.stderr ?? ''}`)) return 'absent';
    throw e;
  }
}

// Canonical duty grant → { state: 'absent' } | { state: 'present', grant } (unparseable JSON → grant 'BAD', which
// dutyState rejects). Any failure other than an explicit 404 throws, and the caller treats it as STOP.
export function readGrant(seat, run = (args) => sh('gh', args)) {
  let b64;
  try { b64 = run(['api', `repos/${REPO}/contents/duty/${seat}.json?ref=${CANON}`, '--jq', '.content']); } catch (e) {
    if (/\(HTTP 404\)/.test(`${e.stderr ?? ''}`)) return { state: 'absent' };
    throw e;
  }
  try { return { state: 'present', grant: JSON.parse(Buffer.from(b64.replace(/\s+/g, ''), 'base64').toString('utf8')) }; } catch { return { state: 'present', grant: 'BAD' }; }
}

// STOP (global, then seat) → authorisation. Returns { ok: true, mode, grant? } or { ok: false, code: 3, reason }.
export function authState({ seat, now, stop, grantRead, win }) {
  if (stop.stop) return { ok: false, code: 3, reason: 'STOP', why: stop.why };
  if (grantRead.state === 'present') {
    const d = dutyState(grantRead.grant, seat, now);
    return d.open ? { ok: true, mode: 'duty', grant: grantRead.grant } : { ok: false, code: 3, reason: d.reason };
  }
  // Standing-duty seats must have the canonical grant; deletion cannot revive an older window (RN-INFRA-011/014).
  if (seat === 'MAYA' || seat === 'CLAUDE') return { ok:false, code:3, reason:'NO_DUTY' };
  const w = windowState(win, now);
  return w.open ? { ok: true, mode: 'window' } : { ok: false, code: 3, reason: w.reason };
}

// Refuse a duty write if its authorization changed between mutation and the final gate.
export function validateMutation(r, gate) {
  if (!gate.ok) return gate;
  const entry = r.ledger?.entries?.at(-1);
  if (entry?.mode === 'duty' && (gate.mode !== 'duty'
      || !gate.grant || entry.grantFingerprint !== grantFingerprint(gate.grant)))
    return { ok: false, code: 3, reason: 'CLAIM_GRANT_CHANGED' };
  return gate;
}

// Compare-and-swap on the ledger branch: the push is a plain (non-force) push, so it only lands if nobody else
// pushed since our fetch. git(args) runs git in the clone; mutate(ledger) → {ok, ledger} | refusal.
export function atomicWrite({ git, mutate, gate, ledgerPath, message, tries = 4 }) {
  for (let i = 1; i <= tries; i++) {
    git(['fetch', '-q', 'origin', LEDGER_BRANCH]);
    git(['checkout', '-q', '-B', LEDGER_BRANCH, 'FETCH_HEAD']);
    const ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : { entries: [] };
    const r = mutate(ledger);
    if (!r.ok) return r;
    const g = validateMutation(r, gate());
    if (!g.ok) return g;
    writeFileSync(ledgerPath, `${JSON.stringify(r.ledger, null, 2)}\n`);
    git(['add', ledgerPath]);
    git(['commit', '-q', '-m', message]);
    // The push is the write that matters: re-check STOP and authorisation immediately before it. A refused gate
    // leaves only an unpublished local commit, which the next fetch-and-checkout discards.
    const last = validateMutation(r, gate());
    if (!last.ok) return last;
    try { git(['push', '-q', 'origin', `HEAD:${LEDGER_BRANCH}`]); } catch { continue; }
    return { ok: true, code: 0, reason: 'RECORDED', sha: git(['rev-parse', 'HEAD']).trim(), attempt: i, entries: r.ledger.entries.length };
  }
  return { ok: false, code: 2, reason: 'LEDGER_CONTENTION' };
}

export function listFiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return listFiles(p, base);
    return [{ path: p.slice(base.length + 1), size: d.isFile() ? lstatSync(p).size : Infinity }];
  });
}

// drafts/<event>/* under dir → checkOutputs (text kinds) or the content-aware art check (RN-INFRA-013 kinds).
async function outputsFor(dir, ev, kind) {
  let files;
  try {
    files = listFiles(join(dir, 'drafts', ev)).map((f) => ({ ...f, path: `drafts/${ev}/${f.path}` }));
  } catch { return { ok: false, errs: ['NO_OUTPUT'] }; }
  const { RENDER_KINDS } = await import('./art-duty.mjs');
  if (!kind || !Object.hasOwn(RENDER_KINDS, kind)) return checkOutputs(files, ev);
  for (const f of files) if (Number.isFinite(f.size) && f.size <= 8_000_000) f.bytes = readFileSync(join(dir, f.path));
  const { checkArtOutputs } = await import('./art/art-outputs.mjs');
  return checkArtOutputs(files, ev, kind);
}

function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(o.code ?? (o.ok ? 0 : 2)); };
  const cmd = argv[0];
  if (cmd === 'lint-public') {
    let text; try { text = readFileSync(arg('--file'), 'utf8'); } catch { out({ ok: false, code: 2, reason: 'USAGE' }); }
    const r = lintPublic(text); out({ ...r, code: r.ok ? 0 : 7 });
  }
  if (cmd === 'check-outputs') {
    const ev = arg('--event');
    outputsFor(arg('--dir'), ev, arg('--kind')).then((r) => out({ ...r, code: r.ok ? 0 : 7 }));
    return;
  }
  if (cmd === 'check-dev-diff') {
    const base = arg('--base');
    if (!devBaseOk(base)) out({ ok: false, code: 7, errs: ['BAD_BASE'] });
    let paths;
    try { paths = sh('git', ['diff', '--name-only', '--no-renames', `origin/${base}...HEAD`]).split('\n').filter(Boolean); } catch { out({ ok: false, code: 7, errs: ['DIFF_FAILED'] }); }
    const r = checkDevPaths(paths); out({ ...r, files: paths.length, code: r.ok ? 0 : 7 });
  }
  const seat = arg('--seat');
  const runtimeSession = process.env.CLAUDE_CODE_REMOTE_SESSION_ID;
  // Always the real clock: no time override exists, so an expired window or grant cannot be reopened.
  const clock = () => new Date().toISOString();
  if (!['find', 'check', 'record', 'stop', 'quota', 'work-check'].includes(cmd) || !/^[A-Z]+$/.test(seat ?? '')) out({ ok: false, code: 2, reason: 'USAGE' });
  // The window is re-read on every use: an atomic write re-checks out the ledger branch between reads.
  const gateState = () => {
    const stop = stopState({ remote: remoteStop, seat });
    if (stop.stop) return { ok: false, code: 3, reason: 'STOP', why: stop.why };
    let grantRead;
    try { grantRead = readGrant(seat); } catch { return { ok: false, code: 3, reason: 'STOP', why: 'canonical duty grant unreadable (fail closed)' }; }
    return authState({ seat, now: clock(), stop, grantRead, win: loadWindow() });
  };
  const gate = () => { const g = gateState(); if (!g.ok) out(g); return g; };
  let auth = gate();
  if (cmd === 'stop') out({ ok: true, code: 0, reason: 'NO_STOP', mode: auth.mode });
  if (cmd === 'quota') {
    let rate; try { rate = ghJson('rate_limit'); } catch { out({ ok: false, code: 4, reason: 'FREE_QUOTA_UNKNOWN' }); }
    out(quotaOk(rate) ? { ok: true, code: 0, reason: 'QUOTA_OK' } : { ok: false, code: 4, reason: 'FREE_QUOTA_EXHAUSTED' });
  }
  const decideFor = (a, ledger, c, inbox, now) => (a.mode === 'duty'
    ? decideDuty(ledger, c, inbox, { now, seat }, a.grant)
    : gatedDecide(ledger, c, inbox, { stop: false, now, seat }, loadWindow()));
  const ledgerNow = () => (existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { entries: [] });
  if (cmd === 'find') {
    // Inbox = OPEN issue titled exactly "[RN-INBOX] SEAT"; scan its recent comments, oldest first.
    const issues = JSON.parse(sh('gh', ['api', '--paginate', `repos/${REPO}/issues?state=open&per_page=100`, '--jq', '[.[] | select(.pull_request == null)]']).replace(/\]\s*\[/g, ','));
    const inbox = issues.filter((i) => i.title === `[RN-INBOX] ${seat}`);
    if (inbox.length !== 1) out({ ok: false, code: 2, reason: inbox.length ? 'MULTIPLE_INBOXES' : 'NO_INBOX' });
    const now = clock();
    const since = new Date(Date.parse(now) - MAX_AGE_MIN * 60_000).toISOString();
    const comments = JSON.parse(sh('gh', ['api', '--paginate', `repos/${REPO}/issues/${inbox[0].number}/comments?since=${since}&per_page=100`]).replace(/\]\s*\[/g, ','));
    const ledger = ledgerNow();
    const seen = new Set((ledger.entries ?? []).map((e) => e.commentId));
    // Skip what needs no answer: own output / not for us (8) and duplicates or stale replays (6), so a replay
    // cannot block later valid dispatches. Invalid (7) and capped (4/5) are returned once, then recorded.
    const next = comments.filter((c) => !seen.has(c.id)).find((c) => ![3, 6, 8].includes(decideFor(auth, ledger, c, inbox[0], now).code));
    out(next ? { ok: true, code: 0, commentId: next.id } : { ok: false, code: 8, reason: 'NOTHING_TO_DO' });
  }
  const id = Number(arg('--comment-id'));
  if (!Number.isInteger(id) || id < 1) out({ ok: false, code: 2, reason: 'USAGE' });
  if (cmd === 'work-check') {
    if (auth.mode !== 'duty') out({ ok: false, code: 3, reason: 'DUTY_REQUIRED' });
    let ledger;
    try {
      const current = ghJson(`repos/${REPO}/contents/dispatch/ledger.json?ref=${LEDGER_BRANCH}`);
      ledger = JSON.parse(Buffer.from(current.content.replace(/\s+/g, ''), 'base64').toString('utf8'));
      if (!Array.isArray(ledger.entries)) throw new Error('bad ledger');
    } catch { out({ ok: false, code: 3, reason: 'LEDGER_UNREADABLE' }); }
    auth = gate();
    if (auth.mode !== 'duty') out({ ok: false, code: 3, reason: 'DUTY_REQUIRED' });
    const claim = authorizeClaim(ledger, id, seat, clock(), auth.grant, runtimeSession);
    if (!claim.ok || !argv.includes('--dir')) out(claim);
    // The output check uses the kind and event recorded in the claim, never a caller-supplied kind.
    outputsFor(arg('--dir'), claim.eventId, claim.kind).then((r) => out(r.ok ? { ...claim, outputs: r } : { ok: false, code: 7, reason: 'OUTPUT_REJECTED', errs: r.errs }));
    return;
  }
  let comment; let inbox;
  try {
    comment = ghJson(`repos/${REPO}/issues/comments/${id}`);
    const n = Number(/\/issues\/(\d+)$/.exec(comment.issue_url ?? '')?.[1]);
    if (!Number.isInteger(n)) throw new Error('comment has no issue');
    inbox = ghJson(`repos/${REPO}/issues/${n}`);
  } catch { out({ ok: false, code: 2, reason: 'FETCH_FAILED' }); }
  auth = gate(); // re-check after the network calls
  if (cmd === 'check') out({ ...decideFor(auth, ledgerNow(), comment, inbox, clock()), authMode: auth.mode });
  const result = arg('--result');
  const opts = (mode) => ({ stop: false, now: clock(), seat, session: mode === 'duty' ? runtimeSession : arg('--session', 'unknown'), note: arg('--note', '') });
  const mutate = (ledger) => {
    const a = gateState(); // fresh STOP, grant and window for the decision itself
    if (!a.ok) return a;
    if (a.mode === 'duty') {
      // A caller cannot substitute another session using --session; require the actual runtime value.
      if (!validSession(runtimeSession) || (argv.includes('--session') && arg('--session') !== runtimeSession))
        return { ok: false, code: 3, reason: 'SESSION_REQUIRED_OR_MISMATCH' };
      return recordDuty(ledger, comment, inbox, result, opts('duty'), a.grant);
    }
    if (['failed', 'quota'].includes(result)) return { ok: false, code: 2, reason: 'USAGE' };
    return gatedRecord(ledger, comment, inbox, result, opts('window'), loadWindow());
  };
  if (argv.includes('--push')) {
    const git = (args) => sh('git', args, { cwd: ROOT });
    out(atomicWrite({ git, mutate, gate: gateState, ledgerPath: LEDGER, message: `dispatch: ${result} ${seat} ${id}` }));
  }
  const r = mutate(ledgerNow());
  if (!r.ok) out(r);
  const last = validateMutation(r, gate()); // last check immediately before the write
  if (!last.ok) out(last);
  writeFileSync(LEDGER, `${JSON.stringify(r.ledger, null, 2)}\n`);
  out({ ok: true, code: 0, reason: 'RECORDED', entries: r.ledger.entries.length });
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));

#!/usr/bin/env node
// RN-INFRA-006 dispatch guard CLI for a seat's cloud routine (REST only; GraphQL is blocked there).
//   find   --seat SEAT                                   → id of the oldest unprocessed dispatch comment
//   check  --seat SEAT --comment-id N                    → exit 0 only if it may run
//   stop   --seat SEAT                                   → exit 0 if no STOP and the window is open, else 3
// Every command first requires no STOP AND an open NOVA window (dispatch/WINDOW.json); else exit 3.
//   record --seat SEAT --comment-id N --result claimed|done|rejected|blocked [--session S] [--note T]
// Exit: 0 ok, 2 usage/fetch, 3 STOP, 4 daily cap, 5 attempt cap, 6 duplicate/stale, 7 invalid (answer once),
// 8 not for this runner / own output (ignore silently).
// STOP is checked twice and fails closed: the local tree (dispatch/STOP, intake/STOP, pilot/STOP) AND the canonical
// switch intake/STOP on branch rn-pilot/intake-001, read over REST. If that read fails, it is STOP.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { MAX_AGE_MIN, windowState, gatedDecide, gatedRecord } from './protocol.mjs';

export const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const LEDGER = join(ROOT, 'dispatch', 'ledger.json');
export const WINDOW = join(ROOT, 'dispatch', 'WINDOW.json');
export function loadWindow(path = WINDOW) { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } }

const ghJson = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));

// exists(path) → boolean; remote(path) → 'present' | 'absent' (throws on any other failure)
export function stopState({ exists = existsSync, remote } = {}) {
  // pilot/STOP is the repository-wide switch (README: automation stops whenever it exists on the branch).
  if (['dispatch/STOP', 'intake/STOP', 'pilot/STOP'].some((f) => exists(join(ROOT, f)))) return { stop: true, why: 'local STOP file' };
  try {
    const r = remote(`repos/${REPO}/contents/intake/STOP?ref=rn-pilot/intake-001`);
    if (r === 'present') return { stop: true, why: 'canonical intake/STOP present' };
    if (r === 'absent') return { stop: false, why: 'no STOP' };
    return { stop: true, why: 'canonical STOP state unknown (fail closed)' };
  } catch {
    return { stop: true, why: 'canonical STOP unreadable (fail closed)' };
  }
}

// 'present' on 200, 'absent' only on an explicit HTTP 404; anything else throws (→ STOP, fail closed).
export function remoteStop(path, run = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) {
  try { run(['api', path, '--jq', '.path']); return 'present'; } catch (e) {
    if (/\(HTTP 404\)/.test(`${e.stderr ?? ''}`)) return 'absent';
    throw e;
  }
}

function inboxOf(comment) {
  const n = Number(/\/issues\/(\d+)$/.exec(comment.issue_url ?? '')?.[1]);
  if (!Number.isInteger(n)) throw new Error('comment has no issue');
  return ghJson(`repos/${REPO}/issues/${n}`);
}

function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(o.code ?? (o.ok ? 0 : 2)); };
  const cmd = argv[0];
  const seat = arg('--seat');
  // Always the real clock: no time override exists, so an expired window cannot be reopened.
  const clock = () => new Date().toISOString();
  if (!['find', 'check', 'record', 'stop'].includes(cmd) || !/^[A-Z]+$/.test(seat ?? '')) out({ ok: false, code: 2, reason: 'USAGE' });
  const win = loadWindow();
  // gate = STOP (local + canonical, fail closed) THEN the window on a fresh clock read. Run at start, after the
  // network calls, and immediately before the ledger write, so neither a raised STOP nor an expiry is missed.
  const gate = () => {
    const st = stopState({ remote: remoteStop });
    if (st.stop) out({ ok: false, code: 3, reason: 'STOP', why: st.why });
    const w = windowState(win, clock());
    if (!w.open) out({ ok: false, code: 3, reason: w.reason });
  };
  gate();
  let now = clock();
  if (cmd === 'stop') out({ ok: true, code: 0, reason: 'NO_STOP' });
  const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { entries: [] };
  if (cmd === 'find') {
    // Inbox = OPEN issue titled exactly "[RN-INBOX] SEAT"; scan its recent comments, oldest first.
    const issues = JSON.parse(execFileSync('gh', ['api', '--paginate', `repos/${REPO}/issues?state=open&per_page=100`, '--jq', '[.[] | select(.pull_request == null)]'], { encoding: 'utf8' }).replace(/\]\s*\[/g, ','));
    const inbox = issues.filter((i) => i.title === `[RN-INBOX] ${seat}`);
    if (inbox.length !== 1) out({ ok: false, code: 2, reason: inbox.length ? 'MULTIPLE_INBOXES' : 'NO_INBOX' });
    const since = new Date(Date.parse(now) - MAX_AGE_MIN * 60_000).toISOString();
    const comments = JSON.parse(execFileSync('gh', ['api', '--paginate', `repos/${REPO}/issues/${inbox[0].number}/comments?since=${since}&per_page=100`], { encoding: 'utf8' }).replace(/\]\s*\[/g, ','));
    const seen = new Set((ledger.entries ?? []).map((e) => e.commentId));
    // Skip what needs no answer: own output / not for us (8) and duplicates or stale replays (6), so a replay
    // cannot block later valid dispatches. Invalid (7) and capped (4/5) are returned once, then recorded.
    const next = comments.filter((c) => !seen.has(c.id)).find((c) => ![6, 8].includes(gatedDecide(ledger, c, inbox[0], { stop: false, now, seat }, win).code));
    out(next ? { ok: true, code: 0, commentId: next.id } : { ok: false, code: 8, reason: 'NOTHING_TO_DO' });
  }
  const id = Number(arg('--comment-id'));
  if (!Number.isInteger(id) || id < 1) out({ ok: false, code: 2, reason: 'USAGE' });
  let comment; let inbox;
  try { comment = ghJson(`repos/${REPO}/issues/comments/${id}`); inbox = inboxOf(comment); } catch (e) { out({ ok: false, code: 2, reason: 'FETCH_FAILED' }); }
  gate(); now = clock(); // re-check after the network calls
  if (cmd === 'check') out(gatedDecide(ledger, comment, inbox, { stop: false, now, seat }, win));
  const r = gatedRecord(ledger, comment, inbox, arg('--result'), { stop: false, now, seat, session: arg('--session', 'unknown'), note: arg('--note', '') }, win);
  if (!r.ok) out(r);
  gate(); // last check immediately before the write
  writeFileSync(LEDGER, `${JSON.stringify(r.ledger, null, 2)}\n`);
  out({ ok: true, code: 0, reason: 'RECORDED', entries: r.ledger.entries.length });
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));

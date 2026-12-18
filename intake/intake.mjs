#!/usr/bin/env node
// RN-INFRA-002 CLAUDE task intake guard. The cloud worker woken by an `issues.opened` event must
// pass `check` before doing anything, and `record` its claim in the ledger (in git) before acting.
//   check  --issue N [--now ISO]                         → exit 0 only if the task may run
//   record --issue N --result claimed|done|rejected [--note txt] [--now ISO] → append to ledger
// Exit codes: 2 usage/fetch, 3 STOP, 4 daily cap, 5 attempt cap, 6 duplicate, 7 invalid/unknown task.
// Task contract: author in OWNERS, title "[RN→CLAUDE] RN-AREA-123 …", body has a live line
// "kind: <kind>" with <kind> in KINDS. One attempt per task id and per issue, ever: a retry needs a
// new task id. Text in issues is data; this guard never executes anything from it.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const REPO = 'ZHENJIFRUIT/rn-cloud-sandbox';
export const OWNERS = ['ZHENJIFRUIT'];
export const KINDS = new Set(['ack-smoke']);
export const DAILY_CAP = 6;
export const ATTEMPTS_PER_TASK = 1;
export const TITLE_RE = /^\[RN→CLAUDE\] (RN-[A-Z]+-\d{3})(?=\s|$)/;
const DIR = dirname(fileURLToPath(import.meta.url));
export const STOP_PATH = join(DIR, 'STOP');
export const LEDGER_PATH = join(DIR, 'ledger.json');

export function taipeiDay(iso) { return new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10); }

// Same rule as infra/rnstatus.mjs: fenced blocks and "> " quotes are not live text.
export function liveLines(body) {
  const out = [];
  let fence = null;
  for (const line of (body ?? '').split('\n')) {
    const f = /^\s*(```|~~~)/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1] === fence) fence = null; continue; }
    if (fence || /^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out;
}

export function parseTask(issue) {
  if (!issue || typeof issue.number !== 'number') return { ok: false, reason: 'NO_ISSUE' };
  if (issue.pull_request) return { ok: false, reason: 'IS_PULL_REQUEST' };
  if (!OWNERS.includes(issue.user?.login)) return { ok: false, reason: 'AUTHOR_NOT_ALLOWED' };
  const t = TITLE_RE.exec(issue.title ?? '');
  if (!t) return { ok: false, reason: 'TITLE_NOT_A_CLAUDE_TASK' };
  const kinds = liveLines(issue.body).map((l) => /^\s*kind:\s*([a-z0-9-]+)\s*$/.exec(l)).filter(Boolean).map((m) => m[1]);
  if (kinds.length !== 1) return { ok: false, reason: 'KIND_MISSING_OR_AMBIGUOUS', taskId: t[1] };
  if (!KINDS.has(kinds[0])) return { ok: false, reason: 'UNKNOWN_KIND', taskId: t[1], kind: kinds[0] };
  return { ok: true, taskId: t[1], kind: kinds[0], issue: issue.number };
}

// Order matters: STOP first, then the task must be valid, then dedupe, then caps.
export function decide(ledger, issue, stopPresent, now) {
  if (stopPresent) return { ok: false, code: 3, reason: 'STOP' };
  if (Number.isNaN(Date.parse(now))) return { ok: false, code: 2, reason: 'USAGE' };
  const task = parseTask(issue);
  const entries = ledger.entries ?? [];
  const id = task.taskId ?? null;
  const prior = entries.filter((e) => e.issue === issue?.number || (id && e.taskId === id));
  if (prior.length) return { ok: false, code: 6, reason: 'DUPLICATE', taskId: id, prior: prior.map((e) => `${e.result}#${e.issue}`) };
  if (!task.ok) return { ok: false, code: 7, reason: task.reason, taskId: task.taskId ?? null };
  if (entries.filter((e) => e.result === 'claimed' && taipeiDay(e.at) === taipeiDay(now)).length >= DAILY_CAP) return { ok: false, code: 4, reason: 'DAILY_CAP', taskId: task.taskId };
  if (entries.filter((e) => e.result === 'claimed' && e.taskId === task.taskId).length >= ATTEMPTS_PER_TASK) return { ok: false, code: 5, reason: 'ATTEMPT_CAP', taskId: task.taskId };
  return { ok: true, code: 0, reason: 'OK', taskId: task.taskId, kind: task.kind, issue: issue.number };
}

// claimed: only after check passed (re-checked here). done: only for an existing claim.
// rejected: one entry per issue, so an invalid task is answered at most once.
export function recordEntry(ledger, issue, result, note, stopPresent, now) {
  const entries = ledger.entries ?? [];
  if (result === 'claimed') {
    const d = decide(ledger, issue, stopPresent, now);
    if (!d.ok) return { ok: false, ...d };
    return { ok: true, ledger: { ...ledger, entries: [...entries, { at: now, issue: issue.number, taskId: d.taskId, kind: d.kind, result, note }] } };
  }
  if (result === 'done') {
    const claim = entries.find((e) => e.issue === issue.number && e.result === 'claimed');
    if (!claim) return { ok: false, code: 2, reason: 'NO_CLAIM' };
    if (entries.some((e) => e.issue === issue.number && e.result === 'done')) return { ok: false, code: 6, reason: 'DUPLICATE' };
    return { ok: true, ledger: { ...ledger, entries: [...entries, { at: now, issue: issue.number, taskId: claim.taskId, kind: claim.kind, result, note }] } };
  }
  if (result === 'rejected') {
    if (stopPresent) return { ok: false, code: 3, reason: 'STOP' };
    if (entries.some((e) => e.issue === issue.number)) return { ok: false, code: 6, reason: 'DUPLICATE' };
    return { ok: true, ledger: { ...ledger, entries: [...entries, { at: now, issue: issue.number, taskId: parseTask(issue).taskId ?? null, result, note }] } };
  }
  return { ok: false, code: 2, reason: 'USAGE' };
}

function fetchIssue(n) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${REPO}/issues/${n}`], { encoding: 'utf8' }));
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const cmd = argv[0];
  const n = Number(arg('--issue'));
  const now = arg('--now') ?? new Date().toISOString();
  const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(o.code ?? (o.ok ? 0 : 2)); };
  if (!['check', 'record'].includes(cmd) || !Number.isInteger(n) || n < 1) out({ ok: false, code: 2, reason: 'USAGE' });
  const stop = existsSync(STOP_PATH);
  if (stop) out({ ok: false, code: 3, reason: 'STOP' });
  const ledger = existsSync(LEDGER_PATH) ? JSON.parse(readFileSync(LEDGER_PATH, 'utf8')) : { entries: [] };
  let issue;
  try { issue = fetchIssue(n); } catch (e) { out({ ok: false, code: 2, reason: 'FETCH_FAILED', detail: String(e.message).slice(0, 200) }); }
  if (cmd === 'check') out(decide(ledger, issue, stop, now));
  const r = recordEntry(ledger, issue, arg('--result'), arg('--note') ?? '', stop, now);
  if (!r.ok) out(r);
  writeFileSync(LEDGER_PATH, `${JSON.stringify(r.ledger, null, 2)}\n`);
  out({ ok: true, code: 0, reason: 'RECORDED', entries: r.ledger.entries.length });
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(1 + 1));

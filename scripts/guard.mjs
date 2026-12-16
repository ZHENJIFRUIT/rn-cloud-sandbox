#!/usr/bin/env node
// RN cloud sandbox guard: every automated round (Codex review request, Claude fix push) must
// pass this check first and be recorded in the ledger, which lives in git (audit trail).
//   capacity [--now ISO]  → exit 0 only if today has room for a fix plus its review request
//   check  --kind <codex-review|claude-fix> --sha <git sha> [--now ISO]  → exit 0 allowed
//   record --kind ... --sha ... --result <text> [--now ISO]               → appends a round
// Refusals (exit codes): 3 STOP file present, 4 daily cap (6 rounds per Asia/Taipei day),
// 5 feature cap (5 rounds per feature), 6 duplicate (same kind+sha already recorded), 2 usage.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DAILY_CAP = 6;
export const FEATURE_CAP = 5;
const KINDS = new Set(['codex-review', 'claude-fix']);
const SHA = /^[0-9a-f]{7,40}$/;

export function taipeiDay(iso) { return new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10); }

export function decide(ledger, { kind, sha, now }, stopPresent) {
  if (stopPresent) return { ok: false, code: 3, reason: 'STOP' };
  if (!KINDS.has(kind) || !SHA.test(sha ?? '') || Number.isNaN(Date.parse(now))) return { ok: false, code: 2, reason: 'USAGE' };
  const rounds = ledger.rounds ?? [];
  if (rounds.some((r) => r.kind === kind && (r.sha.startsWith(sha) || sha.startsWith(r.sha)))) return { ok: false, code: 6, reason: 'DUPLICATE' };
  if (rounds.filter((r) => taipeiDay(r.at) === taipeiDay(now)).length >= DAILY_CAP) return { ok: false, code: 4, reason: 'DAILY_CAP' };
  if (rounds.filter((r) => r.kind === 'codex-review').length >= FEATURE_CAP && kind === 'codex-review') return { ok: false, code: 5, reason: 'FEATURE_CAP' };
  return { ok: true, code: 0, reason: 'OK', round: rounds.length + 1 };
}

// A fix is only worth starting when the day still has room for the fix AND its review request,
// and the feature still has a review round left; otherwise the fix could never be reviewed.
export function capacity(ledger, now, stopPresent) {
  if (stopPresent) return { ok: false, code: 3, reason: 'STOP' };
  if (Number.isNaN(Date.parse(now))) return { ok: false, code: 2, reason: 'USAGE' };
  const rounds = ledger.rounds ?? [];
  const today = DAILY_CAP - rounds.filter((r) => taipeiDay(r.at) === taipeiDay(now)).length;
  const reviews = FEATURE_CAP - rounds.filter((r) => r.kind === 'codex-review').length;
  if (today < 2) return { ok: false, code: 4, reason: 'DAILY_CAP', today, reviews };
  if (reviews < 1) return { ok: false, code: 5, reason: 'FEATURE_CAP', today, reviews };
  return { ok: true, code: 0, reason: 'OK', today, reviews };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'pilot');
  const [cmd, ...rest] = process.argv.slice(2);
  const arg = (k) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : undefined; };
  const file = join(root, 'ledger.json');
  const ledger = JSON.parse(readFileSync(file, 'utf8'));
  const req = { kind: arg('kind'), sha: arg('sha'), now: arg('now') ?? new Date().toISOString() };
  const d = decide(ledger, req, existsSync(join(root, 'STOP')));
  if (cmd === 'capacity') { const c = capacity(ledger, req.now, existsSync(join(root, 'STOP'))); console.log(JSON.stringify({ feature: ledger.feature, ...c })); process.exit(c.code); }
  if (cmd === 'check') { console.log(JSON.stringify({ feature: ledger.feature, ...d })); process.exit(d.code); }
  if (cmd === 'record') {
    if (!d.ok) { console.log(JSON.stringify(d)); process.exit(d.code); }
    const result = String(arg('result') ?? '').slice(0, 300);
    if (!result) process.exit(2);
    ledger.rounds.push({ n: d.round, kind: req.kind, sha: req.sha, at: req.now, result });
    writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n');
    console.log(JSON.stringify({ recorded: d.round })); process.exit(0);
  }
  console.error('usage: rn-pilot-guard.mjs check|record --kind codex-review|claude-fix --sha <sha> [--result text] [--now ISO]'); process.exit(2);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();

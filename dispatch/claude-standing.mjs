// RN-INFRA-014: scoped, revocable standing duty for the CLAUDE seat (reuses the RN-INFRA-011 MAYA architecture).
// Pure; no I/O. Owner RIVER approved it on issue #2 comment 8277137436. The grant has no expiry and no renewal;
// it ends only by revocation (delete duty/CLAUDE.json, "revoked": true, or intake/STOP-CLAUDE) or the global STOP.
// It authorises two kinds only:
//   ack-smoke  run the existing tests and report; no repository change.
//   dev-task   develop ONE sandbox change on a new branch rn-pilot/claude-<eventId> and open a DRAFT PR into the
//              dispatched base; never merge, never push to an existing branch, never deploy.
// RN SELECT (storefront-compliance), Shopee and Amazon work stay out of the standing whitelist.
import { liveLines } from './protocol.mjs';

export const CLAUDE_STANDING_APPROVAL = '8277137436';
export const DEV_KIND = 'dev-task';
export const STANDING_KINDS_CLAUDE = ['ack-smoke', DEV_KIND];
export const DEV_TARGET = 'rn-cloud-sandbox';
export const DEV_OPERATION = 'develop-draft-pr';
// PR base: an existing pilot branch. Never main, never the canonical authority branch, never CLAUDE's own output.
const BASE_RE = /^rn-pilot\/[a-z0-9][a-z0-9-]{0,48}$/;
const DENIED_BASES = ['rn-pilot/intake-001'];
export const DEV_TASK_RE = /^RN-(INFRA|OFFICE|ART)-\d{3}$/; // every family here must also parse in protocol LINE_RE

export const workBranch = (eventId) => `rn-pilot/claude-${eventId}`;
// After the draft PR: at most this many CODEX review-fix rounds, fast-forward pushes to the same workBranch only
// (Owner approval 2027-01-01). The 60-minute task limit still ends the task.
export const DEV_REVIEW_FIX_ROUNDS = 3;
export const CODEX_BOT = "chatgpt-codex-connector[bot]";
export const devBaseOk = (b) => typeof b === 'string' && BASE_RE.test(b) && !DENIED_BASES.includes(b);

// Exact six-line dispatch body:
//   【NOVA｜DISPATCH｜RN-INFRA-013】
//   RN-DISPATCH | D-YYYYMMDD-NNN | CLAUDE | dev-task | RN-INFRA-013
//   target: rn-cloud-sandbox
//   operation: develop-draft-pr
//   base: rn-pilot/<existing branch>
//   ref-comment: <Owner/NOVA instruction comment id on #2>
// ack-smoke under the standing grant is exactly the two header lines (no extra scope).
export function claudeStandingScope(comment, parsed, grant) {
  if (grant?.mode !== 'standing' || parsed.seat !== 'CLAUDE') return { ok: true };
  const lines = liveLines(comment.body).filter((l) => l.trim());
  const total = comment.body.split('\n').filter((l) => l.trim()).length;
  const fail = { ok: false, code: 7, reason: 'INVALID_DEV_SCOPE', eventId: parsed.eventId };
  if (grant.approval !== CLAUDE_STANDING_APPROVAL) return fail;
  if (lines[0] !== `【NOVA｜DISPATCH｜${parsed.taskId}】`) return fail;
  if (parsed.kind === 'ack-smoke') return lines.length === 2 && total === 2 ? { ok: true } : fail;
  if (parsed.kind !== DEV_KIND) return fail;
  if (!DEV_TASK_RE.test(parsed.taskId) || lines.length !== 6 || total !== 6
      || lines[2] !== `target: ${DEV_TARGET}` || lines[3] !== `operation: ${DEV_OPERATION}`
      || !lines[4].startsWith('base: ') || !devBaseOk(lines[4].slice(6))
      || !/^ref-comment: [1-9]\d{5,}$/.test(lines[5])) return fail;
  return { ok: true, operation: DEV_OPERATION, base: lines[4].slice(6), refComment: lines[5].slice(13) };
}

export function devDispatchLines({ base, refComment }) {
  if (!devBaseOk(base) || typeof refComment !== 'string' || !/^[1-9]\d{5,}$/.test(refComment)) return null;
  return [`target: ${DEV_TARGET}`, `operation: ${DEV_OPERATION}`, `base: ${base}`, `ref-comment: ${refComment}`];
}

// Paths a dev-task change may never touch: authority (grants, STOP), the ledger and CI/workflow configuration.
const DENIED_PATHS = [/^dispatch\/ledger\.json$/, /(^|\/)STOP(-[A-Z]+)?$/, /^intake\//, /^duty\//, /^pilot\//, /^\.github\//];
export const DEV_LIMITS = { files: 60, nameLen: 200 };
export function checkDevPaths(paths) {
  const errs = [];
  if (!Array.isArray(paths) || !paths.length) errs.push('NO_CHANGE');
  else if (paths.length > DEV_LIMITS.files) errs.push('TOO_MANY_FILES');
  for (const p of paths ?? []) {
    if (typeof p !== 'string' || !p || p.length > DEV_LIMITS.nameLen || p.startsWith('/') || p.split('/').includes('..') || /[\u0000-\u001f\\]/.test(p)) errs.push(`BAD_PATH:${`${p}`.slice(0, 60)}`);
    else if (DENIED_PATHS.some((r) => r.test(p))) errs.push(`DENIED_PATH:${p}`);
  }
  return { ok: !errs.length, errs };
}

#!/usr/bin/env node
// RN-INFRA-008 publish approval — SIMULATION ONLY. Nothing in this file talks to any platform, account or
// notification service; `simulate` prints the receipt and the notice that WOULD be sent, and marks the approval
// used. A real publisher is out of scope until Owner authorises a platform account (not granted).
//
// An approval binds ONE exact file to ONE platform and ONE account, for a limited time, for ONE use:
//   { "approvalId": "PA-20261220-001", "approvedBy": "OWNER", "approval": "<issue #2 comment id>",
//     "contentSha256": "<64 hex>", "platform": "youtube-shorts", "account": "<handle>",
//     "issued": "<ISO>", "expires": "<ISO>", "singleUse": true }
// STOP comes first: with any global STOP or the seat's STOP present nothing is authorised.
//   simulate --approval A.json --file F --platform P --account H --used-dir U [--seat MAYA]
// Single use is enforced by creating U/<approvalId> with O_EXCL (atomic on one file system): of any number of
// concurrent uses exactly one creates the marker; a failure to persist the marker refuses the use (fail closed).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { lintPublic, strictIso } from './duty.mjs';

export const PLATFORMS = ['facebook', 'instagram-reels', 'tiktok', 'youtube-shorts'];
export const APPROVAL_MAX_HOURS = 72;
const KEYS = ['approvalId', 'approvedBy', 'approval', 'contentSha256', 'platform', 'account', 'issued', 'expires', 'singleUse'];

// a: approval; req: { contentSha256, platform, account }; ctx: { now, stop, used: string[] }
export function authorizePublish(a, req, { now, stop, used = [] }) {
  if (stop) return { ok: false, code: 3, reason: 'STOP' };
  if (!a || typeof a !== 'object' || Array.isArray(a)) return { ok: false, code: 7, reason: 'NO_APPROVAL' };
  const keys = Object.keys(a);
  if (keys.length !== KEYS.length || !KEYS.every((k) => keys.includes(k))) return { ok: false, code: 7, reason: 'BAD_APPROVAL' };
  if (!/^PA-\d{8}-\d{3}$/.test(a.approvalId) || a.approvedBy !== 'OWNER' || !/^\d{6,}$/.test(`${a.approval}`) || a.singleUse !== true
    || !/^[0-9a-f]{64}$/.test(a.contentSha256) || !PLATFORMS.includes(a.platform) || typeof a.account !== 'string' || !a.account.trim()
    || !strictIso(a.issued) || !strictIso(a.expires)) return { ok: false, code: 7, reason: 'BAD_APPROVAL' };
  const i = Date.parse(a.issued); const e = Date.parse(a.expires); const t = Date.parse(now);
  if (!Number.isFinite(i) || !Number.isFinite(e) || !Number.isFinite(t) || e <= i || e - i > APPROVAL_MAX_HOURS * 3600_000) return { ok: false, code: 7, reason: 'BAD_APPROVAL' };
  if (t < i) return { ok: false, code: 7, reason: 'NOT_YET_VALID' };
  if (t >= e) return { ok: false, code: 7, reason: 'APPROVAL_EXPIRED' };
  if (used.includes(a.approvalId)) return { ok: false, code: 6, reason: 'APPROVAL_ALREADY_USED' };
  if (req.contentSha256 !== a.contentSha256) return { ok: false, code: 7, reason: 'CONTENT_HASH_MISMATCH' };
  if (req.platform !== a.platform) return { ok: false, code: 7, reason: 'PLATFORM_MISMATCH' };
  if (req.account !== a.account) return { ok: false, code: 7, reason: 'ACCOUNT_MISMATCH' };
  return { ok: true, code: 0, reason: 'AUTHORISED' };
}

// consume(id) → true if this call is the one that marked the approval used, false if it was already used;
// throwing means the mark could not be persisted → refused. The mark is made BEFORE the receipt exists.
export function simulatePublish(a, req, ctx, consume) {
  const v = authorizePublish(a, req, ctx);
  if (!v.ok) return v;
  const notice = `【發布模擬｜SIMULATED】${a.approvalId} | ${a.platform} | sha256 ${a.contentSha256.slice(0, 12)}… | ${ctx.now} | 未實際發布`;
  const lint = lintPublic(notice);
  if (!lint.ok) return { ok: false, code: 7, reason: 'NOTICE_NOT_PUBLIC_SAFE', errs: lint.errs };
  let mine;
  try { mine = consume(a.approvalId); } catch { return { ok: false, code: 2, reason: 'CONSUME_FAILED' }; }
  if (mine !== true) return { ok: false, code: 6, reason: 'APPROVAL_ALREADY_USED' };
  return { ok: true, code: 0, reason: 'SIMULATED', receipt: { mode: 'SIMULATED', approvalId: a.approvalId, platform: a.platform, contentSha256: a.contentSha256, at: ctx.now }, notice };
}

// O_EXCL marker: the file system decides which concurrent caller wins.
export function exclusiveConsumer(dir) {
  return (id) => {
    if (!/^PA-\d{8}-\d{3}$/.test(id)) throw new Error('bad id');
    mkdirSync(dir, { recursive: true });
    try { writeFileSync(join(dir, id), `${new Date().toISOString()}\n`, { flag: 'wx' }); return true; } catch (e) {
      if (e.code === 'EEXIST') return false;
      throw e;
    }
  };
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(o.code ?? 2); };
  if (argv[0] !== 'simulate') out({ ok: false, code: 2, reason: 'USAGE' });
  const [ap, file, usedDir] = [arg('--approval'), arg('--file'), arg('--used-dir')];
  if (!ap || !file || !usedDir || !arg('--platform') || !arg('--account')) out({ ok: false, code: 2, reason: 'USAGE' });
  const { stopState, remoteStop } = await import('./dispatch.mjs');
  const stop = stopState({ remote: remoteStop, seat: arg('--seat') ?? 'MAYA' }).stop;
  let a; try { a = JSON.parse(readFileSync(ap, 'utf8')); } catch { a = null; }
  const used = existsSync(usedDir) && a?.approvalId && existsSync(join(usedDir, `${a.approvalId}`)) ? [a.approvalId] : [];
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
  out(simulatePublish(a, { contentSha256: sha, platform: arg('--platform'), account: arg('--account') }, { now: new Date().toISOString(), stop, used }, exclusiveConsumer(usedDir)));
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));

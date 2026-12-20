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
//   simulate --approval A.json --file F --platform P --account H --used U.json [--seat MAYA]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { lintPublic } from './duty.mjs';

export const PLATFORMS = ['facebook', 'instagram-reels', 'tiktok', 'youtube-shorts'];
export const APPROVAL_MAX_HOURS = 72;
const KEYS = ['approvalId', 'approvedBy', 'approval', 'contentSha256', 'platform', 'account', 'issued', 'expires', 'singleUse'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

// a: approval; req: { contentSha256, platform, account }; ctx: { now, stop, used: string[] }
export function authorizePublish(a, req, { now, stop, used = [] }) {
  if (stop) return { ok: false, code: 3, reason: 'STOP' };
  if (!a || typeof a !== 'object' || Array.isArray(a)) return { ok: false, code: 7, reason: 'NO_APPROVAL' };
  const keys = Object.keys(a);
  if (keys.length !== KEYS.length || !KEYS.every((k) => keys.includes(k))) return { ok: false, code: 7, reason: 'BAD_APPROVAL' };
  if (!/^PA-\d{8}-\d{3}$/.test(a.approvalId) || a.approvedBy !== 'OWNER' || !/^\d{6,}$/.test(`${a.approval}`) || a.singleUse !== true
    || !/^[0-9a-f]{64}$/.test(a.contentSha256) || !PLATFORMS.includes(a.platform) || typeof a.account !== 'string' || !a.account.trim()
    || !ISO.test(`${a.issued}`) || !ISO.test(`${a.expires}`)) return { ok: false, code: 7, reason: 'BAD_APPROVAL' };
  const i = Date.parse(a.issued); const e = Date.parse(a.expires); const t = Date.parse(now);
  if (Number.isNaN(t) || e <= i || e - i > APPROVAL_MAX_HOURS * 3600_000) return { ok: false, code: 7, reason: 'BAD_APPROVAL' };
  if (t < i) return { ok: false, code: 7, reason: 'NOT_YET_VALID' };
  if (t >= e) return { ok: false, code: 7, reason: 'APPROVAL_EXPIRED' };
  if (used.includes(a.approvalId)) return { ok: false, code: 6, reason: 'APPROVAL_ALREADY_USED' };
  if (req.contentSha256 !== a.contentSha256) return { ok: false, code: 7, reason: 'CONTENT_HASH_MISMATCH' };
  if (req.platform !== a.platform) return { ok: false, code: 7, reason: 'PLATFORM_MISMATCH' };
  if (req.account !== a.account) return { ok: false, code: 7, reason: 'ACCOUNT_MISMATCH' };
  return { ok: true, code: 0, reason: 'AUTHORISED' };
}

// The used list is written BEFORE the receipt is returned, so a crash after the write can never allow a second use.
export function simulatePublish(a, req, ctx) {
  const v = authorizePublish(a, req, ctx);
  if (!v.ok) return v;
  const used = [...(ctx.used ?? []), a.approvalId];
  const notice = `【發布模擬｜SIMULATED】${a.approvalId} | ${a.platform} | sha256 ${a.contentSha256.slice(0, 12)}… | ${ctx.now} | 未實際發布`;
  const lint = lintPublic(notice);
  if (!lint.ok) return { ok: false, code: 7, reason: 'NOTICE_NOT_PUBLIC_SAFE', errs: lint.errs };
  return { ok: true, code: 0, reason: 'SIMULATED', used, receipt: { mode: 'SIMULATED', approvalId: a.approvalId, platform: a.platform, contentSha256: a.contentSha256, at: ctx.now }, notice };
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const out = (o) => { process.stdout.write(`${JSON.stringify(o)}\n`); process.exit(o.code ?? 2); };
  if (argv[0] !== 'simulate') out({ ok: false, code: 2, reason: 'USAGE' });
  const [ap, file, usedPath] = [arg('--approval'), arg('--file'), arg('--used')];
  if (!ap || !file || !usedPath || !arg('--platform') || !arg('--account')) out({ ok: false, code: 2, reason: 'USAGE' });
  const { stopState, remoteStop } = await import('./dispatch.mjs');
  const stop = stopState({ remote: remoteStop, seat: arg('--seat') ?? 'MAYA' }).stop;
  let a; try { a = JSON.parse(readFileSync(ap, 'utf8')); } catch { a = null; }
  const used = existsSync(usedPath) ? JSON.parse(readFileSync(usedPath, 'utf8')) : [];
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
  const r = simulatePublish(a, { contentSha256: sha, platform: arg('--platform'), account: arg('--account') }, { now: new Date().toISOString(), stop, used });
  if (r.ok) writeFileSync(usedPath, `${JSON.stringify(r.used, null, 2)}\n`);
  out(r);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));

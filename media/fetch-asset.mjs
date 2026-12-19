#!/usr/bin/env node
// RN-INFRA-004/005 private asset download over REST (works in Claude cloud sessions, where
// `gh release download` fails because it uses GraphQL). Read-only. Refuses anything outside the
// allowlist, a size or sha256 mismatch, or a duration outside ±0.05 s. Never prints URLs: errors are
// reduced to a reason code, and the release JSON (which holds download URLs) is never echoed.
//   node media/fetch-asset.mjs --ref <tag>/<file> --sha256 <hex> --out <dir> [--duration <s>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const ASSET_REPO = 'ZHENJIFRUIT/rn-assets-private';
const REF = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/;
const SHA = /^[0-9a-f]{64}$/;

// gh(args, {binary}) → string | Buffer ; probe(file) → seconds. Both injectable for tests.
const realGh = (args, opts = {}) => execFileSync('gh', args, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'], ...(opts.binary ? {} : { encoding: 'utf8' }) });
const realProbe = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim());
// stderr is captured (never forwarded) so a failing probe cannot print a private URL.

export function fetchAsset({ ref, sha256, out, duration, gh = realGh, probe = realProbe }) {
  const m = REF.exec(ref ?? '');
  if (!m || m[1].includes('..') || m[2].includes('..')) return { ok: false, reason: 'BAD_REF' };
  if (!SHA.test(sha256 ?? '')) return { ok: false, reason: 'BAD_SHA256' };
  const [, tag, name] = m;
  let release;
  try { release = JSON.parse(gh(['api', `repos/${ASSET_REPO}/releases/tags/${encodeURIComponent(tag)}`])); } catch { return { ok: false, reason: 'RELEASE_NOT_FOUND_OR_DENIED' }; }
  const assets = (release.assets ?? []).filter((a) => a.name === name);
  if (assets.length !== 1) return { ok: false, reason: 'ASSET_NOT_FOUND' };
  const asset = assets[0];
  let bytes;
  try { bytes = gh(['api', '-H', 'Accept: application/octet-stream', `repos/${ASSET_REPO}/releases/assets/${asset.id}`], { binary: true }); } catch { return { ok: false, reason: 'DOWNLOAD_FAILED' }; }
  const got = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  if (got.bytes !== asset.size) return { ok: false, reason: 'SIZE_MISMATCH', got: got.bytes, expected: asset.size };
  if (got.sha256 !== sha256) return { ok: false, reason: 'SHA256_MISMATCH', got: got.sha256 };
  mkdirSync(out, { recursive: true });
  const file = join(out, name);
  writeFileSync(file, bytes);
  if (duration !== undefined) {
    let d;
    try { d = probe(file); } catch { rmSync(file, { force: true }); return { ok: false, reason: 'DURATION_UNREADABLE' }; }
    if (!(Math.abs(d - duration) <= 0.05)) { rmSync(file, { force: true }); return { ok: false, reason: 'DURATION_MISMATCH', got: d, expected: duration }; }
    got.duration_s = d;
  }
  return { ok: true, file, name, ...got };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const arg = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const r = fetchAsset({ ref: arg('--ref'), sha256: arg('--sha256'), out: arg('--out') ?? '.', duration: arg('--duration') === undefined ? undefined : Number(arg('--duration')) });
  console.log(JSON.stringify(r));
  process.exit(r.ok ? 0 : 1);
}

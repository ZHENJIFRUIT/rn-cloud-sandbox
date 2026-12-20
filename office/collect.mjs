#!/usr/bin/env node
// RN OWNER CENTER V1.0 — server-side snapshot builder (read-only GETs on the public sandbox repo).
//   node office/collect.mjs [--out office/app/snapshot.json] [--fixture office/fixtures/TEST-sources.json] [--now ISO] [--summary]
// A token, if any, comes only from the environment (GITHUB_TOKEN) of the machine or CI job that runs this; it is
// never written to the snapshot and never reaches a browser. The snapshot is checked by assertPublicSafe first.
import { readFileSync, writeFileSync } from 'node:fs';
import { collect } from './app/lib/github.mjs';
import { project, assertPublicSafe, collectionHealth } from './app/lib/core.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const repo = arg('--repo', 'ZHENJIFRUIT/rn-cloud-sandbox');
const now = arg('--now', new Date().toISOString());
const fx = arg('--fixture');
const src = fx ? (fx.endsWith('.mjs') ? (await import(new URL(fx, `file://${process.cwd()}/`))).default() : JSON.parse(readFileSync(fx, 'utf8')))
  : await collect({ repo, token: process.env.GITHUB_TOKEN || null });
const snap = project(src, now);
assertPublicSafe(snap, snap.repo);
// Publish only a complete collection: on any failed source the previous snapshot file is left untouched and the
// run fails, so a transient outage can never replace good data with an empty or partial projection.
const health = collectionHealth(src);
if (arg('--out')) {
  if (!health.all) {
    console.error(`collection incomplete (${snap.sources.filter((x) => !x.ok && x.id !== 'private').map((x) => `${x.id}:${x.error}`).join(', ') || 'grant read failed'}): ${arg('--out')} not written`);
    process.exitCode = 3;
  } else writeFileSync(arg('--out'), `${JSON.stringify(snap, null, 1)}\n`);
}
if (argv.includes('--summary') || !arg('--out')) {
  const line = (m) => `${m.seat.padEnd(6)} work=${m.work.state}${m.work.taskId ? `(${m.work.taskId})` : ''} stop=${m.stop.state} auth=${m.auth.state}/${m.auth.reason} last=${m.lastActivity?.at ?? 'unknown'}`;
  console.log(`snapshot ${snap.generatedAt} repo=${snap.repo} calls=${src.rate?.calls ?? 'fixture'}`);
  for (const s of snap.sources) console.log(`source ${s.id}: ${s.ok ? `ok ${s.commit ? s.commit.slice(0, 7) : ''}` : s.error}`);
  for (const m of snap.team) console.log(line(m));
  console.log(`approvals=${snap.owner.approvals.status} next=${snap.owner.next.length} tasks=${snap.tasks.length} flags=${snap.flags.map((f) => f.kind).join(',') || 'none'}`);
}

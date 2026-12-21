#!/usr/bin/env node
// RN SELECT static site builder. Reads a catalog directory (catalog.json + policy.json [+ layout.json] + assets/) and writes a
// complete static site. It never fetches anything and never deploys: the output is a folder.
//   node select/build.mjs --catalog <dir> --out <dir> --mode preview|release [--now ISO] [--base-path /sub/]
//   --base-path: where the site will be served from (default "/"); used by the 404 page, which can appear at any URL.
//   node select/build.mjs --catalog <dir> --check [--mode …]      → validate only, print a summary (for MAYA/NOVA)
// Exit: 0 ok, 2 usage/read error, 7 catalog invalid (nothing written; an existing output is left untouched).
// The output folder is switched by rename (previous build kept until the new one is in place), and only if it is
// empty or an earlier RN SELECT build.
import { readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync, realpathSync, renameSync, rmSync, readdirSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/catalog.mjs';
import { renderSite } from './lib/render.mjs';
import { iconPng } from './lib/png.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), 'app');
export const LIMITS = { image: 1.5 * 1024 * 1024, video: 20 * 1024 * 1024 };
const MAGIC = {
  png: (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  mp4: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp',
};
MAGIC.jpeg = MAGIC.jpg;

// Every referenced asset must be a regular file (no symlink) inside <catalog>/assets, within size, with the right magic.
// The assets folder itself must be a real directory directly inside the catalogue (a symlinked folder would make
// an outside directory the boundary).
export function assetsBase(catalogDir) {
  const dir = join(catalogDir, 'assets');
  let st; try { st = lstatSync(dir); } catch { return null; }
  if (!st.isDirectory()) return null;
  const base = realpathSync(dir);
  return base === join(realpathSync(catalogDir), 'assets') ? base : null;
}
export function checkAsset(catalogDir, rel, kind) {
  const base = assetsBase(catalogDir);
  if (!base) return { ok: false, err: 'ASSETS_DIR' };
  const p = join(catalogDir, rel);
  let st; try { st = lstatSync(p); } catch { return { ok: false, err: `ASSET_MISSING:${rel}` }; }
  if (!st.isFile()) return { ok: false, err: `ASSET_NOT_FILE:${rel}` };
  if (!realpathSync(p).startsWith(base + sep)) return { ok: false, err: `ASSET_OUTSIDE:${rel}` };
  if (st.size > LIMITS[kind]) return { ok: false, err: `ASSET_TOO_LARGE:${rel}` };
  const buf = readFileSync(p);
  const ext = rel.split('.').pop();
  if (!MAGIC[ext]?.(buf)) return { ok: false, err: `ASSET_TYPE:${rel}` };
  return { ok: true, buf };
}

export function assetRefs(items, home = {}) {
  const refs = [];
  if (home.heroImage) refs.push([home.heroImage.src, 'image']);
  for (const p of items) {
    if (p.image) refs.push([p.image.src, 'image']);
    if (p.video) { refs.push([p.video.src, 'video']); if (p.video.poster) refs.push([p.video.poster, 'image']); }
  }
  return refs;
}

const sha = (b) => createHash('sha256').update(b).digest('hex');

// build({ catalogDir, mode, now }) → { ok, errs, files: Map(path → Buffer), summary }
export function build({ catalogDir, mode, now, basePath = '/' }) {
  let catalog, policy, layout = null;
  try { catalog = JSON.parse(readFileSync(join(catalogDir, 'catalog.json'), 'utf8')); policy = JSON.parse(readFileSync(join(catalogDir, 'policy.json'), 'utf8')); }
  catch { return { ok: false, code: 2, errs: ['READ_CATALOG_OR_POLICY'] }; }
  // layout.json is optional and updated independently of the catalogue; when present it must parse and validate.
  const lp = join(catalogDir, 'layout.json');
  if (existsSync(lp)) { try { layout = JSON.parse(readFileSync(lp, 'utf8')); } catch { return { ok: false, code: 2, errs: ['READ_LAYOUT'] }; } }
  const v = validate(catalog, policy, { mode, now, basePath, layout });
  if (!v.ok) return { ok: false, code: 7, errs: v.errs };
  const files = new Map();
  const errs = [];
  for (const [rel, kind] of assetRefs(v.site.items, v.site.home)) {
    if (files.has(rel)) continue;
    const a = checkAsset(catalogDir, rel, kind);
    if (a.ok) files.set(rel, a.buf); else errs.push(a.err);
  }
  if (errs.length) return { ok: false, code: 7, errs };
  // Generated files live outside assets/ (catalogue media only), and no file may ever replace another.
  const generated = [
    ...renderSite(v.site).map(({ path, html }) => [path, Buffer.from(html)]),
    ['static/site.css', readFileSync(join(APP, 'site.css'))],
    ['static/site.js', readFileSync(join(APP, 'site.js'))],
    ['static/icon.png', iconPng(180)],
    ['robots.txt', Buffer.from(mode === 'release' ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n')],
  ];
  for (const [path, buf] of generated) { if (files.has(path)) return { ok: false, code: 7, errs: [`PATH_COLLISION:${path}`] }; files.set(path, buf); }
  const items = v.site.items;
  const summary = { schema: 'rn-select-build/1', mode, basePath, generatedAt: now, listed: items.length, live: items.filter((p) => p.live).length, samples: items.filter((p) => !p.live).length, categories: v.site.categories.length, warnings: v.warnings };
  const manifest = { ...summary, files: Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b)).map(([p, b]) => [p, sha(b)])) };
  if (files.has('build-manifest.json')) return { ok: false, code: 7, errs: ['PATH_COLLISION:build-manifest.json'] };
  files.set('build-manifest.json', Buffer.from(JSON.stringify(manifest, null, 1) + '\n'));
  return { ok: true, code: 0, errs: [], files, summary };
}

// The new site is staged in full next to the output, then switched in by rename. The previous build is moved aside
// (not deleted) first, restored if the switch fails, and removed only once the new build is in place.
export function writeOut(out, files, { rename = renameSync } = {}) {
  const dest = resolve(out);
  const had = existsSync(dest);
  if (had) {
    if (!lstatSync(dest).isDirectory()) throw new Error('OUT_NOT_A_BUILD');
    const entries = readdirSync(dest);
    if (entries.length && !entries.includes('build-manifest.json')) throw new Error('OUT_NOT_A_BUILD');
  }
  const tmp = `${dest}.tmp-${process.pid}`;
  const old = `${dest}.old-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  rmSync(old, { recursive: true, force: true });
  try {
    for (const [p, b] of files) { const f = join(tmp, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b); }
  } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
  if (had) rename(dest, old);
  try { rename(tmp, dest); } catch (e) {
    if (had) renameSync(old, dest);
    rmSync(tmp, { recursive: true, force: true });
    throw new Error('OUT_SWITCH_FAILED');
  }
  if (had) rmSync(old, { recursive: true, force: true });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const catalogDir = arg('--catalog');
  const check = args.includes('--check');
  const mode = arg('--mode') ?? (check ? 'release' : undefined);
  const now = arg('--now') ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const out = arg('--out');
  const say = (o, code) => { console.log(JSON.stringify(o)); process.exit(code); };
  if (!catalogDir || !mode || (!check && !out)) say({ ok: false, code: 2, reason: 'USAGE' }, 2);
  const r = build({ catalogDir, mode, now, basePath: arg('--base-path') ?? '/' });
  if (!r.ok) say({ ok: false, code: r.code, errs: r.errs.slice(0, 50), more: Math.max(0, r.errs.length - 50) }, r.code);
  if (check) say({ ok: true, code: 0, ...r.summary }, 0);
  try { writeOut(out, r.files); } catch (e) { say({ ok: false, code: 2, reason: e.message }, 2); }
  say({ ok: true, code: 0, ...r.summary, files: r.files.size }, 0);
}

#!/usr/bin/env node
// RN SELECT product desk: add, change, categorise and list/unlist products in a catalog folder without touching the
// site design. Every change is checked with the same rules as the build (release mode) and written only if the whole
// catalog still passes, so a bad entry never reaches the site. Nothing here deploys; build + publish stay separate.
//   node select/scripts/product.mjs <catalogDir> <command> [...]
// Commands
//   list                                   all products: id, status, category, price, image, verification age, home slots
//   add <intake.json>                      new product from an intake file (see INTAKE below) → status candidate, next id
//   set <id> <field>=<value> ...           name, tagline, category, type, price, priceAt, priceNote, rank, link,
//                                          highlights, keywords (separate with |); price= or priceNote= with no value removes it
//   image <id> <file> --alt <text> --basis own|permitted|licensed --ref <where the right to use it comes from>
//   noimage <id>                           remove the product image (the site shows the category icon again; the file stays)
//   verify <id> --by OWNER|NOVA|CLAUDE [--ref <evidence>] [--fail link,spec,price,media]
//                                          record a verification now → status verified (listed on the next build)
//   off <id>                               unlist (status retired; kept in the catalog, removed from home slots)
//   on <id>                                list again (needs a verification no older than the build limit)
//   cat-add <id> <name> [icon]             new category; cat-rename <id> <name>; cat-icon <id> <icon>
//   home <recommend|seasonal> <add|remove> <id>    home page slots (order = order added)
//   hero [--eyebrow t] [--title t] [--sub t] [--season t]   seasonal banner text
//   check                                  validate only, print warnings
// Global: --dry-run (show the result, write nothing), --now <ISO> (clock for checks; default now).
// INTAKE (JSON): { "name", "category", "link", "tagline", "highlights": [..], "price"?, "priceAt"? (ISO or YYYY-MM-DD),
//   "priceNote"?, "keywords"? [..] (search only), "type"? (default conversion), "rank"?, "image"? { "file", "alt", "basis", "ref" } }
import { readFileSync, writeFileSync, renameSync, copyFileSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validate, SAFETY_HOLDS, ICONS, TYPES, LICENSE_BASES, CHECKS, ID_RE, isoOk, LAYOUT_LIMITS, VERIFY_MAX_DAYS } from '../lib/catalog.mjs';
import { LIMITS, checkAsset, assetRefs } from '../build.mjs';

const MAGIC = {
  png: (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};
MAGIC.jpeg = MAGIC.jpg;
const TEXT_FIELDS = ['name', 'tagline', 'category', 'type', 'priceNote', 'link', 'priceAt'];
const NUM_FIELDS = ['price', 'rank'];

export class DeskError extends Error {}
const fail = (m) => { throw new DeskError(m); };
const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
// A bare date is taken as noon Taipei time of that day (so it shows as that date on the site).
export const toIso = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T04:00:00Z` : s);

function readJson(p, fallback) {
  if (!existsSync(p)) { if (fallback !== undefined) return fallback; fail(`missing ${p}`); }
  return JSON.parse(readFileSync(p, 'utf8'));
}
function writeJson(p, v) {
  const tmp = `${p}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(v, null, 1)}\n`);
  renameSync(tmp, p);
}
export function load(dir) {
  return { catalog: readJson(join(dir, 'catalog.json')), policy: readJson(join(dir, 'policy.json')), layout: readJson(join(dir, 'layout.json'), null) };
}
const find = (catalog, id) => catalog.products.find((p) => p.id === id) ?? fail(`no product ${id}`);
export function nextId(catalog) {
  let n = Math.max(100, ...catalog.products.map((p) => Number(p.id.slice(3))));
  let id;
  do { if (n >= 9999) fail('no ids left'); id = `RS-${String(++n).padStart(4, '0')}`; } while (SAFETY_HOLDS.includes(id));
  return id;
}

// Copy an image into <dir>/assets as <id>-<content hash>.<ext> after type and size checks. Returns the catalog src.
function importImage(dir, id, file) {
  const ext = extname(file).slice(1).toLowerCase();
  if (!MAGIC[ext]) fail(`image must be .jpg, .jpeg, .png or .webp: ${file}`);
  const st = lstatSync(file);
  if (!st.isFile()) fail(`not a regular file: ${file}`);
  if (st.size > LIMITS.image) fail(`image over ${LIMITS.image} bytes: ${file}`);
  const buf = readFileSync(file);
  if (!MAGIC[ext](buf)) fail(`file content is not ${ext}: ${file}`);
  // Named by content: an import never overwrites a different file (one another product, poster or the hero may use).
  const src = `assets/${id.toLowerCase()}-${createHash('sha256').update(buf).digest('hex').slice(0, 12)}.${ext}`;
  return { src, apply: () => { mkdirSync(join(dir, 'assets'), { recursive: true }); copyFileSync(file, join(dir, src)); }, pending: src };
}
function imageEntry(alt, basis, ref, src) {
  if (!alt) fail('image needs --alt');
  if (!LICENSE_BASES.includes(basis)) fail(`--basis must be one of ${LICENSE_BASES.join(', ')}`);
  if (!ref) fail('image needs --ref (where the right to use it comes from)');
  return { src, alt, license: { basis, ref } };
}

function setField(p, k, v) {
  if (k === 'highlights' || k === 'keywords') { p[k] = v.split('|').map((x) => x.trim()).filter(Boolean); return; }
  if (NUM_FIELDS.includes(k)) {
    if (v === '') { delete p[k]; if (k === 'price') delete p.priceAt; return; }
    if (!/^\d+$/.test(v)) fail(`${k} must be a whole number`);
    p[k] = Number(v); return;
  }
  if (!TEXT_FIELDS.includes(k)) fail(`cannot set ${k}`);
  if (k === 'link') { p.link = { url: v }; return; }
  if (k === 'type' && !TYPES.includes(v)) fail(`type must be one of ${TYPES.join(', ')}`);
  if (v === '' && (k === 'priceNote' || k === 'priceAt')) { delete p[k]; return; }
  p[k] = k === 'priceAt' ? toIso(v) : v;
}
// Facts a verification vouches for; changing one makes the product unverified again (back to candidate).
const VOUCHED = ['name', 'category', 'price', 'priceAt', 'priceNote', 'link', 'highlights', 'tagline'];
function unverify(p) { if (p.verified) { delete p.verified; if (p.status === 'verified') p.status = 'candidate'; return true; } return false; }

function opts(args, names) {
  const o = {}; const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--') && names.includes(a.slice(2))) { o[a.slice(2)] = args[++i]; if (o[a.slice(2)] === undefined) fail(`${a} needs a value`); }
    else rest.push(a);
  }
  return [o, rest];
}

// Apply one command to an in-memory state. Returns { msg, files: [fn] } — files are copied only after the check passes.
export function run(state, dir, cmd, args, now) {
  const { catalog, policy } = state;
  const lay = (state.layout ??= { schema: 'rn-select-layout/1' });
  const files = [];
  const pending = new Set(); // asset paths that will be copied in only after the checks pass (already checked at import)
  let msg = '';
  const dropFromHome = (id) => { for (const k of Object.keys(LAYOUT_LIMITS)) if (Array.isArray(lay[k])) lay[k] = lay[k].filter((x) => x !== id); };
  switch (cmd) {
    case 'add': {
      const inPath = args[0] ?? fail('add <intake.json>');
      const t = readJson(inPath);
      const id = nextId(catalog);
      for (const k of ['name', 'category', 'link', 'tagline']) if (!t[k]) fail(`intake needs ${k}`);
      const p = { id, status: 'candidate', name: t.name, category: t.category, type: t.type ?? 'conversion', tagline: t.tagline,
        highlights: t.highlights ?? [], addedAt: now, link: { url: t.link }, market: policy.market ?? 'TW', currency: policy.currency ?? 'TWD' };
      if (t.price !== undefined) { p.price = t.price; p.priceAt = toIso(t.priceAt ?? fail('intake price needs priceAt (the day the price was read)')); }
      if (t.priceNote) p.priceNote = t.priceNote;
      if (t.rank !== undefined) p.rank = t.rank;
      if (t.keywords) p.keywords = t.keywords;
      if (t.image) {
        const im = importImage(dir, id, resolve(inPath, '..', t.image.file));
        p.image = imageEntry(t.image.alt, t.image.basis, t.image.ref, im.src); files.push(im.apply); pending.add(im.pending);
      }
      catalog.products.push(p);
      msg = `added ${id} (candidate: not on the site until verify)`;
      break;
    }
    case 'set': {
      const p = find(catalog, args[0] ?? fail('set <id> field=value'));
      const pairs = args.slice(1);
      if (!pairs.length) fail('set needs field=value');
      let touched = false;
      for (const kv of pairs) {
        const i = kv.indexOf('='); if (i < 1) fail(`expected field=value: ${kv}`);
        const k = kv.slice(0, i); setField(p, k, kv.slice(i + 1));
        if (VOUCHED.includes(k)) touched = true;
      }
      msg = `updated ${p.id}`;
      if (touched && unverify(p)) { dropFromHome(p.id); msg += ' — facts changed, verification cleared (candidate until verify again)'; }
      break;
    }
    case 'image': {
      const [o, rest] = opts(args, ['alt', 'basis', 'ref']);
      const p = find(catalog, rest[0] ?? fail('image <id> <file> ...'));
      const im = importImage(dir, p.id, rest[1] ?? fail('image <id> <file>'));
      p.image = imageEntry(o.alt, o.basis, o.ref, im.src); files.push(im.apply); pending.add(im.pending);
      msg = `image set on ${p.id} (${im.src}; right: ${o.basis} — ${o.ref})`;
      if (unverify(p)) { dropFromHome(p.id); msg += ' — media changed, verification cleared (candidate until verify again)'; }
      break;
    }
    case 'noimage': {
      const p = find(catalog, args[0] ?? fail('noimage <id>'));
      // The file itself is kept: it may still be a video poster or the hero, and an unused file is harmless.
      const old = p.image?.src; delete p.image;
      msg = `image removed from ${p.id}`;
      if (old && unverify(p)) { dropFromHome(p.id); msg += ' — media changed, verification cleared (candidate until verify again)'; }
      break;
    }
    case 'verify': {
      const [o, rest] = opts(args, ['by', 'ref', 'fail']);
      const p = find(catalog, rest[0] ?? fail('verify <id> --by ...'));
      if (SAFETY_HOLDS.includes(p.id)) fail(`${p.id} SAFETY_HOLD: reviewed release required`);
      const failed = o.fail ? o.fail.split(',') : [];
      for (const f of failed) if (!CHECKS.includes(f)) fail(`--fail takes ${CHECKS.join(',')}`);
      p.verified = { by: o.by ?? fail('verify needs --by'), at: now, ...(o.ref ? { ref: o.ref } : {}), checks: Object.fromEntries(CHECKS.map((c) => [c, !failed.includes(c)])) };
      p.status = 'verified';
      msg = `${p.id} verified by ${o.by}${failed.length ? ` (failed: ${failed.join(',')} — build will refuse until fixed)` : ''}`;
      break;
    }
    case 'off': { const p = find(catalog, args[0] ?? fail('off <id>')); p.status = 'retired'; dropFromHome(p.id); msg = `${p.id} unlisted`; break; }
    case 'on': {
      const p = find(catalog, args[0] ?? fail('on <id>'));
      if (SAFETY_HOLDS.includes(p.id)) fail(`${p.id} SAFETY_HOLD: reviewed release required`);
      if (!p.verified) fail(`${p.id} has no verification: run verify`);
      p.status = 'verified'; msg = `${p.id} listed`; break;
    }
    case 'cat-add': {
      const [id, name, icon] = args;
      if (!id || !name) fail('cat-add <id> <name> [icon]');
      if (catalog.categories.some((c) => c.id === id)) fail(`category ${id} exists`);
      if (icon && !ICONS.includes(icon)) fail(`icon must be one of ${ICONS.join(', ')}`);
      catalog.categories.push({ id, name, ...(icon ? { icon } : {}) }); msg = `category ${id} added`; break;
    }
    case 'cat-rename': { const c = catalog.categories.find((x) => x.id === args[0]) ?? fail(`no category ${args[0]}`); c.name = args[1] ?? fail('cat-rename <id> <name>'); msg = `category ${c.id} renamed`; break; }
    case 'cat-icon': {
      const c = catalog.categories.find((x) => x.id === args[0]) ?? fail(`no category ${args[0]}`);
      if (!ICONS.includes(args[1])) fail(`icon must be one of ${ICONS.join(', ')}`);
      c.icon = args[1]; msg = `category ${c.id} icon ${c.icon}`; break;
    }
    case 'home': {
      const [slot, op, id] = args;
      if (!['recommend', 'seasonal'].includes(slot) || !['add', 'remove'].includes(op) || !id) fail('home <recommend|seasonal> <add|remove> <id>');
      const p = find(catalog, id);
      const a = (lay[slot] ??= []);
      if (op === 'add') { if (SAFETY_HOLDS.includes(p.id)) fail(`${id} SAFETY_HOLD`); if (p.status !== 'verified') fail(`${id} is not listed (status ${p.status})`); if (!a.includes(id)) a.push(id); }
      else lay[slot] = a.filter((x) => x !== id);
      msg = `${slot}: ${lay[slot].join(', ') || '(empty)'}`; break;
    }
    case 'hero': {
      const [o] = opts(args, ['eyebrow', 'title', 'sub', 'season']);
      const map = { eyebrow: 'heroEyebrow', title: 'heroTitle', sub: 'heroSub', season: 'seasonTitle' };
      if (!Object.keys(o).length) fail('hero needs --eyebrow/--title/--sub/--season');
      for (const [k, v] of Object.entries(o)) lay[map[k]] = v;
      msg = 'banner text updated'; break;
    }
    case 'list': case 'check': break;
    default: fail(`unknown command ${cmd}`);
  }
  return { msg, files, pending };
}

// The files a release build would read must already be valid (or be pending imports that were checked on the way in).
export function assetErrors(dir, site, pending = new Set()) {
  return assetRefs(site.items, site.home).filter(([src]) => !pending.has(src)).map(([src, kind]) => checkAsset(dir, src, kind)).filter((r) => !r.ok).map((r) => r.err);
}

export function listing(state, now) {
  const lay = state.layout ?? {};
  const cats = new Map(state.catalog.categories.map((c) => [c.id, c.name]));
  return state.catalog.products.map((p) => {
    const age = p.verified ? Math.floor((Date.parse(now) - Date.parse(p.verified.at)) / 86400e3) : null;
    const slots = ['recommend', 'seasonal'].filter((k) => lay[k]?.includes(p.id)).join('+');
    return [p.id, p.status, cats.get(p.category) ?? p.category, p.price ? `NT$${p.price}` : '—', p.image ? 'photo' : 'icon',
      age === null ? 'unverified' : `verified ${age}d ago (expires in ${VERIFY_MAX_DAYS - age}d)`, slots || '-', p.name].join('\t');
  }).join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const dry = argv.includes('--dry-run');
  const ni = argv.indexOf('--now');
  const now = ni >= 0 ? argv.splice(ni, 2)[1] : isoNow();
  const args = argv.filter((a) => a !== '--dry-run');
  const [dir, cmd, ...rest] = args;
  if (!dir || !cmd) { console.error('usage: product.mjs <catalogDir> <command> [...] (see the header of this file)'); process.exit(2); }
  try {
    if (!isoOk(now)) fail('--now must be ISO like 2026-12-26T00:00:00Z');
    const state = load(dir);
    const { msg, files, pending } = run(state, dir, cmd, rest, now);
    if (cmd === 'list') { console.log(listing(state, now)); process.exit(0); }
    const v = validate(state.catalog, state.policy, { mode: 'release', now, layout: state.layout });
    const errs = v.ok ? assetErrors(dir, v.site, pending) : v.errs;
    if (errs.length) { console.error(`REFUSED — the catalog would not build:\n  ${errs.join('\n  ')}`); process.exit(7); }
    for (const w of v.warnings ?? []) console.log(`warning: ${w}`);
    if (cmd === 'check') { console.log(`ok: ${v.site.items.length} products listed`); process.exit(0); }
    if (dry) { console.log(`${msg}\n(dry run: nothing written)`); process.exit(0); }
    state.catalog.updatedAt = now;
    for (const f of files) f();
    writeJson(join(dir, 'catalog.json'), state.catalog);
    writeJson(join(dir, 'layout.json'), state.layout);
    console.log(`${msg}\nok: ${v.site.items.length} products listed after this change`);
  } catch (e) {
    if (e instanceof DeskError || e instanceof SyntaxError) { console.error(`error: ${e.message}`); process.exit(2); }
    throw e;
  }
}

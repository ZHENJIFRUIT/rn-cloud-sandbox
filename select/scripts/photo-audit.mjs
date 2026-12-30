#!/usr/bin/env node
// Private release prerequisite for the product-image remediation. Never publishes proof or fetches images.
// Usage: node select/scripts/photo-audit.mjs <private catalog dir> [ISO timestamp]
// This checks recorded evidence and bytes, not the truth of the recorded authorization or photo identity.
import { readFileSync, lstatSync, realpathSync, existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validate, isoOk } from '../lib/catalog.mjs';
import { checkAsset } from '../build.mjs';
const sha = b => createHash('sha256').update(b).digest('hex');
const hash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const origins = new Map([['merchant-original', 'permitted'], ['own-original', 'own'], ['licensed-original', 'licensed']]);
const PROOF = /^evidence\/photo-rights\/[a-zA-Z0-9_-]+\.(pdf|txt|png|jpg|jpeg|webp|eml)$/;
function proofBytes(dir, rel) {
  if (typeof rel !== 'string' || !PROOF.test(rel)) return null;
  try {
    const p = join(dir, rel), root = realpathSync(dir);
    for (const d of ['evidence', 'evidence/photo-rights']) if (!lstatSync(join(dir, d)).isDirectory()) return null;
    const stat = lstatSync(p);
    if (!stat.isFile() || !stat.size || stat.size > 20 * 1024 * 1024 || realpathSync(p) !== root + sep + rel.replaceAll('/', sep)) return null;
    return readFileSync(p);
  } catch { return null; }
}
export function photoAudit(dir, now = new Date().toISOString()) {
  let catalog, policy, layout, evidence;
  const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  try {
    catalog = read('catalog.json'); policy = read('policy.json');
    layout = existsSync(join(dir, 'layout.json')) ? read('layout.json') : null;
  } catch { return { ok: false, code: 2, errors: ['CATALOG_READ'] }; }
  const valid = validate(catalog, policy, { mode: 'release', now, layout });
  if (!valid.ok) return { ok: false, code: 7, errors: valid.errs.map(x => x.split(':').slice(0, 2).join(':')) };
  try { evidence = existsSync(join(dir, 'photo-evidence.json')) ? read('photo-evidence.json') : { schema: 'rn-select-photo-evidence/1', records: [] }; }
  catch { return { ok: false, code: 7, errors: ['EVIDENCE_READ'] }; }
  if (evidence?.schema !== 'rn-select-photo-evidence/1' || !Array.isArray(evidence.records)) return { ok: false, code: 7, errors: ['EVIDENCE_SHAPE'] };
  const ids = new Set();
  for (const r of evidence.records) {
    if (!r || typeof r.id !== 'string' || !/^RS-\d{4}$/.test(r.id) || ids.has(r.id)) return { ok: false, code: 7, errors: ['EVIDENCE_ID_OR_DUPLICATE'] };
    ids.add(r.id);
  }
  const records = new Map(evidence.records.map(r => [r.id, r]));
  const products = valid.site.items.map(p => {
    const reasons = [];
    const r = records.get(p.id);
    if (!p.image) reasons.push('MAIN_IMAGE_MISSING');
    else {
      if (p.image.ai !== false) reasons.push('NON_AI_NOT_EXPLICIT');
      const a = checkAsset(dir, p.image.src, 'image');
      if (!a.ok) reasons.push('IMAGE_FILE_INVALID');
      if (r && (!hash(r.imageSha256) || !a.ok || sha(a.buf) !== r.imageSha256)) reasons.push('IMAGE_HASH_MISMATCH');
    }
    if (!r) reasons.push('RIGHTS_EVIDENCE_MISSING');
    else {
      if (!origins.has(r.origin) || p.image?.license?.basis !== origins.get(r.origin)) reasons.push('ORIGIN_OR_LICENSE_MISMATCH');
      if (r.ai !== false || r.skuMatched !== true) reasons.push('SKU_OR_ORIGIN_NOT_VERIFIED');
      if (r.allowedOn !== 'rn-select-public-website' || typeof r.source !== 'string' || !r.source.trim()) reasons.push('PUBLIC_SCOPE_OR_SOURCE_MISSING');
      if (!['OWNER', 'NOVA'].includes(r.reviewedBy) || !isoOk(r.reviewedAt) || Date.parse(r.reviewedAt) > Date.parse(now)) reasons.push('REVIEW_MISSING');
      if (r.validUntil !== undefined && (!isoOk(r.validUntil) || Date.parse(r.validUntil) <= Date.parse(now))) reasons.push('RIGHTS_EXPIRED');
      const proof = proofBytes(dir, r.proofPath);
      if (!proof || !hash(r.proofSha256) || sha(proof) !== r.proofSha256 || p.image?.license?.ref !== r.proofPath) reasons.push('PROOF_INVALID_OR_UNBOUND');
    }
    return { id: p.id, ok: reasons.length === 0, reasons };
  });
  const ready = products.filter(p => p.ok).length;
  return { ok: ready === products.length, code: ready === products.length ? 0 : 7, total: products.length, ready, products };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, now] = process.argv.slice(2);
  const result = dir ? photoAudit(dir, now) : { ok: false, code: 2, errors: ['USAGE'] };
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.code;
}

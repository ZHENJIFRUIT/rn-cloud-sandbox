import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { demoCatalog, DEMO_POLICY, DEMO_NOW } from '../select/fixtures/make-demo.mjs';
import { png } from '../select/lib/png.mjs';
import { photoAudit } from '../select/scripts/photo-audit.mjs';
import { validPhotoCardInventory } from '../select/scripts/photo-browser.mjs';
const sha = b => createHash('sha256').update(b).digest('hex');
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rn-photo-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const c = demoCatalog();
  c.products = [c.products[0]];
  const p = c.products[0];
  const path = 'evidence/photo-rights/fixture.txt';
  const image = png(2, 2, () => [0, 0, 0, 255]); // synthetic bytes only; never a real product or authorization
  const proof = Buffer.from('SYNTHETIC TEST RECORD ONLY');
  mkdirSync(join(dir, 'assets')); mkdirSync(join(dir, 'evidence/photo-rights'), { recursive: true });
  writeFileSync(join(dir, p.image.src), image); writeFileSync(join(dir, path), proof);
  p.image.ai = false; p.image.license = { basis: 'permitted', ref: path };
  const e = { schema:'rn-select-photo-evidence/1', records:[{ id:p.id, origin:'merchant-original', ai:false, skuMatched:true, allowedOn:'rn-select-public-website', source:'SYNTHETIC TEST ONLY', reviewedBy:'OWNER', reviewedAt:DEMO_NOW, imageSha256:sha(image), proofPath:path, proofSha256:sha(proof) }] };
  const save = () => { writeFileSync(join(dir,'catalog.json'),JSON.stringify(c)); writeFileSync(join(dir,'photo-evidence.json'),JSON.stringify(e)); writeFileSync(join(dir,'policy.json'),JSON.stringify(DEMO_POLICY)); };
  const run = () => { save(); return photoAudit(dir, DEMO_NOW); };
  return { dir,p,e,run };
}
test('photo audit requires all live products with matching image and rights evidence; synthetic fixture only', t => {
  assert.equal(fixture(t).run().ok, true);
});
for (const [name, change, reason] of [
  ['missing main image', f => delete f.p.image, 'MAIN_IMAGE_MISSING'],
  ['not explicitly non-AI', f => delete f.p.image.ai, 'NON_AI_NOT_EXPLICIT'],
  ['wrong image hash', f => f.e.records[0].imageSha256 = '0'.repeat(64), 'IMAGE_HASH_MISMATCH'],
  ['wrong sku', f => f.e.records[0].skuMatched = false, 'SKU_OR_ORIGIN_NOT_VERIFIED'],
  ['missing proof', f => f.e.records = [], 'RIGHTS_EVIDENCE_MISSING'],
  ['wrong scope', f => f.e.records[0].allowedOn = 'social-only', 'PUBLIC_SCOPE_OR_SOURCE_MISSING'],
  ['wrong proof hash', f => f.e.records[0].proofSha256 = '0'.repeat(64), 'PROOF_INVALID_OR_UNBOUND'],
  ['expired rights', f => f.e.records[0].validUntil = DEMO_NOW, 'RIGHTS_EXPIRED'],
  ['path traversal', f => f.e.records[0].proofPath = '../fixture.txt', 'PROOF_INVALID_OR_UNBOUND'],
  ['symlink proof', f => { const p = join(f.dir, f.e.records[0].proofPath); rmSync(p); symlinkSync(join(f.dir,'catalog.json'),p); }, 'PROOF_INVALID_OR_UNBOUND'],
]) test('rejects ' + name, t => {
  const f = fixture(t); change(f); const r = f.run();
  assert.equal(r.ok,false); assert.ok(r.products[0].reasons.includes(reason),JSON.stringify(r));
});
test('AI-marked product is forbidden by release validation', t => {
  const f = fixture(t); f.p.image.ai = true; const r=f.run(); assert.equal(r.ok,false); assert.ok(r.errors.some(x=>x.includes('RELEASE_AI_PRODUCT_IMAGE')));
});
test('duplicate record fails closed', t => {
  const f = fixture(t); f.e.records.push(f.e.records[0]); assert.equal(f.run().ok,false);
});

test('strict photo browser inventory accepts legal SKU routes and still visits details when images are missing', () => {
  const cards = [{ id:'RS-0001', href:'p/RS-0001.html', image:null }, { id:'RS-0105', href:'p/RS-0105.html', image:'local' }];
  assert.equal(validPhotoCardInventory(cards, 2), true);
  assert.equal(validPhotoCardInventory(cards, 3), false);
  assert.equal(validPhotoCardInventory([cards[0], cards[0]], 2), false);
  assert.equal(validPhotoCardInventory([{ ...cards[0], href:'../p/RS-0001.html' }, cards[1]], 2), false);
  assert.equal(validPhotoCardInventory([{ id:'RS-xxxx', href:'p/RS-xxxx.html' }, cards[1]], 2), false);
  assert.equal(validPhotoCardInventory(null,2), false);
});

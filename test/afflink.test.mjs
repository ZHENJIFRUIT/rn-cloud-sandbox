// Affiliate redirect-link tool tests. Synthetic data only (fictional hosts on reserved example domains).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLink, canonicalProduct, readTarget, compareTargets, landingTarget, SUB_RE } from '../select/scripts/afflink.mjs';

const POL = { hosts: ['go.shop.example', 'shop.example'], affiliateId: '12345678901' };
const ORIGIN = 'https://shop.example/product/111/222';

test('build: standard URL syntax (no stray ?&), origin canonicalised and encoded once', () => {
  const r = buildLink({ policy: POL, redirHost: 'go.shop.example', origin: 'https://shop.example/Some-Thing-i.111.222?sp_atk=x', affiliateId: '12345678901', subId: 'rnselect-t1---' });
  assert.equal(r.link, 'https://go.shop.example/an_redir?origin_link=https%3A%2F%2Fshop.example%2Fproduct%2F111%2F222&affiliate_id=12345678901&sub_id=rnselect-t1---');
  const u = new URL(r.link);
  assert.equal(u.searchParams.get('origin_link'), ORIGIN);
  assert.deepEqual([...u.searchParams.keys()], ['origin_link', 'affiliate_id', 'sub_id']);
  assert.equal(canonicalProduct('https://shop.example/opaanlp/111/222', POL).url, ORIGIN);
});

test('build: refuses foreign hosts, bad ids, malformed sub ids', () => {
  const ok = { policy: POL, redirHost: 'go.shop.example', origin: ORIGIN, affiliateId: '12345678901', subId: 'a-b-c-d-e' };
  for (const bad of [{ redirHost: 'evil.example' }, { origin: 'https://evil.example/product/1/2' }, { origin: 'http://shop.example/product/1/2' },
    { origin: 'https://shop.example/search?q=1' }, { affiliateId: '14354840000x' }, { affiliateId: '' }, { subId: 'a-b-c' }, { subId: 'a b-c-d-e-f' }, { subId: 'a&x=1-b-c-d-e' }, { affiliateId: '99999999999' }]) {
    assert.throws(() => buildLink({ ...ok, ...bad }), JSON.stringify(bad));
  }
  assert.ok(SUB_RE.test('----') && !SUB_RE.test('-----'));
  // R2 (CODEX): without a trusted id in the policy nothing is built.
  assert.throws(() => buildLink({ ...ok, policy: { hosts: POL.hosts } }), /policy.affiliateId/);
});

test('landing page: web fallback httpUrl is read (JSON-escaped); foreign host ignored; compare checks affiliate + sub id', () => {
  const tgt = 'https://shop.example/opaanlp/111/222?mmp_pid=an_123&uls_trackid=a1&utm_campaign=-&utm_content=s1-t---&utm_medium=affiliates&utm_source=an_123&utm_term=b2';
  const body = `<script>x({httpUrl:${JSON.stringify(tgt).replace(/\//g, '\\/').replace(/&/g, '\\u0026')},fallbackTime:1})</script>`;
  const gen = landingTarget(body, POL);
  assert.equal(gen.item, '222'); assert.equal(gen.utm_content, 's1-t---');
  assert.equal(landingTarget(body.replace(/shop\.example/g, 'evil.example'), POL), null);
  const off = readTarget('https://shop.example/opaanlp/111/222?utm_source=an_123&utm_medium=affiliates&uls_trackid=z&utm_term=y&utm_content=----');
  assert.equal(compareTargets(off, gen, 's1-t---').ok, true);
  assert.equal(compareTargets(off, { ...gen, utm_source: 'an_999' }, 's1-t---').checks.same_affiliate, false);
  assert.equal(compareTargets(off, { ...gen, item: '223' }).ok, false);
  assert.equal(compareTargets(off, gen, 'other').checks.sub_id_carried, false);
  // R1 (CODEX): conflicting mmp_pid is rejected; its absence is allowed.
  assert.equal(compareTargets({ ...off, mmp_pid: 'an_123' }, { ...gen, mmp_pid: 'an_999' }, 's1-t---').checks.mmp_pid_consistent, false);
  assert.equal(compareTargets(off, { ...gen, mmp_pid: 'an_999' }, 's1-t---').ok, false);
  assert.equal(compareTargets({ ...off, mmp_pid: null }, { ...gen, mmp_pid: null }, 's1-t---').ok, true);
});

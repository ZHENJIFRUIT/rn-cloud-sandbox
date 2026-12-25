#!/usr/bin/env node
// Affiliate redirect-link tool (stand-alone test tool; NOT used by the storefront build).
// Builds a merchant "an_redir" tracking link per the merchant's short-link implementation guideline, and inspects one
// redirect hop (no following, one request; reads an app-open landing page's web fallback when there is no HTTP redirect) so a generated link can be compared with an official short link.
// No merchant name, account id or link lives in this file: everything comes from the command line / policy file.
//   node select/scripts/afflink.mjs build   --policy <policy.json> --redir-host <host> --origin <product url> --affiliate-id <digits> --sub-id <a-b-c-d-e>
//   node select/scripts/afflink.mjs inspect --policy <policy.json> <link>            → one request, prints the redirect target and its parameters
//   node select/scripts/afflink.mjs compare --policy <policy.json> <official> <generated> [--expect-sub <sub-id>]
// Rules enforced (guideline examples contain stray "?&" and spaces; this follows standard URL syntax instead):
//   - redir host and origin host must be policy link hosts (https, no credentials, no port);
//   - origin is reduced to https://<host>/product/<shop>/<item> (or kept if already canonical) and percent-encoded once;
//   - affiliate id: 5–20 digits and equal to policy.affiliateId (the account's own id; any other id is refused); sub id: exactly five hyphen-separated slots of [A-Za-z0-9_] (empty slots allowed), ≤ 100 chars;
//   - output: https://<redir-host>/an_redir?origin_link=<enc>&affiliate_id=<id>&sub_id=<sub>
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export class LinkError extends Error {}
const fail = (m) => { throw new LinkError(m); };
const hostOk = (h, policy) => policy.hosts.includes(h);
function httpsUrl(s, policy, what) {
  let u; try { u = new URL(s); } catch { fail(`${what}: not a URL`); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) fail(`${what}: must be plain https`);
  if (!hostOk(u.hostname, policy)) fail(`${what}: host ${u.hostname} not in policy hosts`);
  return u;
}
// Product URL → canonical https://host/product/<shop>/<item>. Accepts /product/s/i, /<slug>-i.<s>.<i>, /opaanlp/s/i.
export function canonicalProduct(s, policy) {
  const u = httpsUrl(s, policy, 'origin');
  const m = u.pathname.match(/^\/(?:product|opaanlp)\/(\d{1,15})\/(\d{1,15})\/?$/) || u.pathname.match(/-i\.(\d{1,15})\.(\d{1,15})\/?$/);
  if (!m) fail('origin: not a product URL (need /product/<shop>/<item> or …-i.<shop>.<item>)');
  return { url: `https://${u.hostname}/product/${m[1]}/${m[2]}`, shop: m[1], item: m[2] };
}
export const SUB_RE = /^[A-Za-z0-9_]{0,40}(-[A-Za-z0-9_]{0,40}){4}$/;
export function buildLink({ policy, redirHost, origin, affiliateId, subId }) {
  if (!hostOk(redirHost, policy)) fail(`redir host ${redirHost} not in policy hosts`);
  if (!/^\d{5,20}$/.test(affiliateId ?? '')) fail('affiliate id: 5–20 digits');
  // Trusted id: the policy must name the account's own id, and only that id is accepted (no link for anyone else).
  if (!policy.affiliateId) fail('policy.affiliateId (the account\'s own id) is required');
  if (affiliateId !== policy.affiliateId) fail('affiliate id differs from policy.affiliateId');
  if (!SUB_RE.test(subId ?? '') || subId.length > 100) fail('sub id: five hyphen-separated slots of letters, digits or _');
  const p = canonicalProduct(origin, policy);
  const link = `https://${redirHost}/an_redir?origin_link=${encodeURIComponent(p.url)}&affiliate_id=${affiliateId}&sub_id=${subId}`;
  return { link, ...p };
}

// Parse a redirect target into the facts we compare (no secrets: tracking ids only).
export function readTarget(loc) {
  const u = new URL(loc);
  const m = u.pathname.match(/\/(?:product|opaanlp)\/(\d+)\/(\d+)/) || u.pathname.match(/-i\.(\d+)\.(\d+)/);
  const q = Object.fromEntries(u.searchParams);
  return { host: u.hostname, shop: m?.[1] ?? null, item: m?.[2] ?? null, utm_source: q.utm_source ?? null, mmp_pid: q.mmp_pid ?? null,
    utm_medium: q.utm_medium ?? null, utm_content: q.utm_content ?? null, utm_campaign: q.utm_campaign ?? null,
    uls_trackid: q.uls_trackid ? 'present' : null, utm_term: q.utm_term ? 'present' : null };
}
async function hop(link, policy) {
  httpsUrl(link, policy, 'link');
  const r = await fetch(link, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } });
  const loc = r.headers.get('location');
  if (loc) return { status: r.status, via: 'http-redirect', target: readTarget(new URL(loc, link).href) };
  const t = r.status === 200 ? landingTarget(await r.text(), policy) : null;
  return { status: r.status, via: t ? 'landing-page httpUrl' : 'none', target: t };
}
// Some redirect links answer 200 with an app-open landing page whose web fallback is a JSON-escaped "httpUrl".
export function landingTarget(body, policy) {
  const m = body.match(/httpUrl:"((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  let u; try { u = JSON.parse(`"${m[1]}"`); } catch { return null; }
  try { if (!policy.hosts.includes(new URL(u).hostname)) return null; } catch { return null; }
  return readTarget(u);
}
export function compareTargets(a, b, expectSub) {
  const checks = {
    same_host: a.host === b.host, same_shop: !!a.shop && a.shop === b.shop, same_item: !!a.item && a.item === b.item,
    same_affiliate: !!a.utm_source && a.utm_source === b.utm_source,
    // mmp_pid is a second affiliate identifier: when present it must agree with utm_source and between the two links.
    mmp_pid_consistent: [a, b].every((t) => t.mmp_pid == null || t.mmp_pid === t.utm_source) && (a.mmp_pid == null || b.mmp_pid == null || a.mmp_pid === b.mmp_pid),
    medium_affiliates: b.utm_medium === 'affiliates',
    tracking_ids_issued: b.uls_trackid === 'present' && b.utm_term === 'present',
  };
  if (expectSub !== undefined) checks.sub_id_carried = b.utm_content === expectSub;
  return { ok: Object.values(checks).every(Boolean), checks };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
  const cmd = argv.shift();
  try {
    const pp = opt('--policy') ?? fail('--policy <policy.json> required');
    const policy = JSON.parse(readFileSync(pp, 'utf8'));
    if (cmd === 'build') {
      console.log(JSON.stringify(buildLink({ policy, redirHost: opt('--redir-host'), origin: opt('--origin'), affiliateId: opt('--affiliate-id'), subId: opt('--sub-id') }), null, 1));
    } else if (cmd === 'inspect') {
      console.log(JSON.stringify(await hop(argv[0] ?? fail('inspect <link>'), policy), null, 1));
    } else if (cmd === 'compare') {
      const expect = opt('--expect-sub');
      const [o, g] = argv; if (!o || !g) fail('compare <official> <generated>');
      const a = await hop(o, policy); const b = await hop(g, policy);
      if (!a.target || !b.target) fail(`no redirect (official ${a.status}, generated ${b.status})`);
      console.log(JSON.stringify({ official: a, generated: b, ...compareTargets(a.target, b.target, expect) }, null, 1));
    } else fail('command: build | inspect | compare');
  } catch (e) {
    if (e instanceof LinkError) { console.error(`error: ${e.message}`); process.exit(2); }
    throw e;
  }
}

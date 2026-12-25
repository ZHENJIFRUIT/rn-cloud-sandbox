#!/usr/bin/env node
// Pre-publish scan of a built site folder (run before anything is copied to the public site repository).
//   node select/scripts/scan-public.mjs <siteDir> --policy <policy.json> [--deny <file with one word per line>]
// Fails (exit 1) on: a file type a static storefront does not need; a key/token/password-shaped string; an e-mail
// address other than policy.contact; a phone-number-shaped string; an absolute URL whose host is neither a policy link
// host nor (when policy.analytics is on) one of the two Cloudflare Web Analytics hosts; a 32-hex string other than
// the public analytics token; any word from --deny (e.g. the merchant export's column names). Exit 0 prints a summary.
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const policyPath = opt('--policy');
const denyPath = opt('--deny');
const [dir] = argv;
if (!dir || !policyPath) { console.error('usage: scan-public.mjs <siteDir> --policy <policy.json> [--deny <file>]'); process.exit(2); }
const policy = JSON.parse(readFileSync(policyPath, 'utf8'));
const deny = denyPath ? readFileSync(denyPath, 'utf8').split(/\r?\n/).map((s) => s.replace(/^\uFEFF/, '').trim()).filter(Boolean) : [];
const ALLOWED_EXT = new Set(['.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.webp', '.mp4', '.txt', '.json', '.webmanifest', '.svg', '']);
const TEXT_EXT = new Set(['.html', '.css', '.js', '.txt', '.json', '.webmanifest', '.svg', '']);
const CF = policy.analytics ? ['static.cloudflareinsights.com', 'cloudflareinsights.com'] : [];
const hostsOk = new Set([...(policy.hosts ?? []), ...CF]);
// Namespaces that appear inside inline SVG and are not requests.
const NS = new Set(['www.w3.org']);
const SECRET = [/ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /\bsk-[A-Za-z0-9]{20,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/, /AIza[0-9A-Za-z_-]{35}/, /\b(pass(word)?|secret|api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key)["']?\s*[:=]\s*['"][^'"]{6,}/i];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g;
const PHONE = /(?<![\d.])(09\d{2}[- ]?\d{3}[- ]?\d{3}|\+886[- ]?\d{1,2}[- ]?\d{3,4}[- ]?\d{3,4})(?!\d)/g;
const URL_RE = /https?:\/\/[^\s"'<>);\\]+/g;
const HEX32 = /\b[a-f0-9]{32}\b/g;

const problems = [];
const hosts = new Map();
let files = 0; let bytes = 0;
function walk(d) {
  for (const n of readdirSync(d)) {
    if (n === '.git') continue;
    const p = join(d, n); const st = lstatSync(p); const rel = relative(dir, p);
    if (st.isSymbolicLink()) { problems.push(`symlink: ${rel}`); continue; }
    if (st.isDirectory()) { walk(p); continue; }
    files++; bytes += st.size;
    const ext = extname(n).toLowerCase();
    if (!ALLOWED_EXT.has(ext) || (ext === '' && n !== '.nojekyll')) { problems.push(`file type: ${rel}`); continue; }
    if (!TEXT_EXT.has(ext)) continue;
    const s = readFileSync(p, 'utf8');
    for (const re of SECRET) if (re.test(s)) problems.push(`secret-shaped string (${re.source.slice(0, 16)}…): ${rel}`);
    for (const m of s.match(EMAIL) ?? []) if (m !== policy.contact) problems.push(`e-mail ${m}: ${rel}`);
    for (const m of s.match(PHONE) ?? []) problems.push(`phone-shaped ${m}: ${rel}`);
    for (const m of s.match(URL_RE) ?? []) {
      let h; try { h = new URL(m).hostname; } catch { problems.push(`bad url ${m}: ${rel}`); continue; }
      if (NS.has(h)) continue;
      if (!hostsOk.has(h)) problems.push(`external host ${h}: ${rel}`);
      else hosts.set(m, (hosts.get(m) ?? 0) + 1);
    }
    for (const m of s.match(HEX32) ?? []) if (m !== policy.analytics?.token) problems.push(`32-hex string: ${rel}`);
    for (const w of deny) if (s.includes(w)) problems.push(`denied word "${w}": ${rel}`);
  }
}
walk(dir);
const urls = [...hosts.keys()].sort();
console.log(JSON.stringify({ ok: problems.length === 0, files, bytes, externalUrls: urls, contact: policy.contact ?? null, analytics: !!policy.analytics, denyWords: deny.length, problems: [...new Set(problems)] }, null, 1));
process.exit(problems.length ? 1 : 0);

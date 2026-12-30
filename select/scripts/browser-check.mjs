#!/usr/bin/env node
// Simulated device check (NOT a real-device acceptance): headless Chrome over the DevTools protocol, three sizes:
// phone 390×844 (DPR 3, touch, iPhone UA), tablet 820×1180, computer 1280×900. Needs a server on a built folder.
//   node select/scripts/browser-check.mjs <screenshotDir> [baseUrl] [chromePath] [--q <search term that matches>] [--analytics]
// --expect-main-images N: strict all-product photo check in phone and desktop Chromium viewports.
// --analytics: the site has Cloudflare Web Analytics on. Requests to its two hosts are then allowed (and recorded with
// their HTTP status); every page must carry exactly one beacon script, and at least one beacon report must be accepted.
// Every page and size: no horizontal overflow, footer disclosure visible, no console/CSP error, no request to any
// other origin. Phone: bottom tab bar shown, top category bar hidden, 2 cards per row, tap targets ≥ 44 px for
// buttons/tabs/favourites. Computer: category bar shown, tab bar hidden, 4–7 cards per row. Flows: search (hit,
// miss), favourite add → 收藏 page → remove, product view → 足跡 page, buy button = sponsored link + standard sentence.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const qi = argv.indexOf('--q');
const TERM = qi >= 0 ? argv.splice(qi, 2)[1] : '唇';
const ai = argv.indexOf('--analytics');
const ANALYTICS = ai >= 0 && !!argv.splice(ai, 1);
const ci = argv.indexOf('--contact');
const CONTACT = ci >= 0 ? argv.splice(ci, 2)[1] : null; // expected footer mailto address, if the site has one
// Strict photo acceptance: require the expected catalogue count, then decode every card and detail
// image at both phone and desktop sizes. This is simulated Chromium, not physical iPhone/Safari.
const pi = argv.indexOf('--expect-main-images');
const PHOTO_COUNT = pi >= 0 ? Number(argv.splice(pi, 2)[1]) : null;
if (pi >= 0 && (!Number.isSafeInteger(PHOTO_COUNT) || PHOTO_COUNT < 1)) throw new Error('--expect-main-images requires a positive product count');
const CF_HOSTS = ['static.cloudflareinsights.com', 'cloudflareinsights.com'];
const cf = new Map(); // requestId → { url, method, status }
const [outDir = '.', base = 'http://127.0.0.1:8790/', chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] = argv;
mkdirSync(outDir, { recursive: true });
const NOTE = '此為分潤連結，透過此連結購買，我們可能獲得佣金。';
const port = 9334;
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rnsel-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50 && !ws; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); ws = v.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch { await sleep(200); } }
if (!ws) { proc.kill(); throw new Error('Chromium CDP endpoint unavailable; browser acceptance NOT RUN'); }
const sock = new WebSocket(ws);
await new Promise((r) => sock.addEventListener('open', r));
let id = 0;
const pending = new Map();
const consoleErrors = [];
const foreign = [];
const origin = new URL(base).origin;
sock.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') consoleErrors.push(d.params.entry.text);
  if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails.text);
  if (d.method === 'Network.requestWillBeSent') {
    const u = d.params.request.url;
    let host = ''; try { host = new URL(u).hostname; } catch {}
    if (ANALYTICS && CF_HOSTS.includes(host)) cf.set(d.params.requestId, { url: u.split('?')[0], method: d.params.request.method, status: null });
    else if (!u.startsWith(origin) && !u.startsWith('data:')) foreign.push(u);
  }
  if (d.method === 'Network.responseReceived' && cf.has(d.params.requestId)) cf.get(d.params.requestId).status = d.params.response.status;
  if (d.method === 'Network.loadingFailed' && cf.has(d.params.requestId)) cf.get(d.params.requestId).status = `failed:${d.params.errorText}`;
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Log.enable');
await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Taipei' });

const SIZES = {
  phone: { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  tablet: { width: 820, height: 1180, deviceScaleFactor: 2, mobile: true, ua: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  desktop: { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
};
async function size(name) {
  const s = SIZES[name];
  await send('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: s.deviceScaleFactor, mobile: s.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: s.mobile });
  await send('Emulation.setUserAgentOverride', { userAgent: s.ua });
}
const probe = `(() => {
  const de = document.documentElement;
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const small = [...document.querySelectorAll('.btn, .tab, .fav, .search-btn, .card-link, .icon-btn')].filter((e) => vis(e) && e.getBoundingClientRect().height < 44).map((e) => e.className);
  const grid = [...document.querySelectorAll('main .grid')].find((g) => vis(g) && [...g.children].some(vis));
  const perRow = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
  const btn = document.querySelector('.buy .btn-buy');
  const circ = document.querySelector('.circles'); const first = circ?.firstElementChild; const circlesReachable = !first || first.getBoundingClientRect().left >= circ.getBoundingClientRect().left - 1;
  return { title: document.title, overflow: de.scrollWidth > de.clientWidth, small, perRow, circlesReachable,
    disclosure: vis(document.querySelector('.footer-disclosure')) || !!document.querySelector('.footer-disclosure')?.textContent.includes('本站含分潤連結'),
    tabbar: vis(document.querySelector('.tabbar')), topnav: vis(document.querySelector('.topnav')),
    btn: btn ? { href: btn.getAttribute('href'), rel: btn.getAttribute('rel'), target: btn.getAttribute('target'), note: document.querySelector('.buy-note')?.textContent.startsWith(${JSON.stringify(NOTE)}) } : null,
    sticky: document.querySelector('.sticky-note')?.textContent === ${JSON.stringify(NOTE)},
    beacons: document.querySelectorAll('script[src*="cloudflareinsights.com"]').length,
    mail: document.querySelector('.footer-contact a[href^="mailto:"]')?.getAttribute('href') ?? null };
})()`;
const results = [];
async function visit(sz, name, path, check = () => true, { full = false } = {}) {
  await send('Page.navigate', { url: new URL(path, base).href });
  await sleep(900);
  const r = await evalJs(probe);
  const sizeOk = sz === 'phone' ? r.tabbar !== (name === 'product' || name.startsWith('product-photo-')) && !r.topnav && (r.perRow === 0 || r.perRow === 2) && r.small.length === 0
    : sz === 'desktop' ? !r.tabbar && r.topnav && (r.perRow === 0 || (r.perRow >= 4 && r.perRow <= 7)) : !r.tabbar && r.topnav;
  const extrasOk = r.beacons === (ANALYTICS ? 1 : 0) && r.mail === (CONTACT ? `mailto:${CONTACT}` : null);
  results.push({ size: sz, page: name, ok: !r.overflow && r.circlesReachable && r.disclosure && sizeOk && extrasOk && check(r), ...r });
  const metrics = full ? (await send('Page.getLayoutMetrics')).result.cssContentSize : null;
  const s = await send('Page.captureScreenshot', { format: 'png', ...(full ? { captureBeyondViewport: true, clip: { x: 0, y: 0, width: metrics.width, height: Math.min(metrics.height, 6000), scale: 1 } } : {}) });
  writeFileSync(join(outDir, `${sz}-${name}.png`), Buffer.from(s.result.data, 'base64'));
  return r;
}
const firstProduct = async () => evalJs(`document.querySelector('main .card-link')?.getAttribute('href')`);
for (const sz of ['phone', 'tablet', 'desktop']) {
  await size(sz);
  await visit(sz, 'home', 'index.html', () => true, { full: true });
  const prod = await firstProduct();
  const cat = await evalJs(`document.querySelector('.circles .circle')?.getAttribute('href')`);
  await visit(sz, 'category', cat);
  await visit(sz, 'product', prod, (r) => r.btn && r.btn.rel === 'sponsored noopener' && r.btn.target === '_blank' && /^https:\/\//.test(r.btn.href) && r.btn.note && r.sticky, { full: sz === 'phone' });
  await visit(sz, 'categories', 'categories.html');
}
// The search page contains every live product (unlike a curated home section).
// Eager-load each lazy image and let decode finish, with a bounded timeout.
const imageProbe = `async (img) => {
  if (!img) return null;
  img.loading = 'eager';
  try { await Promise.race([img.decode(), new Promise((_, reject) => setTimeout(() => reject(new Error('decode timeout')), 8000))]); }
  catch { return null; }
  const u = new URL(img.currentSrc || img.src), r = img.getBoundingClientRect(), cs = getComputedStyle(img);
  if (u.origin !== location.origin || !/\\/assets\\/[a-z0-9_-]+\\.(png|jpg|jpeg|webp)$/.test(u.pathname)
      || !img.alt.trim() || img.naturalWidth < 1 || img.naturalHeight < 1 || r.width < 1 || r.height < 1
      || cs.display === 'none' || cs.visibility === 'hidden') return null;
  return u.href;
}`;
if (PHOTO_COUNT !== null) for (const sz of ['phone', 'desktop']) {
  await size(sz);
  await visit(sz, 'all-product-photos', 'search.html', () => true, { full: true });
  const cards = await evalJs(`(async () => {
    const probe = ${imageProbe};
    return Promise.all([...document.querySelectorAll('[data-search-grid] .card')].map(async c => ({
      id: c.dataset.id, href: c.querySelector('.card-link')?.getAttribute('href'),
      image: await probe(c.querySelector('.card-media img'))
    })));
  })()`);
  const ids = new Set((cards ?? []).map(c => c.id));
  const countOk = cards?.length === PHOTO_COUNT && ids.size === PHOTO_COUNT && cards.every(c => /^RS-\\d{4}$/.test(c.id) && c.href === 'p/' + c.id + '.html');
  results.push({ size: sz, page: 'all-card-main-images', ok: countOk && cards.every(c => !!c.image), count: cards?.length ?? 0, missing: (cards ?? []).filter(c => !c.image).map(c => c.id) });
  if (!countOk) continue;
  for (const c of cards) {
    await visit(sz, 'product-photo-' + c.id, c.href, r => !!r.btn && r.btn.note, { full: sz === 'phone' });
    const detail = await evalJs(`(${imageProbe})(document.querySelector('.product-media img'))`);
    results.push({ size: sz, page: 'main-image-' + c.id, ok: !!detail && detail === c.image });
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(outDir, sz + '-product-photo-' + c.id + '.png'), Buffer.from(shot.result.data, 'base64'));
  }
  // Capture the fully decoded product listing after all detail checks.
  await send('Page.navigate', { url: new URL('search.html', base).href }); await sleep(900);
  await evalJs(`Promise.all([...document.querySelectorAll('[data-search-grid] .card-media img')].map(${imageProbe}))`);
  const m = (await send('Page.getLayoutMetrics')).result.cssContentSize;
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x:0, y:0, width:m.width, height:Math.min(m.height,6000), scale:1 } });
  writeFileSync(join(outDir, sz + '-all-product-photos.png'), Buffer.from(shot.result.data, 'base64'));
}
// Flows on the phone.
await size('phone');
await send('Page.navigate', { url: new URL(`search.html?q=${encodeURIComponent(TERM)}`, base).href }); await sleep(1800);
const hit = await evalJs(`({ shown: [...document.querySelectorAll('[data-search-grid] .card')].filter((c) => !c.hidden).length, count: document.querySelector('[data-count]').textContent, empty: !document.querySelector('[data-empty]').hidden, top: document.getElementById('q-top').value })`);
writeFileSync(join(outDir, 'phone-search.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
await send('Page.navigate', { url: new URL('search.html?q=zzzz-none', base).href }); await sleep(1800);
const missed = await evalJs(`({ shown: [...document.querySelectorAll('[data-search-grid] .card')].filter((c) => !c.hidden).length, empty: !document.querySelector('[data-empty]').hidden })`);
results.push({ page: 'search-flow', ok: hit.shown >= 1 && !hit.empty && hit.top === TERM && missed.shown === 0 && missed.empty, hit, missed });
await send('Page.navigate', { url: new URL('index.html', base).href }); await sleep(1800);
const favId = await evalJs(`(() => { const b = document.querySelector('.card .fav'); if (!b || b.hidden) return null; b.click(); return b.dataset.fav + ':' + b.getAttribute('aria-pressed'); })()`);
await send('Page.navigate', { url: new URL('favorites.html', base).href }); await sleep(1800);
const favPage = await evalJs(`({ shown: [...document.querySelectorAll('[data-local-grid] .card')].filter((c) => !c.hidden).map((c) => c.dataset.id), empty: !document.querySelector('[data-local-empty]').hidden })`);
writeFileSync(join(outDir, 'phone-favorites.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
await evalJs(`document.querySelector('[data-local-grid] .card:not([hidden]) .fav').click()`);
const favAfter = await evalJs(`({ shown: [...document.querySelectorAll('[data-local-grid] .card')].filter((c) => !c.hidden).length, empty: !document.querySelector('[data-local-empty]').hidden })`);
results.push({ page: 'favorite-flow', ok: !!favId && favId.endsWith(':true') && favPage.shown.length === 1 && favPage.shown[0] === favId.split(':')[0] && !favPage.empty && favAfter.shown === 0 && favAfter.empty, favId, favPage, favAfter });
await send('Page.navigate', { url: new URL('index.html', base).href }); await sleep(500);
const prods = await evalJs(`[...new Set([...document.querySelectorAll('main .card-link')].map((a) => a.getAttribute('href')))].slice(0, 2)`);
// Remote hosts are slower than localhost: give each product page time to load and run site.js before moving on.
for (const p of prods) { await send('Page.navigate', { url: new URL(p, base).href }); await sleep(2000); }
await send('Page.navigate', { url: new URL('history.html', base).href }); await sleep(1800);
const his = await evalJs(`[...document.querySelectorAll('[data-local-grid] .card')].filter((c) => !c.hidden).map((c) => c.dataset.id)`);
writeFileSync(join(outDir, 'phone-history.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const expected = prods.map((p) => p.match(/RS-\d{4}/)[0]).reverse();
results.push({ page: 'history-flow', ok: JSON.stringify(his.slice(0, 2)) === JSON.stringify(expected), his, expected });
for (const pg of ['about', 'contact', 'privacy', 'disclosure', 'favorites']) await visit('phone', pg, `${pg}.html`);
await visit('phone', 'offers', 'c/offers.html');
results.push({ page: 'console', ok: consoleErrors.length === 0, consoleErrors });
results.push({ page: 'foreign-requests', ok: foreign.length === 0, foreign });
if (ANALYTICS) {
  await sleep(1500);
  const seen = [...cf.values()];
  const script = seen.filter((x) => x.url.endsWith('/beacon.min.js'));
  const reports = seen.filter((x) => x.method === 'POST' && /cloudflareinsights\.com\/cdn-cgi\/rum$/.test(x.url));
  const ok2 = (x) => typeof x.status === 'number' && x.status >= 200 && x.status < 300;
  results.push({ page: 'analytics', ok: script.length > 0 && script.every(ok2) && reports.length > 0 && reports.every(ok2),
    script: { n: script.length, statuses: [...new Set(script.map((x) => x.status))] }, reports: { n: reports.length, statuses: [...new Set(reports.map((x) => x.status))] }, other: seen.filter((x) => !script.includes(x) && !reports.includes(x)) });
}
console.log(JSON.stringify(results.map(({ ok, size: s, page, overflow, perRow, small, tabbar, topnav, ...rest }) => ({ ok, size: s, page, overflow, perRow, small, tabbar, topnav, ...(ok && page !== 'analytics' ? {} : rest) })), null, 1));
sock.close(); proc.kill();
process.exit(results.every((r) => r.ok) ? 0 : 1);

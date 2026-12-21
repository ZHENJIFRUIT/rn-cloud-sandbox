#!/usr/bin/env node
// Simulated mobile check (NOT a real-iPhone acceptance): headless Chrome over the DevTools protocol with
// iPhone-sized emulation (390×844, DPR 3). Needs the preview server running on a built folder.
//   node select/scripts/browser-check.mjs <screenshotDir> [baseUrl] [chromePath] [--expect-live N]
// Per page: no horizontal overflow, tap targets ≥ 44 px, disclosure visible, no console errors (CSP violations
// included), no request to any other origin. Home: card count, search narrows and clears. Product: the buy button
// is a sponsored link (live) or disabled (sample), with the disclosure right under it.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const flag = (k) => { const i = argv.indexOf(k); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const expectLive = flag('--expect-live');
const [outDir = '.', base = 'http://127.0.0.1:8790/', chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] = argv;
mkdirSync(outDir, { recursive: true });
const port = 9334;
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rnsel-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50 && !ws; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); ws = v.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch { await sleep(200); } }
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
  if (d.method === 'Network.requestWillBeSent') { const u = d.params.request.url; if (!u.startsWith(origin) && !u.startsWith('data:')) foreign.push(u); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
await send('Emulation.setTouchEmulationEnabled', { enabled: true });
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Taipei' });

const probe = `(() => {
  const de = document.documentElement;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const small = [...document.querySelectorAll('a, button, input')].filter((e) => vis(e) && !e.closest('.card') && e.getBoundingClientRect().height < 44).map((e) => e.className || e.tagName);
  const cards = [...document.querySelectorAll('#grid .card')];
  const btn = document.querySelector('.buy .btn');
  return { title: document.title, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, small,
    // Full disclosure in the footer of every page; no large banner; standard sentence under the buy button.
    disclosure: !!document.querySelector('.footer-disclosure') && vis(document.querySelector('.footer-disclosure')) && !document.querySelector('.disclosure-strip'),
    hero: !!document.querySelector('.hero h1'), sectionNotes: document.querySelectorAll('main .section-note').length,
    cards: cards.length, visibleCards: cards.filter((c) => !c.hidden).length, searchShown: !!document.querySelector('[data-search]:not([hidden])'),
    firstCard: document.querySelector('#grid .card-link')?.getAttribute('href') ?? null,
    btn: btn ? { tag: btn.tagName, href: btn.getAttribute('href'), rel: btn.getAttribute('rel'), disabled: btn.getAttribute('aria-disabled'), noteBelow: !!btn.nextElementSibling?.matches('.buy-note') && btn.nextElementSibling.textContent.includes('此為分潤連結，透過此連結購買，我們可能獲得佣金。') } : null,
    preview: !!document.querySelector('.preview-bar') };
})()`;
const results = [];
async function visit(name, path, check) {
  await send('Page.navigate', { url: new URL(path, base).href });
  await sleep(1200);
  const r = await evalJs(probe);
  const ok = r.scrollWidth <= r.clientWidth && r.small.length === 0 && r.disclosure && check(r);
  results.push({ page: name, ok, ...r });
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, `${name}.png`), Buffer.from(s.result.data, 'base64'));
  return r;
}
const home = await visit('home', 'index.html', (r) => r.cards > 0 && r.hero && r.sectionNotes >= 1 && r.searchShown && (expectLive == null || r.cards === Number(expectLive) || r.preview));
// Search: type a term that matches a subset, then clear it.
const term = await evalJs(`document.querySelector('#grid .card')?.dataset.hay.split(' ')[1] ?? ''`);
await evalJs(`(() => { const i = document.getElementById('q'); i.value = ${JSON.stringify('zzzz-none')}; i.dispatchEvent(new Event('input')); })()`);
const none = await evalJs(`({ visible: [...document.querySelectorAll('#grid .card')].filter((c) => !c.hidden).length, empty: !document.querySelector('[data-empty]').hidden })`);
await evalJs(`(() => { const i = document.getElementById('q'); i.value = ${JSON.stringify(term)}; i.dispatchEvent(new Event('input')); })()`);
const some = await evalJs(`({ visible: [...document.querySelectorAll('#grid .card')].filter((c) => !c.hidden).length, count: document.querySelector('[data-count]').textContent })`);
await evalJs(`(() => { const i = document.getElementById('q'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
const cleared = await evalJs(`[...document.querySelectorAll('#grid .card')].filter((c) => !c.hidden).length`);
results.push({ page: 'search', ok: none.visible === 0 && none.empty && some.visible > 0 && some.visible <= home.cards && cleared === home.cards, term, none, some, cleared });
// Carousel (home): the pause control exists and toggles; other sections hide while searching.
const rail = await evalJs(`(async () => {
  const b = document.querySelector('[data-rail-toggle]'); const r = document.querySelector('[data-rail]');
  if (!r) return { present: false };
  const before = { hidden: b.hidden, state: r.dataset.state, pressed: b.getAttribute('aria-pressed') };
  b.click(); const after = { state: r.dataset.state, pressed: b.getAttribute('aria-pressed'), label: b.textContent };
  const rect = b.getBoundingClientRect();
  return { present: true, slides: r.children.length, before, after, tap: rect.height };
})()`);
await evalJs(`(() => { const i = document.getElementById('q'); i.value = 'zzzz-none'; i.dispatchEvent(new Event('input')); })()`);
const extrasHidden = await evalJs(`[...document.querySelectorAll('[data-hide-on-search]')].every((e) => e.hidden)`);
await evalJs(`(() => { const i = document.getElementById('q'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
const extrasBack = await evalJs(`[...document.querySelectorAll('[data-hide-on-search]')].every((e) => !e.hidden)`);
results.push({ page: 'carousel', ok: (!rail.present || (rail.before.hidden === false && rail.before.state === 'playing' && rail.after.state === 'paused' && rail.after.pressed === 'true' && rail.tap >= 44)) && extrasHidden && extrasBack, rail, extrasHidden, extrasBack });
const catHref = await evalJs(`document.querySelectorAll('.chips .chip')[1]?.getAttribute('href')`);
await visit('category', catHref, (r) => r.cards > 0 && r.cards <= home.cards);
await visit('product', home.firstCard, (r) => r.btn && (r.btn.tag === 'A' ? r.btn.rel === 'sponsored noopener' && /^https:\/\//.test(r.btn.href) : r.btn.disabled === 'true') && r.btn.noteBelow);
await evalJs(`scrollTo(0, document.body.scrollHeight)`); await sleep(300);
writeFileSync(join(outDir, 'product-bottom.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
await visit('disclosure', 'disclosure.html', () => true);
results.push({ page: 'console', ok: consoleErrors.length === 0, consoleErrors });
results.push({ page: 'foreign-requests', ok: foreign.length === 0, foreign });
console.log(JSON.stringify(results, null, 1));
sock.close(); proc.kill();
process.exit(results.every((r) => r.ok) ? 0 : 1);

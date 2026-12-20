#!/usr/bin/env node
// Simulated mobile check (NOT an iPhone acceptance): drives a local headless Chrome over the DevTools protocol
// with iPhone-sized device emulation. Needs the preview server (office/scripts/serve.mjs) and a Chrome binary.
//   node office/scripts/browser-check.mjs <outDir> [baseUrl] [chromePath]
// Checks per view: no horizontal overflow, 4 nav tabs visible, tap targets >= 44 px, current tab marked, banner text.
// Then: offline reload (network off) must still open from the service worker and label the data as offline.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [outDir = '.', base = 'http://127.0.0.1:8787/office/app/', chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const port = 9333;
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rnoc-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50 && !ws; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const page = v.find((t) => t.type === 'page'); if (page) ws = page.webSocketDebuggerUrl; } catch { await sleep(200); } }
const sock = new WebSocket(ws);
await new Promise((r) => sock.addEventListener('open', r));
let id = 0;
const pending = new Map();
sock.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
await send('Emulation.setTouchEmulationEnabled', { enabled: true });
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Taipei' });

const results = [];
const probe = `(() => {
  const de = document.documentElement;
  const tabs = [...document.querySelectorAll('nav .tab')];
  const small = [...document.querySelectorAll('a, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44 && (e.matches('nav .tab, .btn, .chip')); }).length;
  return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, tabs: tabs.length, tabsVisible: tabs.filter((t) => { const r = t.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; }).length,
    current: document.querySelector('nav [aria-current=page]')?.getAttribute('href'), smallTargets: small,
    banner: document.querySelector('.banner')?.textContent ?? null, h2: [...document.querySelectorAll('main h2')].map((h) => h.textContent).slice(0, 6) };
})()`;
async function shot(name) { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(outDir, `${name}.png`), Buffer.from(s.result.data, 'base64')); }

await send('Page.navigate', { url: `${base}#home` });
await sleep(3500);
for (const v of ['home', 'team', 'projects', 'revenue']) {
  await evalJs(`location.hash = '#${v}'`);
  await sleep(400);
  const r = await evalJs(probe);
  results.push({ view: v, ...r, ok: r.scrollWidth <= r.clientWidth && r.tabs === 4 && r.tabsVisible === 4 && r.smallTargets === 0 && r.current === `#${v}` });
  await shot(v);
}
// Offline: network off, reload. The shell comes from the service worker; data must be labelled offline.
await evalJs('navigator.serviceWorker.ready.then(() => true)');
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await send('Page.reload', { ignoreCache: false });
await sleep(3000);
await evalJs(`location.hash = '#home'`);
await sleep(300);
const off = await evalJs(probe);
results.push({ view: 'offline-reload', ...off, ok: /離線/.test(off.banner ?? '') && off.tabs === 4 });
await shot('offline');
console.log(JSON.stringify(results, null, 1));
sock.close(); proc.kill();
process.exit(results.every((r) => r.ok) ? 0 : 1);

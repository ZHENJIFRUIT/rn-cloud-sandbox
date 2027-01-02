#!/usr/bin/env node
// Simulated device check for the 3D HQ (NOT an iPhone acceptance): local headless Chrome over the DevTools
// protocol with device emulation. Needs the preview server (office/scripts/serve.mjs) and a Chrome binary.
//   node office/3d/scripts/check3d.mjs <outDir> [baseUrl] [chromePath]
// Per device (iPhone-sized 390×844, desktop 1280×800): the scene starts (WebGL), starts on the exterior; 2F shows six figures and six status boxes; 3F/1F buttons switch floors;
// banner says 真實資料 (or 無資料 when no source was readable) and never 模擬; ?sim=1 says 模擬; tapping a figure
// opens its status sheet; an area button moves the camera; frame rate is reported (software GL: indicative only).
// RN-OFFICE-004: the MAYA GLBs must load on each floor (draw calls ≤ 150); the only tolerated 404 is office/app/snapshot.json
// (by design → live GitHub read, whose source label must be on screen); any other 404, HTTP error or page error fails.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [outDir = '.', base = 'http://127.0.0.1:8787/office/3d/', chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const port = 9341;
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rn101-'))}`, '--no-first-run', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', ...(process.env.CHECK3D_CHROME_ARGS ? process.env.CHECK3D_CHROME_ARGS.split(' ') : []), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50 && !ws; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const page = v.find((t) => t.type === 'page'); if (page) ws = page.webSocketDebuggerUrl; } catch { await sleep(200); } }
if (!ws) { proc.kill(); console.error('Chrome did not start'); process.exit(2); }
const sock = new WebSocket(ws);
await new Promise((r) => sock.addEventListener('open', r));
let id = 0;
const pending = new Map();
const errors = [];
// The one documented 404: office/app/snapshot.json is not in the repository by design, so the page falls back to a live
// read of the public GitHub repo. It is recorded apart and allowed only for exactly that URL; any other 404 (or any
// HTTP error, console error or exception) is a failure.
const KNOWN_404 = /\/office\/app\/snapshot\.json(?:\?.*)?$/;
const known404 = [];
// RN-OFFICE-008: every api.github.com response the page receives (status 200 / 304 / other), counted per page load.
let apiSeen = [];
sock.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails?.exception?.description ?? d.params.exceptionDetails?.text);
  if (d.method === 'Network.responseReceived') {
    const { status, url } = d.params.response;
    // CORS preflights (OPTIONS → 204, resource type 'Preflight') are not reads: only the GET answers are counted.
    if (url.startsWith('https://api.github.com/') && d.params.type !== 'Preflight') apiSeen.push(status);
    if (status === 404 && KNOWN_404.test(url)) known404.push(url);
    else if (status >= 400) errors.push(`HTTP ${status} ${url}`);
  }
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') {
    const e = d.params.entry;
    // Chrome logs the 404 above as a console error that names the URL; that one line is the known case.
    if (/404/.test(e.text) && KNOWN_404.test(e.url ?? '')) return;
    errors.push(e.text);
  }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
async function ready() { for (let i = 0; i < 40; i++) { if (await evalJs(`!!window.__rn101?.model?.() && document.getElementById('banner').textContent !== '載入中…'`)) { await sleep(300); return; } await sleep(500); } }
async function shot(name) { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(outDir, `${name}.png`), Buffer.from(s.result.data, 'base64')); }
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Taipei' });

const probe = `(() => { const s = window.__rn101?.stats?.(); const m = window.__rn101?.model?.();
  return { webgl: !!s, figures: s?.figures ?? 0, fps: s?.fps ?? 0, calls: s?.calls ?? 0, triangles: s?.triangles ?? 0, pixelRatio: s?.pixelRatio ?? 0,
    labels: document.querySelectorAll('#labels .lab').length, labelsShown: [...document.querySelectorAll('#labels .lab')].filter((d) => d.style.display !== 'none').length,
    banner: document.getElementById('banner').textContent, mode: m?.mode ?? null, anim: s?.anim ?? null, handoffsAnimated: s?.handoffsAnimated ?? 0,
    overflow: document.documentElement.scrollWidth > innerWidth, minButton: Math.min(...[...document.querySelectorAll('#views button')].map((b) => b.getBoundingClientRect().height)) }; })()`;
// Tap the figure's body (its projected screen position), as a finger would.
const tapSeat = (seat) => `(() => { const p = window.__rn101.anchors()['${seat}'].body; const c = document.getElementById('c');
  for (const t of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(t, { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1, isPrimary: true }));
  return !document.getElementById('sheet').hidden ? document.querySelector('#sheet h2')?.textContent : null; })()`;

// RN-OFFICE-006: every visible label of the current floor (3D labels projected to the screen, the screen floor title and the
// status boxes) must be whole inside the free part of the screen (under the banner, above the floor buttons), not behind a
// wall (sight line from the camera through the scene's own opaque objects), and overlap no other label by more than 20 %.
const labelProbe = `(() => { const r = (el) => { const b = el.getBoundingClientRect(); return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2, w: b.width, h: b.height }; };
  const title = document.getElementById('floortitle');
  const dom = [];
  if (!title.hidden) dom.push({ text: title.textContent, kind: 'title', ...r(title) });
  for (const d of document.querySelectorAll('#labels .lab')) if (d.style.display !== 'none' && !document.body.classList.contains('lab-off')) dom.push({ text: d.textContent, kind: 'status', ...r(d) });
  return { dom, three: __rn101.labelBoxes(), title: title.hidden ? '' : title.textContent,
    bounds: { y0: document.getElementById('bar').getBoundingClientRect().bottom, y1: document.getElementById('views').getBoundingClientRect().top, x1: innerWidth } }; })()`;
const ratio = (a, b) => { const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), oy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2); return ox <= 0 || oy <= 0 ? 0 : (ox * oy) / Math.min(a.w * a.h, b.w * b.h); };
function labelCheck(name, p, view, expectTitle) {
  const all = [...p.dom.map((d) => ({ text: d.text, ...d })), ...p.three.filter((t) => t.box).map((t) => ({ text: t.text, ...t.box }))];
  const outside = all.filter((b) => b.x - b.w / 2 < -0.5 || b.x + b.w / 2 > p.bounds.x1 + 0.5 || b.y - b.h / 2 < p.bounds.y0 - 2.5 || b.y + b.h / 2 > p.bounds.y1 + 2.5).map((b) => b.text);
  const blocked = p.three.filter((t) => t.occluded).map((t) => t.text);
  let worst = 0, pair = null;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const o = ratio(all[i], all[j]); if (o > worst) { worst = o; pair = [all[i].text, all[j].text]; } }
  return { check: `${name} ${view} labels`, title: p.title, labels: all.length, three: p.three.length, outside, blocked, worstOverlap: Math.round(worst * 1000) / 1000, pair, ok: p.title === expectTitle && outside.length === 0 && blocked.length === 0 && worst <= 0.2 && p.three.length >= 1 };
}
const TITLES = { '1F': 'RN 101｜1F 接待大廳', '2F': 'RN 101｜2F AI 員工辦公區', '3F': 'RN 101｜3F MANAGER ROOM' };

// RN-OFFICE-007: no fixed wait for models. After a floor change, poll __rn101.stats() until that floor's model is attached
// ("loaded") or the loader recorded its file as failed ("failed"); give up after 15 s ("timeout", naming the file).
// Each outcome is reported separately. The page is loaded once per device (the snapshot/GitHub reads happen on that load only;
// the ?sim=1 pass afterwards makes no GitHub request).
const ASSET_OF = { ext: 'facade-sign-staff.glb', '1F': 'lobby.glb', '2F': 'staff-floor.glb', '3F': 'chairman-office.glb' };
const ASSET_TIMEOUT_MS = 15_000;
const assetOutcomes = [];
async function waitFloor(device, v) {
  const file = ASSET_OF[v], t0 = Date.now();
  let state = 'timeout';
  while (Date.now() - t0 < ASSET_TIMEOUT_MS) {
    const s = await evalJs(`(() => { const s = __rn101.stats(); return { view: s.view, phase: s.phase, attached: s.floorAsset['${v}'] === true, failed: s.assets.failed.some((f) => f.file === '${file}') }; })()`);
    if (s?.failed) { state = 'failed'; break; }
    if (s?.attached && s.view === v && s.phase === 'idle') { state = 'loaded'; break; }
    await sleep(250);
  }
  const r = { check: `${device} ${v} asset ${state === 'loaded' ? '已掛上' : state === 'failed' ? '載入失敗' : '逾時'}`, file, state, waitedMs: Date.now() - t0, ok: state === 'loaded' };
  assetOutcomes.push(r);
  return r;
}

const devices = [
  { name: 'iphone', width: 390, height: 844, dsf: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  { name: 'desktop', width: 1280, height: 800, dsf: 2, mobile: false, ua: null },
];
const results = [];
for (const d of devices) {
  await send('Emulation.setDeviceMetricsOverride', { width: d.width, height: d.height, deviceScaleFactor: d.dsf, mobile: d.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: d.mobile });
  if (d.ua) await send('Emulation.setUserAgentOverride', { userAgent: d.ua });
  await send('Storage.clearDataForOrigin', { origin: new URL(base).origin, storageTypes: 'local_storage' });
  apiSeen = [];
  await send('Page.navigate', { url: base });
  await ready();
  results.push(await waitFloor(d.name, 'ext'));
  // RN-OFFICE-008 browser cache. (1) first load with an empty cache: ≤ 14 × 200 (measured 13). (2) reload inside 15 minutes: 0 requests, banner says
  // how old the read is. (3) the stored read made 16 minutes old (localStorage time stamp): all answers are 304, 0 × 200 — valid while the
  // public data does not change between the loads.
  const cnt = (a) => ({ n200: a.filter((x) => x === 200).length, n304: a.filter((x) => x === 304).length, other: a.filter((x) => x !== 200 && x !== 304).length, total: a.length });
  const first = cnt(apiSeen);
  results.push({ check: `${d.name} cache: first load`, ...first, ok: first.n200 >= 1 && first.n200 <= 14 && first.n304 === 0 && first.other === 0 });
  apiSeen = []; await send('Page.navigate', { url: base }); await ready(); await sleep(1500);
  const again = cnt(apiSeen); const rb = await evalJs(`document.getElementById('banner').textContent`);
  results.push({ check: `${d.name} cache: reload within 15 minutes sends no GitHub request`, ...again, banner: rb, ok: again.total === 0 && /分鐘前讀取（台北時間 \d\d:\d\d）/.test(rb) });
  await evalJs(`(() => { const o = JSON.parse(localStorage.getItem('rn101.lastSnapshot')); o.savedAt = new Date(Date.now() - 16 * 60_000).toISOString(); localStorage.setItem('rn101.lastSnapshot', JSON.stringify(o)); })()`);
  apiSeen = []; await send('Page.navigate', { url: base }); await ready(); await sleep(1500);
  const aged = cnt(apiSeen);
  results.push({ check: `${d.name} cache: reload after 15 minutes → conditional requests, all 304`, ...aged, ok: aged.total >= 1 && aged.n200 === 0 && aged.other === 0 });
  await ready();
  const ext = await evalJs(probe);
  await shot(`${d.name}-exterior`);
  results.push({ check: `${d.name} exterior shows no floor title`, ok: (await evalJs(`document.getElementById('floortitle').hidden`)) === true });
  results.push({ check: `${d.name} exterior default`, view: await evalJs('__rn101.stats().view'), tier: await evalJs('__rn101.stats().tier'), ok: (await evalJs('__rn101.stats().view')) === 'ext' && ext.minButton >= 44 });
  await evalJs(`__rn101.focus('2F')`); results.push(await waitFloor(d.name, '2F'));
  const r = await evalJs(probe);
  await shot(`${d.name}-2F`);
  const fp2 = await evalJs('__rn101.footprint()');
  if (d.mobile) results.push({ check: `${d.name} 2F fills the portrait screen`, ...fp2, ok: !!fp2 && fp2.rotated && fp2.wShare >= 0.6 && fp2.hShare >= 0.5 && fp2.inside });
  else results.push({ check: `${d.name} 2F landscape camera unchanged`, ...fp2, ok: !!fp2 && !fp2.rotated });
  const real = /^(真實資料|無資料|GitHub 公開讀取已達每小時上限)/.test(r.banner) && !/模擬/.test(r.banner) && r.mode !== 'sim';
  // The data source shown on screen must be the live read of the public repo (the snapshot file is absent by design).
  const sourceShown = r.banner.includes('瀏覽器即時讀取公開 GitHub');
  results.push({ check: `${d.name} real`, ...r, ok: r.webgl && r.figures === 6 && r.labels === 6 && r.labelsShown >= 5 && real && !r.overflow && r.minButton >= 44 });
  results.push({ check: `${d.name} data source is the live public GitHub read; the only 404 is snapshot.json`, sourceShown, known404: known404.length, ok: sourceShown && known404.every((u) => KNOWN_404.test(u)) });
  // RN-OFFICE-004: the MAYA models are loaded (verified), the figures wear the facade bodies, no fallback note is shown.
  const a2 = await evalJs('(() => { const s = __rn101.stats(); return { assets: s.assets, floorAsset: s.floorAsset, dressed: s.figuresDressed, note: !document.getElementById("assetnote").hidden }; })()');
  results.push({ check: `${d.name} 2F uses the MAYA floor and figures`, ...a2, ok: a2.assets.failed.length === 0 && a2.floorAsset['2F'] === true && a2.floorAsset.ext === true && a2.dressed === 6 && !a2.note });
  results.push(labelCheck(d.name, await evalJs(labelProbe), '2F', TITLES['2F']));
  const picked = await evalJs(tapSeat('CLAUDE'));
  await sleep(300); await shot(`${d.name}-sheet`);
  results.push({ check: `${d.name} tap CLAUDE`, picked, ok: typeof picked === 'string' && picked.startsWith('CLAUDE') });
  for (const v of ['3F', '1F']) {
    await evalJs(`document.querySelector('#views button[data-v="${v}"]').click()`);
    results.push(await waitFloor(d.name, v)); await shot(`${d.name}-${v}`);
    const fp = await evalJs('__rn101.footprint()');
    // RN-OFFICE-005: on the phone the current floor's box must take ≥ 60 % of the screen width and ≥ 50 % of its height, uncropped.
    if (d.mobile) results.push({ check: `${d.name} ${v} fills the portrait screen`, ...fp, ok: !!fp && fp.rotated && fp.wShare >= 0.6 && fp.hShare >= 0.5 && fp.inside });
    else results.push({ check: `${d.name} ${v} landscape camera unchanged`, ...fp, ok: !!fp && !fp.rotated });
    await sleep(400); results.push(labelCheck(d.name, await evalJs(labelProbe), v, TITLES[v]));
    const st = await evalJs('__rn101.stats()');
    results.push({ check: `${d.name} floor ${v}`, view: st.view, built: st.built, sceneTriangles: st.sceneTriangles, sceneCalls: st.sceneCalls, asset: st.floorAsset[v], ok: st.view === v && st.sceneTriangles <= 60000 && st.sceneCalls <= 150 && st.floorAsset[v] === true });
  }
  await send('Page.navigate', { url: `${base}?sim=1` });
  await ready();
  await evalJs(`__rn101.focus('2F')`); await sleep(600); // sim pass: the models are already loaded by now; this only lets the camera settle
  const s = await evalJs(probe);
  await shot(`${d.name}-sim`);
  results.push({ check: `${d.name} sim`, banner: s.banner, mode: s.mode, handoffsAnimated: s.handoffsAnimated, ok: s.mode === 'sim' && /^模擬模式/.test(s.banner) && s.handoffsAnimated === 2 });
}
results.push({ check: 'no page errors', errors, ok: errors.length === 0 });
const count = (st) => assetOutcomes.filter((o) => o.state === st).length;
results.push({ check: 'asset loading summary', 已載入: count('loaded'), 載入失敗: count('failed'), 逾時: count('timeout'), timedOutFiles: assetOutcomes.filter((o) => o.state === 'timeout').map((o) => o.file), ok: count('loaded') === assetOutcomes.length });
console.log(JSON.stringify(results, null, 1));
sock.close(); proc.kill();
process.exit(results.every((r) => r.ok) ? 0 : 1);

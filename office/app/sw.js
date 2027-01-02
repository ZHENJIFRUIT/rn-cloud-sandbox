// RN OWNER CENTER V1.0 service worker: caches the app shell only, so the app opens offline and shows the last
// snapshot labelled as offline. Data requests (snapshot.json, api.github.com) are never cached or answered here.
const CACHE = 'rnoc-shell-v3';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'lib/core.mjs', 'lib/render.mjs', 'lib/github.mjs', 'lib/etagstore.mjs', 'lib/reuse.mjs', '../../infra/rnstatus.mjs', 'manifest.webmanifest', 'icon.svg', 'icon-180.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/snapshot.json')) return;
  // Network first so a new build is picked up; the cached shell is the offline fallback.
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then((r) => r ?? caches.match('index.html'))));
});

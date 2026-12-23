/* Setu service worker: works offline, keeps the app fast. Bump VERSION on every release. */
const VERSION = 'setu-v93-2026-12-23-price-changes';
// The bill reader (7 MB) is fetched the first time it's used, then kept through updates. Its folder has a number of its own.
const READER = 'setu-reader7';
const SHELL = ['./', './index.html', './manifest.webmanifest', './fonts/manrope-latin.woff2', './fonts/manrope-latin-ext.woff2', './icons/setu-192.png', './icons/setu-512.png', './icons/apple-touch-icon.png'];

// Pages may be reused for 10 minutes by the browser (GitHub Pages says so). Always ask if there is a newer one.
const NEWEST = { cache: 'no-cache' };

self.addEventListener('install', e => {
  // The app's script and styles have a new name in each build, so read them from the page: one visit is enough to open offline.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, NEWEST)))
    .then(() => c.match('./index.html')).then(r => r.text())
    .then(t => { const own = [...t.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map(m => m[1]); return c.addAll(own).then(() => own.filter(u => u.endsWith('.js'))); })
    // The forms load on demand. The app's script names them; one that can't be fetched now is fetched when it's opened.
    .then(js => Promise.all(js.map(u => c.match(u).then(r => r.text()).then(t => Promise.all([...new Set(t.match(/assets\/[\w-]+\.(?:js|css)/g))].map(f => c.add('./' + f).catch(() => {}))))))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== READER).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  // Only this site's own files are cached. Anything signed in (sync) or from another site is never touched.
  if (url.origin !== self.location.origin || req.headers.has('authorization')) return;
  // Live data (exchange rates, fund prices): always from the network, never cached here.
  if (/frankfurter|mfapi|gdeltproject|gov\.uk/.test(url.hostname)) return;
  // Headlines file: network first, cached copy when offline.
  if (url.pathname.endsWith('/news.json')) {
    e.respondWith(fetch(req, { cache: 'no-store' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(url.pathname, copy)); } return r; }).catch(() => caches.match(url.pathname)));
    return;
  }
  // The old app is gone. A bookmark to it opens this one, which uses the same data.
  if (req.mode === 'navigate' && url.pathname.endsWith('/legacy.html')) { e.respondWith(Response.redirect('./')); return; }
  // The app page: network first so updates arrive, cached copy when offline.
  if (req.mode === 'navigate') {
    // Each page is cached under its own address (app and guides), so the app is never replaced by a guide.
    const isApp = /\/(index\.html)?$/.test(url.pathname);
    const key = isApp ? './index.html' : url.pathname;
    e.respondWith(fetch(req, NEWEST).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(key, copy)); } return r; })
      .catch(() => caches.match(key).then(hit => hit || caches.match('./index.html'))));
    return;
  }
  if (url.pathname.includes('/reader7/')) {
    e.respondWith(caches.open(READER).then(c => c.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).catch(() => {}); return r; }))));
    return;
  }
  // Fonts, icons and other files: cached copy first, refreshed in the background.
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});

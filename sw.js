// Keeps the studio working with no signal. Fresh files are used whenever the network answers.
const CACHE = 'studio-v6';
const FILES = ['./', 'index.html', 'css/studio.css', 'css/cinema.css', 'studio.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'vendor/three.module.min.js', 'vendor/mp4-muxer.mjs',
  ...['app', 'data', 'export', 'figure', 'places', 'script', 'stage', 'store', 'cinema', 'cinema-text'].map((f) => `js/${f}.js`)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('studio-') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || Response.error())));
});

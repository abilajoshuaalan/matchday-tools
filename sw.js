// Saves the tools on the phone so they work with no network.
const CACHE = 'matchday-tools-v5';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'assets/nav.js', 'checklist/', 'checklist/index.html', 'guide/', 'guide/index.html',
  'squad-book/', 'squad-book/index.html',
  'face-check/', 'face-check/index.html', 'face-check/app.js', 'face-check/vendor/human.esm.js',
  'face-check/models/blazeface.json', 'face-check/models/blazeface.bin',
  'face-check/models/facemesh.json', 'face-check/models/facemesh.bin',
  'face-check/models/faceres.json', 'face-check/models/faceres.bin',
  'face-check/models/antispoof.json', 'face-check/models/antispoof.bin', 'face-check/models/liveness.json', 'face-check/models/liveness.bin'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
// Network first (so updates arrive), cache when offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && new URL(e.request.url).origin === location.origin) {
      const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

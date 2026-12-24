// Offline cache: the whole app and all five books are stored on first visit.
// Other apps on the same github.io address share the cache storage, so only touch caches with our PREFIX.
const PREFIX = 'smt-';
const VERSION = PREFIX + 'v29';
const FILES = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'stats.js',
  'manifest.webmanifest',
  'fonts/NotoSerifHebrew.woff2', 'fonts/EzraSIL.ttf', 'fonts/FrankRuhlLibre.woff2', 'fonts/DavidLibre-400.woff2', 'fonts/DavidLibre-700.woff2', 'fonts/NotoSansHebrew.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'data/parshiot.json',
  'data/Genesis.json',
  'data/Exodus.json',
  'data/Leviticus.json',
  'data/Numbers.json',
  'data/Deuteronomy.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // e.g. Sefaria calendar: network only
  // App shell: network first (so updates arrive), fall back to cache offline.
  const shell = /\/(index\.html|app\.js|stats\.js|styles\.css)?$/.test(url.pathname);
  if (shell) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then(r => {
        const copy = r.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
        return r;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
    return;
  }
  // Data, fonts, icons: cache first.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return r;
    }))
  );
});

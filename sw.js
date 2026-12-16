// Service worker : l'appli s'ouvre même hors ligne.
// Changez VERSION à chaque mise en ligne pour forcer la mise à jour du cache.
const VERSION = 'gm-v24';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './ocr-dates.js', './config.js', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
];
const CDN = ['cdn.jsdelivr.net', 'unpkg.com', 'esm.sh'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fichiers de l'appli : réseau d'abord (mises à jour), cache si hors ligne.
  // « no-cache » : on revalide auprès de GitHub Pages au lieu de reprendre une copie de moins de 10 min.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))),
    );
    return;
  }

  // Bibliothèques (versions figées) : cache d'abord
  if (CDN.includes(url.hostname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  }
  // Le reste (Supabase, Open Food Facts…) passe directement par le réseau.
});

// Cache para que la app abra sin señal en el gimnasio.
// Subí CACHE cuando cambien los archivos para forzar la actualización.
const CACHE = 'gimnasio-v30';
const FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'routine.json', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Red primero (para recibir actualizaciones), cache si no hay señal.
self.addEventListener('fetch', e => {
  // Solo archivos de la app: las llamadas a GitHub nunca pasan por el cache.
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    // no-cache: siempre pregunta al servidor si hay versión nueva (GitHub Pages cachea 10 min).
    fetch(e.request, { cache: 'no-cache' })
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

const V = 'agenda-v22';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'calc.js', 'xlsx.js', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V && n !== 'agenda-ics').map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // export .ics : l'appli dépose le fichier dans le cache, le worker le sert comme un vrai fichier text/calendar (Safari propose alors « Ajouter tout »)
  if (new URL(e.request.url).pathname.endsWith('/agenda-export.ics')) {
    e.respondWith(caches.open('agenda-ics').then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || new Response('Aucun export en attente : revenez dans l’appli et relancez l’export.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).catch(() => caches.match('index.html'))));
});

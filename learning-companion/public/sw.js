// Service Worker: macht die Seite installierbar und hält Seiten/CSS/JS/Schriften für schlechten Empfang vor.
// Netz zuerst, Cache nur als Rückfall. API, Terminal (WebSocket) und alles andere laufen unverändert durch.
const CACHE = 'lernpfad-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (!['document', 'style', 'script', 'font', 'image', 'manifest'].includes(r.destination)) return;
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then((x) => x.put(r, c)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true })));
});

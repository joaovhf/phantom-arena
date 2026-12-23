// Guarda modelos, sons e bibliotecas no aparelho. O código do jogo vem sempre da rede.
const C = 'pa-assets-3';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== C).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !/\/(assets|vendor)\//.test(u.pathname) || e.request.headers.has('range')) return;
  e.respondWith(caches.open(C).then(async c => { const h = await c.match(e.request); if (h) return h; const r = await fetch(e.request); if (r.ok && r.status === 200) c.put(e.request, r.clone()); return r; }));
});

// Guarda el juego para abrirlo sin conexión. Todo va en index.html, así que basta con una página.
// __HASH__ lo pone la compilación: cada versión cambia este archivo, y el navegador sabe que hay una nueva.
const HASH = '__HASH__', CACHE = `rooster-tail-${HASH.slice(0, 16)}`, PAGE = new URL('./', self.registration.scope).href;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const r = await fetch(PAGE, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = await r.arrayBuffer(), sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', body))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sum !== HASH) throw new Error('La página y este archivo son de versiones distintas: se reintenta en la próxima visita');
  await (await caches.open(CACHE)).put(PAGE, new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('rooster-tail-') && k !== CACHE) await caches.delete(k);
})()));

self.addEventListener('message', (e) => e.data === 'ya' && self.skipWaiting());

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.mode !== 'navigate' || !(u.origin + u.pathname === PAGE || u.origin + u.pathname === `${PAGE}index.html`)) return;
  e.respondWith((async () => (await (await caches.open(CACHE)).match(PAGE)) || fetch(e.request))());
});

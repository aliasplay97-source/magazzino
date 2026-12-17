/* Funzionamento offline: l'app resta disponibile anche senza connessione.
 * Prima prova la rete (così arrivano subito gli aggiornamenti); se la rete manca o è lenta usa la copia salvata. */
const VERSION = '1.7.0';
const CACHE = 'magazzino-v' + VERSION;
const V = '?v=' + VERSION;
const CORE = [
  './', 'negozio.html', 'manifest.webmanifest', 'css/app.css' + V, 'css/shop.css' + V, 'fonts/inter.woff2', 'fonts/cormorant.woff2',
  ...['core', 'store', 'zones', 'scanner', 'codes', 'app', 'products', 'views', 'io', 'lock', 'auth', 'publish', 'main', 'live', 'shop'].map((f) => `js/${f}.js${V}`),
  'vendor/zxing.min.js', 'vendor/bwip-js.min.js', 'vendor/jspdf.umd.min.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('magazzino-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const nav = req.mode === 'navigate';
  // pagine: una copia per pagina; catalogo: una sola copia, senza il parametro anti-cache
  const page = url.pathname.endsWith('/negozio.html') ? 'negozio.html' : './';
  const key = nav ? page : url.pathname.endsWith('/catalogo.json') ? url.origin + url.pathname : req;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key, { ignoreSearch: nav || typeof key === 'string' });
    const net = fetch(req).then((r) => { if (r.ok && r.type === 'basic') cache.put(key, r.clone()); return r; });
    if (!hit) return net.catch(async () => (nav ? (await cache.match(page)) || cache.match('./') : Response.error()));
    // con la copia pronta, aspetta la rete al massimo 4 secondi
    const timeout = new Promise((r) => setTimeout(() => r(hit), 4000));
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.then((r) => (r.ok ? r : hit), () => hit), timeout]);
  })());
});

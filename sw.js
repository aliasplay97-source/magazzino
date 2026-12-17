/* Funzionamento offline: l'app resta disponibile anche senza connessione.
 * Prima prova la rete (così arrivano subito gli aggiornamenti); se la rete manca o è lenta usa la copia salvata. */
const VERSION = '1.1.0';
const CACHE = 'magazzino-v' + VERSION;
const V = '?v=' + VERSION;
const CORE = [
  './', 'manifest.webmanifest', 'css/app.css' + V, 'fonts/inter.woff2',
  ...['core', 'store', 'scanner', 'codes', 'app', 'products', 'views', 'io', 'lock', 'main'].map((f) => `js/${f}.js${V}`),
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
  const key = nav ? './' : req;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key, { ignoreSearch: nav });
    const net = fetch(req).then((r) => { if (r.ok && r.type === 'basic') cache.put(key, r.clone()); return r; });
    if (!hit) return net.catch(() => (nav ? cache.match('./') : Response.error()));
    // con la copia pronta, aspetta la rete al massimo 4 secondi
    const timeout = new Promise((r) => setTimeout(() => r(hit), 4000));
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.then((r) => (r.ok ? r : hit), () => hit), timeout]);
  })());
});

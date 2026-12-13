const CACHE = 'revision-agreg-8b6768b30d';
const FILES = ["./", "index.html", "manifest.webmanifest", "fonts/fonts.css", "data-management.js", "data-droit.js", "data-eco.js", "data-optiona.js", "data-concours.js", "sujets.js", "app.js", "fonts/inter-latin-85f3b6.woff2", "fonts/inter-latin-ext-8db985.woff2", "fonts/lora-latin-8e7e05.woff2", "fonts/lora-latin-ext-5989f6.woff2", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => r.mode === 'navigate' ? c.match('index.html') : Response.error()))));
});

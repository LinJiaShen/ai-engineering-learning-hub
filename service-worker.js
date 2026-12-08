const CACHE = 'learning-hub-v0.6.0';
const ASSETS = ['./', './index.html', './css/style.css', './js/app.mjs',
  './js/quiz-engine.mjs', './js/storage.mjs', './js/sync.mjs', './data/cpp/w01d01p1.json',
  './data/cpp/path.json', './data/python/path.json', './data/python/bank.json',
  './data/ai/path.json', './data/ai/bank.json',
  './data/english/path.json', './data/english/bank.json', './js/path-engine.mjs', './manifest.webmanifest', './assets/icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
      .filter(key => key.startsWith('learning-hub-') && key !== CACHE)
      .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' ||
      !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy))
          .catch(() => {});
    }
    return response;
  }).catch(async () => (await caches.match(event.request)) ||
      (event.request.mode === 'navigate' ? await caches.match('./index.html') :
        new Response('Offline', {status: 503}))));
});

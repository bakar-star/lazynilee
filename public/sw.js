const CACHE_VERSION = 'lazynilee-v17';
const CORE_CACHE = CACHE_VERSION + '-core';
const RUNTIME_CACHE = CACHE_VERSION + '-runtime';
const FONT_CACHE = CACHE_VERSION + '-fonts';
const PRECACHE = [
  './',
  './index.html',
  './admin.html',
  './js/core.js',
  './js/icons.js',
  './js/motion.js',
  './css/styles.css',
  './js/firebase-config.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.svg'
];
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then(cache => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !k.startsWith(CACHE_VERSION)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
function staleWhileRevalidate(request, cacheName) {
  return caches.open(cacheName).then(cache =>
    cache.match(request, { ignoreSearch: true }).then(cached => {
      const network = fetch(request).then(response => {
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
}
// App code (scripts, styles, pages) is fetched from the network first so a deploy is live on the next
// load, not the one after. If the network is slow (campus data) or down, the cached copy is used.
function networkFirst(request, cacheName, timeoutMs) {
  return caches.open(cacheName).then(cache => {
    const fromCache = () => cache.match(request, { ignoreSearch: true });
    return new Promise(resolve => {
      let settled = false;
      const timer = setTimeout(() => fromCache().then(c => { if (c && !settled) { settled = true; resolve(c); } }), timeoutMs);
      fetch(request).then(response => {
        if (response && response.ok) cache.put(request, response.clone());
        if (!settled) { settled = true; clearTimeout(timer); resolve(response); }
      }).catch(() => fromCache().then(c => {
        if (!settled) { settled = true; clearTimeout(timer); resolve(c || Response.error()); }
      }));
    });
  });
}
function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(cache =>
    cache.match(request).then(cached => cached || fetch(request).then(response => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    }))
  );
}
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(request, { ignoreSearch: true })
          .then(cached => cached || caches.match('./index.html'))
      )
    );
    return;
  }
  if (url.hostname === 'www.gstatic.com' && url.pathname.includes('firebasejs')) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(request, FONT_CACHE));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(staleWhileRevalidate(request, FONT_CACHE));
    return;
  }
  if (url.origin === self.location.origin) {
    const code = /\.(js|css|html|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');
    event.respondWith(code ? networkFirst(request, CORE_CACHE, 4000) : staleWhileRevalidate(request, CORE_CACHE));
  }
});

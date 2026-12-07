/* LaZy Nile service worker — app-shell caching for installability + offline loads.
   Strategy:
   - Navigations: network-first, falling back to the cached page (offline SPA shell).
   - Same-origin static assets (JS/CSS/icons/manifest): stale-while-revalidate, so
     deploys show up on the next load without manual cache-busting.
   - Google Fonts + versioned Firebase CDN scripts: cache-first (immutable URLs).
   - Everything else (Firestore/Auth APIs, non-GET): left completely alone.
   Bump CACHE_VERSION when the precache list or strategy changes. */
const CACHE_VERSION = 'lazynilee-v2';
const CORE_CACHE = CACHE_VERSION + '-core';
const RUNTIME_CACHE = CACHE_VERSION + '-runtime';
const FONT_CACHE = CACHE_VERSION + '-fonts';

const PRECACHE = [
  './',
  './index.html',
  './admin.html',
  './js/core.js',
  './js/icons.js',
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

  // Navigations: network-first so deploys apply immediately; cached shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(request, { ignoreSearch: true })
          .then(cached => cached || caches.match('./index.html'))
      )
    );
    return;
  }

  // Immutable third-party assets: Firebase compat SDK (versioned URLs) + font files.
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

  // Same-origin app shell.
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request, CORE_CACHE));
  }
  // All other origins (Firestore/Auth APIs etc.): default browser handling, no caching.
});

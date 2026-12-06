/**
 * Vroomi V2.2 — Offline-Ready PWA Service Worker
 * - Pre-caches app shell, pre-built CSS, manifest, and all 11 mascot/icon/QR images
 * - Network-First for HTML, CSS, and /api/oil-prices (falls back to cache when offline)
 * - Cache-First with background refresh for static images
 * - Never caches /api/me, /api/sync, or /auth/* (always live network)
 */

const CACHE_NAME = 'vroomi-static-v2.3.0';
const PRECACHE_URLS = [
  '/',
  '/styles.css',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/og-image.png',
  '/donate-qr.png',
  '/mascot-idle.jpg',
  '/mascot-goal.jpg',
  '/mascot-tough.jpg',
  '/mascot-moto-idle.jpg',
  '/mascot-moto-goal.jpg',
  '/mascot-moto-tough.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept auth, private sync/feedback endpoints, or large video / Range streams
  if (
    url.pathname.startsWith('/auth/') ||
    url.pathname === '/api/me' ||
    url.pathname === '/api/sync' ||
    url.pathname === '/api/feedback' ||
    url.pathname.endsWith('.mp4') ||
    req.headers.has('range')
  ) {
    return;
  }

  // Network-First for navigation HTML, styles.css, manifest.json, and /api/oil-prices
  if (
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/styles.css' ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/api/oil-prices'
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/') : undefined)))
    );
    return;
  }

  // Cache-First with background update for static images/assets
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || networkFetch;
    })
  );
});

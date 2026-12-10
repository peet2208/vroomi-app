/**
 * Vroomi V2.4 — Offline-Ready PWA Service Worker
 * - Pre-caches app shell, pre-built CSS, manifest, and all 11 mascot/icon/QR images
 * - Network-First for HTML, CSS, and /api/oil-prices (falls back to cache when offline)
 * - Cache-First with background refresh for static images
 * - Never caches /api/me, /api/sync, or /auth/* (always live network)
 */

const CACHE_NAME = 'vroomi-static-trust004-v1';
// Keep trust003-v2 protocol marker; the owner/session protocol is still compatible.
const UPGRADE_HEADER = 'X-Vroomi-Update-Required';
const upgradedClients = new Set();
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vroomi-static-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Upgrade an already-open unguarded client only after a genuine server rejection,
// and only after confirming the current network shell is available. Never replay a POST.
// Persisted legacy records remain untouched; an unsaved form may need re-entry.
async function upgradeLegacyClient(clientId, response) {
  if (!clientId || response.status !== 428 || response.headers.get(UPGRADE_HEADER) !== 'trust003-v2' || upgradedClients.has(clientId)) return;
  upgradedClients.add(clientId);
  try {
    const client = await self.clients.get(clientId);
    if (!client) return;
    const url = new URL(client.url);
    if (url.origin !== self.location.origin || !['/','/index.html'].includes(url.pathname) || url.searchParams.has('vroomi_updated')) return;
    client.postMessage({type:'VROOMI_UPDATE_REQUIRED'});
    const shell = await fetch(new URL('/?vroomi_upgrade_probe=trust003-v2',self.location.origin).toString(),{cache:'no-store',credentials:'same-origin'});
    if (!shell.ok || !(await shell.text()).includes('VROOMI_CLIENT: trust003-v2')) return;
    url.searchParams.set('vroomi_updated','1');
    await client.navigate(url.toString());
  } catch { /* no unsafe sync, no repeated navigation */ }
}
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache admin HTML or API responses, even during offline navigation.
  if (url.pathname.startsWith('/admin/') || url.pathname.startsWith('/api/admin/')) return;
  if (((url.pathname === '/api/sync' || url.pathname === '/auth/logout') && !req.headers.has('X-Vroomi-Owner')) ||
      (url.pathname === '/api/me' && !req.headers.has('X-Vroomi-Client'))) {
    const network = fetch(req);
    event.respondWith(network);
    event.waitUntil(network.then(res=>upgradeLegacyClient(event.clientId,res)).catch(()=>{}));
    return;
  }
  if (req.method !== 'GET') return;

  // Never intercept auth, private sync/feedback endpoints, or large video / Range streams
  if (
    url.pathname.startsWith('/auth/') ||
    url.pathname === '/api/me' ||
    url.pathname === '/api/sync' ||
    url.pathname === '/api/feedback' ||
    url.pathname.startsWith('/api/account/') ||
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
      fetch(req, {cache:'no-store'})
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

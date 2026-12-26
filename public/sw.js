const RELEASE = 'v3.2.7';
const BUILD_REV = 'v3.2.7-r3';
const SHELL_MARKER = '<meta name="vroomi-release" content="' + RELEASE + '">';
const SHELL_CACHE = 'vroomi-shell-' + RELEASE;
const STATIC_CACHE = 'vroomi-assets-' + RELEASE;
const PREVIOUS_RELEASE = 'v3.2.6';
const LEGACY_CACHE = 'vroomi-static-v2.4.0';
const PREVIOUS_SHELL_CACHE = 'vroomi-shell-' + PREVIOUS_RELEASE;
const PREVIOUS_STATIC_CACHE = 'vroomi-assets-' + PREVIOUS_RELEASE;
const MODULE_PATH = '/ev-charge-calc.js';
const LAZY_LIFE_PATHS = new Set(['/vroomi-life-app.js', '/vroomi-life-app.css']);
const STATIC_PATHS = new Set([
  '/styles.css', '/manifest.json', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
  '/og-image.png', '/donate-qr.png', '/mascot-idle.jpg', '/mascot-goal.jpg', '/mascot-tough.jpg',
  '/mascot-moto-idle.jpg', '/mascot-moto-goal.jpg', '/mascot-moto-tough.jpg',
  '/assets/vroomi-plus-optin-card.webp',
  '/assets/plus-promptpay-qr.webp',
  '/icons/icon-shift-start.webp', '/icons/icon-shift-end.webp',
  '/icons/icon-analytics.webp',
  '/icons/icon-goal-sprout.webp',
  '/icons/icon-installment.webp',
  '/icons/icon-share-card.webp',
  '/icons/icon-tip-jar.webp',
  '/icons/icon-warranty-shield.webp',
  '/icons/icon-pdf-doc.webp',
  '/icons/icon-camera.webp',
  '/icons/icon-mic.webp',
  '/icons/icon-cash.webp',
  '/icons/icon-fuel.webp',
  '/icons/icon-hotspot.webp',
  '/icons/icon-calc.webp',
  '/icons/icon-ev.webp',
  '/icons/icon-carcare.webp',
  '/illustrations/pocket-jar-empty.webp',
  '/illustrations/pocket-jar-low.webp',
  '/illustrations/pocket-jar-medium.webp',
  '/illustrations/pocket-jar-full.webp',
  '/illustrations/vroomi.20d6d2b368d1.webp',
  '/illustrations/vroomi.29514bfc02d2.jpg',
  '/illustrations/vroomi.36941e69e44c.webp',
  '/illustrations/vroomi.45f951e31efc.jpg',
  '/illustrations/vroomi.6a8b6525e933.jpg',
  '/illustrations/vroomi.8a51cefb1696.jpg',
  '/illustrations/vroomi.8a8227b15fa8.webp',
  '/illustrations/vroomi.8be214771cf9.webp',
  '/illustrations/vroomi.93deac0a898e.webp',
  '/illustrations/vroomi.9eabf853ba5b.jpg',
  '/illustrations/vroomi.a6cdc49b5959.webp',
  '/illustrations/vroomi.a7db84f4a944.webp',
  '/illustrations/vroomi.af62dbe1e7ef.webp',
  '/illustrations/vroomi.e2a76114d679.webp',
  '/illustrations/vroomi.f2531e7632e0.jpg',
  '/illustrations/vroomi.fcde01131518.webp',
  '/fonts/ibm-plex-sans-thai-400.2d66381c26d3.woff2',
  '/fonts/ibm-plex-sans-thai-600.ea935955dc3b.woff2',
  '/fonts/ibm-plex-sans-thai-700.0862e44c0076.woff2'
]);
const OIL_PATH = '/api/oil-prices';
const IMMUTABLE_ASSET = /^\/(?:fonts|illustrations)\/[^/]+\.[a-f0-9]{12}\.(?:woff2|webp|jpg|png)$/;
const offline = () => new Response('Vroomi is offline. Reconnect and reopen the app.', {
  status: 503,
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
});

async function isCurrentShell(response) {
  return response.ok && !response.redirected
    && response.headers.get('Content-Type')?.includes('text/html')
    && (await response.clone().text()).includes(SHELL_MARKER);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await fetch('/', { cache: 'reload' });
    if (!await isCurrentShell(response)) throw new Error('Vroomi shell release mismatch');
    // CSS and app logic are inline. Pin the only external app module to this HTML.
    const html = await response.clone().text();
    const integrity = html.match(/src="\/ev-charge-calc\.js" integrity="(sha256-[^"]+)"/)?.[1];
    if (!integrity) throw new Error('Missing module integrity');
    const module = await fetch(MODULE_PATH, { cache: 'reload', integrity, redirect: 'error' });
    if (!module.ok || !module.headers.get('Content-Type')?.includes('javascript')) throw new Error('Invalid module');
    const staticCache = await caches.open(STATIC_CACHE);
    await staticCache.put(MODULE_PATH, module);
    // Invalidate any stale SRI-pinned lazy Life bundle from an earlier build of the same release.
    await Promise.allSettled(Array.from(LAZY_LIFE_PATHS, (path) => staticCache.delete(path)));
    const cache = await caches.open(SHELL_CACHE);
    await cache.put('/', response);
    await Promise.allSettled(Array.from(STATIC_PATHS, async (path) => {
      const previous = IMMUTABLE_ASSET.test(path) && await caches.match(path, { cacheName: PREVIOUS_STATIC_CACHE });
      const asset = previous || await fetch(path, { cache: 'reload' });
      if (asset.ok && !asset.redirected) await staticCache.put(path, asset);
    }));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'VROOMI_ACTIVATE_UPDATE' && event.source?.type === 'window') {
    event.waitUntil(self.skipWaiting());
  }
});

function olderVersionCache(name) {
  const pattern = /^vroomi-(?:shell|assets)-v(\d+)\.(\d+)\.(\d+)(?:-rc(\d+))?$/;
  if (name === PREVIOUS_SHELL_CACHE || name === PREVIOUS_STATIC_CACHE) return false;
  const match = name.match(pattern);
  if (!match) return false;
  const current = ('vroomi-shell-' + RELEASE).match(pattern);
  // Keep a cache written by a newer worker that may already be installing.
  for (let i = 1; i <= 4; i++) {
    const seen = Number(match[i] ?? Infinity);
    const target = Number(current[i] ?? Infinity);
    if (seen !== target) return seen < target;
  }
  return false;
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.allSettled(keys.filter(olderVersionCache).map((key) => caches.delete(key)));
    } finally {
      await self.clients.claim();
    }
  })());
});

async function withTimeout(request, ms = 4500) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    return await fetch(request, { signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getShell(request, event) {
  const cache = await caches.open(SHELL_CACHE);
  let response;
  try {
    response = await withTimeout(request);
    if (await isCurrentShell(response)) {
      event.waitUntil(cache.put('/', response.clone()).catch(() => {}));
      return response;
    }
  } catch {
    // Use the last verified shell when offline or the network is only partly available.
  }
  return (await cache.match('/'))
    || (await caches.match('/', { cacheName: PREVIOUS_SHELL_CACHE }))
    || (await caches.match('/', { cacheName: LEGACY_CACHE }))
    || response || offline();
}

async function getPublicResource(request, path, event) {
  const cache = await caches.open(STATIC_CACHE);
  // Installed shortcuts and SRI-pinned lazy Life assets must track the live shell when online.
  const networkFirst = path === '/manifest.json' || LAZY_LIFE_PATHS.has(path);
  if (path !== OIL_PATH && !networkFirst) {
    const cached = await cache.match(request);
    if (cached) return cached;
  }
  let response;
  try {
    response = await withTimeout(request);
    if (response.ok && !response.redirected) {
      event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      return response;
    }
    if (response.status < 500) return response;
  } catch {
    // Allow older V2.4 documents to request their static assets while offline.
  }
  if (path === MODULE_PATH) return response || offline();
  if (path === OIL_PATH) {
    const cached = await cache.match(request);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Vroomi-Offline-Price', '1');
      return new Response(cached.body, { status: cached.status, headers });
    }
  } else {
    if (networkFirst) {
      const saved = await cache.match(request);
      if (saved) return saved;
    }
    const previous = await caches.match(request, { cacheName: PREVIOUS_STATIC_CACHE })
      || await caches.match(request, { cacheName: LEGACY_CACHE });
    if (previous) return previous;
  }
  return response || offline();
}

const UPGRADE_HEADER = 'X-Vroomi-Update-Required';
const upgradedClients = new Set();

// Upgrade an already-open unguarded client only after a genuine server rejection,
// and only after confirming the current network shell is available. Never replay a POST.
// Only the document can verify its draft. Older clients must wait for a manual refresh.
async function upgradeLegacyClient(clientId, response) {
  if (!clientId || response.status !== 428 || response.headers.get(UPGRADE_HEADER) !== 'trust003-v2' || upgradedClients.has(clientId)) return;
  upgradedClients.add(clientId);
  try {
    const client = await self.clients.get(clientId);
    if (!client) return;
    const url = new URL(client.url);
    if (url.origin !== self.location.origin || !['/','/index.html'].includes(url.pathname) || url.searchParams.has('vroomi_updated')) return;
    const shell = await fetch(new URL('/?vroomi_upgrade_probe=trust003-v2',self.location.origin).toString(),{cache:'no-store',credentials:'same-origin'});
    if (!shell.ok || !(await shell.text()).includes('VROOMI_CLIENT: trust003-v2')) return;
    client.postMessage({type:'VROOMI_UPDATE_REQUIRED'});
  } catch { /* no unsafe sync, no repeated navigation */ }
}
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.headers.has('Range')) return;
  const path = url.pathname;
  if (((url.pathname === '/api/sync' || url.pathname === '/auth/logout') && !request.headers.has('X-Vroomi-Owner')) ||
      (url.pathname === '/api/me' && !request.headers.has('X-Vroomi-Client'))) {
    const network = fetch(request);
    // WebKit reports a rejected respondWith as a worker error. Fail closed
    // offline with a non-cacheable 503, never a cached identity or a replay.
    event.respondWith(network.catch(() => offline()));
    event.waitUntil(network.then(res=>upgradeLegacyClient(event.clientId,res)).catch(()=>{}));
    return;
  }
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && (path === '/' || path === '/index.html')) {
    event.respondWith(getShell(request, event).catch(() => offline()));
  } else if (STATIC_PATHS.has(path) || LAZY_LIFE_PATHS.has(path) || path === MODULE_PATH || path === OIL_PATH) {
    event.respondWith(getPublicResource(request, path, event).catch(() => offline()));
  }
});

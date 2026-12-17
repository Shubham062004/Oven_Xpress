/**
 * Oven Xpress Service Worker (Campus PWA — Task B5.3)
 *
 * Strategy choice: Hand-written zero-build-plugin Service Worker chosen cleanly over
 * @serwist/next so Next.js 16 Turbopack builds remain fast and deterministic.
 *
 * Security Invariants:
 *  - NEVER caches authenticated portals (/owner, /manager, /staff, /kitchen, /account),
 *    checkout, carts, order tracking, group carts, or non-GET requests.
 *  - Only caches public branch menu shell, cached menu/config JSON (30 min max age),
 *    and static brand images/icons.
 */

const CACHE_VERSION = 'ox-pwa-menu-v1';
const MENU_API_MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes
const STATIC_PRECACHE = ['/', '/b/fs-lpu/menu', '/manifest.webmanifest', '/icons/icon-192x192.png'];

const BLOCKED_PREFIXES = [
  '/owner',
  '/manager',
  '/staff',
  '/kitchen',
  '/account',
  '/cart',
  '/checkout',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/track',
  '/g/',
  '/orders',
  '/api/auth',
  '/api/owner',
  '/api/manager',
  '/api/staff',
  '/api/webhooks',
  '/api/jobs',
  '/api/ai',
  '/api/group-cart',
  '/api/privacy',
  '/api/realtime',
  '/api/uploads',
  '/api/bug-reports',
  '/api/storefront/cash-order',
  '/api/storefront/track',
  '/api/storefront/slots',
];

const MENU_API_PREFIXES = [
  '/api/storefront/menu',
  '/api/storefront/branches',
  '/api/storefront/config',
];

function isBlockedPath(pathname) {
  return BLOCKED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

function isMenuApiPath(pathname) {
  return MENU_API_PREFIXES.some((prefix) => pathname === prefix);
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/images/') ||
    pathname === '/logo.png' ||
    pathname === '/icon.png' ||
    pathname === '/manifest.webmanifest' ||
    /\.(?:png|jpg|jpeg|webp|svg|ico)$/i.test(pathname)
  );
}

function isPublicMenuPage(pathname) {
  return pathname === '/' || /^\/b\/[^/]+(?:\/menu)?$/.test(pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(STATIC_PRECACHE).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function putWithTimestamp(cache, request, response) {
  if (!response || !response.ok || response.type !== 'basic') return;
  const headers = new Headers(response.headers);
  headers.set('X-Ox-Sw-Cached-At', String(Date.now()));
  const body = await response.clone().arrayBuffer();
  const stamped = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  await cache.put(request, stamped);
}

async function isCacheEntryFresh(cachedResponse, maxAgeMs) {
  if (!cachedResponse) return false;
  const ts = Number(cachedResponse.headers.get('X-Ox-Sw-Cached-At') || '0');
  if (!ts) return true;
  return Date.now() - ts <= maxAgeMs;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pathname = url.pathname;
  if (isBlockedPath(pathname)) {
    return; // Strict network-only bypass for all auth, checkout, orders, KDS, and user APIs
  }

  // 1. Cached public menu/config/branch APIs -> Stale-While-Revalidate up to 30m
  if (isMenuApiPath(pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        const fresh = await isCacheEntryFresh(cached, MENU_API_MAX_AGE_MS);
        const networkPromise = fetch(request)
          .then(async (res) => {
            if (res.ok) await putWithTimestamp(cache, request, res);
            return res;
          })
          .catch(() => null);

        if (cached && fresh) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const net = await networkPromise;
        return (
          net ||
          cached ||
          new Response(JSON.stringify({ success: false, offline: true, error: 'Offline' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      })
    );
    return;
  }

  // 2. Static images / icons -> Stale-While-Revalidate
  if (isStaticAsset(pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        const netPromise = fetch(request)
          .then((res) => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => null);
        return cached || (await netPromise) || Response.error();
      })
    );
    return;
  }

  // 3. Public storefront navigation shells (/ and /b/[slug]/menu) -> Network-first with offline fallback
  if (request.mode === 'navigate' && isPublicMenuPage(pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        try {
          const networkRes = await fetch(request);
          if (networkRes.ok) {
            await putWithTimestamp(cache, request, networkRes);
          }
          return networkRes;
        } catch {
          const cached = await cache.match(request);
          if (cached) return cached;
          const fallbackMenu = await cache.match('/b/fs-lpu/menu');
          if (fallbackMenu) return fallbackMenu;
          return new Response(
            '<!doctype html><html><body style="font-family:sans-serif;background:#090707;color:#f5f5f5;padding:32px;text-align:center;"><h2>You are offline</h2><p>Connect to hostel Wi-Fi or mobile data to browse the latest menu and place orders.</p></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })
    );
  }
});

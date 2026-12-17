/**
 * Pure Service Worker Cache Policy Classifier (mirrored in public/sw.js & tests/pwa-offline.test.ts).
 * Zero authenticated, checkout, login, order tracking, or PII API routes are ever cached.
 */

export const SW_CACHE_VERSION = 'ox-pwa-menu-v1';
export const SW_MENU_MAX_AGE_SECONDS = 30 * 60; // 30 minutes

const SENSITIVE_OR_DYNAMIC_PREFIXES = [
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

const CACHEABLE_API_PREFIXES = [
  '/api/storefront/menu',
  '/api/storefront/branches',
  '/api/storefront/config',
];

const CACHEABLE_ASSET_PREFIXES = ['/icons/', '/images/', '/logo.png', '/icon.png', '/manifest.webmanifest'];

export type SwRouteDecision =
  | 'BYPASS_NETWORK_ONLY'
  | 'STALE_WHILE_REVALIDATE_ASSET'
  | 'STALE_WHILE_REVALIDATE_MENU_API'
  | 'NETWORK_FIRST_PUBLIC_SHELL';

export function classifySwRequest(method: string, pathname: string): SwRouteDecision {
  if (method.toUpperCase() !== 'GET') {
    return 'BYPASS_NETWORK_ONLY';
  }

  for (const blocked of SENSITIVE_OR_DYNAMIC_PREFIXES) {
    if (pathname === blocked || pathname.startsWith(blocked + '/') || pathname.startsWith(blocked)) {
      return 'BYPASS_NETWORK_ONLY';
    }
  }

  if (CACHEABLE_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}?`))) {
    return 'STALE_WHILE_REVALIDATE_MENU_API';
  }

  if (
    CACHEABLE_ASSET_PREFIXES.some((p) => pathname.startsWith(p)) ||
    /\.(?:png|jpg|jpeg|webp|svg|ico)$/i.test(pathname)
  ) {
    return 'STALE_WHILE_REVALIDATE_ASSET';
  }

  if (pathname === '/' || /^\/b\/[^/]+(?:\/menu)?$/.test(pathname)) {
    return 'NETWORK_FIRST_PUBLIC_SHELL';
  }

  return 'BYPASS_NETWORK_ONLY';
}

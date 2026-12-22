import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  isSafeRedirectUrl,
  sanitizeRedirectUrl,
} from '@/lib/security/url-validation';
import {
  detectSuspiciousTraffic,
  detectBotOrScraper,
} from '@/lib/security/traffic-detector';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { logTrafficAnomaly } from '@/lib/security/security-logger';
import { verifyRoleCookieValue } from '@/lib/auth/role-cookie';
import { getRoleHomePath } from '@/lib/permissions/definitions';

import {
  extractAttributionFromSearchParams,
  serializeAttributionCookie,
  UTM_COOKIE_MAX_AGE_SECONDS,
  UTM_COOKIE_NAME,
} from '@/lib/marketing/attribution-core';

const SESSION_COOKIE_NAME = 'ox_session';
const ROLE_COOKIE_NAME = 'ox_user_role';

// Paths that unauthenticated users can access (auth forms and OAuth endpoints)
const PUBLIC_PATHS = [
  '/login',
  '/staff/login',
  '/unauthorized',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/register',
  '/api/auth',
];

// Customer-facing public paths — accessible without any authentication
const CUSTOMER_PUBLIC_PATHS = [
  '/b',
  '/cart',
  '/checkout',
  '/track',
  '/report-bug',
  '/account/wishlist',
  '/privacy',
  '/terms',
  '/food-safety',
  '/refund-policy',
  '/about',
  '/contact',
  '/faq',
  '/sitemap.xml',
  '/robots.txt',
  '/opengraph-image',
  '/twitter-image',
  '/api/storefront',
  '/api/bug-reports',
  '/api/realtime',
  '/api/auth',
  '/api/privacy/consent',
  '/api/group-cart',
  '/g',
  '/api/webhooks',
  '/api/jobs',
];

// Customer-facing paths that require authentication
const CUSTOMER_PROTECTED_PATHS = ['/account'];

// Methods that should never be processed by application routes
const DISALLOWED_METHODS = new Set(['TRACE', 'TRACK']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const ROLE_ALLOWED_SUBPATHS: Record<string, string[]> = {
  owner: [
    'branches',
    'employees',
    'users',
    'attendance',
    'menu',
    'orders',
    'payments',
    'kitchen',
    'inventory',
    'purchases',
    'suppliers',
    'expenses',
    'requests',
    'salary',
    'salaries',
    'customers',
    'reviews',
    'feedback',
    'sales',
    'bug-reports',
    'reports',
    'audit-logs',
    'settings',
    'notifications',
    'profile',
    'coupons',
    'marketing',
    'permissions',
  ],
  manager: [
    'orders',
    'payments',
    'kitchen',
    'menu',
    'inventory',
    'purchases',
    'supplies',
    'expenses',
    'attendance',
    'employees',
    'customers',
    'reviews',
    'feedback',
    'bug-reports',
    'settings',
    'notifications',
    'profile',
    'marketing',
  ],
  staff: [
    'kitchen',
    'bug-reports',
    'notifications',
    'profile',
  ],
};

const ERP_ROLES = new Set(['owner', 'manager', 'staff']);

export async function proxy(request: NextRequest) {
  try {
    const { pathname, search } = request.nextUrl;
    const clientIp =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    // 1. Enforce HTTPS in production (except loopback)
    const proto =
      request.headers.get('x-forwarded-proto') ||
      request.nextUrl.protocol.replace(':', '');
    const host = request.headers.get('host') || request.nextUrl.host || '';
    const isLocalhost =
      host.includes('localhost') ||
      host.includes('127.0.0.1') ||
      host.includes('[::1]');
    const isProduction = process.env.NODE_ENV === 'production';

    if (isProduction && proto === 'http' && !isLocalhost) {
      const secureUrl = new URL(`${pathname}${search}`, `https://${host}`);
      logTrafficAnomaly({
        type: 'HTTP_DOWNGRADE_ATTEMPT',
        path: pathname,
        method: request.method,
        clientIp,
        userAgent,
        statusCode: 308,
        reason: 'Unencrypted HTTP request received in production; redirecting to HTTPS',
      });
      return NextResponse.redirect(secureUrl, 308);
    }

    // 2. Reject unsafe HTTP methods
    if (DISALLOWED_METHODS.has(request.method.toUpperCase())) {
      logTrafficAnomaly({
        type: 'UNUSUAL_TRAFFIC_PATTERN',
        path: pathname,
        method: request.method,
        clientIp,
        userAgent,
        statusCode: 405,
        reason: `Disallowed HTTP method ${request.method} attempted`,
      });
      return new NextResponse('Method Not Allowed', { status: 405 });
    }

    // 2b. Origin / CSRF defense for mutating API routes (excluding signed payment webhooks and cron job triggers)
    const isApiPath = pathname.startsWith('/api');
    if (
      isApiPath &&
      MUTATING_METHODS.has(request.method.toUpperCase()) &&
      !pathname.startsWith('/api/webhooks') &&
      !pathname.startsWith('/api/jobs')
    ) {
      const secFetchSite = request.headers.get('sec-fetch-site');
      if (secFetchSite === 'cross-site') {
        return NextResponse.json(
          { success: false, error: 'Forbidden: Cross-site request blocked' },
          { status: 403 }
        );
      }
      const originHeader = request.headers.get('origin');
      if (originHeader && host) {
        try {
          const originHost = new URL(originHeader).host;
          if (originHost !== host) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: Cross-origin request blocked' },
              { status: 403 }
            );
          }
        } catch {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Invalid Origin header' },
            { status: 403 }
          );
        }
      }
    }

    // 3. Detect suspicious probe paths and scanner patterns
    const probeCheck = detectSuspiciousTraffic(pathname, userAgent);
    if (probeCheck.isSuspicious) {
      logTrafficAnomaly({
        type: probeCheck.anomalyType || 'SUSPICIOUS_PROBE',
        path: pathname,
        method: request.method,
        clientIp,
        userAgent,
        statusCode: probeCheck.statusCode || 404,
        reason: probeCheck.reason || 'Suspicious request pattern detected',
      });
      return new NextResponse(
        probeCheck.statusCode === 400 ? 'Bad Request' : 'Not Found',
        { status: probeCheck.statusCode || 404 }
      );
    }

    // 4. Anti-Bot & Scraper Protection
    const botCheck = detectBotOrScraper(pathname, userAgent);
    if (botCheck.isBot) {
      logTrafficAnomaly({
        type: 'BOT_SCRAPER_DETECTED',
        path: pathname,
        method: request.method,
        clientIp,
        userAgent,
        statusCode: 403,
        reason: botCheck.reason || 'Automated scraping tool detected on protected endpoint',
      });
      return new NextResponse(
        'Access Denied: Automated scraping tools and bots are strictly forbidden.',
        { status: 403 }
      );
    }

    // 5. Multi-tiered API rate limiting
    if (isApiPath) {
      if (pathname.startsWith('/api/ai')) {
        const aiRateLimit = await checkRateLimit(`ip-ai:${clientIp}`, {
          windowMs: 60 * 1000,
          maxRequests: 10,
        });
        if (!aiRateLimit.allowed) {
          return NextResponse.json(
            { error: 'AI generation rate limit exceeded. Please slow down.' },
            { status: 429, headers: { 'Retry-After': String(aiRateLimit.retryAfterSeconds) } }
          );
        }
      }

      if (pathname.startsWith('/api/reports')) {
        const reportRateLimit = await checkRateLimit(`ip-reports:${clientIp}`, {
          windowMs: 60 * 1000,
          maxRequests: 15,
        });
        if (!reportRateLimit.allowed) {
          return NextResponse.json(
            { error: 'Too many report requests. Please wait before exporting more data.' },
            { status: 429, headers: { 'Retry-After': String(reportRateLimit.retryAfterSeconds) } }
          );
        }
      }

      const apiRateLimit = await checkRateLimit(`ip-api:${clientIp}`, {
        windowMs: 60 * 1000,
        maxRequests: 120,
      });
      if (!apiRateLimit.allowed) {
        return NextResponse.json(
          { error: 'Too many API requests. Please slow down.' },
          { status: 429, headers: { 'Retry-After': String(apiRateLimit.retryAfterSeconds) } }
        );
      }
    }

    const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const verifiedRole = sessionCookie
      ? await verifyRoleCookieValue(request.cookies.get(ROLE_COOKIE_NAME)?.value)
      : null;

    const isPublicPath = PUBLIC_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    );

    const isCustomerPublicPath =
      pathname === '/' ||
      CUSTOMER_PUBLIC_PATHS.some(
        (path) => pathname === path || pathname.startsWith(`${path}/`)
      );

    const isCustomerProtectedPath = CUSTOMER_PROTECTED_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    );

    // 6. Unauthenticated protected API route
    if (!sessionCookie && isApiPath && !isCustomerPublicPath) {
      return NextResponse.json(
        {
          success: false,
          code: 'AUTH_SESSION_EXPIRED',
          error: 'Your session has expired. Please log in again.',
          message: 'Your session has expired. Please log in again.',
        },
        { status: 401 }
      );
    }

    // 7. Unauthenticated protected page
    if (!sessionCookie && !isPublicPath && !isCustomerPublicPath && !isApiPath) {
      const loginUrl = request.nextUrl.clone();
      if (isCustomerProtectedPath) {
        loginUrl.pathname = '/login';
      } else {
        loginUrl.pathname = '/staff/login';
        loginUrl.searchParams.set('reason', 'session-expired');
      }
      if (pathname !== '/' && isSafeRedirectUrl(pathname)) {
        loginUrl.searchParams.set('callbackUrl', pathname);
        loginUrl.searchParams.set('returnTo', pathname);
      }
      return NextResponse.redirect(loginUrl);
    }

    // 8. Authenticated user visiting /login, /staff/login, or /register
    if (pathname === '/login' || pathname === '/staff/login' || pathname === '/register') {
      const reason = request.nextUrl.searchParams.get('reason');
      const isReset = request.nextUrl.searchParams.has('reset');

      if ((pathname === '/login' || pathname === '/staff/login') && (reason || isReset)) {
        const loginResponse = NextResponse.next();
        if (sessionCookie) {
          loginResponse.cookies.delete(SESSION_COOKIE_NAME);
          loginResponse.cookies.delete(ROLE_COOKIE_NAME);
        }
        return loginResponse;
      }

      if (sessionCookie && verifiedRole) {
        const roleHome = getRoleHomePath(verifiedRole);
        const rawCallback =
          request.nextUrl.searchParams.get('callbackUrl') ||
          request.nextUrl.searchParams.get('returnTo');
        const sanitized = rawCallback
          ? sanitizeRedirectUrl(rawCallback, roleHome)
          : roleHome;
        const mismatchWorkspace =
          (verifiedRole === 'customer' &&
            (sanitized.startsWith('/owner') ||
              sanitized.startsWith('/manager') ||
              sanitized.startsWith('/staff'))) ||
          (verifiedRole === 'staff' &&
            (sanitized.startsWith('/owner') || sanitized.startsWith('/manager'))) ||
          (verifiedRole === 'manager' && sanitized.startsWith('/owner'));
        const safeDestination = mismatchWorkspace ? roleHome : sanitized;
        return NextResponse.redirect(new URL(safeDestination, request.nextUrl.origin));
      }
    }

    // 9. Role-Based Routing & Authorization
    if (request.headers.get('x-role-rewritten') === '1') {
      return NextResponse.next();
    }

    const userRole = verifiedRole || '';
    const isCustomerRole = userRole === 'customer';
    const isErpRole = ERP_ROLES.has(userRole);

    if (pathname === '/' || pathname === '/dashboard') {
      if (sessionCookie && isErpRole) {
        return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.nextUrl.origin));
      }
      if (pathname === '/dashboard' && sessionCookie && isCustomerRole) {
        return NextResponse.redirect(new URL('/account', request.nextUrl.origin));
      }
      return NextResponse.next();
    }

    if (isCustomerPublicPath) {
      return NextResponse.next();
    }

    if (isCustomerProtectedPath) {
      return NextResponse.next();
    }

    // Legacy /admin -> /owner redirect
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      const subpath = pathname.replace(/^\/admin\/?/, '');
      const target = subpath ? `/owner/${subpath}` : '/owner';
      return NextResponse.redirect(new URL(target, request.nextUrl.origin));
    }

    // Role-based API authorization (/api/owner/..., /api/manager/..., /api/staff/...)
    const roleApiMatch = pathname.match(/^\/api\/(owner|manager|staff)(?:\/(.*))?$/);
    if (roleApiMatch) {
      if (!verifiedRole || isCustomerRole) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: Operational staff credentials required' },
          { status: 403 }
        );
      }

      const targetApiRole = roleApiMatch[1];
      const isRoleAllowed =
        userRole === 'owner' ||
        (userRole === 'manager' && (targetApiRole === 'manager' || targetApiRole === 'staff')) ||
        (userRole === 'staff' && targetApiRole === 'staff');

      if (!isRoleAllowed) {
        return NextResponse.json(
          {
            success: false,
            error: `Forbidden: Requires ${targetApiRole.toUpperCase()} role privileges`,
          },
          { status: 403 }
        );
      }
    }

    // Role-prefixed operational workspaces (/owner, /manager, /staff)
    const rolePageMatch = pathname.match(/^\/(owner|manager|staff)(?:\/(.*))?$/);
    if (rolePageMatch) {
      if (pathname === '/staff/login') {
        return NextResponse.next();
      }
      if (isCustomerRole || (sessionCookie && !verifiedRole)) {
        return NextResponse.redirect(new URL('/unauthorized', request.nextUrl.origin));
      }

      const targetRole = rolePageMatch[1];
      const subpath = rolePageMatch[2] || '';
      const rootSection = subpath.split('/')[0];

      const canAccessWorkspace = userRole === 'owner' || userRole === targetRole;
      if (!canAccessWorkspace) {
        return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.nextUrl.origin));
      }

      if (subpath) {
        const allowedSections = ROLE_ALLOWED_SUBPATHS[targetRole] || [];
        if (!allowedSections.includes(rootSection)) {
          return NextResponse.redirect(new URL(getRoleHomePath(targetRole), request.nextUrl.origin));
        }

        // Profile and Change Password now have dedicated App Router pages under
        // /(owner|manager|staff)/profile... so skip middleware rewrites for them.
        const normalizedSubpath = subpath.replace(/\/+$/, '');
        if (normalizedSubpath !== 'profile' && normalizedSubpath !== 'profile/password') {
          const requestHeaders = new Headers(request.headers);
          requestHeaders.set('x-role-rewritten', '1');
          requestHeaders.set('x-ox-pathname', `/${subpath}`);
          const rewriteUrl = request.nextUrl.clone();
          rewriteUrl.pathname = `/${subpath}`;
          return NextResponse.rewrite(rewriteUrl, {
            request: { headers: requestHeaders },
          });
        }
      }
    }

    // Un-prefixed internal sections (/branches, /orders, /kitchen, etc.)
    const knownSections = [
      'branches',
      'employees',
      'users',
      'attendance',
      'menu',
      'orders',
      'payments',
      'kitchen',
      'inventory',
      'purchases',
      'supplies',
      'suppliers',
      'expenses',
      'requests',
      'salary',
      'salaries',
      'customers',
      'reviews',
      'feedback',
      'sales',
      'reports',
      'audit-logs',
      'settings',
      'notifications',
      'profile',
      'bug-reports',
      'coupons',
      'permissions',
    ];
    const pathFirstSegment = pathname.replace(/^\//, '').split('/')[0];

    if (knownSections.includes(pathFirstSegment)) {
      if (isCustomerRole || (sessionCookie && !verifiedRole)) {
        return NextResponse.redirect(new URL('/unauthorized', request.nextUrl.origin));
      }

      if (isErpRole) {
        const allowedForUser = ROLE_ALLOWED_SUBPATHS[userRole] || [];
        if (allowedForUser.includes(pathFirstSegment)) {
          const prefixedUrl = new URL(`/${userRole}${pathname}`, request.nextUrl.origin);
          prefixedUrl.search = request.nextUrl.search;
          return NextResponse.redirect(prefixedUrl);
        }
        return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.nextUrl.origin));
      }
    }

    const passThroughHeaders = new Headers(request.headers);
    passThroughHeaders.set('x-ox-pathname', pathname);
    const response = NextResponse.next({
      request: { headers: passThroughHeaders },
    });

    if (request.method === 'GET' && !isApiPath) {
      const utmData = extractAttributionFromSearchParams(request.nextUrl.searchParams);
      if (utmData) {
        response.cookies.set(UTM_COOKIE_NAME, serializeAttributionCookie(utmData), {
          httpOnly: false,
          sameSite: 'lax',
          secure: isProduction && !isLocalhost,
          path: '/',
          maxAge: UTM_COOKIE_MAX_AGE_SECONDS,
        });
      }
    }

    if (!isPublicPath && !isApiPath && !isCustomerPublicPath) {
      response.headers.set(
        'Cache-Control',
        'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0'
      );
      response.headers.set('Pragma', 'no-cache');
      response.headers.set('Expires', '0');
    }

    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('X-Frame-Options', 'DENY');
    if (pathname.startsWith('/track')) {
      response.headers.set('Referrer-Policy', 'no-referrer');
    } else {
      response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
    if (isProduction && !isLocalhost && Boolean(process.env.VERCEL)) {
      response.headers.set(
        'Strict-Transport-Security',
        'max-age=63072000; includeSubDomains; preload'
      );
    }

    return response;
  } catch (error) {
    console.error('Proxy execution error:', error);
    const pathname = request.nextUrl.pathname;
    if (
      pathname.startsWith('/api/owner') ||
      pathname.startsWith('/api/manager') ||
      pathname.startsWith('/api/staff')
    ) {
      return NextResponse.json(
        { success: false, error: 'Security gateway error' },
        { status: 500 }
      );
    }
    if (
      pathname.startsWith('/owner') ||
      pathname.startsWith('/manager') ||
      pathname.startsWith('/staff') ||
      pathname.startsWith('/account')
    ) {
      return NextResponse.redirect(new URL('/login', request.nextUrl.origin));
    }
    return NextResponse.next();
  }
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};

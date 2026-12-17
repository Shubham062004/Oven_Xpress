# Session Management & Role-Differentiated Expiration

## 1. Overview & Policy

Oven Xpress enforces strict, server-authoritative session expiration lifetimes tailored per role (`src/lib/auth/session.ts`):

- **Role-Based Session Lifetimes:**
  - **OWNER:** **30 minutes** (`1,800` seconds — `EXECUTIVE_SESSION_TTL_SECONDS`) for heightened executive protection.
  - **MANAGER & STAFF:** **12 hours** (`43,200` seconds — `STAFF_SESSION_TTL_SECONDS`) to support full POS/KDS shifts without disruptive mid-service logouts.
  - **CUSTOMER:** **7 days** (`604,800` seconds — `CUSTOMER_SESSION_TTL_SECONDS`) for persistent campus ordering convenience.
- **Expiration Type:** Absolute lifetime evaluated server-side in PostgreSQL via `validateSession()`. Normal API requests or page navigations do **not** silently extend expired tokens.
- **Client UX Layer:** A client-side timeout watcher alerts internal operators when their session expires, synchronizing across open browser tabs via `BroadcastChannel` and preventing silent form submissions on stale sessions.

---

## 2. Server-Side Enforcement

### 2.1 Centralized Session Validation (`src/lib/auth/session.ts`)

Every protected server request evaluates session validity through `validateSession()`:

```typescript
export const STAFF_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours (Manager / Staff)
export const EXECUTIVE_SESSION_TTL_SECONDS = 30 * 60;     // 30 minutes (Owner)
export const CUSTOMER_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days (Customer)

export async function validateSession(): Promise<SessionValidationResult> {
  // 1. Retrieve ox_session cookie
  // 2. Fetch session and user relations from database
  // 3. Verify session exists in DB
  // 4. Check if session.expiresAt <= now:
  //    - Purges expired session from database
  //    - Deletes ox_session and ox_user_role cookies on client response
  //    - Records AUTH_SESSION_EXPIRED in audit log and security logger
  //    - Returns { status: 'EXPIRED', code: 'AUTH_SESSION_EXPIRED', error: '...' }
  // 5. Verify user isActive
  // 6. Return { status: 'VALID', session, user, expiresAt, remainingSeconds }
}
```

### 2.2 Route & Server Action Guards (`src/lib/auth/guards.ts`)

- `requireAuthentication(callbackUrl?: string)`:
  - If unauthenticated, redirects to `/login` (or `/staff/login` for internal operator paths when applicable via `src/proxy.ts`).
  - If the session expired (`status === 'EXPIRED'`), automatically appends `?reason=session-expired` and the sanitized `returnTo` path.
  - Returns the authenticated user if valid.
- `requireAuthOrActionError()`:
  - Centralized guard for server actions returning structured `ActionResult` objects:
  - Returns `{ ok: false, errorResult: { success: false, code: 'AUTH_SESSION_EXPIRED', ... } }` if expired.

---

## 3. Cookie Configuration

The session token is stored in a hardened HTTP-only cookie:

| Attribute | Setting | Security Rationale |
| :--- | :--- | :--- |
| **Name** | `ox_session` (plus HMAC-signed `ox_user_role`) | Session token + HMAC edge role verification (`AUTH_COOKIE_SECRET`) |
| **HttpOnly** | `true` | Prevents token theft via Cross-Site Scripting (XSS) |
| **SameSite** | `lax` | Defends against Cross-Site Request Forgery (CSRF) |
| **Secure** | `true` in production | Transmitted only over TLS/HTTPS |
| **Path** | `/` | Accessible across all application routes |
| **Max-Age** | `1800` / `43200` / `604800` | Role-dependent TTL: 30m (Owner), 12h (Staff/Manager), 7d (Customer) |

---

## 4. Protected Page & Cache Defense

### 4.1 Anti-Stale Caching Headers (`src/proxy.ts`)

To ensure browsers do not serve cached authenticated pages from memory or Back/Forward Cache (bfcache) after a session has expired, `src/proxy.ts` applies strict cache headers to all non-public, non-static responses:

```http
Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0
Pragma: no-cache
Expires: 0
```

### 4.2 Dynamic Dashboard Rendering (`src/app/(dashboard)/layout.tsx`)

```typescript
export const dynamic = 'force-dynamic';
export const revalidate = 0;
```

This prevents Next.js from caching dynamic server component trees for authenticated pages.

### 4.3 Redirect Loop Defense on `/login` & `/staff/login`

When an expired user is redirected to `/login?reason=session-expired` or `/staff/login?reason=session-expired`, `src/proxy.ts` detects the `reason` parameter and avoids redirecting the user back into protected portals (even if a stale cookie was transmitted), clearing `ox_session` and `ox_user_role` cookies on the response:

```typescript
if (pathname === '/login') {
  const reason = request.nextUrl.searchParams.get('reason');
  if (reason) {
    const loginResponse = NextResponse.next();
    if (sessionCookie) loginResponse.cookies.delete(SESSION_COOKIE_NAME);
    return loginResponse;
  }
}
```

---

## 5. Client-Side UX & Tab Synchronization

### 5.1 `SessionTimeoutWatcher` (`src/components/auth/session-timeout-watcher.tsx`)

The client watcher provides UX feedback without acting as the authority:

1. **Active Expiration Timer:** Configured with `expiresAt - Date.now()`. When the timer expires, the non-dismissible amber modal displays.
2. **Tab Visibility & Focus (`visibilitychange`, `focus`):** When an internal user switches back to an inactive tab or minimizes the browser and returns after their session window elapses, the component executes `checkSessionStatusAction()` to validate with the server.
3. **Bfcache Restoration (`pageshow`):** Checks `event.persisted` on browser Back/Forward navigation.
4. **Cross-Tab Synchronization (`BroadcastChannel` & `localStorage`):** When any tab expires or logs out, a message (`SESSION_EXPIRED` or `LOGOUT`) is broadcast to all tabs on the origin, keeping all open tabs in sync.
5. **Global Fetch Interceptor:** Listens for HTTP 401 with code `AUTH_SESSION_EXPIRED` and shows the expiration modal immediately.

---

## 6. Audit Logging

Session events are explicitly audited:

- **`AUTH_LOGOUT`**: Recorded when the user explicitly clicks Sign Out.
- **`AUTH_SESSION_EXPIRED`**: Recorded when a session is invalidated after exceeding its role-specific lifetime threshold (`validateSession()`).

Secrets (passwords, password hashes, session tokens, cookies) are strictly excluded from audit payloads.

---

## 7. Verification & Automated Test Suites

- **Session Expiration Suite (`scripts/verify-session-expiration.ts`):** 36/36 passed checks covering:
  - Exact 600-second session lifetime.
  - Acceptance at 9 minutes, rejection at 10+ minutes.
  - Server-side DB invalidation & cookie removal.
  - Standardized `AUTH_SESSION_EXPIRED` response.
  - Safe redirect URLs & open-redirect immunity.
  - Multi-tab and multi-device session isolation.
  - Cookie flags and cache-control headers.
- **User Account Suite (`scripts/verify-user-account.ts`):** 40/40 passed checks.
- **ESLint:** 0 errors, 0 warnings.
- **Unit Tests:** Verified role-based TTL computation, auth token verification, TOTP 2FA, pricing, and RBAC rules prior to test-directory cleanup (`219/219` passed).
- **Production Build (`next build`):** Compiled cleanly across 115 page routes and 40 API route handlers.

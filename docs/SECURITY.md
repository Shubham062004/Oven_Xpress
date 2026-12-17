# Security, Auth, RBAC & DPDP Privacy Architecture

Oven Xpress follows **defense-in-depth**: no UI hiding is treated as security, every action independently verifies session, permission, and branch ownership on the server, and external integrations fail safely without leaking customer PII.

---

## 1. Roles, Portals & Perimeter (`src/proxy.ts`)

| Role | Login Portal | Session TTL | Scope |
| :--- | :--- | :--- | :--- |
| **`OWNER`** | `/staff/login` | `30 min` | Global multi-branch authority, financials, users, RBAC matrix, settings, backups, audit logs |
| **`MANAGER`** | `/staff/login` | `12 hrs` | Strictly scoped to single assigned `employee.branchId` |
| **`STAFF`** | `/staff/login` | `12 hrs` | Shift-gated `/kitchen`, `/orders/pickup`, personal attendance/leave, confidential bug reports |
| **`CUSTOMER`** | `/login` / `/register` | `7 days` | Public storefront, cart/group cart, wishlist, addresses, live tracking, `/account/privacy` |

*(Legacy `ADMIN` was consolidated into `OWNER` and `MANAGER`; `/admin/*` requests map to `/owner/*` at `src/proxy.ts`.)*

### Multi-Layer Access Enforcement
1. **Edge Proxy (`src/proxy.ts`):** Enforces HTTPS redirect in prod, blocks `TRACE`/`TRACK`, validates `Origin` CSRF on mutating `/api/*` routes (excluding `/api/webhooks/*`), applies IP rate limits & scraper/probe blocking, and verifies the Web Crypto HMAC-SHA256 signature on the HTTP-only `ox_user_role` cookie before rewriting role namespaces.
2. **Layout & Server Guards (`src/lib/auth/guards.ts`):** `validateSession()` checks PostgreSQL `Session` validity, expiry, and `user.isActive` (inactive/terminated staff sessions revoke immediately). Operational layouts enforce `isOperationalRole(user.role)` and mandatory `mustChangePassword` redirect until rotated.
3. **Domain Authorization & IDOR Prevention:** Every server action calls `requirePermission()` + `getAuthorizedBranchScope()` + `isBranchAuthorized(scope, targetBranchId)` before reads or writes.

---

## 2. Authentication & Two-Factor Security (TOTP 2FA)

- **Password Policy & Hashing:** `bcryptjs` (`12` salt rounds) with `strongPasswordSchema` (8+ chars, upper, lower, digit, symbol, common/banned password rejection) and timing-equalized lookups to block email enumeration.
- **Customer Phone OTP (`OTP_LOGIN_ENABLED`):** 6-digit OTPs hashed via HMAC-SHA256, 5-min TTL, max `3` requests / `15` min per phone + `30s` cooldown + max `5` verification attempts + atomic single-use `verifiedAt` guard. Strictly blocks `STAFF`, `MANAGER`, and `OWNER` roles (generic non-leaking response).
- **Open Redirect Protection:** `sanitizeRedirectUrl()` rejects protocol-relative URLs (`//...`), backslashes, and external hosts.
- **RFC 6238 TOTP 2FA (`src/lib/auth/mfa-*.ts`):**
  - Available in **Profile -> Password & Security** via `otplib` QR setup + **10 single-use backup codes** (stored as salted HMAC hashes).
  - TOTP seeds are encrypted at rest with AES-256-GCM using `MFA_ENCRYPTION_KEY`.
  - When SystemSetting `MFA_REQUIRED_FOR_STAFF=true`, `OWNER` and `MANAGER` users without 2FA are redirected after password sign-in to enroll before accessing operational dashboards.
  - Lockout reset: Owners can reset a Manager's 2FA from **System Users** (`MFA_RESET_BY_OWNER` audit event + active session revocation).

---

## 3. Data Integrity, Rate Limiting & Upload Defense

- **Distributed Rate Limiting (`src/lib/security/rate-limit.ts`):** Uses Upstash Redis REST atomic sliding-window counters when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set (logs a startup warning if omitted in production; uses in-memory fallback in local dev). Covers login, OTP requests, bug reports (`5/15m` + honeypot), file uploads (`20/min`), `/api/reports`, and `/api/ai`.
- **SQL & Transaction Integrity:** All queries use parameterized Prisma builders; sequential numbering (`Order`, `Customer`, `Invoice`, `Expense`, `SalaryRecord`) uses `pg_advisory_xact_lock` via tagged `$executeRaw`. Whole-rupee `Int` pricing and server-side total recalculation (`prepareValidatedCustomerOrder`) eliminate client price tampering.
- **Upload Security (`src/lib/storage/`):** Private Azure Blob container (`restaurant-files`), 2–5 MB size bounds, UUID filenames sanitized via `sanitizeFilename()`, and **binary magic-byte checks** (`JPEG`, `PNG`, `WEBP`, `PDF`) overriding client MIME headers.
- **Security Headers (`next.config.ts`):** Strict CSP (`frame-ancestors 'none'`, `upgrade-insecure-requests`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, production `HSTS` (`2 years`), and `Permissions-Policy`.
- **Logging & CI Guardrails:** `maskEmail()` and `maskPhone()` redact customer PII in logs/outbox; `AuditLog` uses recursive key redaction (`sanitizeAuditData`) and has no update/delete endpoints. `scripts/ci-check-secrets.ts` runs in CI to fail builds if banned default passwords, `ROLES.ADMIN` in active scripts, or unguarded `prisma/seed.*` files appear.

> **Environment Note:** Ensure dedicated `AUTH_COOKIE_SECRET` (`32+` chars), `AUTH_SECRET`, and `MFA_ENCRYPTION_KEY` are configured in production rather than relying on any fallback path.

---

## 4. India DPDP Act 2023 Compliance (`src/lib/privacy/`, `/account/privacy`)

- **Consent Management (`ConsentLog`):** Tracks versioned `grantedAt` / `withdrawnAt` entries for `ESSENTIAL`, `ANALYTICS`, `WHATSAPP_UPDATES`, and `MARKETING`. Client analytics scripts stay blocked until `ANALYTICS` consent is explicitly granted.
- **Portability & Erasure (`/account/privacy`):**
  - **Download My Data:** Streams full JSON archive of customer profile, saved addresses, orders, reviews, loyalty transactions, and consent history (`PRIVACY_DATA_EXPORTED`).
  - **Delete & Anonymize Account:** Requires typing `DELETE MY ACCOUNT`; anonymizes PII across `User`, `Customer`, `Order`, `CouponUsage`, and `Invoice.buyerName` and revokes active sessions/wishlists while preserving `Order` & `Invoice` financial rows mandated for Indian GST tax accounting (`PRIVACY_ACCOUNT_DELETED`).
- **Automated Retention (`/api/jobs/retention`):** Deletes expired `OtpToken` entries, `NotificationOutbox` rows older than `90` days, and resolved bug-report media older than `180` days.

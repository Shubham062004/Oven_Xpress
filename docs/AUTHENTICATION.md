# Authentication & Role-Based Access Control (RBAC)

Oven Xpress implements a 4-role authentication and authorization architecture separating the public **Customer Storefront** from **Branch Operations & Management Terminals**.

---

## 1. Authentication Overview

- **Persistence**: PostgreSQL (`User`, `Session`, `Role`, `Permission`, `RolePermission`) managed via Prisma 6.
- **Password Hashing**: `bcryptjs` (12 salt rounds) paired with strict complexity enforcement (`strongPasswordSchema`: 8+ chars, upper, lower, digit, special char, common-password rejection).
- **Session Cookies**:
  - `ox_session`: HTTP-only, `SameSite=Lax`, `Secure` in production, backed by DB `Session` tokens.
  - `ox_user_role`: HTTP-only cookie **HMAC-SHA256 signed via Web Crypto** (`src/lib/auth/role-cookie.ts`), preventing client-side role tampering at the Proxy boundary.
- **Role-Specific Session Lifetimes**:
  - **`CUSTOMER`**: 7 days
  - **`STAFF` / `MANAGER`**: 12 hours (covers shift duration)
  - **`OWNER`**: 30 minutes (tighter privilege timeout)

---

## 2. Dual Login Entry Points & Customer Self-Service

| Portal Route | Intended Roles | Supported Flows | Landing Redirect (`ROLE_HOME_PATH`) |
| :--- | :--- | :--- | :--- |
| `/login` | **`CUSTOMER`** | Email or 10-digit Indian phone + Password, Google OAuth (`/api/auth/google`), Forgot/Reset Password (`/forgot-password`, `/reset-password`), Self-Registration (`/register`), **Guest Checkout** (`/checkout`) | `/account` or safe `callbackUrl` |
| `/staff/login` | **`STAFF`, `MANAGER`, `OWNER`** | Issued email + password only (Customer credentials rejected with explicit error) | `/staff`, `/manager`, or `/owner` (or `/profile/password?force=1` if `mustChangePassword` is `true` for Owner) |

- **Wishlist Authentication Flow**: Guests clicking the wishlist heart (`WishlistContext`) stage their dish locally, receive a sign-in prompt, redirect to `/login?callbackUrl=...`, and have their selection automatically merged into `CustomerWishlist` upon sign-in.

---

## 3. Role Hierarchy & Unified Permission Map (`src/lib/permissions/definitions.ts`)

| Role | Description | Access Scope |
| :--- | :--- | :--- |
| **`OWNER`** | Restaurant Owner | Full universal access across all branches, finances, P&L, user/role management, coupons, bug reports, settings, and audit logs |
| **`MANAGER`** | Branch Manager | Operational oversight strictly scoped to assigned branch (`employee.branchId`): orders, KDS, menu editing (`menu.item.create`/`update`), coupons (`coupon.manage`), inventory, procurement, staff, attendance, and branch settings |
| **`STAFF`** | Kitchen / Counter Staff | Shift POS order creation, attendance clock-in/out, Kitchen Display (`/kitchen`), and branch Sold Out toggles |
| **`CUSTOMER`** | Ordering Customer | Storefront browsing, cart, wishlist, addresses, order tracking, pre-prep cancellation, and account management (zero ERP permissions; blocked from operational routes & APIs with redirect/HTTP `403`) |

---

## 4. Defense-in-Depth Boundary Layers

1. **Perimeter Edge (`src/proxy.ts`)**:
   - Verifies HMAC signature on `ox_user_role` via `verifyRoleCookieValue()` before permitting access to `/owner/*`, `/manager/*`, `/staff/*`, or `/api/{owner,manager,staff}/*`.
   - Enforces same-origin `Origin` CSRF validation on mutating `/api/*` requests (excluding `/api/webhooks/*`).
   - Enforces IP rate limiting across general (`/api/*`), reports (`/api/reports`), and AI (`/api/ai`) routes, plus probe & scraper blocking.
   - Blocks `CUSTOMER` sessions from operational routes (`/unauthorized` or HTTP `403`) and maps legacy `/admin/*` requests to `/owner/*`.
2. **Server Component & Layout Guards (`src/lib/auth/guards.ts`, `src/app/(dashboard)/layout.tsx`, `src/app/kitchen/layout.tsx`)**:
   - `validateSession()` checks DB token existence, `expiresAt`, and `user.isActive`.
   - Operational layouts enforce `isOperationalRole(user.role)` so no customer account can access internal views even if Proxy hints are bypassed.
   - `owner/page.tsx` checks `user.mustChangePassword` and redirects first-time Owner logins cleanly to `/profile/password?force=1`.
3. **API Routes & Server Actions**:
   - Every operational API (`/api/staff/*`, `/api/manager/*`, `/api/owner/*`) and server action calls `requireRole()` / `requirePermission()` and `getAuthorizedBranchScope()`.

---

## 5. Security Hardening & Environment Configuration

- **Anti-Brute Force**: Dual-layer login/signup throttling (`5` attempts / 15m per identifier; `25` / 15m per IP), dummy bcrypt timing equalization to prevent user enumeration, and invisible honeypot traps on login/register/bug-report forms.
- **No Production Seed Credentials**: `prisma/seed.ts` **never** creates seeded accounts when `NODE_ENV === 'production'`. In local non-production environments, accounts are configured strictly via `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD`, `SEED_MANAGER_*`, and `SEED_STAFF_*` in `.env` (documented with placeholders in `.env.example`). Initial Owner seeds enforce `mustChangePassword: true`.

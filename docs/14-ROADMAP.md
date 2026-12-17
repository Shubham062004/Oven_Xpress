# Oven Xpress — Product & Engineering Roadmap (Parts A, C, D & Executive Summary)

**Product:** Oven Xpress Multi-Role Campus Ordering & Kitchen Operations Platform  
**Flagship Location:** Food Square, Lovely Professional University (LPU), Phagwara, Punjab, India (`slug: fs-lpu`, code: `FS-LPU`)  
**Roles:** `CUSTOMER`, `STAFF`, `MANAGER`, `OWNER`  
**Stack:** Next.js `16.3.5` (App Router, `src/proxy.ts`), React `19.2.8`, Prisma `6.19.3` (`53` models, `41` enums) on Neon PostgreSQL, Razorpay, Azure Blob Storage, Vercel  
**Companion Feature Spec (Part B):** [15-FEATURE-IDEAS.md](./15-FEATURE-IDEAS.md)  
**Documentation Index:** [docs/README.md](./README.md) *(Note: this repository uses `docs/README.md` rather than `00-INDEX.md`; all 39 existing docs in `docs/` were audited directly against source files).*

---

## Baseline Audit Summary: What Is Built vs. What Must Be Fixed First

A full inspection of `src/`, `prisma/schema.prisma`, `.github/workflows/ci.yml`, `package.json`, and all `39` markdown files confirms the platform already runs a rich multi-role core (`93` page routes, `24` API routes, `11/11` core unit tests passing, `0` TypeScript errors, `0` ESLint errors / `2` warnings).

However, **re-inspecting code directly exposed multiple P0 launch blockers where documentation assumed safeguards that code does not yet enforce** (notably payment signature bypasses, Razorpay CSP blocks, broken `'CA'` dish filtering, missing email transport for resets, serverless disk/memory crashes on Vercel, and uncached `force-dynamic` SSR yielding Lighthouse Performance scores of `42`/`53`).

---

## PART A — Required Fixes and Updates (From Existing Code)

Effort scale: **S** ($\le 1$ day), **M** ($2\text{–}4$ days), **L** ($5+$ days).

### 1. Critical Fixes (P0 — Must Fix Before Real Student Launch)

#### A1.1 Payment Signature Bypass & Unauthenticated Online Order Confirmation
- **Why it matters:** Anyone can confirm unpaid food orders as `PAID` without paying via two paths:
  1. `verifyRazorpayPaymentSignature()` (`src/lib/payments/razorpay.ts` L131–137) returns `true` for any `order_mock_*` ID paired with `mock_signature_success` **even when `NODE_ENV === 'production'`**, and `verifyAndCompleteRazorpayPaymentAction()` (`src/lib/customer/razorpay-actions.ts` L304–407) never checks caller ownership or verifies `paymentRecord.gatewayTransactionId === razorpayOrderId`.
  2. `createCustomerOrderAction()` (`src/lib/customer/order-actions.ts` L45, L242) accepts unauthenticated `'UPI' | 'CARD' | 'ONLINE'` payloads directly and writes `Payment.status = 'SUCCESS'` without gateway verification.
- **Files affected:** `src/lib/payments/razorpay.ts`, `src/lib/customer/razorpay-actions.ts`, `src/lib/customer/order-actions.ts`.
- **Effort:** **S** (0.5–1 day) | **Priority:** **P0** | **Dependencies:** Live Razorpay test/prod keys before production cutover.

#### A1.2 Production Content-Security-Policy (CSP) Blocks Razorpay Checkout SDK
- **Why it matters:** `src/lib/payments/razorpay-client.ts` L98 loads `https://checkout.razorpay.com/v1/checkout.js` and opens Razorpay modal frames, but `next.config.ts` L36–49 locks `script-src`, `connect-src`, and implicit `frame-src` to `'self'` only — breaking online payments in production browsers.
- **Files affected:** `next.config.ts` (allowlist `https://checkout.razorpay.com`, `https://api.razorpay.com`, `https://lumberjack.razorpay.com` across `script-src`, `frame-src`, `connect-src`).
- **Effort:** **S** (0.25 day) | **Priority:** **P0** | **Dependencies:** None.

#### A1.3 Customer Menu Filter Silently Hides `"Focaccia"` and `"Lava Cake"`
- **Why it matters:** `getPublicBranchMenu()` and `getFeaturedMenuHighlights()` in `src/lib/customer/menu-service.ts` L79–84 & L181–186 use `NOT: [{ name: { contains: 'CA', mode: 'insensitive' } }]` to exclude test items, accidentally hiding real seeded menu items containing `"ca"` (`Artisan Sourdough & Herb Focaccia Loaf`, `Hot Chocolate Lava Cake`, and any future `Caramel`/`Americano` item).
- **Files affected:** `src/lib/customer/menu-service.ts`, `prisma/menu-seed-data.ts` (tag test fixtures with an explicit `[TEST]` prefix or `isTest` flag rather than 2-letter substring exclusions).
- **Effort:** **S** (0.25 day) | **Priority:** **P0** | **Dependencies:** None.

#### A1.4 Razorpay Webhook `GET`/`PUT` Auth Gaps, Missing KDS Push & Guest Coupon FK Crash
- **Why it matters:** Four compound checkout bugs inside the Razorpay webhook/polling flow:
  1. `GET /api/webhooks/razorpay` (`src/app/api/webhooks/razorpay/route.ts` L315–420) exposes order payment status without session/tracking-token verification, reconciles payment without calling `recordCouponUsage()`, and omits `publishOrderCreated()`.
  2. `PUT /api/webhooks/razorpay` (L170–260) and `POST` webhook also skip `publishOrderCreated()`, so orders paid via UPI QR/webhook never trigger KDS audio chimes! And `/api/webhooks` is CSRF-exempt in `src/proxy.ts` L179.
  3. `verifyAndCompleteRazorpayPaymentAction()` (`razorpay-actions.ts` L413) passes `existingOrder.createdBy` (`'CUSTOMER_SELF_SERVICE'`) as `CouponUsage.userId` for guests, failing FK constraint `CouponUsage_userId_fkey`, and concurrent callback + webhook can create duplicate `CouponUsage` rows (`orderId` lacks `@unique` in `prisma/schema.prisma` L1549).
- **Files affected:** `src/app/api/webhooks/razorpay/route.ts`, `src/lib/customer/razorpay-actions.ts`, `src/components/payments/upi-qr-payment-modal.tsx`, `prisma/schema.prisma`, `src/proxy.ts`.
- **Effort:** **M** (1.5 days) | **Priority:** **P0** | **Dependencies:** Prisma migration (`CouponUsage.orderId @unique`).

#### A1.5 UPI QR Flow Opens Dual Modals, Polls Forever & Hardcodes `razorpay@icici`
- **Why it matters:** When `isMock === false`, `src/components/customer/checkout-client.tsx` L398–410 opens `UpiQrPaymentModal` AND launches `openRazorpayCheckout` simultaneously; `upi-qr-payment-modal.tsx` L85–88 polls every 3.5s indefinitely (`pollCount` never stops at `100`); L128 hardcodes VPA `pa=razorpay@icici`.
- **Files affected:** `src/components/customer/checkout-client.tsx`, `src/components/payments/upi-qr-payment-modal.tsx`, `src/lib/payments/razorpay.ts`.
- **Effort:** **S** (1 day) | **Priority:** **P0** | **Dependencies:** A1.1, A1.2, Branch `upiVpa` or Razorpay QR API.

#### A1.6 No Production Email Delivery for Password Reset & Verification
- **Why it matters:** `requestPasswordResetAction()` (`src/lib/auth/actions.ts` L665–692) and `requestEmailVerificationAction()` (L864–892) only `console.log` tokens in non-production and dispatch **zero** emails in `NODE_ENV === 'production'`. Forgot-password is a dead end for live students.
- **Files affected:** `src/lib/auth/actions.ts`, new `src/lib/mail/mailer.ts`, `.env.example`.
- **Effort:** **S** (1 day with Resend SDK) | **Priority:** **P0** | **Dependencies:** Verified sender domain / `RESEND_API_KEY`.

#### A1.7 Pre-Prep Customer Cancellation Leaves Online Payments Unrefunded
- **Why it matters:** `cancelCustomerOrderAction()` (`src/lib/customer/order-actions.ts` L557–616) marks `Order.status = 'CANCELLED'` and writes `OrderAuditLog`, **without** calling Razorpay Refund API or recording `PaymentRefund`, trapping prepaid students' UPI money until Owner manual intervention.
- **Files affected:** `src/lib/customer/order-actions.ts`, `src/lib/payments/razorpay.ts`.
- **Effort:** **M** (1.5 days) | **Priority:** **P0** | **Dependencies:** Live Razorpay refund credentials.

#### A1.8 Vercel Read-Only Filesystem (`EROFS`) on Uploads & Env Crash Mismatch
- **Why it matters:**
  1. `src/lib/storage/{avatars,bug-reports,menu-images}.ts` fall back to `fs.writeFileSync(process.cwd()/...)` when Azure Blob is unconfigured (causing `EROFS` crashes on Vercel), while `receipts.ts` fails in dev without Azure Blob.
  2. `src/lib/db/prisma.ts` L6–8 runs `assertSecureEnvironment()` (`src/lib/security/env-validation.ts` L77–96) crashing production if `AUTH_SECRET` is absent, yet `.env.example` omits `AUTH_SECRET`, `AZURE_STORAGE_*`, and `NEXT_PUBLIC_RAZORPAY_KEY_ID` (while `role-cookie.ts` L16–19 falls back weakly if `AUTH_COOKIE_SECRET` is unset).
- **Files affected:** `src/lib/storage/*.ts`, `src/lib/security/env-validation.ts`, `src/lib/auth/role-cookie.ts`, `.env.example`.
- **Effort:** **S** (1 day + Azure container env provisioning) | **Priority:** **P0** | **Dependencies:** Azure Blob Storage connection string (or Vercel Blob).

#### A1.9 Replace Legal & Business `[PLACEHOLDER]` Text + Verify Homepage Claims
- **Why it matters:** India FSSAI & consumer regulations require real entity details (`[LEGAL BUSINESS NAME]`, `[FSSAI_NO]`, `[GSTIN]`, `[SUPPORT_EMAIL]`, `[REGISTERED ADDRESS]`) currently visible in `CustomerFooter` (`src/components/customer/customer-footer.tsx` L55, 164, 167) and all legal pages, plus confirmation of `// TODO(owner): verify` notes in `src/app/(customer)/page.tsx` L40, 408, 537. Wire footer identity dynamically to `SystemSetting` (`BUSINESS_*`) or `Branch` legal fields.
- **Files affected:** `src/components/customer/customer-footer.tsx`, `src/app/(customer)/{privacy,terms,refund-policy,food-safety,contact}/page.tsx`, `src/app/(customer)/page.tsx`, `src/lib/settings/setting-definitions.ts`.
- **Effort:** **S** (0.5 day code; blocked on Owner legal docs) | **Priority:** **P0** | **Dependencies:** Owner providing FSSAI/GSTIN/support email.

---

### 2. Important Improvements (P1 — UX, Performance, Reliability)

#### A2.1 Fix Storefront Performance Bottleneck (Lighthouse Perf `42` -> `>= 90`)
- **Why it matters:** `src/app/(customer)/layout.tsx` L10 sets `export const dynamic = 'force-dynamic'` and queries `getPublicBranches()` + `getCurrentUser()` on PostgreSQL for every storefront visit, creating multi-second cold TTFB against Neon DB (measured Lighthouse Performance: `42` on `/`, `53` on `/b/fs-lpu/menu`).
- **Files affected:** `src/app/(customer)/layout.tsx`, `src/app/(customer)/page.tsx`, `src/lib/customer/{branch-service,menu-service,home-service}.ts`, `src/lib/menu/item-actions.ts`, `src/lib/kitchen/actions.ts`.
- **Effort:** **M** (2–3 days: cache public data with `unstable_cache` + `revalidateTag`, load authenticated header state via non-blocking slot/endpoint).
- **Priority:** **P1** | **Dependencies:** Upstash Redis (optional, Next Data Cache handles most of the gain).

#### A2.2 Upgrade Rate Limiter & Realtime Bus for Vercel Multi-Instance Serverless
- **Why it matters:** `src/lib/security/rate-limit.ts` L24 (`Map`) and `src/lib/realtime/event-bus.ts` L17–18 (`Map`, not even pinned to `globalThis` in production at L94) lose state across Vercel Lambda isolates: brute-force counters reset, and KDS/customer SSE updates drop cross-Lambda (`kitchen-board-client.tsx` currently relies on 15s polling fallback; `use-realtime.ts` drops events across instances).
- **Files affected:** `src/lib/security/rate-limit.ts`, `src/lib/cache/cache-service.ts`, `src/lib/realtime/event-bus.ts`, `src/app/api/realtime/stream/route.ts`, `src/components/kitchen/kitchen-board-client.tsx`.
- **Effort:** **M** (2–3 days: wire existing Upstash Redis REST client into `rate-limit.ts`; use Pusher/Ably or tightened 5s ETag polling for Vercel SSE replacement).
- **Priority:** **P1** | **Dependencies:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.

#### A2.3 Fix Percentage Coupon UI Calculation Drift & Read-Time DB Upserts
- **Why it matters:** `src/context/cart-context.tsx` L330–333 calculates `(subtotal * appliedCoupon.discount) / 100`, even though `applyCoupon()` L377 stores calculated **rupees** (`res.discountAmount`) into `discount`, displaying inaccurate cart savings vs server checkout! Meanwhile `validateCoupon()` (`src/lib/coupons/coupon-service.ts` L117) runs 2 Prisma upserts (`ensureDefaultCoupons()`) on every single call.
- **Files affected:** `src/context/cart-context.tsx`, `src/lib/coupons/coupon-service.ts`, `prisma/seed.ts`.
- **Effort:** **S** (0.5 day) | **Priority:** **P1** | **Dependencies:** None.

#### A2.4 Eliminate KDS Ingredient TOCTOU Race & Support `scheduledFor` Window Filtering
- **Why it matters:**
  1. `startOrderPreparation()` (`src/lib/kitchen/actions.ts` L379–456) checks ingredient stock *outside* `prisma.$transaction`, allowing simultaneous orders to push `StockTransaction` balances negative.
  2. `prepareValidatedCustomerOrder()` (`order-pricing-server.ts` L74–80, L246) never validates `scheduledFor` is a valid future timestamp within IST branch hours, and `getKitchenOrders()` fires future scheduled orders immediately into "New Orders".
  3. `getNextOpeningIsoIST()` (`src/lib/customer/branch-utils.ts` L87–106) relies on host OS TZ conversion (`new Date(toLocaleString(...))`), risking off-by-1-day bugs around midnight.
- **Files affected:** `src/lib/kitchen/actions.ts`, `src/lib/customer/order-pricing-server.ts`, `src/lib/customer/branch-utils.ts`.
- **Effort:** **M** (2 days) | **Priority:** **P1** | **Dependencies:** None.

#### A2.5 Enforce `mustChangePassword` Universally & Clear It on Password Reset
- **Why it matters:** Currently `mustChangePassword` only redirects Owners in `loginAction` / `owner/page.tsx`; Managers/Staff created with temporary passwords in `src/lib/employees/actions.ts` L522–532 never get `mustChangePassword = true`, `DashboardLayout` doesn't enforce it, and `consumePasswordResetToken()` (`src/lib/auth/tokens.ts` L150–156) doesn't clear it or set `passwordChangedAt`.
- **Files affected:** `src/app/(dashboard)/layout.tsx`, `src/lib/employees/actions.ts`, `src/lib/auth/tokens.ts`, `src/lib/auth/actions.ts`.
- **Effort:** **S** (0.5–1 day) | **Priority:** **P1** | **Dependencies:** None.

#### A2.6 Unify Customer & POS Order Numbers, Settings Rates & Bug Report Links
- **Why it matters:** Customer checkouts use collision-prone random 4-digit suffixes (`OX-YYYYMMDD-1234` in `order-actions.ts` & `razorpay-actions.ts`) instead of `pg_advisory_xact_lock`; Staff POS `orders/actions.ts` L685–767 hardcodes 5% GST and ignores global `MenuItem.isAvailable` + `ORDER_PACKAGING_CHARGE`; customer bug reporters receive notification `actionUrl: '/bug-reports/[id]'` inside `(dashboard)/layout.tsx` which rejects `CUSTOMER` with `/unauthorized`.
- **Files affected:** `src/lib/customer/order-actions.ts`, `src/lib/customer/razorpay-actions.ts`, `src/lib/orders/actions.ts`, `src/lib/bug-reports/service.ts`.
- **Effort:** **M** (1.5–2 days) | **Priority:** **P1** | **Dependencies:** None.

---

### 3. Refactors & Tech-Debt Cleanup (With Justification)

| Item | Why Refactor Matters | Files Affected | Effort | Priority | Dependencies |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **A3.1 Wire `pnpm test` + E2E into `.github/workflows/ci.yml` & unify package manager** | Docs alternate `npm`/`pnpm`; CI runs `lint`, `tsc`, `build` but skips `tests/*.test.ts`! | `.github/workflows/ci.yml`, `package.json`, `docs/DEPLOYMENT.md` | **S** | **P1** | None |
| **A3.2 Fix 2 ESLint unused-import warnings** | Clean 0-error, 0-warning lint compliance (`UserCheck`, `AlertTriangle`). | `src/components/employees/credential-delivery-dialog.tsx`, `employee-delete-dialog.tsx` | **S** | **P2** | None |
| **A3.3 Retire legacy `ADMIN` role references in seed scale & old verification scripts** | `scripts/seed-production-scale.ts` L143 queries removed `ADMIN` role -> silently falls back to `OWNER`; curate active vs archived `scripts/`. | `scripts/seed-production-scale.ts`, `scripts/*.ts` | **S** | **P2** | None |
| **A3.4 Reconcile `docs/` contradictions & missing feature docs** | Fix duplicate sections in `PROJECT-STATUS.md`, stale `600s` note in `session-management.md`, `ADMIN` headers in `menu-recipe-management.md` / `kitchen-management.md`, and add missing `expense-management.md` / `order-management.md`. | `docs/PROJECT-STATUS.md`, `docs/features/{session-management,menu-recipe-management,kitchen-management,reports}.md`, new docs | **M** | **P2** | None |
| **A3.5 Gate or replace stubbed `/api/ai/generate` endpoint** | Route currently returns hardcoded strings (`"Artisan Wood-Fired Pizza"`); disable in UI or hook real Gemini SDK so staff don't assume live intelligence. | `src/app/api/ai/generate/route.ts` | **S** | **P2** | `GEMINI_API_KEY` (if kept) |

---

### 4. Dependency & Framework Upgrades Worth Doing

Observed from `package.json`:
1. **Align `@prisma/client` (`^6.4.1`) -> `6.19.3` (exact match with `prisma` devDependency `6.19.3`)**: Eliminates schema/runtime version drift in Vercel build caches. *(Do **not** jump to Prisma `7.x`/`8.x-rc` mid-launch due to config/adapter breaking changes.)* — **S**, **P1**.
2. **Update `@types/node` (`^20` -> `^22`) & drop deprecated `@types/bcryptjs` (`3.0.0`)**: Matches Node 22 LTS runtime (`bcryptjs@3.0.3` already bundles TypeScript definitions). — **S**, **P2**.
3. **Apply Safe Minor Patches (`next` `16.3.5 -> 16.5.x`, `react`/`react-dom` `19.2.8 -> 19.3.x`, `lucide-react`, `zod`)**: Captures React 19 / Next 16 App Router security & Turbopack stability fixes without breaking APIs. — **S**, **P1**.
4. **Upgrade Tailwind ESLint / Prettier & `vercel.json` CI parity**: Keep `prettier-plugin-tailwindcss` aligned (`vercel.json` uses `pnpm install`). — **S**, **P2**.

---

## PART C — Prioritization

### 1. Scoring & Prioritization Matrix
*(Scale: **Impact** `1` Low → `5` Game-changer | **Effort** `S` <1d, `M` 2–4d, `L` 5d+ | **Risk** Low/Med/High)*

| ID | Initiative / Fix | Role(s) | Impact (1–5) | Effort | Risk | Dependencies | Target Phase |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **A1.1–A1.5, A1.8** | Fix Razorpay mock bypass, CSP, webhook KDS/coupon bugs, dual QR modal & Vercel `EROFS`/env checks | Customer, Owner | **5** | M | High | Razorpay KYC, Azure Blob | **Phase 0** |
| **A1.3** | Remove `'CA'` substring filter hiding Focaccia & Lava Cake | Customer | **5** | S | Low | None | **Phase 0** |
| **A1.6** | Wire Resend email delivery for Password Reset & Verification | All | **5** | S | Low | `RESEND_API_KEY` | **Phase 0** |
| **A1.7** | Automate Razorpay refund API on pre-prep customer cancel | Customer, Owner | **4** | M | Med | Razorpay live keys | **Phase 0** |
| **A1.9** | Fill `[PLACEHOLDER]` FSSAI/GSTIN/Support & verify page claims | Customer, Owner | **4** | S | Low | Owner business docs | **Phase 0** |
| **A2.1 + B6.1** | Remove storefront `force-dynamic`, add Next cache + Upstash Redis (cache, rate limit) | All | **5** | M | Med | Upstash Redis REST | **Phase 1** |
| **A2.3–A2.6, B2.1** | Fix `%` coupon UI math, `pg_advisory_xact_lock` order#, `scheduledFor` validation, TOCTOU lock & Auto-86 | Customer, Staff | **5** | M | Med | None | **Phase 1** |
| **B1.2 + B2.2** | Lecture-break scheduled slots + Queue-aware dynamic ETA/throttling | Customer, Staff | **5** | M | Med | A2.4 | **Phase 1** |
| **B2.3** | 80mm Thermal KOT & Pickup slip print view | Staff | **4** | S | Low | None | **Phase 1** |
| **B1.5 (Allergens)** | Allergen exclusion filter pills on Menu page | Customer | **3** | S | Low | None | **Phase 1** |
| **B1.1** | Passwordless Phone OTP + WhatsApp Order-Ready notifications | Customer, Staff | **5** | M | Med | MSG91 + Interakt/DLT | **Phase 2** |
| **B4.1** | Compliant GST Tax Invoices (`CGST/SGST`, invoice #) | Owner, Customer | **4** | M | Low | A1.9 (`GSTIN`) | **Phase 2** |
| **B5.1** | Hostel & Food Court UTM QR posters | Growth, Owner | **4** | S | Low | None | **Phase 2** |
| **B1.4** | Points-based Loyalty Ledger & Campus Referrals | Customer, Owner | **4** | M | Med | Clean phone/user ID | **Phase 2** |
| **B2.4** | Counter QR Pickup Scanner + KDS Oven Batching Bar | Staff | **4** | S | Low | `Permissions-Policy` | **Phase 2** |
| **B3.2** | Nightly WhatsApp & Email EOD Summary (`CR-03`) | Manager, Owner | **4** | M | Low | Resend + QStash/Cron | **Phase 2** |
| **B6.3** | Sentry + Vercel/PostHog Funnel Analytics + Playwright E2E CI | Engineering | **4** | M | Low | `.github/workflows/ci.yml` | **Phase 2** |
| **B4.2** | Item Profit Margin (COGS vs Price) & Cohort Retention reports | Owner | **4** | M | Low | Accurate BOM recipes | **Phase 3** |
| **B3.1 + B3.3** | Day-part menu scheduling (late-night) & Happy-hour coupons | Manager | **3** | S | Low | None | **Phase 3** |
| **B5.3 + B5.2** | Installable PWA offline menu shell + Abandoned checkout WhatsApp nudge | Customer | **3** | M | Med | WhatsApp API, QStash | **Phase 3** |
| **B1.6 (Group)** | Shared Hostel/Club Group Cart links | Customer | **3** | L | Med | Upstash Redis | **Phase 3** |
| **B7.1** | Gemini Flash Manager Menu/Promo/Review draft copilot | Manager | **2** | S | Low | `GEMINI_API_KEY` | **Phase 3** |
| **B4.3** | Role Permission Matrix Editor UI | Owner | **2** | M | Med | None | **Phase 3** |

---

### 2. Phased Roadmap

#### Phase 0 — Launch Blockers (Before Any Real Student Orders — Days 1–5)
- Close every critical exploit and dead-end (`A1.1` through `A1.9`): remove production mock signature bypass & require payment/tracking verification, update `next.config.ts` CSP for Razorpay, remove the `'CA'` menu substring exclusion, fix UPI QR dual modal + hardcoded VPA + `CouponUsage` guest FK crash, integrate Resend transactional email for password resets, wire Razorpay refund on pre-prep cancel, provision Azure Blob + `AUTH_SECRET` in Vercel (fixing `EROFS`), and fill `[FSSAI_NO]`/`[GSTIN]`/`[LEGAL BUSINESS NAME]`/`.env.example`.

#### Phase 1 — MVP Polish & Rush Reliability *(Implemented — Code Complete; Tests/Build Pending Final Verification)*
- **Completed in git history (`A2.1–A2.6`, `B2.1`, `B1.2`, `B2.2`, `B2.3`, `B1.5`, `A3.1–A3.2`):**
  - Storefront performance caching (`A2.1`), Upstash Redis rate limiting & ETag polling (`A2.2` / `B6.1`), percentage coupon UI sync (`A2.3`), atomic KDS stock deduction + IST `scheduledFor` validation (`A2.4`), `mustChangePassword` universal guard & unified `OX-YYYYMMDD-NNNN` order numbering (`A2.5`–`A2.6`).
  - Auto-"86" out-of-stock triggers (`B2.1`), branch capacity throttling & surge ETA (`B1.2` / `B2.2` with Prisma baseline + `20261209023905_branch_capacity_and_eta` migrations), 80mm thermal KOT print view (`B2.3`), allergen exclusion chips & pills (`B1.5`), and CI `pnpm test` + `@prisma/client` `6.19.3` alignment + unused icon warning fixes (`A3.1`–`A3.2`).
  - *Note:* Razorpay/payment actions, webhooks, CSP, UPI QR modal, and refunds remain deferred to Phase 0 security work (`// TODO(payments)`).

#### Phase 2 — Campus Growth & Trust Loop *(Implemented — Ready for Production Rollout)*
- **Completed (`0.1–0.3`, `B1.1`, `B1.1b`, `B2.4`, `B4.1`, `B5.1`, `B1.4`, `B1.5b`, `B3.2`, `B6.3`):**
  - Menu `'ca'` filter fix (`0.1`), Resend transactional mailers (`0.2`), centralized `BUSINESS_*` legal metadata replacing placeholders (`0.3`).
  - Customer-only Phone OTP login via MSG91 (`B1.1`), WhatsApp & SMS fallback `NotificationOutbox` with explicit opt-in (`B1.1b`), signed Pickup QR & KDS tray batching (`B2.4`), GST tax invoices & monthly CSV export (`B4.1`).
  - Hostel/Food-Court QR poster generator & `ox_utm` attribution (`B5.1`), Loyalty points & referral rewards (`B1.4`), `VERIFIED_CAMPUS_EMAIL` coupon filter (`B1.5b`), automated Nightly Owner Email+WhatsApp closing summary (`B3.2`), Sentry PII-scrubbed tracing, consent-gated funnel analytics, and Playwright CI E2E smoke tests (`B6.3`).
  - All Phase 2 features default **OFF** behind `SystemSetting` flags until credentials (Resend, MSG91 DLT, Interakt/AiSensy, Sentry, PostHog) and `// TODO(payments)` hooks are activated.

#### Phase 3 — Scale & Multi-Branch Differentiation *(Implemented — Feature-Flagged Ready)*
- **Completed (`H1`–`H6`, `B4.2`, `B3.1`, `B3.3`, `B1.6`, `B5.3`, `B5.2`, `B7.1`, `B4.3`):**
  - Hardening Block H: DPDP 2023 consent log & `/account/privacy` export/anonymization (`H1`), TOTP 2FA + backup codes + Owner reset (`H2`), Neon PITR runbook + streaming CSV backup (`H3`), k6 campus rush load-test suite & cached menu/slot routes (`H4`), KDS offline backoff & batch 80mm KOT fallback (`H5`), legacy `ADMIN` archive, reconciled feature docs, disabled mock AI stub, and CI secret/seed guard (`H6`).
  - Scale Features (all gated OFF by default in `SystemSetting`): Profit Margin BOM + Cohort Retention heatmap (`/reports/margins`, `B4.2`), Day-part IST schedules & Happy Hour pricing rules (`B3.1`, `B3.3`), Hostel/Club Group Cart share links (`/g/[code]`, `B1.6`), Installable Campus PWA + offline public menu shell (`B5.3`), Abandoned Checkout WhatsApp Nudge cron (`/api/jobs/checkout-nudge`, `B5.2`), Manager AI Copilot via Gemini Flash (`/api/ai/generate`, `B7.1`), and Owner Role Permission Matrix Editor (`/owner/permissions`, `B4.3`). Payment/Razorpay code remained explicitly out of scope (`// TODO(payments)`).

---

### 3. Quick Wins List (< 1 Day Each)
1. **Fix `'CA'` substring exclusion** in `src/lib/customer/menu-service.ts` L82/184 -> immediately restores Focaccia & Choco Lava Cake on public menu.
2. **Allowlist Razorpay URLs in `next.config.ts` CSP** -> unblocks live online checkout in production browsers.
3. **Guard `'order_mock_*'` + restrict `createCustomerOrderAction` to `'CASH'`** -> closes critical free-order exploit immediately.
4. **Fix `%` coupon display math in `src/context/cart-context.tsx`** L330–334 -> aligns Cart totals with server Checkout.
5. **Fix `getNextOpeningIsoIST()` timezone logic & clear `mustChangePassword` on reset** (`branch-utils.ts`, `auth/tokens.ts`).
6. **Add Allergen exclusion pills on MenuClient** (`MenuItem.allergens[]` is already populated in DB).
7. **Add `pnpm test` to `.github/workflows/ci.yml` + remove 2 unused Lucide imports** (`A3.1`, `A3.2`).
8. **Add KDS 80mm thermal KOT CSS print slip + Oven-Tray Item Batching Counter** on `KitchenBoardClient`.
9. **Generate Food Square & Hostel Zone UTM QR posters** (`fs-lpu/menu?mode=delivery&zone=BH-4`).

---

### 4. "Do NOT Build Yet" List (And Why)
1. **Native iOS / Android Mobile Apps:** Responsive Next.js storefront + WhatsApp alerts + PWA home-screen install gives 95% of mobile convenience without Play Store review lag or React Native maintenance.
2. **Closed-Loop Stored-Value Wallet ("Oven Xpress Cash"):** Triggers RBI PPI wallet regulatory rules and ledger settlement risk; a Loyalty Points system (`B1.4`) achieves repeat retention safely.
3. **Conversational AI Food Chatbot ("What should I eat?"):** Slows 360px checkout UX and hallucinates stock/prices where Search + Veg toggle + Combos already convert cleanly.
4. **ML Demand Forecasting / Auto-Purchasing:** At 1–2 campus outlets (<1,000 daily orders), ML overfits noisy academic calendars; a rolling 28-day weekday average beats ML with zero maintenance.
5. **Microservices, Kafka, or Self-Hosted Kubernetes:** Modular Next.js + Neon PostgreSQL + Upstash Redis handles 10x campus traffic on serverless billing for a fraction of DevOps cost.
6. **Third-Party Aggregator Rider Dispatch (`CR-01`) for Campus Hostels:** Swiggy/Dunzo riders often cannot enter internal LPU hostel corridors; in-house student runners + simple Pickup/Hostel-Gate toggle outperforms generic courier APIs right now.
7. **Full Statutory Accounting / Automated Bank Reconciliation / PF-ESI Payroll Filings:** Keep P&L as an accurate operational margin dashboard and export clean RFC-4180 CSV / GST summary sheets for a Chartered Accountant.

---

## PART D — Technical Plan

### 1. Recommended Target Architecture (Serverless-Safe, Boring & Proven)

The key architectural shift is replacing process-local singletons (`memoryCache`, `rateLimitStore`, `RealtimeEventBus`) and local filesystem upload fallbacks with external serverless-native primitives (**Upstash Redis**, **Upstash QStash**, **Azure Blob Storage**, **Resend**, **MSG91/WhatsApp**), while splitting public storefront reads from authenticated cookie checks so CDN/Next Cache serves menus in `<100ms`.

```mermaid
flowchart TD
    Cust["Customer Browser / Mobile PWA"] --> Edge["Vercel Edge + src/proxy.ts (HMAC ox_user_role, CSRF, Bot Guard)"]
    KDS["Kitchen Tablet / Staff / Manager / Owner"] --> Edge

    Edge -->|"Cached ISR/Data Cache Public Storefront"| NextApp["Next.js 16 App Router (Server Components & Actions)"]
    Edge -->|"Dynamic Auth / Checkout / API Routes"| NextApp

    NextApp -->|"Sliding Rate Limit & Menu Cache"| Redis["Upstash Redis (REST HTTP)"]
    NextApp -->|"Primary ACIDS & Advisory Locks"| DB["Neon PostgreSQL (Prisma Pooled SSL)"]
    NextApp -->|"Private Receipts / Menu / Bug Media"| Blob["Azure Blob Storage (No Vercel Disk Writes)"]
    NextApp -->|"Live KDS & Tracking Push / Poll"| Push["Pusher Channels or 5s ETag Poll + Redis"]

    NextApp -->|"Async Jobs / Cron / Retries"| Queue["Upstash QStash + /api/jobs/*"]
    NextApp -->|"UPI / Cards Checkout & Refunds"| Rzp["Razorpay API & HMAC Webhooks"]

    Queue -->|"Reset Links & GST Invoices"| Mail["Resend Transactional Email"]
    Queue -->|"OTP & Order Ready Alerts"| Wa["MSG91 (SMS OTP) + WhatsApp Business API"]
    NextApp -->|"Error Traces & Funnel Metrics"| Obs["Sentry + PostHog / Vercel Analytics"]
```

---

### 2. Required Database Schema Additions & Changes (`prisma/schema.prisma`)

1. **Fix Immediate Production Constraints (Phase 0):**
   - `CouponUsage`: add `@unique` on `orderId` (prevent duplicate coupon consumption between Razorpay callback & webhook).
   - `Order`: add `razorpayOrderId String?`, `refundStatus String?` (or use `PaymentRefund` strictly on pre-prep cancels).
2. **Branch Legal & Operational Capacity Fields (Phases 1–2):**
   - `Branch`: add `legalName String?`, `gstin String?`, `fssaiLicense String?`, `upiVpa String?`, `invoicePrefix String? @default("OXINV")`, `maxConcurrentOrders Int @default(15)`, `campusZones Json? @default("[]")`.
3. **Order GST Invoice, Slot & Pickup Verification Fields (Phases 1–2):**
   - `Order`: add `invoiceNumber String? @unique`, `cgstAmount Decimal @default(0) @db.Decimal(10, 2)`, `sgstAmount Decimal @default(0) @db.Decimal(10, 2)`, `pickupCodeHash String?`, `reminderSentAt DateTime?`, `@@index([scheduledFor])`.
4. **Menu Scheduling & Test Hygiene (Phases 0 & 3):**
   - `MenuItem`: add `availableFrom String?`, `availableTo String?`, `availableDays Int[] @default([0, 1, 2, 3, 4, 5, 6])`, `isTestFixture Boolean @default(false)` (replacing `'CA'`/`'CB'` name exclusion!).
5. **Phone OTP Verification Table (Phase 2):**
   - `OtpToken`: `id`, `phone String`, `otpHash String`, `purpose String`, `attempts Int @default(0)`, `expiresAt DateTime`, `verifiedAt DateTime?`, `createdAt DateTime` + `@@index([phone, expiresAt])`. Also add `@@index([phone])` on `User` and normalize `+91` phones cleanly on signup/update.
6. **Loyalty & Referral Engine (Phase 2):**
   - `LoyaltyAccount`: `id`, `customerId String @unique`, `balancePoints Int @default(0)`, `lifetimeEarned Int @default(0)`, `referralCode String @unique`, `referredByCode String?`, `updatedAt DateTime`.
   - `LoyaltyTransaction`: `id`, `accountId String`, `orderId String?`, `type` (`EARNED|REDEEMED|REFERRAL_BONUS|EXPIRED`), `points Int`, `note String?`, `expiresAt DateTime?`, `createdAt DateTime`.
7. **Coupons Extensions (Phases 1 & 3):**
   - Extend `CouponUserFilter` enum with `VERIFIED_CAMPUS_EMAIL`.
   - Add `validStartTime String?`, `validEndTime String?` on `Coupon`.

---

### 3. Suggested Product & Operations KPIs

| KPI | Definition | Campus Launch Target (Month 1–3) |
| :--- | :--- | :--- |
| **Daily Paid Orders (`Orders/Day`)** | `COMPLETED` storefront + POS orders/day at `fs-lpu` | 60 → 180+ orders/day on academic days |
| **Average Kitchen Prep Time** | Median `readyAt - preparingAt` on KDS (`CONFIRMED` excluded wait) | $\le 14$ min (combos & pizzas) |
| **Counter Pickup Wait Time** | Median `completedAt - readyAt` (time order sits unclaimed at counter) | $\le 5$ min (accelerated by WhatsApp Ready alert + Pickup QR) |
| **Checkout Drop-Off / Cart Abandonment** | `(checkout_started - payment_verified_or_cash) / checkout_started` | $< 22\%$ (after fixing Razorpay CSP, dual QR modal & Phone OTP) |
| **Payment Verification Failure Rate** | `FAILED` online payments / total initiated Razorpay orders | $< 3\%$ |
| **30-Day Repeat Student Rate** | `%` of distinct `Customer` phones ordering $\ge 2$ times within 30 days | $\ge 35\%$ (driven by Loyalty Points + `~15 min` break pre-orders) |
| **Revenue & Net Margin per Branch** | Daily Net Sales & `Operating Result` (`/reports/profit-loss`) | Track weekly food cost % $\le 35\%$ (`B4.2` item margins) |

---

### 4. Monthly Cost Estimate at Small Campus Scale (INR / Month)

Estimated for **1–2 campus outlets handling ~2,000–4,000 monthly orders** (AOV ₹240 → ~₹5L–₹9.5L monthly GMV):

| Service | Plan / Usage Assumption | Estimated Fixed Cost (INR / Month) | Notes / Variable Cost |
| :--- | :--- | :---: | :--- |
| **Vercel Hosting** | Hobby (₹0 during MVP beta) → **Pro (\$20)** for commercial use + Cron | ₹0 – ₹1,700 | Vercel Terms mandate Pro for commercial sites |
| **Neon PostgreSQL** | Free / Launch tier (~0.5–10 GB storage, SSL, branching) | ₹0 – ₹1,600 | Connection pooling included |
| **Upstash Redis + QStash** | Pay-as-you-go free tier / Pro light (cache, rate limit, cron jobs) | ₹0 – ₹850 | Cover <200k cmds/day easily inside free/low tier |
| **Azure Blob Storage** | LRS Hot ~5–15 GB receipts/menu/bug images + bandwidth | ₹150 – ₹500 | Already wired in `src/lib/storage/azure-blob.ts` |
| **Resend (Email)** | Free tier (3,000 emails/mo) → Pro (~₹1,700 at higher volume) | ₹0 | Covers password resets, verifications & GST PDFs cleanly on Free tier initially |
| **MSG91 + WhatsApp API** | ~2,500 OTPs + ~3,000 Utility Order-Ready templates | ₹900 – ₹1,800 | ~₹0.15–₹0.25/SMS + ~₹0.12–₹0.15/Meta Utility ping + Interakt/AiSensy base (~₹999/mo optional) |
| **Sentry & Analytics** | Sentry Developer Free + Vercel/PostHog Free Tier | ₹0 | 5k errors + 1M events free |
| **Gemini API (Phase 3)** | `Gemini 2.5 Flash` <100 back-office prompts/day | ₹0 – ₹100 | Negligible cost |
| **Total Fixed Stack** | **Small Campus Scale Total** | **~₹1,050 – ₹6,550 / mo** | Plus **Razorpay MDR**: ~0%–2% UPI/RuPay/Cards on online volume |

---

### 5. Testing, Feature Flags & Rollout Strategy

1. **Automated Testing Layers:**
   - **Unit (`npm test` -> `tests/*.test.ts`):** Already covers currency, pricing breakdown, IST hours, signed cookies, and state transitions (`11/11`). Expand to cover `getNextOpeningIsoIST`, scheduled slot boundaries, percentage coupon math, and inventory unit conversions.
   - **Integration & Security Regression:** Wire active suites from `scripts/` (signature forgery block, `'CA'` menu visibility, Guest `CouponUsage` FK, TOCTOU BOM check, CSRF/RBAC barriers) into `tests/integration/*.test.ts` running against a test Neon DB branch in GitHub Actions.
   - **Playwright E2E Smoke Suite (3 Critical Journeys):** (a) Menu search/Veg filter -> Variant modal -> Cart coupon -> Counter Checkout -> Track page; (b) Staff `/kitchen` Prepare -> Ready -> Track real-time update; (c) Customer opening `/owner` blocked (`403`/redirect).
2. **Feature Flags via Existing `SystemSetting` (`GLOBAL` / `BRANCH`):**
   - Add boolean keys under `setting-definitions.ts`: `FEATURE_ONLINE_PREORDERS`, `FEATURE_LOYALTY_POINTS`, `FEATURE_OTP_LOGIN`, `FEATURE_AUTO_86_STOCK`, `FEATURE_WHATSAPP_ALERTS` so Food Square (`fs-lpu`) can enable capabilities independently of Law Gate without redeploying!
3. **Staged Campus Rollout Plan:**
   - **Stage 1 (Staging Preview):** Vercel Preview Deploy connected to a dedicated **Neon Staging Branch**, Razorpay **Test Mode (`rzp_test_*`)**, and sandbox WhatsApp number. Verify Lighthouse Mobile Perf $\ge 90$ + full E2E check.
   - **Stage 2 (Staff Dry-Run — 2 Days):** Staff & Manager run internal simulated rush orders using real tablets, 80mm KOT print, and Pay-at-Counter/₹1 live Razorpay UPI verification (`NODE_ENV=production`).
   - **Stage 3 (Closed Student Beta — 1 Week, 30–50 BH-4 / CSE Students):** Invite a small WhatsApp beta group at Food Square with `FIRST50`, actively monitoring Sentry, `/owner/bug-reports`, kitchen prep times, and UPI settlement reconciliation before putting QR posters across all hostels.

---

## Executive Summary — Top 5 Changes That Improve the Product Most (In Order)

1. **Eliminate Payment Bypasses, CSP Blocks & Missing Email Resets (Phase 0):**
   Close the `order_mock_*` production signature exploit, restrict `createCustomerOrderAction` to Pay-at-Counter only, whitelist Razorpay in `next.config.ts` CSP, fix `GET`/`PUT` webhook gaps & guest coupon crashes, automate pre-prep Razorpay refunds, and integrate Resend for password resets. *Without this, students can confirm unpaid orders, browsers block live Razorpay, and nobody can reset a forgotten password.*
2. **Make Storefront Fast & Serverless-Safe via Caching + Upstash Redis (Phase 1):**
   Remove `force-dynamic` from `src/app/(customer)/layout.tsx`, cache public menu/branch queries cleanly (fixing Lighthouse Performance `42`/`53` → `>= 90` and fixing the `'CA'` filter hiding Focaccia/Lava Cake), enforce Upstash-backed distributed rate limiting, require Azure Blob (eliminating Vercel `EROFS`), and verify KDS updates stay instant under load.
3. **Protect Food Square Rush Hours with Atomic Inventory Auto-86 & Lecture-Break Slots (Phase 1):**
   Move stock checks inside row-locked transactions, automatically toggle `BranchMenuItem.isAvailable = false` when an ingredient runs out, and add validated 15-minute campus pre-order pickup slots + queue-aware ETA so the 1:00 PM lecture break doesn't overwhelm kitchen staff or create unfulfilled paid orders.
4. **Launch Phone OTP Login, WhatsApp "Ready at Counter" Alerts, Counter QR Scan & GST Invoices (Phase 2):**
   Deliver the frictionless Indian student loop: OTP login on `/login`, instant WhatsApp utility message when food hits `READY` (slashing counter crowding), 1-scan pickup confirmation, and printable GST Tax Invoices (`CGST/SGST` + FSSAI/GSTIN) unlocking campus club/faculty bulk orders.
5. **Drive Repeat Campus Frequency with Hostel QR Posters + Loyalty Points & Referrals (Phase 2):**
   Turn physical Food Square/Hostel foot traffic into habit via UTM zone QR posters (`/b/fs-lpu/menu?mode=delivery&zone=BH-4`) paired with a simple semester points ledger and friend referral codes.

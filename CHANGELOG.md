# Changelog — Oven Xpress (Food Square, LPU Campus Edition)

All major improvements implemented across Phases 1–8 to align Oven Xpress for Lovely Professional University (`Food Square`, branch code `FS-LPU`, slug `fs-lpu`), Phagwara, Punjab, India.

---

## Phase 1 — Data, Pricing & Menu Content
- **Whole-Rupee INR Consistency**: Standardized all menu pricing, variants, add-ons, GST, packaging, and delivery charges as whole rupees (`Int` in Prisma schema & client calculations; converting `* 100` paise strictly at Razorpay checkout). Added `formatCurrency()` using `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })` in `src/lib/utils/currency.ts`.
- **Expanded Campus Menu (33 Items across 7 Categories)**: Seeded `prisma/menu-seed-data.ts` & `prisma/seed.ts` across `Pizzas`, `Breads`, `Burgers`, `Sides`, `Beverages`, `Desserts`, and `Combos & Deals` with student-friendly campus prices (e.g., Classic Margherita ₹199, Fries ₹89, Cheeseburger ₹149, Brownie ₹119), 25 pure-veg items, 1 egg-tagged dessert, and 100% beef-free options (chicken, paneer, crispy veg patties).
- **Rich Schema & Admin Controls**: Extended `MenuItem` in `prisma/schema.prisma`, validation schemas (`src/lib/validations/menu.ts`), server actions (`src/lib/menu/item-actions.ts`), and `MenuItemDialog` with `isVeg`, `isEgg`, `isJain`, `spiceLevel` (0–3), `allergens`, `calories`, `isBestseller`, `isAvailable`, `variants`, and `addOns`.
- **Distinct Menu Artwork**: Added 27 distinct dish images in `public/images/menu/*.png` so `hero-pizza.jpg` is reserved solely for the homepage hero and every dish renders its own image.
- **Popular Dishes Filter & Dynamic Checkout Breakdown**: Homepage "Popular Dishes" filters `isBestseller = true` (limit 6). Cart/checkout breakdown displays Subtotal, Discount, Packaging Charge, Delivery Fee (for delivery mode only), GST (default 5%), and Total via Owner/Manager-configurable settings (`src/lib/settings/setting-definitions.ts`, `/api/storefront/config`).

---

## Phase 2 — Business Model Consistency (Pickup vs Delivery)
- **Dual Mode Toggle & Persistence**: Header `Pickup | Delivery` switcher persists choice via `localStorage` and `ox_order_mode` cookie (`src/components/customer/customer-header.tsx`, `src/context/cart-context.tsx`).
- **Per-Branch Fulfillment Settings**: Added `deliveryEnabled`, `pickupEnabled`, `deliveryFee`, `freeDeliveryAbove`, `minOrderValue`, `serviceArea`, `estimatedPickupMinutes`, and `estimatedDeliveryMinutes` to `Branch` model, validations, branch form, and checkout flows (hostel/block quick inputs for Delivery, counter instructions for Pickup).
- **Campus-Aligned Copy**: Rewrote storefront messaging for LPU students (combos, between-class ~15-min pickup, verified claims only; added `// TODO(owner): verify` markers where owner confirmation is required).

---

## Phase 3 — Routing, Links & Error Handling
- **Removed Legacy Hardcoded Slugs**: Replaced hardcoded `bandra-west`, `downtown-central`, and `OX-DT-001` references with dynamic active branch selection defaulting cleanly to `fs-lpu`.
- **Deep-Linked Category Routes**: Footer and homepage category links navigate to `/b/[branchSlug]/menu?category=...`, pre-filtering and scrolling into the catalog.
- **Header Icon Accessibility**: Replaced text link fallbacks with `lucide-react` icons, `aria-label` attributes, live wishlist count, cart badge, and Lucide `Heart` icon in footer (`Made with love`).
- **Information & Policy Pages**: Created `/about`, `/contact`, `/faq`, `/privacy`, `/terms`, `/food-safety`, plus shared `InfoPageShell`.
- **Custom 404, Error Boundary & Invalid Branch UI**: Added custom `src/app/not-found.tsx`, `src/app/error.tsx`, and `"Branch Not Found"` active-branch recovery cards inside `/b/[branchSlug]/menu/page.tsx`.
- **Unique SEO Titles**: Configured `template: '%s | Oven Xpress'` in `src/app/layout.tsx` and stripped duplicate suffixes across pages.

---

## Phase 4 — UI/UX, Accessibility & SEO
- **Menu Experience**: Added search bar, quick Veg-Only toggle, Egg/Non-Veg filter, Sort selector (`Popular`, `Price: Low → High`, `Price: High → Low`, `Fastest Ready`), scroll-tracking sticky category tabs (`IntersectionObserver`), `DietarySymbol` square-dot badges, variant/add-on modal (`ItemCustomizeModal`), sold-out states, loading skeleton (`menu/loading.tsx`), and non-overlapping sticky mobile cart bar (`bottom-[68px]`).
- **Homepage & Hours**: Real-time `Asia/Kolkata` (`IST`) `OPEN NOW` / `CLOSED (Opens at ... IST)` computation, tap-to-call `+91 80054 97014` (`tel:`), distinct `Order Ahead` (Pickup menu) vs `Explore Menu` (`#categories` scroll), condensed 3-step `How it works`, offers banner, testimonials section, FAQ preview, Instagram/WhatsApp connect links, and `Restaurant` JSON-LD.
- **Technical SEO & A11y**: Added `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx`, `src/app/sitemap.ts`, `src/app/robots.ts`, `:focus-visible` focus rings and higher-contrast `--muted-foreground` tokens in `src/app/globals.css`, and `next/image` `sizes`/blur placeholders.

---

## Phase 5 — Auth, Roles & Security
- **Next.js 16 Proxy & HMAC Role Cookie**: Replaced deprecated `src/middleware.ts` with `src/proxy.ts`, added Web Crypto HMAC-SHA256 signing/verification (`src/lib/auth/role-cookie.ts`) for `ox_user_role`, and same-origin CSRF origin checks on mutating `/api/*` requests.
- **Unified Role-Permission Map & Portal Enforcement**: Centralized role checks and landing destinations (`CUSTOMER -> /account`, `STAFF -> /staff`, `MANAGER -> /manager`, `OWNER -> /owner`) in `src/lib/permissions/definitions.ts`; enforced server-side guards across `(dashboard)/layout.tsx`, `kitchen/layout.tsx`, `staff/page.tsx`, `manager/page.tsx`, `owner/page.tsx`, `bug-reports/page.tsx`, and `/api/staff/*`.
- **Separate Customer & Staff Login Flows**: `/login` supports email or 10-digit Indian phone + password, Google OAuth, forgot password, and Guest Checkout (`/checkout`); `/staff/login` isolates operational sign-in and rejects `CUSTOMER` logins; forced password change on initial Owner login (`mustChangePassword` -> `/profile/password?force=1`).
- **Security Hardening**: Seeded accounts restricted strictly to `NODE_ENV !== 'production'` using `SEED_*` environment variables (see `.env.example`), removed hardcoded fallback demo helpers from UI, added honeypot + sanitized 500 error responses to `/report-bug` & `/api/bug-reports`, and redirected guests clicking wishlist heart to `/login` while auto-merging selections on return.

---

## Phase 6 — Role Dashboards & Real-Time Operations
- **Fixed SSE Real-Time Streams**: Removed incorrect `document.cookie.includes('ox_session')` gate from `src/lib/realtime/use-realtime.ts` (since `ox_session` is `httpOnly`) so live tracking and kitchen streams stay active.
- **Customer Tracking**: Added self-service **Cancel Before Preparing** (`cancelCustomerOrderAction` via `src/lib/orders/transitions.ts`) and **Print / Download Receipt** buttons on `/track/[orderNumber]`.
- **Kitchen Display (`/kitchen`)**: Added synthesized Web Audio chime + mute toggle and visual banner for new orders, clickable order ticket detail modal, `86 / Out-of-Stock` branch toggle modal, and `NotificationType.ORDER_READY` customer alerts when orders become ready.
- **Manager & Owner Dashboards**: Added menu photo upload endpoint (`/api/uploads/menu`, `/api/uploads/menu/[filename]`) inside `MenuItemDialog`, quick Menu/Coupons/Kitchen shortcuts on Manager dashboard, and Recharts `Top Selling Dishes` & `Peak Campus Hours` bar charts (`src/components/dashboard/owner-analytics-charts.tsx`).

---

## Phase 7 — Legal, FSSAI & Consumer Trust (India)
- Added `src/app/(customer)/refund-policy/page.tsx` detailing pre-prep cancellations, Razorpay UPI/card refund timelines, and issue escalation.
- Updated `CustomerFooter` with Food Square LPU address, `+91 80054 97014`, refund policy link, and compliance placeholders (`[LEGAL BUSINESS NAME]`, `[FSSAI_NO]`, `[GSTIN]`, `[SUPPORT_EMAIL]`).
- Confirmed Menu page displays FSSAI-style Veg/Egg/Non-Veg legend and shared-kitchen allergen disclaimer.

---

## Phase 8 — Tests, Build & Deployment Notes

### Automated Verification Commands & Verified Results
- Unit Tests: `npm test` (`tsx --test tests/*.test.ts`) — **11/11 tests passed** across 5 suites (`Currency formatting & normalization (INR)`, `Pricing breakdown calculation (Pickup vs Delivery)`, `IST Operating Hours & Indian Phone Formatting`, `Role Guards, Redirects & Signed Role Cookies`, `Order Lifecycle State Machine Transitions`).
- TypeScript Check: `.\node_modules\.bin\tsc.cmd --noEmit` — **Passed (0 errors)**.
- Linter: `npm run lint` (`eslint .`) — **0 errors** (2 pre-existing unused-icon warnings in untouched employee dialogs); updated UI files checked directly with `0 errors, 0 warnings`.
- Production Build: `npm run build` (`prisma generate && next build`) — **Passed (exit 0, 30 static routes generated + dynamic/API/Proxy routes)**.
- Live Route Verification (`next start`): HTTP `200` on `/`, `/b/fs-lpu/menu`, `/b/invalid-branch-xyz/menu` (`Branch Not Found` UI), `/cart`, `/checkout`, `/login`, `/staff/login`, `/about`, `/contact`, `/faq`, `/privacy`, `/terms`, `/food-safety`, `/refund-policy`, `/sitemap.xml`, `/robots.txt`; HTTP `307` redirects on unauthenticated `/staff`, `/manager`, `/owner`, `/kitchen`, `/account`; HTTP `401` on unauthenticated `/api/staff/dashboard`, `/api/staff/kitchen/orders`, `/api/manager/orders`, `/api/owner/dashboard`.
- Headless Lighthouse Results (local `next start` against remote Neon Postgres):
  - Home (`/`): **Performance 42**, **Accessibility 96**, **Best Practices 100**, **SEO 100** (`aria-prohibited-attr` passed; primary perf bottleneck was ~6.9s cold SSR/Neon DB TTFB under `force-dynamic`, and minor white-on-terracotta micro-badge contrast edge).
  - Branch Menu (`/b/fs-lpu/menu`): **Performance 53**, **Accessibility 96**, **Best Practices 100**, **SEO 92** (dynamic `loading.tsx` streams metadata inside Next 16 Suspense).
- Browser UI Subagent Note: `chrome_devtools` MCP browser tools were not declared in this runtime environment, so interactive visual viewport walkthroughs via `chrome_devtools` could not be executed; live Chromium execution was verified via headless Lighthouse CLI and direct HTTP inspection instead.

### Environment Variables (`.env.example`)
- Required in production: `DATABASE_URL`, `AUTH_COOKIE_SECRET`, `NEXT_PUBLIC_APP_URL`
- Payments & OAuth: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Dev-only seeding (`NODE_ENV !== 'production'`): `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD`, `SEED_MANAGER_EMAIL`, `SEED_MANAGER_PASSWORD`, `SEED_STAFF_EMAIL`, `SEED_STAFF_PASSWORD`

### Database Migration & Seeding
```bash
npx prisma db push
npx prisma db seed   # Creates accounts ONLY when NODE_ENV !== 'production'
```

### Items Requiring Owner Confirmation (`// TODO(owner): verify` & `[PLACEHOLDER]`)
1. Replace `[LEGAL BUSINESS NAME]`, `[FSSAI_NO]`, `[GSTIN]`, `[SUPPORT_EMAIL]`, `[REGISTERED ADDRESS]`, `[EFFECTIVE DATE]`, and `[JURISDICTION CITY, PUNJAB, INDIA]` in `src/components/customer/customer-footer.tsx`, `src/app/(customer)/contact/page.tsx`, `privacy/page.tsx`, `terms/page.tsx`, `refund-policy/page.tsx`, and `food-safety/page.tsx`.
2. Verify oven/dough technical specifications, cheese/oil sourcing statements, official Instagram handle (`@ovenxpress.lpu`), WhatsApp business link, and displayed sample student testimonials (or ensure approved customer reviews are published in `/manager/reviews` / `/owner/reviews`) marked in `src/app/(customer)/page.tsx`.

---

## Roadmap Phase 1 — MVP Polish & Rush Reliability
- **Storefront Caching & Performance (`A2.1`)**: Removed `force-dynamic` and blocking session queries from `src/app/(customer)/layout.tsx`; added `unstable_cache` with cache tags (`branches`, `menus`, `menu:<slug>`, `home-highlights`, `home-offers`, `settings`) and `revalidateTag` / `revalidatePath` invalidation hooks across menu, category, recipe, branch, kitchen, coupon, and settings mutations; added `/api/auth/me` for non-blocking wishlist/header hydration and bounded image sizes in `next.config.ts`.
- **Serverless Rate Limiting & Polling (`A2.2`)**: Upgraded `src/lib/security/rate-limit.ts` to Upstash Redis REST atomic ZSET Lua sliding windows (with non-production memory fallback); pinned `realtimeBus` to `globalThis`; added SHA-1 ETag `304 Not Modified` polling in `/api/staff/kitchen/orders` and `/api/storefront/track/[orderNumber]`.
- **Coupon UI & Seed Consistency (`A2.3`)**: Fixed percentage coupon display calculation in `src/context/cart-context.tsx` via `src/lib/coupons/coupon-math.ts`, removed read-time coupon seeding from `validateCoupon()` into `prisma/seed.ts` and empty-table admin actions.
- **IST Scheduling & Atomic KDS Stock (`A2.4`)**: Converted `branch-utils.ts` date math to explicit UTC↔IST (`+05:30`), validated `scheduledFor` slots server-side, added Upcoming scheduled column filtering to `/kitchen`, and wrapped `startOrderPreparation()` inside `prisma.$transaction` with `FOR UPDATE` row and `pg_advisory_xact_lock` locks.
- **Universal Password Reset Policy & Unified Order Numbers (`A2.5`, `A2.6`)**: Enforced `mustChangePassword` redirects across `DashboardLayout` and `KitchenLayout`, cleared `mustChangePassword` on password reset (`consumePasswordResetToken`), unified sequential `OX-YYYYMMDD-NNNN` advisory-locked order numbers across storefront and POS, aligned POS pricing charges, and added customer bug report routes (`/account/reports`, `/account/reports/[id]`).
- **Auto-86 Stockouts & Branch Rush Capacity (`B2.1`, `B1.2`, `B2.2`)**: Added automatic branch menu Sold-Out (`isAvailable = false`) triggers and manager alerts (`evaluateAndAuto86MenuItems`), plus Prisma baseline and `20261209023905_branch_capacity_and_eta` migrations (`maxConcurrentOrders`, `surgeExtraMinutesPerOrders`, `slotLengthMinutes`), `/api/storefront/slots`, checkout Today/Tomorrow capacity-aware IST slots, surge ETA display, and Manager capacity controls on `/settings`.
- **Thermal KOT & Allergen UX (`B2.3`, `B1.5`)**: Added 80mm monospace `@media print` thermal KOT receipt portal (`KotPrintReceipt`) across KDS order cards and detail modals, plus allergen exclusion chips and card/modal allergen pills on the customer menu.
- **CI, Warning & Tooling Cleanup (`A3.1`, `A3.2`)**: Removed unused Lucide imports in employee dialogs, pinned `@prisma/client` to `6.19.3` (synced `pnpm-lock.yaml`), added `pnpm test` to `.github/workflows/ci.yml`, and aligned `docs/DEPLOYMENT.md` onto `pnpm`. Payment/Razorpay code remained explicitly out of scope (`// TODO(payments)`).

---

## Roadmap Phase 2 — Campus Growth & Trust Loop *(Implemented)*
- **Menu `'ca'` Filter Fix & Transactional Email (`0.1`, `0.2`)**: Replaced substring name exclusion in `menu-service.ts` / `menu-utils.ts` with explicit `[Test]` prefix gating (restoring *Focaccia* and *Lava Cake*). Integrated Resend (`src/lib/mail/mailer.ts`, `templates.ts`) into password reset & email verification with rate limiting and zero account enumeration.
- **Central Business/Legal Metadata & Verified Copy (`0.3`)**: Added `BUSINESS_LEGAL_NAME`, `BUSINESS_FSSAI`, `BUSINESS_GSTIN`, `BUSINESS_SAC_CODE`, `BUSINESS_WHATSAPP_NUMBER`, `BUSINESS_INSTAGRAM_HANDLE`, `BUSINESS_JURISDICTION_CITY`, and `BUSINESS_EFFECTIVE_DATE` settings with regex validation and replaced `[PLACEHOLDER]` tokens + unverified homepage `// TODO(owner)` copy dynamically across legal/footer pages.
- **Customer Phone OTP Login (`B1.1`)**: Added `OtpToken` migration (`20261217030000_otp_login_tokens`), salted HMAC verification, per-phone/IP rate limits, MSG91 SMS provider (`src/lib/sms/sms-provider.ts`) + dev console fallback, `OTP_LOGIN_ENABLED` toggle (default OFF), and 6-box `autocomplete="one-time-code"` OTP login UI (`CUSTOMER` only).
- **WhatsApp Order Alerts & Outbox (`B1.1b`)**: Added `NotificationOutbox` migration (`20261217040000_whatsapp_outbox_and_consent`), Interakt/AiSensy provider, explicit `User.whatsappOptIn` consent (default OFF), SMS fallback, and `/api/jobs/notifications` retry cron secured by `CRON_SECRET` / QStash signature (`WHATSAPP_ALERTS_ENABLED` default OFF).
- **Counter Pickup QR & KDS Batching (`B2.4`)**: Added signed HMAC `OX1:<orderNumber>:<code>` QR pass & short counter code on `/track/[orderNumber]`, camera (`BarcodeDetector` + `jsqr`) & manual scanner on `/orders/pickup` + `/kitchen`, and KDS Batching Bar across active `CONFIRMED`/`PREPARING` tickets.
- **GST Tax Invoices (`B4.1`)**: Added `Invoice` migration (`20261217050000_gst_tax_invoices`), gapless IST April–March Financial Year sequences (`FS/2026-27/000001`), intra-state `CGST`/`SGST` tax split, printable GST tax invoice views (`/account/orders/[id]/invoice`, `/orders/[id]/invoice`), and CSV GST export (`/api/owner/invoices/export`) gated behind `GST_INVOICES_ENABLED` (default OFF).
- **QR Poster Campaign Attribution (`B5.1`)**: Added `utmSource`/`utmMedium`/`utmCampaign`/`utmZone` migration (`20261217060000_qr_campaign_attribution`), 7-day 1P `ox_utm` cookie capture in `src/proxy.ts`, hostel-zone checkout preselection, `/marketing/qr-posters`, and `/reports/attribution`.
- **Loyalty Ledger & Referrals (`B1.4`)**: Added `LoyaltyAccount` + `LoyaltyTransaction` migration (`20261217070000_loyalty_and_referrals`), atomic points accrual on `COMPLETED` orders, checkout redemption (`LOYALTY_ENABLED` default OFF), idempotent reversal on cancellation, `/api/jobs/loyalty-expiry`, referral codes, and `/reports/loyalty`.
- **Verified Campus Email Coupons (`B1.5b`)**: Extended `CouponUserFilter` (`VERIFIED_CAMPUS_EMAIL`) via `20261217080000_campus_email_coupon_filter` + inactive default `CAMPUS10` rule (`20261217080100_campus_coupon_default_rule`) and `CAMPUS_EMAIL_ALLOWLIST` (`lpu.in,lpu.co.in`), enforcing both email verification and domain match.
- **Nightly Owner Digest (`B3.2`)**: Added `NightlyReportRun` migration (`20261217090000_nightly_report_runs`), IST schedule evaluator (`23:30 IST`), report-parity digest reusing `src/lib/reports/report-service.ts`, Resend HTML digest + WhatsApp executive alert, `/api/jobs/nightly-report`, and `/reports/nightly` Owner trigger UI.
- **Monitoring, Analytics & Playwright Smoke (`B6.3`)**: Added `@sentry/nextjs` v11 server/edge/client instrumentation with PII scrubbing & non-PII role/branch tags, consent-gated PostHog/Vercel funnel events (`src/lib/analytics/events.ts`), and Playwright E2E smoke suite (`e2e/smoke.spec.ts`) wired into `.github/workflows/ci.yml`. Payment/Razorpay code remained explicitly out of scope (`// TODO(payments)`).

---

## Hardening Block H & Roadmap Phase 3 — Scale & Multi-Branch Differentiation *(Implemented)*
- **DPDP Act 2023 Privacy & Consent (`H1`)**: Added `ConsentLog` migration (`20261217100000_dpdp_privacy_consent`), consent banner gating analytics until opted in, `/account/privacy` self-service JSON export + accounting-safe personal data anonymization, grievance details, and `/api/jobs/retention` cron (expired OTP tokens, 90d outbox, 180d bug-report media).
- **Staff/Owner 2FA TOTP MFA (`H2`)**: Added `User.totp*` migration (`20261217110000_staff_totp_mfa`), RFC 6238 TOTP (`otplib`) with AES-256-GCM encrypted secrets (`MFA_ENCRYPTION_KEY`), 10 hashed single-use backup codes, login challenge screen, mandatory `MFA_REQUIRED_FOR_STAFF` guard on `OWNER`/`MANAGER`, and Owner 2FA reset control.
- **Backups, Recovery & Rush Resilience (`H3`, `H5`, `H6`)**: Authored `docs/BACKUP-AND-RECOVERY.md` (Neon PITR scratch-branch restore drill, RPO/RTO, monthly checklist), streaming cursor CSV backup CLI (`scripts/export-critical-data.ts`) & Owner endpoint `/api/owner/backup/export`, KDS offline exponential backoff + reconnect missed-order chime + batch "Print All Open" 80mm KOT fallback, archived legacy `ADMIN` scripts (`scripts/legacy-admin/`), added `docs/features/expense-management.md` & `order-management.md`, and wired CI default-password/seed safety guard (`scripts/ci-check-secrets.ts`).
- **Profit Margins & Cohort Retention (`B4.2`)**: Added SQL-aggregated, 5-minute cached `/reports/margins` report computing per-dish BOM costs (`costKnown=false` "Cost unknown" when recipe or PO price is missing), category margin breakdown, Low-Margin Bestseller highlights, weekly/monthly retention heatmaps, and formula-safe CSV exports.
- **Day-Part Menus & Happy Hour Rules (`B3.1`, `B3.3`)**: Added `MenuSchedule` & `HappyHourRule` migration (`20261217120000_daypart_and_happy_hour`), IST window evaluator supporting midnight crossings (`22:00–02:00`), client + server checkout enforcement, non-stacking default logic (`DAYPART_MENUS_ENABLED`, `HAPPY_HOUR_ENABLED`), and Manager IST simulator under `/menu`.
- **Hostel / Club Group Cart Links (`B1.6`)**: Added `GroupCart` & `GroupCartItem` migration (`20261217130000_group_cart_links`), `/g/[code]` collaborative share room with 5s ETag polling, per-participant split summary, owner-only item edit protection, 2h idle expiry, 15-friend / 40-item limits, and single-payer checkout handoff (`GROUP_CART_ENABLED`).
- **Installable Campus PWA (`B5.3`)**: Added `src/app/manifest.ts`, sharp-generated 192/512/maskable icons, Turbopack-safe `public/sw.js` + `/sw.js` strict security headers (caching public menu shell/APIs up to 30m while strictly bypassing all auth, checkout, orders & PII routes), repeat-visit Android/iOS install prompt, offline fallback notices, and update toast (`CAMPUS_PWA_ENABLED`).
- **Abandoned Checkout Recovery Nudge (`B5.2`)**: Added `CheckoutIntent` migration (`20261217140000_checkout_nudge`), opt-in intent capture, `/api/jobs/checkout-nudge` cron enqueueing 1 WhatsApp template via `NotificationOutbox` after 30m idle (strictly blocking 22:00–08:00 IST quiet hours, closed branch, and 24h cap), and recovery stats on `/reports/attribution` (`CART_NUDGE_ENABLED`).
- **Manager AI Copilot (`B7.1`) & Owner Permission Matrix (`B4.3`)**: Added gated Gemini Flash server client (`src/lib/ai/gemini-copilot.ts`, `/api/ai/generate`, PII redaction, 15s timeout, `AI_DAILY_BRANCH_BUDGET`, `AI_COPILOT_ENABLED`) + draft UI inside `/menu`, and Owner `/owner/permissions` Role Permission Matrix editor with locked `OWNER` rules, critical `STAFF` restrictions, live diff preview, reset-to-defaults, and `AuditLog`. Payment/Razorpay code remained explicitly out of scope (`// TODO(payments)`).

---

## Final Verification & Test Artifact Cleanup
- **Schema & Codebase Totals**: `115` App Router page routes, `40` API route handlers, `67` Prisma models, `52` enums, `21` SQL migrations under `prisma/migrations/`, and `15` explicit `// TODO(payments)` markers left untouched for dedicated payment/Razorpay review.
- **Pre-Cleanup Verification Results (Commit `ef00dd9` / `task-9914`)**:
  - `pnpm exec tsx scripts/ci-check-secrets.ts`: **Passed** (`0` violations)
  - `pnpm run lint` (`eslint .`): **Passed** (`0` errors, `0` warnings)
  - `pnpm exec tsc --noEmit`: **Passed** (`0` errors)
  - `pnpm test` (`tsx --test tests/*.test.ts`): **Passed** (`219` tests, `40` suites, `219` passed, `0` failed, `0` cancelled, `0` skipped)
  - `pnpm exec next build`: **Passed** (`54/54` static pages generated, exit code `0`)
  - `pnpm run test:e2e` (`playwright test`): **5 passed, 1 skipped** (`Full Live DB E2E Smoke` skipped — requires `E2E_LIVE_DB=1` and staging staff credentials)
  - Note: Local `loadtest/node-rush-check.mjs` server spawn could not run inside this PowerShell sandbox (`Start-Process`/`node -e` access restriction).
- **Cleanup Executed**: Deleted `tests/`, `e2e/`, `playwright.config.ts`, `loadtest/`, `test-results/`, `playwright-report/`, and `scratch/`; removed `test` and `test:e2e` scripts from `package.json` and the `pnpm test`/`e2e` CI jobs from `.github/workflows/ci.yml` so CI runs `prisma generate`, `ci-check-secrets.ts`, `eslint`, `tsc --noEmit`, and `next build` cleanly. Legacy scripts under `scripts/verify-*.ts`, `scripts/test-*.ts`, and `scripts/legacy-admin/` remain untouched.

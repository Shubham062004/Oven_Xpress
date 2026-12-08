# Oven Xpress — Feature Ideas & Product Architecture Spec (Part B)

**Scope:** New capabilities and targeted upgrades for **Oven Xpress** at Lovely Professional University (**Food Square**, branch slug `fs-lpu`, Phagwara, Punjab, India), evaluated across all 4 active roles (`CUSTOMER`, `STAFF`, `MANAGER`, `OWNER`).  
**Companion Roadmap:** See [14-ROADMAP.md](./14-ROADMAP.md) for pre-launch code fixes (Part A), scoring & phased sequencing (Part C), and architecture, schema, KPIs, and INR cost estimates (Part D).  
**Docs Hub:** [docs/README.md](./README.md) *(note: this repo uses `README.md` rather than `00-INDEX.md`)*.

---

## Baseline Check: What Already Exists vs. Where Real Gaps Are

Before proposing new features, the current codebase (`53` Prisma models, `41` enums, `93` App Router pages, `24` API routes) already includes significant foundational work:
- **Customer:** `/b/[branchSlug]/menu` with Search/Veg/Sort filters, `DietarySymbol` badges, `variants` & `addOns` customization modal, Wishlist (`CustomerWishlist`), Cart persistence (`CartContext`), Reorder (`ReorderButton`), `User.addresses` JSON, Order notes (`deliveryNotes`/`notes`), Ratings & Reviews (`Review`), GST/Packaging/Delivery `SystemSetting` config (`ORDER_*`), Coupon engine (`Coupon`/`CouponUsage`, `FIRST50`, `BIRTHDAY`), live `/track/[orderNumber]`, and Razorpay checkout scaffolding.
- **Kitchen / Staff:** `/kitchen` KDS Kanban board (`CONFIRMED → PREPARING → READY → COMPLETED`), synthesized Web Audio chime, Quick 86 Stock toggle (`getKitchenBranchStock`/`toggleKitchenMenuItemStock`), BOM consumption (`RecipeIngredient`), `StockTransaction` double-entry ledger, and `OrderReady` in-app alerts.
- **Manager / Owner:** Multi-branch isolation (`getAuthorizedBranchScope`), `Employee`, `Shift`, `Attendance`, `Supplier`/`PurchaseOrder` + partial receiving, `Expense` + Azure receipt storage, `SalaryStructure`/`Bonus`/`SalaryRecord`, 14 CSV reports (`/reports/*`), `AuditLog`, `OwnerAnalyticsCharts`, `/owner/coupons`, and `/owner/bug-reports`.

Because those primitives exist, **Part B intentionally avoids proposing rewrites of already-shipped features**. Instead, every entry below targets **unbuilt workflows, mocked integrations, or campus-specific operational bottlenecks** grounded in Food Square LPU's real behavior (high bursts between 12:30–2:00 PM & evening hostel rushes, ₹89–₹299 ticket sizes, zero-line counter pickup, and UPI dominance).

---

## 1. Customer Experience

### B1.1 Passwordless Phone OTP Login & WhatsApp Order Status Alerts
- **User Problem Solved:** LPU students strongly prefer signing in via mobile number + OTP rather than remembering yet another password, and currently only get order-ready alerts if they keep `/track/[orderNumber]` open (`register-form.tsx` L111 already promises OTP updates that do not exist yet in `src/lib/auth/actions.ts`).
- **Who Benefits:** `CUSTOMER` (frictionless login + instant "Ready at Counter" ping on WhatsApp), `STAFF` (fewer students hovering at counter asking for order status).
- **How It Works in This Codebase:**
  - Add `OtpToken` model (`phone`, `otpHash`, `purpose: 'LOGIN' | 'PHONE_VERIFY'`, `expiresAt`, `attempts`, `verifiedAt`) in `prisma/schema.prisma`, plus an optional `@unique` or normalized lookup index on `User.phone`.
  - Add `/api/auth/otp/request` and `/api/auth/otp/verify` backed by distributed rate limiting (`src/lib/security/rate-limit.ts` upgraded to Upstash Redis) enforcing max 3 OTPs per 15 min per phone and 5 attempts per code.
  - Extend `src/lib/notifications/notification-service.ts` + a lightweight notification dispatcher so transitioning to `READY` in `src/lib/kitchen/actions.ts` (`markOrderReady`) dispatches a WhatsApp Utility template (or SMS fallback if unregistered).
- **Required Third-Party Services (India-Friendly):** **MSG91** (DLT-registered transactional SMS OTP in India) + **Interakt** or **AiSensy** / **Meta WhatsApp Business Cloud API** for order-ready alerts.
- **Estimated Effort:** **M** (4–6 days including DLT template approval lead time).
- **Expected Impact:** **High** (reduces checkout drop-off and counter congestion).
- **Risks:** India TRAI DLT header/template approval takes 3–7 business days; OTP bombing if Redis-backed IP/phone throttling is skipped.

### B1.2 Campus Break Scheduled Pre-Orders ("Pick Up at 1:15 PM")
- **User Problem Solved:** Currently `Order.scheduledFor` (`order-pricing-server.ts` L74–80) only triggers blindly when the kitchen is closed and doesn't expose break-time slot selection while open — nor does KDS (`getKitchenOrders`) hide tomorrow's or 4:00 PM's pre-order from firing immediately into "New Orders". Students sitting in 11:00 AM–12:00 PM lectures want to lock a **1:00 PM / 1:15 PM** pickup slot before rush hits.
- **Who Benefits:** `CUSTOMER`, `STAFF` (smooths 1:00 PM tsunami across kitchen capacity), `MANAGER`.
- **How It Works in This Codebase:**
  - Validate `scheduledFor` strictly in `src/lib/customer/order-pricing-server.ts` (must be future IST time within `openingTime..closingTime`, rounded to 15-min slots).
  - Add slot picker in `src/components/customer/checkout-client.tsx` (ASAP vs `Today` 15-min slots when branch is open).
  - Update `getKitchenOrders` in `src/lib/kitchen/actions.ts` to separate **Upcoming Scheduled** tickets (`scheduledFor > now + estimatedPickupMinutes`) from **Fire Now** tickets, auto-promoting them at `scheduledFor - 20 min`.
- **Required Third-Party Services:** None.
- **Estimated Effort:** **S–M** (2–3 days).
- **Expected Impact:** **High**.
- **Risks:** Kitchen staff missing a promoted scheduled order unless visual + chime trigger fires when its lead window opens.

### B1.3 Dynamic Branch UPI QR & Deep-Link Checkout Fix (Plus Razorpay Polish)
- **User Problem Solved:** Today `src/components/payments/upi-qr-payment-modal.tsx` L128 hardcodes `pa=razorpay@icici` and `checkout-client.tsx` L408–409 opens both QR and Razorpay modals together. Campus students scan UPI QR on their phone (`GPay`/`PhonePe`/`Paytm`) for 80%+ of orders.
- **Who Benefits:** `CUSTOMER`, `OWNER` (instant settled UPI reconciliation via Razorpay webhook).
- **How It Works in This Codebase:**
  - Add `upiVpa` field to `Branch` (`prisma/schema.prisma`) and use **Razorpay QR Codes API (`razorpay.qrCode.create`)** or single Razorpay Checkout Standard UPI Intent (`checkout.js` modal) inside `src/lib/payments/razorpay.ts` instead of dual modals.
  - Move polling endpoint out of `/api/webhooks/razorpay` into `/api/storefront/orders/payment-status` protected by `trackingToken`.
- **Required Third-Party Services:** **Razorpay** (or **Cashfree** / **PhonePe PG** as low-MDR backup, 0%–2% UPI depending on merchant slab).
- **Estimated Effort:** **S** (1–2 days).
- **Expected Impact:** **High** (eliminates payment abandonment and mock leak risks).
- **Risks:** Razorpay KYC approval is required before switching `isRazorpayConfigured()` to live keys.

### B1.4 True Points-Based Loyalty Ledger & Campus Referral Codes
- **User Problem Solved:** Although `docs/USER-GUIDE.md` mentions loyalty points and `Customer` tracks order history, there is **no `loyaltyPoints` column or redemption flow** in `prisma/schema.prisma`. Students ordering 3–5 times/week want tangible cashback rewards and room-mate referrals.
- **Who Benefits:** `CUSTOMER`, `OWNER` (increases 30-day repeat frequency without constant generic flat discounts).
- **How It Works in This Codebase:**
  - Add `LoyaltyAccount` (`customerId @unique`, `balancePoints Int`, `lifetimeEarned Int`, `referralCode String @unique`) and `LoyaltyTransaction` (`EARNED_ORDER`, `REDEEMED`, `REFERRAL_BONUS`, `EXPIRED`) in `prisma/schema.prisma`.
  - Credit points (e.g., `5%` of `subtotal` -> ₹1 = 1 point cap or 5 pts per ₹100) atomically inside order `COMPLETED` transition; generate a single-use discount coupon or direct checkout redemption cap (e.g., max ₹100/order).
  - Add Loyalty summary & Referral copy card to `src/app/(customer)/account/page.tsx`.
- **Required Third-Party Services:** None (WhatsApp optional for bonus alert).
- **Estimated Effort:** **M** (3–4 days).
- **Expected Impact:** **High**.
- **Risks:** Points liabilities on accounting books if unredeemed; cap point expiry at 90 days (one semester) and set minimum redemption threshold.

### B1.5 Allergen Exclusion Filters & Student `.edu` Verification Discount
- **User Problem Solved:** Menu items already carry `allergens String[]` and `calories Int?` (`MenuItem`, `schema.prisma` L339–340), but `MenuClient` (`src/components/customer/menu-client.tsx`) only filters by Veg/Egg/Non-Veg — customers with peanut, dairy, or gluten sensitivity must read every card manually.
- **Who Benefits:** `CUSTOMER`.
- **How It Works in This Codebase:**
  - **Allergen Filter:** Add client-side `"Exclude Allergens"` pills (`Dairy`, `Gluten`, `Soy`, `Nuts`) directly inside `MenuClient` filtering `item.allergens`. Zero DB changes.
  - **Student Discount:** Allow verified `@lpu.in` / `@lpu.co.in` email users (`User.emailVerified != null`) to unlock a recurring `LPU10` coupon rule via a new `CouponUserFilter.VERIFIED_CAMPUS_EMAIL` enum value in `src/lib/coupons/coupon-service.ts`.
- **Required Third-Party Services:** Email transport (`Resend` / `Postmark`) so campus email verification actually delivers links in production.
- **Estimated Effort:** **S** (0.5 day for allergen filter; 1.5 days for campus coupon filter).
- **Expected Impact:** **Medium** (Allergen filter), **High** (Student discount conversion).
- **Risks:** Students creating throwaway accounts if `@lpu.in` OTP/email verification isn't enforced (`User.emailVerified` solves this).

### B1.6 Saved Campus Hostel/Block Structured Selector & Group Cart Links
- **User Problem Solved:** Hostel students repeatedly type `"Boys Hostel 4, Block B, Room 312"` into free-text `deliveryAddress`. Meanwhile, society meetings or friend groups order 5–8 items together on one phone.
- **Who Benefits:** `CUSTOMER`, `STAFF` (standardized hostel dropoff instructions speed up campus runners).
- **How It Works in This Codebase:**
  - Extend `Branch.serviceArea` with structured JSON campus zones (`["BH-1", "BH-2", "BH-3", "BH-4", "GH-1", "Unimall", "Block 32"]`) surfaced as 1-tap chips inside `CheckoutClient` alongside `SavedAddressesCard` (`User.addresses`).
  - **Group Order (Phase 2/3):** Add `GroupCartSession` (`code`, `branchId`, `hostUserId`, `expiresAt`, `items Json`) via `/group/[code]` where host collects items and checks out in one single UPI payment (no complex split-payment gateway settlement).
- **Required Third-Party Services:** None (single-payer checkout; Upstash Redis or DB row syncs participants).
- **Estimated Effort:** **S** (0.5 day for Hostel Picker), **L** (5–7 days for Group Cart).
- **Expected Impact:** **High** (Hostel Picker), **Medium** (Group Cart).
- **Risks:** Abandoned ghost items left by friends in group carts before host pays (solvable with host edit/lock toggle).

### Customer Ideas Evaluated as Low Fit / Defer
- **Closed-Loop Oven Xpress Wallet:** Requires RBI Prepaid Payment Instrument (PPI) compliance and refund audit complexity. Use Loyalty Points instead.
- **Multi-Language (Hindi/Punjabi) Menu:** At LPU Phagwara, the student body reads English menus comfortably and mixes regional food terms anyway; translating 33 dish variants/notes prematurely doubles CMS maintenance (`Phase 3` optional via `next-intl` Chrome only if local town walk-in grows).

---

## 2. Kitchen / Staff Operations

### B2.1 Ingredient Depletion Auto-"86" (`BranchMenuItem` Sync)
- **User Problem Solved:** Right now `startOrderPreparation` (`src/lib/kitchen/actions.ts` L420–456) deducts ingredients atomically, and manual 86 works via `toggleKitchenMenuItemStock`, **but items stay active online when mozzarella cheese or burger buns hit 0** until a customer orders and KDS aborts with `InsufficientStockDetail`!
- **Who Benefits:** `STAFF` (zero awkward refund calls to waiting students), `CUSTOMER` (never pays for an unavailable item).
- **How It Works in This Codebase:**
  - Inside `startOrderPreparation` (post-transaction or via lightweight helper in `src/lib/inventory/actions.ts`), look up all `RecipeIngredient` entries referencing depleted ingredients (`currentStock < minSingleDishNeed`) and auto-set `BranchMenuItem.isAvailable = false` + `revalidatePath('/b/[slug]/menu')` + emit `NotificationType.OUT_OF_STOCK`.
  - Wrap ingredient availability check + deduction inside a single PostgreSQL `prisma.$transaction` with row-level lock (`SELECT ... FOR UPDATE` on `InventoryItem`) to kill the existing TOCTOU race condition!
- **Required Third-Party Services:** None.
- **Estimated Effort:** **M** (2–3 days).
- **Expected Impact:** **High**.
- **Risks:** False auto-86 if a branch hasn't entered opening stock (`No BOM` vs `0` inventory must only auto-86 if `InventoryItem` is actively tracked for that ingredient at that branch!).

### B2.2 Rush-Hour Slot Throttling & Live Queue-Aware Prep Time
- **User Problem Solved:** Hardcoded `~15 min` pickup expectations break when 25 orders arrive within 5 minutes at the 1:00 PM lecture bell.
- **Who Benefits:** `CUSTOMER` (honest ETA before paying), `STAFF` / `MANAGER` (prevents KDS meltdown).
- **How It Works in This Codebase:**
  - Add `maxConcurrentOrders Int @default(15)` and `surgeExtraMinutesPer5Orders Int @default(5)` on `Branch`.
  - Compute live active queue (`Order` count in `CONFIRMED | PREPARING` for `branchId`) inside `getPublicBranchMenu` & `prepareValidatedCustomerOrder` (`/api/storefront/config`). Add dynamic ETA offset onto `estimatedPickupMinutes` and temporarily nudge new orders to the next 15-min slot (`B1.2`) if active queue > threshold.
- **Required Third-Party Services:** None.
- **Estimated Effort:** **S–M** (2 days).
- **Expected Impact:** **High**.
- **Risks:** Must keep threshold easily overridable by Manager on `/manager` settings during society fest surges.

### B2.3 80mm Thermal KOT & Counter Pickup Slip Printing
- **User Problem Solved:** Kitchen line cooks rely on a shared tablet (`KitchenBoardClient`) or handwritten slips to match bags with orders on the pickup rack.
- **Who Benefits:** `STAFF`, `CUSTOMER` (fewer wrong bag handoffs).
- **How It Works in This Codebase:**
  - **Phase 1 (Zero hardware agent):** Add a crisp 80mm `@media print` thermal KOT template triggered from `KitchenOrderCard` / `OrderTicketModal` (`kitchen-board-client.tsx`) showing large `OX-...` token, Veg/Non-Veg marker, modifiers, and delivery hostel block.
  - **Phase 3 (Silent Print):** Optional QZ Tray / local USB receipt bridge client for hands-free auto-print on `CONFIRMED`.
- **Required Third-Party Services:** None for browser print; QZ Tray (open-source / low-cost) later if needed.
- **Estimated Effort:** **S** (1 day for browser 80mm KOT CSS/component).
- **Expected Impact:** **High**.
- **Risks:** OS print dialog adds 1 click in browser mode (acceptable for MVP; auto-print deferred to QZ Tray).

### B2.4 Counter QR Pickup Verification + Oven-Tray Order Batching
- **User Problem Solved:** During rush breaks, staff yell order numbers over counter noise and risk handing bags to the wrong student.
- **Who Benefits:** `STAFF`, `CUSTOMER`.
- **How It Works in This Codebase:**
  - **Pickup QR:** Render a compact QR code (`trackingToken` + `orderNumber`) on `/track/[orderNumber]` (`TrackOrderClient`). Staff opens a lightweight camera scanner dialog on `/kitchen` (or `/staff`) backed by browser `BarcodeDetector` / lightweight `html5-qrcode` to verify token and execute `completeKitchenOrder(orderId)` in 1 scan.
  - **KDS Batching Summary Bar:** Aggregate item counts across all `CONFIRMED` + `PREPARING` tickets on `KitchenBoardClient` (e.g., `In Queue: 5x Classic Margherita • 4x Crispy Fries • 3x Garlic Bread`) — pure client memoization (`0` backend work!).
- **Required Third-Party Services:** None.
- **Estimated Effort:** **S** (0.5 day Batching Bar; 1.5 days Pickup QR Scan).
- **Expected Impact:** **Medium–High**.
- **Risks:** Camera permissions require `Permissions-Policy` in `next.config.ts` to change from `camera=()` to `camera=(self)` if webcam scanning is used.

---

## 3. Manager Tools

### B3.1 Day-Part Menu Scheduling (Break / Lunch / Late-Night Window)
- **User Problem Solved:** Late-night hostel combos (10:00 PM–1:00 AM) or morning coffee/breakfast items shouldn't sit visible all day requiring daily manual Manager toggling.
- **Who Benefits:** `MANAGER`, `CUSTOMER`.
- **How It Works in This Codebase:**
  - Add `availableFrom String?` (`HH:mm`), `availableTo String?` (`HH:mm`), and `availableDays Int[] @default([0,1,2,3,4,5,6])` to `MenuItem` (editable in `MenuItemDialog`), filtered inside `getPublicBranchMenu()` (`src/lib/customer/menu-service.ts`) in `Asia/Kolkata`.
- **Required Third-Party Services:** None.
- **Estimated Effort:** **S** (1–2 days).
- **Expected Impact:** **Medium**.
- **Risks:** Items in customer's cart transitioning across boundary time must display clean error in `prepareValidatedCustomerOrder`.

### B3.2 Automated Nightly EOD Closing Report via WhatsApp & Email (`CR-03`)
- **User Problem Solved:** Branch Managers manually summarize sales, tender reconciliation variance, wastage, and pending expenses after store close (`docs/CHANGE-REQUESTS.md` CR-03).
- **Who Benefits:** `MANAGER`, `OWNER`.
- **How It Works in This Codebase:**
  - Reuse existing `getDashboardData` (`src/lib/reports/dashboard-service.ts`) + `PaymentReconciliation` totals inside a scheduled Next.js Route Handler (`/api/cron/nightly-report` secured by `CRON_SECRET`) triggered by Vercel Cron / Upstash QStash at `23:30 IST`. Dispatch structured text/PDF digest via Resend email + WhatsApp template.
- **Required Third-Party Services:** **Vercel Cron** or **Upstash QStash** + **Resend** / **WhatsApp Business Cloud API**.
- **Estimated Effort:** **M** (2–3 days).
- **Expected Impact:** **High**.
- **Risks:** Fail silently on missing reconciliation entries — mark missing drawer counts clearly in the report rather than guessing ₹0 variance.

### B3.3 Dynamic Happy-Hour Pricing Windows (Constrained Mode)
- **User Problem Solved:** Slow afternoon hours (3:00–5:00 PM post-lecture lull) under-utilize kitchen staff.
- **Who Benefits:** `MANAGER`, `CUSTOMER`.
- **How It Works in This Codebase:** Do **not** build opaque surge pricing. Instead extend `Coupon` with optional `validStartTime` / `validEndTime` (e.g., `HAPPYHOUR15` valid `15:00–17:00 IST`) cleanly inside `src/lib/coupons/coupon-service.ts`!
- **Required Third-Party Services:** None.
- **Estimated Effort:** **S** (1 day).
- **Expected Impact:** **Medium**.
- **Risks:** Complexity if stacked with other promo codes — keep strict single-coupon-per-order rule.

---

## 4. Owner Tools

### B4.1 Compliant Indian GST Tax Invoices (CGST/SGST Split & Sequential Invoice #)
- **User Problem Solved:** Today `track-order-client.tsx` L257–289 downloads only a plain `.txt` file without FSSAI, GSTIN, SAC/HSN (`996331`), CGST (2.5%) + SGST (2.5%), or sequential tax invoice numbers — blocking B2B campus department/club reimbursements (`LPU Faculty/Society orders`).
- **Who Benefits:** `OWNER`, `CUSTOMER` (academic clubs & staff claiming reimbursements), `MANAGER`.
- **How It Works in This Codebase:**
  - Add `legalName`, `gstin`, `fssaiLicense`, `invoicePrefix` onto `Branch` (seeded for `FS-LPU` and configurable in `/owner/branches`).
  - Add `invoiceNumber String? @unique`, `cgstAmount Decimal`, `sgstAmount Decimal` on `Order`, generated via `pg_advisory_xact_lock` when `Payment.status = 'SUCCESS'`.
  - Render a clean printable/PDF-saveable GST Tax Invoice route `/track/[orderNumber]/invoice` (and ERP link from `/orders/[id]`) using `window.print()` / `@react-pdf/renderer` (or server-rendered HTML print view without heavy Puppeteer bundles on Vercel!).
- **Required Third-Party Services:** None.
- **Estimated Effort:** **M** (2–3 days).
- **Expected Impact:** **High** (legal compliance + campus society bulk B2B orders).
- **Risks:** Ensure `Order.taxAmount` splits symmetrically (`Math.floor(tax / 2)` + remainder handled cleanly in accounting).

### B4.2 Item-Level Profit Margin (Menu COGS vs Selling Price) & Cohort Retention Reports
- **User Problem Solved:** Owner sees top-selling dishes (`OwnerAnalyticsCharts`) and raw operating P&L (`/reports/profit-loss`), but cannot tell which pizza has a 68% gross margin vs a 32% margin after cheese/paneer inflation, or whether freshers from August still order in November.
- **Who Benefits:** `OWNER`.
- **How It Works in This Codebase:**
  - **Item Margin Report (`/reports/margins`):** Join `MenuItem` -> `RecipeIngredient` -> weighted average / last `PurchaseOrderItem.unitPrice` (`PurchaseOrderStatus.RECEIVED`), computing unit food cost & margin % alongside `OrderItem` volume inside `src/lib/reports/report-service.ts`.
  - **Customer Cohort Report (`/reports/cohorts`):** Group `Customer` by first completed order month/week and compute repeat rate in M+1, M+2, M+3 from `Order` (zero new tables needed!).
- **Required Third-Party Services:** None.
- **Estimated Effort:** **M** (3 days).
- **Expected Impact:** **High** (pricing power & menu engineering).
- **Risks:** Missing BOM (`No BOM`) or unpurchased ingredients must clearly display `"Cost Unknown"` rather than showing 100% margin!

### B4.3 Role Permission Matrix Editor UI (`RolePermission` UI)
- **User Problem Solved:** Permissions exist in PostgreSQL (`Role`, `Permission`, `RolePermission` in `schema.prisma` L79–111), but toggling a branch Manager's access currently requires editing `src/lib/permissions/definitions.ts` and running `scripts/sync-permissions.ts`.
- **Who Benefits:** `OWNER`.
- **How It Works in This Codebase:** Add an `OWNER`-only tab under `/owner/users` allowing safe checkbox toggles on `MANAGER` / `STAFF` non-critical permissions, wrapped in `AuditLog` diff recording and `OWNER` lockout protection (`OWNER` retains full bypass).
- **Required Third-Party Services:** None.
- **Estimated Effort:** **M** (2 days).
- **Expected Impact:** **Low–Medium** (nice control once multiple branches scale past 2 managers).
- **Risks:** Misconfigured role accidentally removing `kitchen.read`; keep core role templates resettable.

---

## 5. Growth & Marketing

### B5.1 Hostel / Food Court Dynamic QR Posters & UTM Attribution
- **User Problem Solved:** Offline foot traffic walking past Food Square or waiting at BH-1–BH-6 / Unimall elevators won't manually type URLs; print QR posters convert walk-bys straight into between-class mobile orders.
- **Who Benefits:** `OWNER`, `MANAGER`, `CUSTOMER`.
- **How It Works in This Codebase:**
  - Support query params `/b/fs-lpu/menu?mode=delivery&zone=BH-4&utm_source=qr_bh4` inside `CartContext` / `MenuClient` to automatically pre-select Pickup or Delivery + Hostel block.
  - Add `/owner/coupons` / `/branches/[id]` button generating downloadable SVG/PNG QR posters per branch & hostel zone (`qrcode` lightweight SVG generator, ~15KB).
- **Required Third-Party Services:** None (physical print cost only).
- **Estimated Effort:** **S** (1 day).
- **Expected Impact:** **High** (zero-CAC campus acquisition).
- **Risks:** Posters placed at closed blocks — landing URL gracefully respects IST operating hours and scheduled slots.

### B5.2 Abandoned Checkout / Unpaid Razorpay Recovery Nudge
- **User Problem Solved:** Students abandon `PENDING` Razorpay orders if UPI app switches timeout cleanly (`initiateRazorpayOrderAction` creates a `PENDING` `Order` row immediately!).
- **Who Benefits:** `OWNER`, `CUSTOMER`.
- **How It Works in This Codebase:** Scheduled job (Upstash QStash delay `+10m`) checks `Order.status === 'PENDING'` created 10 mins ago; if unpaid, sends single WhatsApp/SMS reminder with direct resume link `/track/[orderNumber]?token=...` (where `TrackOrderClient` already includes a *"Complete Payment"* action!).
- **Required Third-Party Services:** Upstash QStash + WhatsApp Business API / MSG91.
- **Estimated Effort:** **S–M** (2 days).
- **Expected Impact:** **Medium**.
- **Risks:** Must send at most once per order (`reminderSentAt DateTime?`) and abort if order was completed or cancelled.

### B5.3 Installable Student PWA & Cached Offline Menu Shell
- **User Problem Solved:** Mobile connectivity inside crowded LPU academic basements / hostel lifts often stalls dynamic pages.
- **Who Benefits:** `CUSTOMER`.
- **How It Works in This Codebase:** Add `src/app/manifest.ts` + compact service worker caching static shell, icons, and last-fetched `/api/storefront/menu` JSON (stale-while-revalidate), paired with decoupling `src/app/(customer)/layout.tsx` from `force-dynamic`.
- **Required Third-Party Services:** None.
- **Estimated Effort:** **S–M** (2 days).
- **Expected Impact:** **Medium–High** (repeat orders directly from home screen icon).
- **Risks:** Service worker caching stale prices or sold-out flags — mitigate cleanly with strict NetworkFirst for `/b/[slug]/menu` availability and server validation at checkout (already built!).

### Growth Ideas Evaluated as Low Fit / Defer
- **Editorial Food Blog / Live Instagram Graph API Feed:** High maintenance & Meta App Review overhead for zero ordering uplift; concise campus FAQ + direct Instagram/WhatsApp links (already live in `src/app/(customer)/page.tsx`) convert better.

---

## 6. Platform & Tech

### B6.1 Wire Upstash Redis Across Rate Limiting, Public Menu Cache & Realtime Bridge
- **User Problem Solved:** Currently `src/lib/cache/cache-service.ts` already implements Upstash Redis HTTP REST calls, **but neither `rate-limit.ts` nor `menu-service.ts` nor `realtime/event-bus.ts` uses it**, leaving Vercel Serverless instances with cold DB queries (Lighthouse Perf `42`), non-distributed brute-force counters, and dropped cross-instance SSE pushes.
- **Who Benefits:** `ALL ROLES` (`CUSTOMER` speed, `STAFF` KDS reliability, `OWNER` security).
- **How It Works in This Codebase:**
  - Refactor `src/lib/security/rate-limit.ts` to expose async Upstash `INCR + EXPIRE` atomic sliding counters (with in-memory Map fallback for local dev).
  - Cache `getPublicBranches()`, `getPublicBranchMenu()`, and `getHomepageOffersAndReviews()` using Next.js `unstable_cache` / `cache-service.ts` (`revalidateTag('menu')`, `revalidateTag('branch')`, `revalidateTag('coupons')`) and move user session header hydration to client/slot inside `(customer)/layout.tsx`.
  - For Vercel multi-instance KDS & tracking realtime: keep existing 15s/5s smart polling on `/kitchen` & `/track/[orderNumber]`, or layer **Pusher / Ably** (free 200k msgs/day tier works natively on Vercel Edge/Serverless without keeping Lambdas open!) via `src/lib/realtime/event-bus.ts` `publish()`.
- **Required Third-Party Services:** **Upstash Redis** (REST HTTP) + optional **Pusher Channels** / **Ably** (if sub-second cross-Lambda push is desired over 5s polling).
- **Estimated Effort:** **M** (3–4 days).
- **Expected Impact:** **High**.
- **Risks:** Stale cached `isAvailable = true` on sold-out toggles if mutations forget `revalidateTag('menu')` — call `invalidateMenuCache()` centrally in `item-actions.ts`, `kitchen/actions.ts`, and `branches/actions.ts`.

### B6.2 Transactional Email (`Resend`) + Background Job Queue (`Upstash QStash`)
- **User Problem Solved:** Password reset (`forgotPasswordAction`), email verification, async Razorpay pre-prep refunds, and nightly EOD reports (`CR-03`) either log only to console or run inline during HTTP requests.
- **Who Benefits:** `CUSTOMER`, `STAFF`, `MANAGER`, `OWNER`.
- **How It Works in This Codebase:** Add `src/lib/mail/mailer.ts` using `resend` SDK (`RESEND_API_KEY`) for Auth + GST Invoice delivery, and enqueue slow/retryable side effects (WhatsApp alerts, abandoned-cart check, nightly cron, refund retries) via **Upstash QStash** signature-verified webhooks (`/api/jobs/*`).
- **Required Third-Party Services:** **Resend** + **Upstash QStash**.
- **Estimated Effort:** **M** (2–3 days).
- **Expected Impact:** **High** (critical launch blocker for password reset & async reliability).
- **Risks:** Ensure `/api/jobs/*` verifies QStash `Upstash-Signature` header and is exempt cleanly in `src/proxy.ts`.

### B6.3 Observability (`Sentry`), Product Analytics (`PostHog`/`Vercel`) & CI E2E Gate
- **User Problem Solved:** Vercel logs vanish quickly on free/hobby tiers, `.github/workflows/ci.yml` never runs `pnpm test`, and there are zero Playwright tests guarding checkout/KDS regressions or measuring cart-to-payment funnel drop-off.
- **Who Benefits:** `OWNER`, Engineering team.
- **How It Works in This Codebase:**
  - Integrate `@sentry/nextjs` cleanly (masking PII tokens cleanly alongside `security-logger.ts`).
  - Add `@vercel/analytics` or `posthog-js` (lightweight cookieless/consent-gated page + funnel events: `menu_viewed -> item_added -> checkout_started -> payment_verified`). If enabled, render a small non-intrusive consent footer pill (`Phase 7 #4`).
  - Update `.github/workflows/ci.yml` to run `pnpm test`, plus 3 Playwright E2E smoke flows (`Menu -> Cart -> Pay at Counter -> Track -> KDS Prepare/Ready`, Guest Wishlist Auth Gate, Staff/Customer Route Isolation) against an ephemeral Neon branch DB.
- **Required Third-Party Services:** **Sentry** + **Vercel Analytics / PostHog** + **Neon Branching** in GitHub Actions.
- **Estimated Effort:** **M** (3 days).
- **Expected Impact:** **High**.
- **Risks:** Source-map upload slows CI slightly; run Playwright smoke tests strictly on `pull_request` / `main`.

---

## 7. AI Features (Pragmatic Campus Fit Only)

### B7.1 Replace Hardcoded `/api/ai/generate` Stub with Gemini Flash Assist (Manager Co-Pilot)
- **User Problem Solved:** `src/app/api/ai/generate/route.ts` L104–127 currently returns static hardcoded strings (`"Artisan Wood-Fired Pizza"`!) despite having auth + quota limiting (`checkAiGenerationRateLimit`) already built!
- **Who Benefits:** `MANAGER`, `OWNER`.
- **How It Works in This Codebase:**
  - Wire `@google/genai` (using **Gemini 2.5 Flash** via `GEMINI_API_KEY` server-only) into `/api/ai/generate` strictly for two proven back-office helpers:
    1. **Menu & Promo Copy Generator (`MENU_DESCRIPTION`, `PROMOTION_COPY`)** inside `MenuItemDialog` & `Coupon` builder (human clicks "Draft with AI" -> reviews/edits before saving).
    2. **Weekly Review Digest (`REVIEW_SUMMARY`)** summarizing customer feedback themes (`/reviews`) cleanly without fabricating numbers.
- **Required Third-Party Services:** **Google Gemini API** (free/penny-scale tier under 100 req/day).
- **Estimated Effort:** **S** (1 day).
- **Expected Impact:** **Medium**.
- **Risks:** Prompt injection via raw customer review comments — strip HTML/instructions via existing `sanitizePayload()` before feeding context.

### AI Features Explicitly Rejected / Deferred
- **"What Should I Eat?" Chatbot Widget:** Adds latency, token cost, and visual clutter on small 360px phones where Fast Search + Veg Toggle + Popular Combos (`₹229`) converts faster.
- **ML Demand Forecasting:** With 1–2 outlets and <1,000 orders/day, a 28-day weighted weekday average query beats complex ML pipelines without overfitting.

# Features & Modules Reference

Unified technical specification for every module in **Oven Xpress** (`115` page routes, `40` API routes, `67` Prisma models across `prisma/schema.prisma`).

---

## 1. Customer Storefront, Ordering & Compliance (`src/app/(customer)/`, `src/lib/customer/`)

- **Homepage (`/`):** Dynamic `Restaurant` JSON-LD metadata, `Asia/Kolkata` (`IST`) live branch open/closed badge, category deep links, **Popular Dishes** (`isBestseller=true`, limit `6`), active campus offers, FAQ preview, and branch cards (`Food Square`, slug `fs-lpu`).
- **Cached Menu (`/b/[branchSlug]/menu`):** `33+` campus items across **Pizzas, Breads, Burgers, Sides, Beverages, Desserts, and Combos & Deals** in whole-rupee INR (`formatCurrency()`). Supports search, Veg-only toggle, Egg/Non-Veg filter, allergen exclusions, sticky scroll-synced tabs, `Sold Out` states, and size variant / add-on customization modal. Invalid slugs render a branch directory error view.
- **Order Mode & IST Scheduling:** Persistent **Pickup** vs **Hostel Delivery** toggle (`pickupEnabled` / `deliveryEnabled`, `minOrderValue`, `deliveryFee`, `freeDeliveryAbove`, LPU Hostel/Block fields). Closed branches lock instant checkout and offer validated 15-minute `scheduledFor` slots via `getNextOpeningIsoIST()`.
- **Cart, Coupons & Group Cart (`/cart`, `/g/[code]`):** Authoritative server pricing (`prepareValidatedCustomerOrder()`) breaking down Subtotal, GST (`ORDER_TAX_PERCENT`), Packaging Charge, Delivery Fee, Coupon Discount, and Total. Group carts (`GROUP_CART_ENABLED`) let campus friends merge items into one shared link with checkout locking.
- **Checkout, Guest Tracking & Legal (`/checkout`, `/track/[orderNumber]`):** Signed-in saved addresses + **Guest Checkout** + Pay at Counter / Razorpay Online. ETag live tracking updates order stages (`CONFIRMED -> PREPARING -> READY -> COMPLETED`), counter pickup QR display, pre-prep self-cancellation, reorder, GST invoice print, and DPDP legal pages (`/about`, `/contact`, `/faq`, `/privacy`, `/terms`, `/refund-policy`, `/food-safety`) populated dynamically from `BUSINESS_*` settings.
- **Wishlist, Bug Reports & PWA:** Guest wishlists persist cleanly across `/login` redirect; `/report-bug` supports honeypot + rate-limited public issue intake; `src/app/manifest.ts` + `public/sw.js` enable home-screen install and offline read cache for public menus.

---

## 2. Order Lifecycle & Kitchen Display System (`/orders`, `/kitchen`, `/orders/pickup`)

- **Advisory-Locked Order Numbers:** Sequential `OX-YYMMDD-XXXX` identifiers generated inside `prisma.$transaction` with `pg_advisory_xact_lock`, paired with duplicate-order cooldown detection (`src/lib/orders/duplicate-order-utils.ts`) and automatic expiry of stale pending orders.
- **Kitchen Display System (`/kitchen`):**
  - Chronological urgency queue (`NEW / CONFIRMED`, `PREPARING`, `READY`, plus scheduled `Upcoming` slot promotion).
  - Synthesized Web Audio chime (with Mute toggle) + 5s ETag polling (`useRealtime`).
  - Unit-level item checkboxes + branch-manager aggregated prep status + `Sold Out (86)` menu toggles directly from kitchen toolbar.
  - **Atomic BOM Stock Deduction:** Transitioning to `PREPARING` locks and deducts `OrderItem.qty x RecipeIngredient.qty` with unit-family conversion inside `$transaction` (idempotent via `order.inventoryConsumed`, aborting cleanly on insufficient stock without partial deduction).
  - **Staff Cancel Requests & Recovery:** Staff cancellation submits an `OrderCancellationRequest` for Manager approval with reason; Owner alerts include 1-click user-specific recovery coupon issuance.
  - **Offline Outage Resilience & 80mm KOT Printing:** Retries with exponential backoff while keeping last loaded tickets visible, plus 1-click individual or batch **"Print All Open Orders"** 80mm thermal KOT receipts (`KotPrintReceipt`).
- **Counter Pickup QR Handover (`/orders/pickup`):** Signed 8-char HMAC pickup codes (`src/lib/orders/pickup-code.ts`) scanned via device camera (`BarcodeDetector` + `jsqr` fallback) or typed manually to transition `READY -> COMPLETED`.

---

## 3. Menu, BOM Recipes, Day-Part Schedules & AI Copilot (`src/lib/menu/`, `src/lib/ai/`)

- **Catalog & Modifiers (`/menu`):** `MenuCategory`, `MenuItem` (`isVeg`, `isEgg`, `isJain`, `spiceLevel` 0–3, `allergens[]`, `calories`, `preparationTimeMinutes`, `variants`, `addOns`, `isTest` fixture flag), and `BranchMenuItem` per-branch pricing/availability overrides. Item photos upload privately via `/api/uploads/menu`.
- **Day-Part Menus & Happy Hour (`src/lib/menu/schedule-core.ts`):** IST time/weekday rules (`DAYPART_MENUS_ENABLED`) for Breakfast/Lunch/Late-Night visibility + automatic Happy Hour percentage/flat discounts (`HAPPY_HOUR_ENABLED`) persisted cleanly on `OrderItem` snapshots.
- **Gemini Flash Manager Co-Pilot (`src/lib/ai/gemini-copilot.ts`, `/api/ai/generate`):** Gated by `AI_COPILOT_ENABLED` + daily per-branch quota (`AI_DAILY_BRANCH_BUDGET`). Drafts menu descriptions, promo copy, combo ideas, and sanitized customer review themes using PII-stripped context.

---

## 4. Inventory Ledger, Suppliers & Procurement (`src/lib/inventory/`, `src/lib/purchases/`, `src/lib/suppliers/`)

- **Immutable Double-Entry Ledger (`/inventory`):** Computes current stock strictly from `StockTransaction` movements (`OPENING`, `PURCHASE`, `CONSUMPTION`, `WASTAGE`, `ADJUSTMENT`, `TRANSFER_IN`, `TRANSFER_OUT`).
- **Auto-86 & Stock Safety:** Optional automatic menu item disabling (`INVENTORY_AUTO_DISABLE_MENU_ON_STOCKOUT`) on depletion, unit conversions across `KG/GRAM`, `LITRE/ML`, `PIECE/PACK/DOZEN`, mandatory wastage reasons, inter-branch transfers, and variance reconciliation.
- **Procurement (`/suppliers`, `/purchases`):** Vendor directory and PO lifecycle (`DRAFT -> SENT -> PARTIALLY_RECEIVED -> RECEIVED -> CANCELLED`) preventing over-receipt beyond ordered quantities.

---

## 5. Branches, Employees, Attendance & Finance

- **Branches (`/branches`):** Configure campus zones, operating hours (IST), pickup/delivery channels, delivery fee / free threshold, max concurrent rush orders, surge delay rules, and assign eligible managers.
- **Employees & Users (`/employees`, `/users`):** Supports **Mass Hire** and **Mass Fire** dialogs, duplicate email/phone/code guards, dynamic temporary passwords enforcing `mustChangePassword`, staff profile completion reminders, user block/delete controls, and full user/session inspection timelines.
- **Shifts, 4-Punch Attendance & Leave (`/attendance`, `/staff`):** Daily Morning Check-In, Lunch Out, Lunch In, Night Check-Out with automatic work/break duration math, Monday-first monthly attendance calendar, leave submission & Owner approval/notification workflow, and **Active-Shift KDS Lock** (kitchen actions disabled off-shift or during lunch break).
- **Salary & Bonus Payroll (`/salary`):** Versioned `SalaryStructure`, `SalaryIncrement`, Maker-Checker `Bonus`/`Incentive` approvals, advisory-locked `SAL-YYYY-NNNNNN` runs, and cancellation reversal trails.
- **Expenses & Recurring Templates (`/expenses`):** Sequential `EXP-YYYY-NNNNNN` claims with receipt uploads (`/api/uploads/receipt`), approval thresholds, `ExpenseCategory`, `ExpenseTemplate` schedules, and `ExpenseAuditLog`.

---

## 6. Coupons, Loyalty, Customer Feedback & Bug Triage

- **Coupons (`/owner/coupons`):** Discount types `PERCENTAGE`, `FIXED_AMOUNT` (item subtotal), `BILL_FIXED` (entire payable bill), and `FREE_ITEM` (`BIRTHDAY` + custom message). Cohort filters (`ALL_USERS`, `FIRST_ORDER_ONLY`, `JOINED_LAST_*`, `SPECIFIC_USERS`, `VERIFIED_CAMPUS_EMAIL`), per-user & global limits, and redemption attribution analytics.
- **Loyalty & Referrals (`src/lib/loyalty/`):** Gated by `LOYALTY_ENABLED`. Idempotent point accrual (`LOYALTY_POINTS_PER_100_INR`), checkout redemption caps, automatic reversal on cancellation, anti-abuse referral bonuses, and 90-day expiry cron (`/api/jobs/loyalty-expiry`).
- **Customers, Reviews & Issues (`/customers`, `/reviews`, `/feedback`):** Customer history, 1–5 star review moderation (`PUBLISHED` / `HIDDEN` without altering customer text), and branch-scoped `ISS-YYYY-NNNNNN` service tickets.
- **Bug Reports (`/bug-reports`, `/owner/bug-reports`):** Supports public feedback plus confidential staff `PERSONAL_ISSUE` reporting formatted as a direct email-style sender <-> Owner thread with reopen/close lifecycle.

---

## 7. Reports, GST Invoices, Alerts, Settings & Audit Logs

- **Financial & Ops Reports (`/reports/*`, `/sales`):** Sales overview, Profit & Loss (`Net Revenue - Approved Expenses - Approved Salary`), Wastage, Inventory, Attendance, Compensation, **Profit Margin per Dish & Weekly/Monthly Cohort Retention Heatmaps** (`/reports/margins`), and QR UTM attribution (`/reports/attribution`). CWE-1236 sanitized RFC-4180 CSV exports across reports.
- **GST Tax Invoices (`/orders/[id]/invoice`, `/account/orders/[id]/invoice`):** Sequential Financial-Year numbering (`FS/2026-27/000001`), `CGST`/`SGST` split (`996331`), stored historical order figures, and monthly CSV export (`/api/owner/invoices/export`).
- **Notifications & Nightly Digest (`/notifications`):** Permission-aware deduplicated alerts (`LOW_STOCK`, approvals, failed/unpaid orders, leave requests, cancellations), `NotificationOutbox` async WhatsApp/SMS dispatcher, and Owner nightly closing summary (`/api/jobs/nightly-report`).
- **Settings, Permissions & Audit (`/settings`, `/permissions`, `/audit-logs`):** Hierarchical 3-tier `SystemSetting` overrides (`Branch -> Global -> Default`), Owner Role Permission Matrix editor, offline streaming CSV backups, and immutable diff `AuditLog`.

---

## 8. Deferred Scope (`// TODO(payments)`)

Live Razorpay order/payment execution, webhook settlement idempotency, signature/CSP payment hardening, and automated pre-prep payment refunds remain untouched and clearly annotated with `// TODO(payments)` across checkout, order actions, invoice triggers, KDS, and pickup handover for dedicated payment-phase implementation.

# Project Context

## Overview

Oven Xpress is an artisanal pizza, garlic bread, and burger kitchen platform headquartered at **Lovely Professional University (`Food Square`, slug `fs-lpu`), Phagwara, Punjab, India**. It combines:
1. A public **Customer Storefront** (`/` homepage, `/b/[branchSlug]/menu`, `/cart`, `/checkout`, `/track/[orderNumber]`, `/account/*`, and FSSAI/legal compliance pages) optimized for campus Pickup between classes and Hostel/Block Delivery.
2. A centralized **Multi-Branch ERP & Kitchen Display System (KDS)** covering staff, shifts, attendance, BOM recipes, inventory ledger, procurement, POS orders, Razorpay payments, expenses, payroll, coupons, analytics, settings, and immutable audit logs.

---

## Core Business Entities (`prisma/schema.prisma`)

- **Branch**: Physical kitchen location (`Food Square` / `FS-LPU` / `fs-lpu`, `Law Gate`, `Phagwara Town`, `Jalandhar Cantt`). Configures operating hours (`openingTime`, `closingTime` in `Asia/Kolkata`), `deliveryEnabled`, `pickupEnabled`, `deliveryFee`, `freeDeliveryAbove`, `minOrderValue`, `serviceArea`, `estimatedPickupMinutes`, `estimatedDeliveryMinutes`, and soft `BranchStatus` (`ACTIVE` / `INACTIVE`).
- **Role & Permission**: Strict 4-role RBAC (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`) mapped cleanly via `RolePermission` and `src/lib/permissions/definitions.ts`.
- **User & Session**: Login identity (`email`, `phone`, optional `googleId`, optional TOTP 2FA fields `totpEnabled`, `totpSecretEnc`, `totpBackupHashes`, `whatsappOptIn`, `referralCode`), `bcrypt` (12 rounds) `passwordHash`, `mustChangePassword` flag, `UserPreference`, `OtpToken`, `ConsentLog`, and role-scoped DB `Session` tokens (`ox_session` HTTP-only cookie + HMAC-signed `ox_user_role`).
- **Employee, Shift, Attendance & Leave**: Operational staff roster linked optionally to a `User` (`userId`), assigned `Branch` and `Shift`, 4-punch daily attendance (`PRESENT`, `ABSENT`, `HALF_DAY`, `LEAVE`, lunch break punches), and `LeaveRequest` approvals.
- **MenuCategory, MenuItem, Schedules & Happy Hour**: Categories (`Pizzas`, `Breads`, `Burgers`, `Sides`, `Beverages`, `Desserts`, `Combos & Deals`). `MenuItem` stores whole-rupee `Int` pricing (`price`), `preparationTimeMinutes`, dietary booleans (`isVeg`, `isEgg`, `isJain`), `spiceLevel` (`0–3`), `allergens`, `calories`, `isBestseller`, `isAvailable`, `variants` JSON, `addOns` JSON, plus branch `MenuSchedule` (IST day-part windows) and `HappyHourRule`.
- **BranchMenuItem & CustomerWishlist**: Per-branch availability (`Sold Out` / `In Stock`) + integer rupee price overrides, plus customer favorites persisted cleanly after login.
- **Ingredient, RecipeIngredient, InventoryItem & StockTransaction**: Double-entry stock ledger with unit family conversions (`KG`/`GRAM`, `LITRE`/`ML`, `PIECE`/`PACK`/`DOZEN`) and atomic BOM consumption when KDS starts cooking.
- **Supplier, PurchaseOrder, PurchaseReceiving**: Procurement contracts and partial/full stock receiving batches.
- **Order, OrderItem, Cancellation & Invoices**: Unified customer online & POS orders (`DINE_IN`, `TAKEAWAY`, `DELIVERY`) storing whole-rupee `subtotal`, `discountAmount`, `taxAmount`, `packagingCharge`, `deliveryCharge`, `totalAmount`, `scheduledFor`, `trackingTokenHash`, UTM attribution, variant/add-on/`happyHourDiscountAmount` snapshots, `OrderCancellationRequest`, `OrderAuditLog`, collaborative `GroupCart`/`GroupCartItem`, and gapless Financial-Year GST `Invoice`.
- **Payment, PaymentRefund, PaymentReconciliation**: Razorpay UPI/QR/Card/NetBanking verification + webhooks alongside Cash / Pay at Counter settlement and partial/full refund tracking *(Razorpay implementation deferred; see `// TODO(payments)` markers)*.
- **Coupon, Loyalty & Engagement**: Configurable promo discounts (`PERCENTAGE`, `FIXED_AMOUNT`, `BILL_FIXED`, `FREE_ITEM`, `VERIFIED_CAMPUS_EMAIL` cohort filter) with `CouponUsage`, `LoyaltyAccount`/`LoyaltyTransaction`, and `CheckoutIntent` for opt-in abandoned checkout nudges.
- **Customer, Review, CustomerIssue, BugReport**: Customer profiles, moderated ratings (`PENDING`, `PUBLISHED`, `HIDDEN`, `RESOLVED`), operational complaints, and public + staff (`PERSONAL_ISSUE`) bug reports (`BUG-YYYYMMDD-XXXX`).
- **Expense, Salary, Notification, Outbox, SystemSetting, AuditLog**: Finance approvals, payroll structures/bonuses, deduplicated alerts, `NotificationOutbox` retry queue (WhatsApp/SMS), `NightlyReportRun`, 3-tier global/branch settings + feature flags, and immutable diff audit logs (`67` models, `52` enums across `prisma/schema.prisma`).

---

## Implemented Modules

All planned operational, storefront, and Phase 3 scale capabilities are implemented across **115 App Router page routes** and **40 API route handlers**:
- Customer Storefront, Deep-Linked Menu, Group Carts (`/g/[code]`), Checkout, ETag Order Tracker & PWA Shell (`/`, `/b/[slug]/menu`, `/cart`, `/checkout`, `/track/[orderNumber]`, `/account/privacy`)
- Kitchen Display System (`/kitchen`) with Web Audio Alerts, Ticket Detail Modal, Quick 86 Stock Toggle, Offline Backoff & Batch 80mm KOT Printing
- Role Workspaces (`/staff`, `/manager`, `/owner`) & Analytics (Recharts Sales Velocity, Profit Margins & Cohorts `/reports/margins`, Peak Campus Hours)
- Menu, Day-Part Schedules, Happy Hour, Gemini AI Copilot, BOM Recipes & `/api/uploads/menu` Photo Uploads
- Inventory Ledger, Wastage, Transfers, Reconciliation, Suppliers & Purchase Orders
- Employees (Mass Hire/Fire), Shifts, 4-Punch Attendance Calendar, Leave Approvals, Salaries & Expenses
- Coupons & Promotions, Reviews Moderation, In-App/WhatsApp Notifications, Nightly Closing Digests & Bug Reports
- Dedicated Operational & Financial Reports (`/reports/*`) + Streaming Offline CSV Backups (`/api/owner/backup/export`)
- 3-Tier Settings (`/settings`), Role Permission Matrix (`/owner/permissions`), TOTP 2FA & Immutable Diff Audit Logs (`/audit-logs`)

---

## Technology & Architecture Principles

- **Framework**: Next.js 16 App Router + Turbopack + `src/proxy.ts`
- **Database**: PostgreSQL (Neon serverless) with Prisma ORM 6
- **Monetary Accuracy**: Whole-rupee `Int` pricing and shared `formatCurrency()` (`INR`, 0 decimals), converted to paise (`* 100`) only when communicating with Razorpay
- **Timezone Consistency**: Branch open/closed checks run cleanly against `Asia/Kolkata` (`IST`)
- **Security**: Server-side guards (`requireRole`, `requirePermission`, `getAuthorizedBranchScope`), CSRF origin validation, dual-layer rate limiting, honeypot anti-spam, and strict non-production seed guards

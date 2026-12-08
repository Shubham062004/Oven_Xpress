# Project Context

## Overview

Oven Xpress is an artisanal pizza, garlic bread, and burger kitchen platform headquartered at **Lovely Professional University (`Food Square`, slug `fs-lpu`), Phagwara, Punjab, India**. It combines:
1. A public **Customer Storefront** (`/` homepage, `/b/[branchSlug]/menu`, `/cart`, `/checkout`, `/track/[orderNumber]`, `/account/*`, and FSSAI/legal compliance pages) optimized for campus Pickup between classes and Hostel/Block Delivery.
2. A centralized **Multi-Branch ERP & Kitchen Display System (KDS)** covering staff, shifts, attendance, BOM recipes, inventory ledger, procurement, POS orders, Razorpay payments, expenses, payroll, coupons, analytics, settings, and immutable audit logs.

---

## Core Business Entities (`prisma/schema.prisma`)

- **Branch**: Physical kitchen location (`Food Square` / `FS-LPU` / `fs-lpu`, `Law Gate`, `Phagwara Town`, `Jalandhar Cantt`). Configures operating hours (`openingTime`, `closingTime` in `Asia/Kolkata`), `deliveryEnabled`, `pickupEnabled`, `deliveryFee`, `freeDeliveryAbove`, `minOrderValue`, `serviceArea`, `estimatedPickupMinutes`, `estimatedDeliveryMinutes`, and soft `BranchStatus` (`ACTIVE` / `INACTIVE`).
- **Role & Permission**: Strict 4-role RBAC (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`) mapped cleanly via `RolePermission` and `src/lib/permissions/definitions.ts`.
- **User & Session**: Login identity (`email`, `phone`, optional `googleId`), `bcrypt` (12 rounds) `passwordHash`, `mustChangePassword` flag, `UserPreference`, and role-scoped DB `Session` tokens (`ox_session` HTTP-only cookie + HMAC-signed `ox_user_role`).
- **Employee, Shift & Attendance**: Operational staff roster linked optionally to a `User` (`userId`), assigned `Branch` and `Shift`, daily attendance (`PRESENT`, `ABSENT`, `HALF_DAY`, `LEAVE`) with uniqueness per employee per date.
- **MenuCategory & MenuItem**: 7 seeded categories (`Pizzas`, `Breads`, `Burgers`, `Sides`, `Beverages`, `Desserts`, `Combos & Deals`). `MenuItem` stores whole-rupee `Int` pricing (`price`), `preparationTimeMinutes`, dietary booleans (`isVeg`, `isEgg`, `isJain`), `spiceLevel` (`0–3`), `allergens`, `calories`, `isBestseller`, `isAvailable`, `variants` JSON, `addOns` JSON, and 1:1 artwork URLs.
- **BranchMenuItem & CustomerWishlist**: Per-branch availability (`Sold Out` / `In Stock`) + integer rupee price overrides, plus customer favorites persisted cleanly after login.
- **Ingredient, RecipeIngredient, InventoryItem & StockTransaction**: Double-entry stock ledger with unit family conversions (`KG`/`GRAM`, `LITRE`/`ML`, `PIECE`/`PACK`/`DOZEN`) and atomic BOM consumption when KDS starts cooking.
- **Supplier, PurchaseOrder, PurchaseReceiving**: Procurement contracts and partial/full stock receiving batches.
- **Order, OrderItem, OrderAuditLog**: Unified customer online & POS orders (`DINE_IN`, `TAKEAWAY`, `DELIVERY`) storing whole-rupee `subtotal`, `discountAmount`, `taxAmount`, `packagingCharge`, `deliveryCharge`, `totalAmount`, `scheduledFor`, `trackingTokenHash`, variant/add-on snapshots, and status transition history.
- **Payment, PaymentRefund, PaymentReconciliation**: Razorpay UPI/QR/Card/NetBanking verification + webhooks alongside Cash / Pay at Counter settlement and partial/full refund tracking.
- **Coupon & CouponUsage**: Configurable promo discounts (`PERCENTAGE`, `FIXED_AMOUNT`, `FREE_ITEM`) with per-user & branch limits (`FIRST50`, `BIRTHDAY`).
- **Customer, Review, CustomerIssue, BugReport**: Customer profiles, moderated ratings (`PENDING`, `PUBLISHED`, `HIDDEN`, `RESOLVED`), operational complaints, and public bug reports (`BUG-YYYYMMDD-XXXX`).
- **Expense, Salary, Notification, SystemSetting, AuditLog**: Finance approvals, payroll structures/bonuses, deduplicated alerts (`ORDER_READY`, stock, approvals), 3-tier global/branch settings (including GST/packaging/delivery fees), and immutable diff audit logs.

---

## Implemented Modules

All planned operational and storefront capabilities are live in production:
- Customer Storefront, Deep-Linked Menu, Cart, Guest/Member Checkout & Live SSE Tracker (`/`, `/b/[slug]/menu`, `/cart`, `/checkout`, `/track/[orderNumber]`)
- Kitchen Display System (`/kitchen`) with Web Audio Alerts, Ticket Detail Modal & Quick 86 Stock Toggle
- Role Workspaces (`/staff`, `/manager`, `/owner`) & Analytics (Recharts Sales Velocity, Top Selling Items & Peak Campus Hours)
- Menu, BOM Recipes & `/api/uploads/menu` Photo Uploads
- Inventory Ledger, Wastage, Transfers, Reconciliation, Suppliers & Purchase Orders
- Employees, Shifts, Attendance, Salaries, Increments, Bonuses & Expenses
- Razorpay Checkout, UPI QR, Webhooks, Payment Reconciliation & Refunds
- Coupons & Promotions, Reviews Moderation, In-App Notifications & Bug Reports
- 14 Exportable Reports (`/reports/*`) + RFC-4180 CSV Exports
- 3-Tier Settings (`/settings`) & Immutable Diff Audit Logs (`/audit-logs`)

---

## Technology & Architecture Principles

- **Framework**: Next.js 16 App Router + Turbopack + `src/proxy.ts`
- **Database**: PostgreSQL (Neon serverless) with Prisma ORM 6
- **Monetary Accuracy**: Whole-rupee `Int` pricing and shared `formatCurrency()` (`INR`, 0 decimals), converted to paise (`* 100`) only when communicating with Razorpay
- **Timezone Consistency**: Branch open/closed checks run cleanly against `Asia/Kolkata` (`IST`)
- **Security**: Server-side guards (`requireRole`, `requirePermission`, `getAuthorizedBranchScope`), CSRF origin validation, dual-layer rate limiting, honeypot anti-spam, and strict non-production seed guards

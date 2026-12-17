# Order Management & Lifecycle

## Purpose

The Order Management module powers both staff-assisted POS billing (`/orders`, `/orders/new`) and student self-service storefront ordering (`/b/[slug]/menu`, `/checkout`, `/track/[orderNumber]`, `/orders/pickup`), backed by atomic INR pricing, recipe inventory consumption, capacity throttling, pickup QR verification, GST invoicing, and branch-scoped audit trails.

---

## Architecture & Core Files

- **Database Models (`prisma/schema.prisma`)**: `Order`, `OrderItem`, `OrderAuditLog`, `OrderCancellationRequest`, `Payment`, `Invoice`.
- **Server Modules**:
  - `src/lib/orders/actions.ts` — POS/staff order queries, atomic creation, and status transitions.
  - `src/lib/orders/order-number.ts` — Concurrency-safe sequential order numbering (`OX-YYMMDD-XXXX`) guarded by Postgres advisory transaction locks (`pg_advisory_xact_lock`).
  - `src/lib/orders/pickup-code.ts` & `pickup-actions.ts` — Signed HMAC pickup counter QR codes and `READY -> COMPLETED` handover verification (`/orders/pickup`).
  - `src/lib/orders/transitions.ts` — Canonical state machine guards (`PENDING`, `CONFIRMED`, `PREPARING`, `READY`, `COMPLETED`, `CANCELLED`).
  - `src/lib/orders/cancellation-utils.ts` — Pre-prep customer self-cancellation, staff cancellation requests requiring Manager approval (`OrderCancellationRequest`), and Owner recovery coupons.
  - `src/lib/orders/duplicate-order-utils.ts` & `pending-expiry.ts` — Prevents accidental identical orders within a short window and expires abandoned pending online orders.
  - `src/lib/customer/order-actions.ts` & `src/app/api/storefront/cash-order/route.ts` — Customer checkout validation, pricing breakdown (`ORDER_TAX_PERCENT`, `ORDER_PACKAGING_CHARGE`, `ORDER_DELIVERY_FEE`), slot capacity check, and tracking token authorization (`trackingTokenHash`).

---

## User Roles & Permissions

| Permission / Capability | Code | OWNER | MANAGER | STAFF | CUSTOMER |
| --- | --- | :---: | :---: | :---: | :---: |
| View orders ledger (`/orders`) | `order.read` | ✅ (All) | ✅ (Branch) | ❌ (KDS only) | Own orders |
| Create POS order (`/orders/new`) | `order.create` | ✅ | ✅ | ❌ | Checkout only |
| Modify open order / items | `order.update` | ✅ | ✅ | ❌ | Pre-prep cancel |
| Advance kitchen / handover status | `order.status` / `kitchen.*` | ✅ | ✅ | Shift-checked-in KDS only | ❌ |
| Direct cancel order | `order.cancel` | ✅ | ✅ | Request only | Pending/New self-cancel |

> Note: Staff accounts are deliberately restricted away from full `/orders` financial history and operate strictly inside `/staff` and `/kitchen` (`/orders/pickup` handover requires active shift access).

---

## Operational Flows

1. **Order Numbering & Duplicate Protection**: Serialized via `pg_advisory_xact_lock` inside `prisma.$transaction`, eliminating duplicate numbers and accidental double taps under campus lunch rush.
2. **Scheduled Orders & Surge Throttling**: `Branch.maxConcurrentOrders`, `surgeExtraMinutesPerOrders`, and `slotLengthMinutes` pace rush load; scheduled orders appear in KDS `Upcoming` until `scheduledFor - prepMinutes - 5m`.
3. **KDS Handover & GST Invoices**: `markOrderReady` triggers optional WhatsApp/SMS notifications via `NotificationOutbox`; counter handover via `/orders/pickup` moves `READY -> COMPLETED`, awards loyalty points (if `LOYALTY_ENABLED`), and triggers sequential GST B2C/B2B `Invoice` issuance when `GST_INVOICES_ENABLED` is active.

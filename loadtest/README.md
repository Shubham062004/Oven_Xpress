# Campus Lunch Rush Load Test Guide — Oven Xpress

This folder contains load-test scripts to stress-test **Oven Xpress** prior to campus rush hours (e.g., LPU Food Square break between 12:30 PM – 2:00 PM IST).

## Target Load Profile
- **300 concurrent menu viewers** browsing `/`, `/b/fs-lpu/menu`, `/api/storefront/config`, `/api/storefront/menu`, and `/api/storefront/slots`.
- **25 CASH orders in 5 minutes** (`POST /api/storefront/cash-order`) including repeated **tracking ETag polls** (`GET /api/storefront/track/[orderNumber]`).
- **Optional KDS polling** (`GET /api/staff/kitchen/orders` every 5 seconds with `If-None-Match`) when `STAFF_COOKIE` is provided.

> **Important:** Always run `loadtest/rush-k6.js` against a **Vercel Preview deployment connected to a staging/preview Neon branch** — never pollute production orders/invoices or trip production inventory stock with synthetic rush traffic.

---

## Prerequisites

1. **Install k6**:
   - Windows (`winget`): `winget install GrafanaLabs.k6`
   - macOS (`brew`): `brew install k6`
2. **Staging/Preview Environment Settings**:
   - Ensure the preview Neon branch has active menu items under `fs-lpu` (`Food Square`), `ORDER_ALLOW_PAY_AT_COUNTER=true`, and operating hours covering the test window (or run during open IST hours `11:00–23:00`).
   - If testing while Vercel Deployment Protection is enabled on Preview, pass `VERCEL_BYPASS_TOKEN` (from Vercel Project Settings -> Deployment Protection -> Protection Bypass for Automation).
   - If testing **KDS polling**, sign in to `/staff/login` on the preview domain and copy the `ox_session` cookie into `STAFF_COOKIE="ox_session=..."`.

---

## Running the Load Tests

### 1. Fast Smoke Verification (20 VUs, 2 CASH orders, ~25 seconds)
```bash
LOADTEST_PROFILE=smoke \
BASE_URL=https://oven-xpress-git-main-yourteam.vercel.app \
k6 run loadtest/rush-k6.js
```

### 2. Full Rush Target (300 concurrent VUs + 25 orders / 5 minutes)
```bash
BASE_URL=https://oven-xpress-git-main-yourteam.vercel.app \
STAFF_COOKIE="ox_session=<staging-staff-session-cookie>" \
k6 run loadtest/rush-k6.js
```

### 3. Zero-Install Node Companion Check (No `k6` required)
```bash
CONCURRENCY=40 REQUESTS_PER_WORKER=5 \
BASE_URL=https://oven-xpress-git-main-yourteam.vercel.app \
node loadtest/node-rush-check.mjs
```

---

## Pass Criteria & Post-Run Verification

All of the following must pass:

1. **Latency:** `p95 < 800 ms` on cached pages and cached APIs (`/`, `/b/fs-lpu/menu`, `/api/storefront/config`, `/api/storefront/menu`, `/api/storefront/slots`).
2. **Zero Server Errors:** `server_5xx_errors == 0` (`HTTP 500–599`). Note: HTTP `400` from branch closed / capacity reached is acceptable if intentionally triggered outside opening hours.
3. **Database Integrity Checks** (run on the staging Neon branch SQL console immediately after k6 finishes):

```sql
-- A. Verify ZERO duplicate order numbers were generated under concurrency
SELECT "orderNumber", COUNT(*)
FROM "Order"
GROUP BY "orderNumber"
HAVING COUNT(*) > 1;

-- B. Verify ZERO negative inventory balances exist on active branches
SELECT
  b."code" AS branch_code,
  i."name" AS ingredient_name,
  COALESCE(SUM(st."quantity"), 0) AS current_stock
FROM "InventoryItem" ii
JOIN "Branch" b ON b."id" = ii."branchId"
JOIN "Ingredient" i ON i."id" = ii."ingredientId"
LEFT JOIN "StockTransaction" st
  ON st."branchId" = ii."branchId" AND st."ingredientId" = ii."ingredientId"
GROUP BY b."code", i."name"
HAVING COALESCE(SUM(st."quantity"), 0) < 0;
```

---

## Bottlenecks Audited & Fixed vs Remaining Limits

### Fixed in Code (Cheap High-Impact Improvements)
1. **`/api/storefront/slots` Cache Control:** Previously returned `Cache-Control: no-store`, causing 300 concurrent viewers to trigger 300 direct Neon capacity queries. Switched to `Cache-Control: public, s-maxage=5, stale-while-revalidate=15`, reducing DB read load by >95% during rush while keeping surge ETAs fresh within 5 seconds.
2. **Cached Menu JSON Route (`/api/storefront/menu`):** Added a public edge-cacheable JSON route (`s-maxage=60, stale-while-revalidate=300`) backed by `unstable_cache` (`getPublicBranchMenu`).
3. **Advisory Transaction Locks on Order Creation (`order-actions.ts` + `order-number.ts`):** Verified serialized per-actor duplicate detection and atomic `generateOrderNumber` sequence generation under concurrent order placement.

### Remaining Scaling Limits (Out of Scope for Quick Fix)
1. **Upstash Redis Rate-Limit Env Required in Production:** Without `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, rate limiting fails open across serverless instances with a startup error log.
2. **KDS Polling Per Tab (`GET /api/staff/kitchen/orders`):** Authenticated requests bypass CDN caching and run DB queries every 5s per open kitchen tablet. Fine for 2–10 tablets per campus branch; for 50+ simultaneous branch dashboards, add a 3-second Redis ETag cache in a future phase.
3. **Database Connection Pool Sizing:** Heavy concurrency (>50 concurrent write transactions) relies on Neon's `-pooler` endpoint (`?pgbouncer=true`); ensure `DATABASE_URL` uses the Neon pooled host.

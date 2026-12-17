# Project Status

## Project Identity

- **Project Name:** Oven Xpress
- **Brand:** Oven Xpress (Artisanal Pizza, Burgers & Campus Kitchen — Flagship Branch: Food Square, Lovely Professional University, Phagwara, slug `fs-lpu`)
- **Stack:** Next.js 16.3.5 (App Router, Turbopack), React 19, Prisma 6.19.3 + Neon PostgreSQL (`67` models, `52` enums, `21` migrations), Tailwind CSS v4 + shadcn/ui, Vercel (`pnpm`)
- **Routes:** `115` App Router page routes (`page.tsx`), `40` API route handlers (`route.ts`)
- **Timezone & Currency:** `Asia/Kolkata` (IST, `UTC+05:30`), Whole-Rupee INR (`₹`, `Intl.NumberFormat('en-IN')`)
- **Active Roles:** `OWNER`, `MANAGER`, `STAFF`, `CUSTOMER` (legacy `ADMIN` role removed and consolidated into `OWNER`/`MANAGER`)

---

## Feature & Hardening Status Checklist

### Core Platform & Storefront (Phases 1–8)
- [x] **4-Role Auth & Hardening:** `OWNER`, `MANAGER`, `STAFF`, `CUSTOMER` portals separated across `/login` (email/phone + password, Google OAuth, optional Customer Phone OTP when `OTP_LOGIN_ENABLED=true`) and `/staff/login` (email + password, optional/enforced TOTP 2FA when `MFA_REQUIRED_FOR_STAFF=true`).
- [x] **Whole-Rupee INR Campus Menu:** 33+ items across 7 categories (Pizzas, Breads, Burgers, Sides, Beverages, Desserts, Combos & Deals) with dietary flags (`isVeg`, `isEgg`, `isJain`), allergens, spice levels, variants, add-ons, and branch overrides.
- [x] **Order Management & KDS:** Storefront checkout, `/api/storefront/cash-order`, atomic advisory-locked `OX-YYMMDD-XXXX` order numbering, rush surge slots, scheduled orders, unit-level prep KDS, BOM recipe stock deduction inside `$transaction`, manager cancellation approvals, 80mm KOT thermal printing + offline backoff resilience.
- [x] **Expenses & Purchases:** Branch expenses (`docs/features/expense-management.md`), recurring templates, approval notifications, suppliers, partial PO receiving, and immutable stock ledger (`docs/features/inventory-management.md`).
- [x] **Financials, Loyalty & Compliance:** Promotional coupons (flat, %, free item, whole-bill vs items-only, `VERIFIED_CAMPUS_EMAIL`), GST B2C/B2B invoices (`GST_INVOICES_ENABLED`), loyalty points (`LOYALTY_ENABLED`), WhatsApp/SMS notifications via `NotificationOutbox` (`WHATSAPP_ALERTS_ENABLED`), Nightly Owner closing digest (`NIGHTLY_REPORT_ENABLED`), and DPDP 2023 consent log + `/account/privacy` export & anonymization (`docs/PRIVACY_AND_CONSENT.md`).
- [x] **Security, Backups & CI:** 2FA TOTP enrollment + 10 backup codes + Owner reset (`docs/MFA_SETUP.md`), Upstash Redis sliding-window rate limiter, streaming offline CSV backup (`scripts/export-critical-data.ts`, `docs/BACKUP-AND-RECOVERY.md`), Sentry telemetry with PII scrubbing, and CI secret/seed guard (`scripts/ci-check-secrets.ts`). Automated test/loadtest/report artifacts (`tests/`, `e2e/`, `playwright.config.ts`, `loadtest/`, `test-results/`, `playwright-report/`) were removed after final verification (`219/219` unit tests passed, `5` Playwright smoke tests passed + `1` skipped live-DB E2E).
- [x] **Legacy Cleanup (Block H6):** Archived obsolete `ADMIN`-role scripts under `scripts/legacy-admin/`, added `docs/features/expense-management.md` and `docs/features/order-management.md`, and disabled legacy mock `/api/ai/generate` (`503`) until Gemini Flash Copilot is wired behind `AI_COPILOT_ENABLED`.

---

## Feature Documentation Index (`docs/features/`)

| Module | Documentation |
| --- | --- |
| Attendance & Shifts | `docs/features/attendance-management.md` |
| Audit Logs | `docs/features/audit-logs.md` |
| Branch Management | `docs/features/branch-management.md` |
| Bug Reports | `docs/features/bug-reports.md` |
| Coupons & Promotions | `docs/features/coupons-promotions.md` |
| Customer Feedback & Issues | `docs/features/customer-feedback.md` |
| Customer Storefront | `docs/features/customer-storefront.md` |
| Executive Dashboard | `docs/features/dashboard.md` |
| Employee Management | `docs/features/employee-management.md` |
| Expense Management | `docs/features/expense-management.md` |
| Inventory Management | `docs/features/inventory-management.md` |
| Kitchen Management (KDS) | `docs/features/kitchen-management.md` |
| Menu & Recipe BOM | `docs/features/menu-recipe-management.md` |
| Notifications & Alerts | `docs/features/notifications-alerts.md` |
| Order Management | `docs/features/order-management.md` |
| Payment Management | `docs/features/payment-management.md` |
| Realtime Events | `docs/features/realtime-events.md` |
| Reports & Analytics | `docs/features/reports.md` |
| Salary & Bonuses | `docs/features/salary-bonus-management.md` |
| Sales & Financial Reporting | `docs/features/sales-financial-reporting.md` |
| Session Management | `docs/features/session-management.md` |
| System Settings | `docs/features/settings.md` |
| Suppliers & Purchases | `docs/features/supplier-purchase-management.md` |
| User Accounts | `docs/features/user-account.md` |

---

## Current Milestone & Next Work

- **Completed:** Roadmap Phase 0 (non-payment items), Phase 1 (MVP Polish & Rush Reliability), Phase 2 (Campus Growth & Trust Loop), Hardening Block H (`H1`–`H6`), and Roadmap Phase 3 (`B4.2` Margins & Cohorts, `B3.1`/`B3.3` Day-Part & Happy Hour, `B1.6` Group Carts, `B5.3` Campus PWA, `B5.2` Checkout Nudge, `B7.1` Gemini AI Copilot, `B4.3` Role Permission Matrix). All new Phase 2 & Phase 3 growth features sit safely OFF behind `SystemSetting` feature flags until enabled in `/owner/settings`.
- **Out of Scope / Deferred:** Online Razorpay checkout, webhooks, signature verification, refunds, and payment CSP remain untouched (`15` `// TODO(payments)` markers across checkout, order actions, razorpay-actions, invoices, KDS, and pickup handover). See `docs/14-ROADMAP.md` and `CHANGELOG.md` for details.

# Oven Xpress Documentation Hub

Complete technical, operational, security, compliance, and feature documentation for **Oven Xpress** (Food Square flagship branch `FS-LPU` / `fs-lpu`, Lovely Professional University, Phagwara, Punjab, India).

---

## Architecture, Roadmap & Project Guides
- [Root README](../README.md) — Quick-start installation, scripts, roles, and tech stack
- [Changelog](../CHANGELOG.md) — Chronological summary across Phases 1–8, Roadmap Phases 1–3, and Hardening Block H
- [Product & Engineering Roadmap](./14-ROADMAP.md) — Pre-launch fixes (`P0`–`P2`), phased execution plan (`Phase 0–3`), target Vercel/Redis architecture, schema deltas, KPIs, and INR monthly costs
- [Feature Ideas & Product Architecture Spec](./15-FEATURE-IDEAS.md) — Evaluated feature catalog across Customer, Kitchen/Staff, Manager, Owner, Growth, Platform, and AI workflows
- [Project Context](./PROJECT-CONTEXT.md) — Business model, architecture design, and Prisma domain catalog (currently `67` models, `52` enums, `21` migrations)
- [Project Status](./PROJECT-STATUS.md) — Current milestone tracker, route counts (`115` page routes, `40` API routes), and `// TODO(payments)` status
- [Authentication & RBAC](./AUTHENTICATION.md) — 4-role model (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`), Next.js 16 `src/proxy.ts`, signed `ox_user_role` cookies, Google OAuth, and Guest Checkout
- [User Guide & Operating Manual](./USER-GUIDE.md) — Day-to-day workflows for Customers, Staff (including KDS offline/paper KOT fallback), Branch Managers, and Owners

## Security, Operations & Deployment
- [Security Architecture](./SECURITY.md) — Defense-in-depth, password rules, rate limiting, CSRF protection, and audit trail
- [Deployment Security](./DEPLOYMENT-SECURITY.md) — HTTPS, security headers, Proxy perimeter rules, and probe/bot blocking
- [Production Deployment Runbook](./DEPLOYMENT.md) — Vercel & Neon PostgreSQL deployment, env vars, 21 migrations, feature flags, cron jobs, and rollbacks
- [Backup & Disaster Recovery Runbook](./BACKUP-AND-RECOVERY.md) — Neon PITR settings, scratch-branch restore drill, RPO/RTO targets, streaming CSV exports, and monthly checklist
- [Production Readiness Audit](./PRODUCTION-READINESS.md) — Multi-branch isolation matrix and launch verification
- [Production Launch Checklist](./PRODUCTION-CHECKLIST.md) — Pre-deployment, schema, smoke-check, and monitoring sign-off
- [Security Audit](./SECURITY-AUDIT.md) — Security controls audit ledger
- [UAT Checklist](./UAT-CHECKLIST.md) · [UAT Issues](./UAT-ISSUES.md) · [UAT Sign-off](./UAT-SIGNOFF.md) · [Change Requests](./CHANGE-REQUESTS.md)
- [AI Prompts Reference](./AI-PROMPTS.md) — Reusable engineering & AI prompt templates

## Integration & Compliance Setup Guides
- [Two-Factor Authentication (TOTP MFA)](./MFA_SETUP.md) — AES-256-GCM secrets, 10 backup codes, `MFA_REQUIRED_FOR_STAFF`, and Owner reset
- [Privacy, Consent & Retention (DPDP 2023)](./PRIVACY_AND_CONSENT.md) — `ConsentLog`, cookie banner, `/account/privacy` export/erasure, and `/api/jobs/retention`
- [SMS Phone OTP Login Setup](./SMS_OTP_SETUP.md) — MSG91 DLT setup, template rules, and `OTP_LOGIN_ENABLED`
- [WhatsApp Order Alerts & Outbox Setup](./WHATSAPP_ALERTS_SETUP.md) — Interakt/AiSensy templates, consent opt-in, `NotificationOutbox`, and `/api/jobs/notifications`
- [GST Tax Invoices Setup](./GST_INVOICES_SETUP.md) — FY numbering, `CGST`/`SGST` split, `GST_INVOICES_ENABLED`, and monthly CSV exports
- [Loyalty Points & Referrals Guide](./LOYALTY_AND_REFERRALS.md) — Ledger accrual/redemption, expiry cron, referrals, and `LOYALTY_ENABLED`
- [Azure Blob Storage](./AZURE-BLOB-STORAGE.md) — Private media storage for avatars, receipts, menu photos, and bug-report screenshots

---

## Feature Specifications (`docs/features/`)

### Storefront & Customer Ordering
- [Customer Storefront & Ordering](./features/customer-storefront.md) — Homepage, `/b/[branchSlug]/menu`, `/cart`, `/checkout`, `/track/[orderNumber]`, Wishlist, INR pricing, IST hours, SEO & India FSSAI/Legal compliance
- [Coupons & Promotions](./features/coupons-promotions.md) — `FIRST50`, `BIRTHDAY`, whole-bill vs item flat, `%`, `VERIFIED_CAMPUS_EMAIL` & redemption rules
- [Order Management & Lifecycle](./features/order-management.md) — Storefront/POS orders, advisory-locked order numbers, pickup QR codes, scheduled orders, and cancellations
- [Real-Time Events & SSE](./features/realtime-events.md) — `RealtimeEventBus`, `/api/realtime/stream`, ETag polling, and `useRealtime`
- [Bug Reports](./features/bug-reports.md) — Public `/report-bug` & staff `PERSONAL_ISSUE` email-thread intake, anonymous traceability, and Owner triage

### Kitchen, Menu & Inventory
- [Menu & Recipe/BOM Management](./features/menu-recipe-management.md) — INR catalog, dietary tags, variants/add-ons, BOM recipes, day-part schedules, Happy Hour, and AI Copilot tab
- [Kitchen Display System (KDS)](./features/kitchen-management.md) — Live queue, Web Audio chime, unit-level checks, 86 Out-of-Stock toggle, atomic BOM deduction, offline backoff & batch 80mm KOT printing
- [Inventory Management](./features/inventory-management.md) — Double-entry stock ledger, auto-86 protection, wastage, transfers & physical reconciliation
- [Supplier & Purchase Management](./features/supplier-purchase-management.md) — Vendors, POs & partial/full batch receiving

### Operations, Branches, Staff & Finance
- [Executive & Role Dashboards](./features/dashboard.md) — Owner analytics (Recharts), Manager console & Staff attendance terminal
- [Branch Management](./features/branch-management.md) — Food Square (`fs-lpu`) & regional kitchens, pickup/delivery settings, capacity throttling & IST operating hours
- [Employee Management](./features/employee-management.md) — Roster, mass hire/fire, dynamic initial passwords & profile completion notifications
- [Attendance & Shift Management](./features/attendance-management.md) — Shifts, 4-punch lunch break tracking, Monday-first monthly calendar, leave approvals & lateness calculation
- [Expense Management](./features/expense-management.md) — Branch expenses, approval workflows, recurring templates, receipts & `ExpenseAuditLog`
- [Payment Management](./features/payment-management.md) — Razorpay UPI QR/Cards/NetBanking, Cash/Pay at Counter & refunds
- [Salary & Bonus Management](./features/salary-bonus-management.md) — Payroll runs, structures, increments & bonuses
- [Sales & Financial Reporting](./features/sales-financial-reporting.md) · [Reports Hub](./features/reports.md) (including Profit Margins & Cohorts, Nightly Closing Digest, QR Attribution, and Loyalty Liability)

### Governance, Accounts & Alerts
- [User Account & Profile](./features/user-account.md) — Self-service profile, forced password change, TOTP 2FA & avatar storage
- [Session Management](./features/session-management.md) — Role-scoped TTLs, past session activity timeline, idle watcher & revocation
- [Customer Feedback & Reviews](./features/customer-feedback.md) — Ratings moderation (`PUBLISHED` / `HIDDEN`) & issue escalation
- [Notifications & Alerts](./features/notifications-alerts.md) — Deduplicated operational, leave, cancellation & `ORDER_READY` alerts
- [Audit Logs](./features/audit-logs.md) — Immutable append-only diff tracking
- [Settings & Configuration](./features/settings.md) — Global/branch overrides, `BUSINESS_*` legal metadata, feature flags & Owner offline CSV backups

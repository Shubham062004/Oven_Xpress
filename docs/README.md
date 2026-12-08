# Oven Xpress Documentation Hub

Complete technical, operational, security, and feature documentation for **Oven Xpress** (Food Square flagship branch `FS-LPU` / `fs-lpu`, Lovely Professional University, Phagwara, Punjab, India).

---

## Architecture, Roadmap & Project Guides
- [Root README](../README.md) — Quick-start installation, scripts, tests, and tech stack
- [Changelog](../CHANGELOG.md) — Chronological summary of Phases 1–8 campus & platform upgrades
- [Product & Engineering Roadmap](./14-ROADMAP.md) — Pre-launch fixes (`P0`–`P2`), phased execution plan (`Phase 0–3`), target Vercel/Redis architecture, schema deltas, KPIs, and INR monthly costs
- [Feature Ideas & Product Architecture Spec](./15-FEATURE-IDEAS.md) — Evaluated feature catalog across Customer, Kitchen/Staff, Manager, Owner, Growth, Platform, and AI workflows
- [Project Context](./PROJECT-CONTEXT.md) — Business model, complete Prisma entity catalog (`53` models, `41` enums), and architectural design
- [Project Status](./PROJECT-STATUS.md) — Milestone tracker, verified implementation status, and test/build checkpoints
- [Authentication & RBAC](./AUTHENTICATION.md) — 4-role model (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`), Next.js 16 `src/proxy.ts`, signed `ox_user_role` cookies, Google OAuth, and Guest Checkout
- [User Guide & Operating Manual](./USER-GUIDE.md) — Day-to-day workflows for Customers, Staff, Branch Managers, and Owners

## Security, Deployment & QA Sign-Off
- [Security Architecture](./SECURITY.md) — Defense-in-depth, password rules, rate limiting, CSRF protection, and audit trail
- [Deployment Security](./DEPLOYMENT-SECURITY.md) — HTTPS, security headers, Proxy perimeter rules, and probe/bot blocking
- [Production Deployment Runbook](./DEPLOYMENT.md) — Vercel & Neon PostgreSQL deployment, `.env.example` vars, migrations, and rollbacks
- [Production Readiness Audit](./PRODUCTION-READINESS.md) — Multi-branch isolation matrix and launch verification
- [Production Launch Checklist](./PRODUCTION-CHECKLIST.md) — Pre-deployment, schema, smoke-check, and monitoring sign-off
- [Security Audit](./SECURITY-AUDIT.md) — Security controls audit ledger
- [Azure Blob Storage](./AZURE-BLOB-STORAGE.md) — Private media storage with local filesystem fallback
- [UAT Checklist](./UAT-CHECKLIST.md) · [UAT Issues](./UAT-ISSUES.md) · [UAT Sign-off](./UAT-SIGNOFF.md) · [Change Requests](./CHANGE-REQUESTS.md)
- [AI Prompts Reference](./AI-PROMPTS.md) — Reusable engineering & AI prompt templates

---

## Feature Specifications (`docs/features/`)

### Storefront & Customer Ordering
- [Customer Storefront & Ordering](./features/customer-storefront.md) — Homepage, `/b/[branchSlug]/menu`, `/cart`, `/checkout`, `/track/[orderNumber]`, Wishlist, INR pricing, IST hours, SEO & India FSSAI/Legal compliance
- [Coupons & Promotions](./features/coupons-promotions.md) — `FIRST50`, `BIRTHDAY`, percent/fixed/free-item promos & redemption rules
- [Real-Time Events & SSE](./features/realtime-events.md) — `RealtimeEventBus`, `/api/realtime/stream`, and `useRealtime`
- [Bug Reports](./features/bug-reports.md) — Public `/report-bug` intake, rate limiting/honeypot, and Owner triage

### Kitchen, Menu & Inventory
- [Menu & Recipe/BOM Management](./features/menu-recipe-management.md) — 33-item INR catalog, dietary tags, variants/add-ons, BOM recipes & image upload
- [Kitchen Display System (KDS)](./features/kitchen-management.md) — Live queue, Web Audio chime, 86 Out-of-Stock toggle, atomic inventory deduction & `ORDER_READY` alerts
- [Inventory Management](./features/inventory-management.md) — Double-entry stock ledger, wastage, transfers & physical reconciliation
- [Supplier & Purchase Management](./features/supplier-purchase-management.md) — Vendors, POs & partial/full batch receiving

### Operations, Branches, Staff & Finance
- [Executive & Role Dashboards](./features/dashboard.md) — Owner analytics (Recharts), Manager console & Staff terminal
- [Branch Management](./features/branch-management.md) — Food Square (`fs-lpu`) & regional kitchens, pickup/delivery settings & IST operating hours
- [Employee Management](./features/employee-management.md) — Roster, compensation profiles & user account linking
- [Attendance & Shift Management](./features/attendance-management.md) — Shifts, check-in/out & lateness calculation
- [Payment Management](./features/payment-management.md) — Razorpay UPI QR/Cards/NetBanking, Cash/Pay at Counter & refunds
- [Salary & Bonus Management](./features/salary-bonus-management.md) — Payroll runs, structures, increments & bonuses
- [Sales & Financial Reporting](./features/sales-financial-reporting.md) · [Reports Hub (14 Reports + CSV)](./features/reports.md)

### Governance, Accounts & Alerts
- [User Account & Profile](./features/user-account.md) — Self-service profile, forced password change & avatar storage
- [Session Management](./features/session-management.md) — Role-scoped TTLs (`7d` / `12h` / `30m`), idle watcher & revocation
- [Customer Feedback & Reviews](./features/customer-feedback.md) — Ratings moderation (`PUBLISHED` / `HIDDEN`) & issue escalation
- [Notifications & Alerts](./features/notifications-alerts.md) — Deduplicated operational & `ORDER_READY` alerts
- [Audit Logs](./features/audit-logs.md) — Immutable append-only diff tracking
- [Settings & Configuration](./features/settings.md) — 3-tier global/branch resolution & customer tax/packaging/delivery config

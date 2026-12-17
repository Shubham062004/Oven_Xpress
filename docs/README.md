# Oven Xpress Documentation

Technical, operational, and security documentation for **Oven Xpress** — a multi-role campus food ordering and restaurant ERP platform anchored at **Food Square, Lovely Professional University (`fs-lpu`), Phagwara, Punjab, India**.

---

## Documentation Suite

| Document | Audience | Purpose |
| :--- | :--- | :--- |
| [Setup & Deployment](./SETUP.md) | Engineers / Ops | Local setup, environment variables, 21 Prisma migrations, Vercel deployment, feature flags, cron jobs, launch checklist, and Neon PITR + CSV backup recovery |
| [Features Specification](./FEATURES.md) | Product / Engineering | Unified technical reference across Storefront, KDS, Menu/BOM, Inventory, Payroll, Expenses, Coupons, Loyalty, GST Invoices, Reports, Settings, and Audit Logs |
| [User Guide](./USER-GUIDE.md) | Customers, Staff, Managers, Owner | Practical day-to-day workflows including 4-punch attendance, counter QR pickup, 80mm KOT paper fallback, and Owner administration |
| [Security & Privacy](./SECURITY.md) | Security / Engineering | 4-role RBAC, Next.js Proxy (`src/proxy.ts`), DB sessions, TOTP 2FA, Upstash rate limiting, file upload validation, secret hygiene, and DPDP Act 2023 compliance |
| [Roadmap](./ROADMAP.md) | Leadership / Engineering | Completed milestones (Phases 0–3), deferred payment scope (`// TODO(payments)`), upcoming backlog, KPIs, and small-scale INR cost estimate |
| [AI Engineering Prompts](./AI-PROMPTS.md) | Developers | Project-calibrated prompt templates for new features, safe Prisma migrations, bug fixes, security audits, and pre-PR checks |
| [Root README](../README.md) · [Changelog](../CHANGELOG.md) | Everyone | Quick-start commands, role summary, and release history |

---

## Platform Snapshot

| Attribute | Current Codebase Value |
| :--- | :--- |
| **Framework & Runtime** | Next.js 16.3.5 (App Router, Turbopack), React 19, TypeScript 5 (`strict`), Node.js 20/22 LTS, `pnpm` |
| **Database & Schema** | Neon PostgreSQL + Prisma 6.19.3 (`67` models, `52` enums, `21` migrations under `prisma/migrations/`) |
| **Application Surface** | `115` App Router page routes + `40` API route handlers (`src/proxy.ts` edge perimeter) |
| **Roles** | `OWNER`, `MANAGER`, `STAFF`, `CUSTOMER` *(legacy `ADMIN` removed)* |
| **Pricing & Timezone** | Whole-rupee `Int` INR (`Intl.NumberFormat('en-IN')`, converted to paise only at Razorpay) · `Asia/Kolkata` (`IST`) |
| **Deferred Scope** | Live Razorpay online payments, webhooks, and automatic refunds remain isolated at `// TODO(payments)` markers |

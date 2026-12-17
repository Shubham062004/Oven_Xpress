# Oven Xpress

Full-stack customer food-ordering storefront and multi-branch kitchen operations ERP built for **Oven Xpress — Food Square, Lovely Professional University (`fs-lpu`), Phagwara, Punjab, India**.

---

## Tech Stack

- **Framework**: Next.js 16.3.5 (App Router, Turbopack, `src/proxy.ts`, `115` page routes, `40` API route handlers)
- **Language**: TypeScript 5 (`strict`) & React 19
- **Database & ORM**: Neon PostgreSQL + Prisma 6.19.3 (`67` models, `52` enums, `21` SQL migrations)
- **Auth & Security**: HTTP-only DB sessions (`ox_session`), HMAC-signed role routing cookie (`ox_user_role`), `bcryptjs` (12 rounds), Google OAuth, optional Customer Phone OTP (`OTP_LOGIN_ENABLED`), optional/mandatory TOTP 2FA (`otplib`, `MFA_REQUIRED_FOR_STAFF`), Upstash Redis sliding-window rate limiting, CSRF `Origin` validation
- **Payments**: Razorpay (UPI QR, UPI, Cards/NetBanking) + Pay at Counter / Cash *(payment/webhook/refund hardening deferred at `// TODO(payments)` markers)*
- **Styling & UI**: Tailwind CSS v4, shadcn/ui (`@base-ui/react`), Lucide React, Recharts, Sonner, `next-themes`
- **Observability & Comms**: Sentry (`@sentry/nextjs`), consent-gated PostHog/Vercel analytics, Resend email, MSG91 SMS, Interakt/AiSensy WhatsApp outbox, optional Gemini Flash AI Copilot (`AI_COPILOT_ENABLED`)

---

## Quick Start

```bash
# 1. Install dependencies (requires Node.js 20/22 LTS + pnpm)
pnpm install

# 2. Copy env template and configure server secrets (never commit .env)
cp .env.example .env

# 3. Apply database migrations & generate Prisma Client
pnpm exec prisma migrate deploy
pnpm exec prisma generate

# 4. Start development server at http://localhost:3000
pnpm run dev
```

---

## Development & Verification Commands

```bash
pnpm exec prisma validate                          # Validate Prisma schema syntax & relations
pnpm exec tsx scripts/ci-check-secrets.ts          # CI guard: banned default passwords & unguarded seeds
pnpm run lint                                      # ESLint check
pnpm exec tsc --noEmit                             # Strict TypeScript check
pnpm run build                                     # Prisma generate + Next.js production build
pnpm exec tsx scripts/export-critical-data.ts --dry-run  # Dry-run streaming offline CSV backup exporter
```

---

## System Roles & Portals

| Role | Portal Route | Landing Path | Access Scope |
| :--- | :--- | :--- | :--- |
| **`CUSTOMER`** | `/login` / `/register` | `/account` | Storefront menu, pickup/hostel delivery, group carts (`/g/[code]`), wishlist, coupons, loyalty, tracking (`/track/[orderNumber]`), GST invoices, `/account/privacy`, Guest Checkout (`/checkout`). |
| **`STAFF`** | `/staff/login` | `/staff` | 4-punch attendance & lunch breaks, leave requests, shift-locked Kitchen Display (`/kitchen`), counter QR pickup handover (`/orders/pickup`), confidential bug reports, profile. |
| **`MANAGER`** | `/staff/login` | `/manager` | Branch-scoped orders, POS, KDS, menu/day-part/happy hour + AI Copilot, inventory ledger, suppliers/POs, expenses, team attendance, QR posters, margin/cohort reports. |
| **`OWNER`** | `/staff/login` | `/owner` | Cross-branch executive KPIs, branches, mass hire/fire, system users & 2FA resets, Role Permission Matrix (`/permissions`), coupons (`/owner/coupons`), bug triage, offline CSV backups, GST exports, settings, and immutable audit logs. |

---

## Documentation

Browse the streamlined documentation suite under [`docs/`](docs/README.md):

- [Documentation Hub](docs/README.md) — Architecture overview & index
- [Setup, Deployment & Recovery](docs/SETUP.md) — Local install, env vars, Vercel/Neon deployment, feature flags, crons, launch checklist & PITR backup recovery
- [Features & Modules Reference](docs/FEATURES.md) — Complete specification of storefront, KDS, inventory, payroll, finance, reporting & governance modules
- [User Guide](docs/USER-GUIDE.md) — Day-to-day manual for Customers, Staff (including 80mm KOT paper fallback), Branch Managers & Owner
- [Security & DPDP Privacy](docs/SECURITY.md) — Auth, 4-role RBAC, `src/proxy.ts`, TOTP 2FA, upload validation, rate limiting & DPDP Act 2023 compliance
- [Roadmap](docs/ROADMAP.md) — Delivered phases, deferred payment work (`// TODO(payments)`), backlog & operating KPIs
- [AI Engineering Prompts](docs/AI-PROMPTS.md) — Project-calibrated development & review templates
- [Changelog](CHANGELOG.md) — Release history across Phases 1–8, Roadmap Phases 1–3 & Hardening Block H

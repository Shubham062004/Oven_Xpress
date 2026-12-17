# Oven Xpress

Full-stack customer food-ordering storefront and multi-branch kitchen operations ERP built for **Oven Xpress — Food Square, Lovely Professional University (`fs-lpu`), Phagwara, Punjab, India**.

---

## Tech Stack

- **Framework**: [Next.js 16.3.5](https://nextjs.org/) (App Router, Turbopack, `src/proxy.ts`, 115 page routes, 40 API route handlers)
- **Language**: TypeScript 5 (strict mode) & React 19
- **Database & ORM**: PostgreSQL (Neon) + [Prisma ORM 6.19.3](https://www.prisma.io/) (67 models, 52 enums, 21 SQL migrations)
- **Auth & Security**: HTTP-only DB sessions (`ox_session`), HMAC-signed role routing cookie (`ox_user_role`), `bcryptjs` (12 rounds), Google OAuth, optional Customer Phone OTP (`OTP_LOGIN_ENABLED`), optional/mandatory TOTP 2FA (`otplib`, `MFA_REQUIRED_FOR_STAFF`), Upstash Redis sliding-window rate limiting, CSRF origin guard
- **Payments**: [Razorpay](https://razorpay.com/) (UPI QR, UPI, Cards/NetBanking) + Pay at Counter / Cash *(payment/webhook/refund code intentionally deferred for dedicated payment review; see `// TODO(payments)` markers)*
- **Styling & UI**: [Tailwind CSS v4](https://tailwindcss.com/), shadcn/ui (`@base-ui/react`), [Lucide React](https://lucide.dev/), Recharts, Sonner, `next-themes`
- **Observability & Comms**: Sentry (`@sentry/nextjs`), consent-gated PostHog/Vercel analytics, Resend email, MSG91 SMS, Interakt/AiSensy WhatsApp outbox, optional Gemini Flash AI Copilot (`AI_COPILOT_ENABLED`)

---

## Prerequisites

- Node.js 20.x or 22.x LTS
- `pnpm` (matches `packageManager` in `package.json`)
- Managed PostgreSQL / Neon (with `sslmode=require`)

---

## Installation & Setup

1. **Install dependencies**:
   ```bash
   pnpm install
   ```

2. **Environment Variables**:
   Copy `.env.example` to `.env` and populate required server secrets (`DATABASE_URL`, `AUTH_SECRET` / `AUTH_COOKIE_SECRET`, `NEXT_PUBLIC_APP_URL`, optional integration credentials). **Never commit `.env`.**
   ```bash
   cp .env.example .env
   ```

3. **Database Migrations & Client Generation**:
   ```bash
   pnpm exec prisma migrate deploy
   pnpm exec prisma generate
   ```
   > **Note**: Production seeding scripts are disabled/removed; create or manage staff/manager accounts via Owner portals (`/employees` or `/users`), where temporary passwords are generated dynamically or read from `DEFAULT_EMPLOYEE_PASSWORD`.

---

## Development & Verification Commands

```bash
pnpm run dev                               # Start development server at http://localhost:3000
pnpm exec prisma validate                  # Validate Prisma schema syntax & relations
pnpm exec tsx scripts/ci-check-secrets.ts  # CI guard: banned default passwords, legacy ADMIN, unguarded seeds
pnpm run lint                              # Run ESLint across repository
pnpm exec tsc --noEmit                     # Strict TypeScript verification
pnpm run build                             # Prisma generate + Next.js production build
pnpm exec tsx scripts/export-critical-data.ts --dry-run  # Verify streaming offline CSV backup export
```

> **Note on Test Suites:** Automated unit tests (`tests/`), Playwright E2E specs (`e2e/`, `playwright.config.ts`), `loadtest/`, `test-results/`, and `playwright-report/` were removed after final verification (`219/219` unit tests passed, `5` Playwright smoke tests passed + `1` skipped live-DB E2E). See [CHANGELOG.md](CHANGELOG.md) for the exact run summary.

---

## System Roles & Portals

| Role | Entry Point | Default Destination | Access Scope |
| :--- | :--- | :--- | :--- |
| **`CUSTOMER`** | `/login` / `/register` | `/account` (or `callbackUrl`) | Storefront ordering, saved addresses, wishlist, live tracking (`/track/[orderNumber]`), group carts (`/g/[code]`), GST invoices, loyalty points, DPDP privacy export/erasure (`/account/privacy`), pre-prep cancellation, and Guest Checkout (`/checkout`). |
| **`STAFF`** | `/staff/login` | `/staff` | Personal dashboard & 4-punch attendance (check-in, lunch out/in, check-out), leave applications, Kitchen Display (`/kitchen` locked when off-shift/on break), counter QR pickup handover (`/orders/pickup`), bug reports, and profile. |
| **`MANAGER`** | `/staff/login` | `/manager` | Scoped branch operations: orders, kitchen, menu editing + day-part/happy hour + AI Copilot drafts, inventory, procurement, expenses, staff, attendance, QR posters, profit margins & cohorts (`/reports/margins`), and branch settings. |
| **`OWNER`** | `/staff/login` | `/owner` | Cross-branch executive analytics, branches, user/role administration, Role Permission Matrix (`/owner/permissions`), coupons (`/owner/coupons`), Owner bug triage, offline streaming CSV backups, GST exports, nightly closing digests, financial & P&L reports, system settings/feature flags, and immutable audit logs. |

---

## Project Architecture Highlights

- **Customer Storefront (`src/app/(customer)/`)**: Homepage (`/`), cached branch menus (`/b/[branchSlug]/menu`), persistent cart (`/cart`), collaborative group cart (`/g/[code]`), Pickup/Hostel Delivery checkout (`/checkout`), live ETag tracking (`/track/[orderNumber]`), legal/FSSAI pages (`/about`, `/contact`, `/faq`, `/privacy`, `/terms`, `/refund-policy`, `/food-safety`), `/account/privacy`, and installable PWA shell (`src/app/manifest.ts`, `public/sw.js`).
- **Operations & KDS (`src/app/(dashboard)/`, `src/app/kitchen/`)**: Protected role workspaces with ETag polling, offline KDS backoff + batch 80mm KOT thermal printing, atomic BOM inventory deduction, auto-86 stockouts, GST invoices, payroll, and immutable audit diffs.
- **Security Perimeter (`src/proxy.ts`, `src/lib/auth/`, `src/lib/security/`)**: Next.js 16 Proxy, Web Crypto HMAC-signed role cookies, optional TOTP 2FA + backup codes, Upstash Redis sliding-window rate limiting, CSRF origin guard, and server-side RBAC (`requireRole`, `requirePermission`, `getAuthorizedBranchScope`).

---

## Documentation

Browse the full documentation suite starting from [docs/README.md](docs/README.md):
- [Changelog](CHANGELOG.md) — Chronological summary through Hardening Block H & Roadmap Phase 3
- [Product & Engineering Roadmap](docs/14-ROADMAP.md) · [Feature Ideas](docs/15-FEATURE-IDEAS.md)
- [Project Context](docs/PROJECT-CONTEXT.md) · [Project Status](docs/PROJECT-STATUS.md)
- [Authentication & RBAC](docs/AUTHENTICATION.md) · [2FA / MFA Setup](docs/MFA_SETUP.md) · [DPDP Privacy & Consent](docs/PRIVACY_AND_CONSENT.md)
- [Security Architecture](docs/SECURITY.md) · [Deployment Security](docs/DEPLOYMENT-SECURITY.md)
- [Deployment Runbook](docs/DEPLOYMENT.md) · [Backup & Recovery Runbook](docs/BACKUP-AND-RECOVERY.md) · [User Guide](docs/USER-GUIDE.md)
- [Setup Guides](docs/README.md#integration--compliance-setup-guides) (SMS OTP, WhatsApp Alerts, GST Invoices, Loyalty & Referrals, Azure Blob)
- [Feature Specifications](docs/README.md#feature-specifications-docsfeatures) (24 documented modules)

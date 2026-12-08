# Oven Xpress

Full-stack customer food-ordering storefront and multi-branch kitchen operations ERP built for **Oven Xpress — Food Square, Lovely Professional University (`fs-lpu`), Phagwara, Punjab, India**.

---

## Tech Stack

- **Framework**: [Next.js 16](https://nextjs.org/) (App Router, Turbopack, `src/proxy.ts`)
- **Language**: TypeScript 5 (strict mode) & React 19
- **Database & ORM**: PostgreSQL (Neon) + [Prisma ORM 6](https://www.prisma.io/)
- **Auth & Security**: HTTP-only DB sessions (`ox_session`), HMAC-signed role routing cookie (`ox_user_role`), `bcryptjs` (12 rounds), Google OAuth, rate limiting, CSRF origin guard
- **Payments**: [Razorpay](https://razorpay.com/) (UPI QR, UPI, Cards/NetBanking) + Pay at Counter / Cash
- **Styling & UI**: [Tailwind CSS v4](https://tailwindcss.com/), shadcn/ui (`@base-ui/react`), [Lucide React](https://lucide.dev/), Recharts, Sonner, `next-themes`
- **Tests**: Node.js built-in test runner (`tsx --test tests/*.test.ts`)

---

## Prerequisites

- Node.js 20.x or 22.x LTS
- `pnpm` 9+ (or `npm`)
- Managed PostgreSQL / Neon (or local Docker PostgreSQL via `docker compose up -d`)

---

## Installation & Setup

1. **Install dependencies**:
   ```bash
   pnpm install
   ```

2. **Environment Variables**:
   Copy `.env.example` to `.env` and fill in `DATABASE_URL`, `AUTH_COOKIE_SECRET`, Razorpay keys, and dev-only `SEED_*` values (never commit `.env`):
   ```bash
   cp .env.example .env
   ```

3. **Database Schema & Development Seed**:
   ```bash
   npx prisma db push
   npx prisma db seed   # Seeds users ONLY when NODE_ENV !== 'production'
   ```
   > **Note**: In production (`NODE_ENV=production`), `prisma/seed.ts` refuses/skips demo account creation. In local dev, initial `OWNER` logins with `mustChangePassword: true` force a password change on first login (`/profile/password?force=1`).

---

## Development, Testing & Verification

```bash
npm run dev                 # Start development server at http://localhost:3000
npm test                    # Run unit tests (tsx --test tests/*.test.ts)
npm run lint                # Run ESLint across repository
.\node_modules\.bin\tsc.cmd --noEmit   # Strict TypeScript verification
npm run build               # Prisma generate + Next.js production build
```

---

## System Roles & Portals

| Role | Entry Point | Default Destination | Access Scope |
| :--- | :--- | :--- | :--- |
| **`CUSTOMER`** | `/login` / `/register` | `/account` (or `callbackUrl`) | Storefront ordering, saved addresses, wishlist, live tracking (`/track/[orderNumber]`), pre-prep cancellation & receipts. Guest Checkout enabled at `/checkout`. |
| **`STAFF`** | `/staff/login` | `/staff` | POS order entry, attendance clock-in/out, Kitchen Display (`/kitchen`), and 86/out-of-stock item toggles. |
| **`MANAGER`** | `/staff/login` | `/manager` | Scoped branch operations: orders, kitchen, menu editing & photo uploads, coupons, inventory, procurement, staff, attendance, and reports. |
| **`OWNER`** | `/staff/login` | `/owner` | Cross-branch executive analytics (Recharts), branches, user/role administration, financial & P&L reports, system settings, and immutable audit logs. |

---

## Project Architecture Highlights

- **Customer Storefront (`src/app/(customer)/`)**: Homepage (`/`), dynamic branch menus (`/b/[branchSlug]/menu`), persistent cart (`/cart`), Pickup/Hostel Delivery checkout (`/checkout`), live SSE tracking (`/track/[orderNumber]`), legal/FSSAI pages (`/about`, `/contact`, `/faq`, `/privacy`, `/terms`, `/refund-policy`, `/food-safety`), and `/report-bug`.
- **Operations & KDS (`src/app/(dashboard)/`, `src/app/kitchen/`)**: Protected role workspaces with real-time SSE streams (`/api/realtime/stream`), atomic BOM inventory consumption, daily settlements, payroll, and immutable audit diffs.
- **Security Perimeter (`src/proxy.ts`, `src/lib/auth/`)**: Next.js 16 Proxy, Web Crypto HMAC-signed role cookies, dual-layer login/register throttling, honeypot traps, and server-side RBAC guards (`requireRole`, `requirePermission`, `getAuthorizedBranchScope`).

---

## Documentation

Browse the full documentation suite starting from [docs/README.md](docs/README.md):
- [Changelog](CHANGELOG.md) — Phase 1–8 Campus & Security upgrades
- [Project Context](docs/PROJECT-CONTEXT.md) · [Project Status](docs/PROJECT-STATUS.md)
- [Authentication & RBAC](docs/AUTHENTICATION.md) · [Security Architecture](docs/SECURITY.md)
- [Deployment Runbook](docs/DEPLOYMENT.md) · [User Guide](docs/USER-GUIDE.md)
- [Feature Specifications](docs/README.md#feature-specifications-docsfeatures) (23 documented modules)

# Setup, Deployment & Recovery Guide

This guide covers local development, environment configuration, Vercel/Neon production deployment, progressive feature flags, scheduled jobs, and disaster recovery for **Oven Xpress**.

---

## 1. Prerequisites & Local Setup

- **Node.js**: 20.x or 22.x LTS
- **Package Manager**: `pnpm` (configured via `packageManager` in `package.json`)
- **Database**: PostgreSQL (Neon serverless recommended, or local Docker via `docker-compose.yml`)

```bash
# 1. Install dependencies
pnpm install

# 2. Configure local environment (never commit .env)
cp .env.example .env

# 3. Apply SQL migrations and generate Prisma Client
pnpm exec prisma migrate deploy
pnpm exec prisma generate

# 4. Run dev server at http://localhost:3000
pnpm run dev
```

> **Seed Safety:** Production seed scripts are disabled/removed. Create operational staff/manager accounts via the Owner portal (`/employees` or `/users`), where temporary passwords are generated dynamically or read from `DEFAULT_EMPLOYEE_PASSWORD`.

### Verification Commands

```bash
pnpm exec prisma validate                          # Validate Prisma schema
pnpm exec tsx scripts/ci-check-secrets.ts          # CI guard: banned passwords & unguarded seeds
pnpm run lint                                      # ESLint check
pnpm exec tsc --noEmit                             # Strict TypeScript check
pnpm run build                                     # prisma generate && next build
pnpm exec tsx scripts/export-critical-data.ts --dry-run  # Dry-run offline backup exporter
```

---

## 2. Environment Variables

Configure all production secrets in **Vercel Project Settings -> Environment Variables**. Only variables prefixed with `NEXT_PUBLIC_` are exposed to browser bundles.

| Category | Variable(s) | Requirement & Notes |
| :--- | :--- | :--- |
| **Database** | `DATABASE_URL` | Required. PostgreSQL URL; **must** include `?sslmode=require` in production. |
| **App URL** | `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_NAME` | Public canonical origin (HTTPS in production) and brand title (`Oven Xpress`). |
| **Auth & Security** | `AUTH_SECRET`, `AUTH_COOKIE_SECRET` | Required (`32+` char random hex strings). `AUTH_COOKIE_SECRET` signs `ox_user_role` for `src/proxy.ts`. |
| **2FA (TOTP)** | `MFA_ENCRYPTION_KEY` | Required (`32+` char / 64-hex key) when TOTP 2FA or `MFA_REQUIRED_FOR_STAFF` is active. |
| **Rate Limit & Cache** | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Required in production for distributed sliding-window rate limits (dev falls back to in-memory). |
| **Google OAuth** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional customer social login on `/login`. |
| **Payments** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Razorpay credentials *(online payment hardening deferred at `// TODO(payments)`)*. |
| **Email (Resend)** | `RESEND_API_KEY`, `MAIL_FROM` | Transactional verification, password resets, and Nightly Owner email digests (logs to console in non-prod if unset). |
| **SMS OTP (MSG91)** | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID`, `MSG91_ORDER_ALERT_TEMPLATE_ID` | Required when `OTP_LOGIN_ENABLED=true`. **India DLT Note:** Entity + Sender ID + template approval takes **3–7 business days**. |
| **WhatsApp Outbox** | `WHATSAPP_PROVIDER` (`interakt` \| `aisensy`), `WHATSAPP_API_KEY`, `WHATSAPP_TEMPLATE_ORDER_READY`, `WHATSAPP_TEMPLATE_ORDER_CONFIRMED`, `WHATSAPP_TEMPLATE_OUT_FOR_DELIVERY`, `WHATSAPP_TEMPLATE_NIGHTLY_SUMMARY` | Required when `WHATSAPP_ALERTS_ENABLED=true` or `NIGHTLY_REPORT_ENABLED=true`. |
| **Cron / Workers** | `CRON_SECRET`, `QSTASH_URL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Secures `/api/jobs/*` endpoints via Bearer `CRON_SECRET` or signed QStash webhooks. |
| **Blob Storage** | `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER_NAME` | Private Azure container (`restaurant-files`) for avatars, receipts, menu photos, and bug screenshots (local disk fallback only in non-prod). |
| **Observability** | `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | Error tracking (PII scrubbed via `beforeSend`) and DPDP-consent-gated analytics. |
| **AI Copilot** | `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`) | Server-only credential when `AI_COPILOT_ENABLED=true`. |

---

## 3. Database Migrations & Feature Flags

### Schema Migrations (`prisma/migrations/`)
All `21` SQL migrations are additive (`00000000000000_baseline` through `20261217140000_checkout_nudge`). Never edit applied migrations or drop columns abruptly in production:
1. Validate DDL changes against a staging Neon branch (`prisma migrate diff`).
2. Deploy migrations cleanly: `pnpm exec prisma migrate deploy`.
3. Regenerate client types (`pnpm exec prisma generate`) before launching application traffic.

### Progressive Feature Flags (`SystemSetting`, Default `false`)
Manage in **Owner Settings -> Feature Flags** (`/settings`) without redeploying:
- **Customer Growth:** `OTP_LOGIN_ENABLED`, `WHATSAPP_ALERTS_ENABLED`, `LOYALTY_ENABLED`, `DAYPART_MENUS_ENABLED`, `HAPPY_HOUR_ENABLED`, `GROUP_CART_ENABLED`, `CAMPUS_PWA_ENABLED`, `CART_NUDGE_ENABLED`
- **Operations & Compliance:** `GST_INVOICES_ENABLED`, `NIGHTLY_REPORT_ENABLED`, `MFA_REQUIRED_FOR_STAFF`, `AI_COPILOT_ENABLED` (`AI_DAILY_BRANCH_BUDGET`, default `30`)

Central settings catalog spans `79` typed keys across `BUSINESS`, `BRANCH`, `ORDERS`, `INVENTORY`, `NOTIFICATIONS`, `PAYMENTS`, `EXPENSES`, `ATTENDANCE`, and `FEATURES` (`src/lib/settings/setting-definitions.ts`).

---

## 4. Production Deployment & Scheduled Jobs

### Vercel Configuration ([vercel.json](../vercel.json))
- **Install:** `pnpm install` (CI uses `pnpm install --frozen-lockfile`)
- **Build:** `prisma generate && next build`
- **CI Pipeline (`.github/workflows/ci.yml`):** Runs `prisma generate` -> `scripts/ci-check-secrets.ts` -> `pnpm run lint` -> `pnpm exec tsc --noEmit` -> `pnpm run build` on `main`.

### Cron Endpoints (`/api/jobs/*`)
All endpoints accept `Authorization: Bearer <CRON_SECRET>` or verified `Upstash-Signature`:
- `/api/jobs/notifications` *(every 1–2m)* — Processes `NotificationOutbox` WhatsApp/SMS retry queue (`1m -> 3m -> 10m -> 30m -> DEAD`).
- `/api/jobs/checkout-nudge` *(every 10m)* — Sends single unpaid-cart reminder when `CART_NUDGE_ENABLED=true` outside `22:00–08:00` IST quiet hours.
- `/api/jobs/nightly-report` *(every 15m)* — Dispatches daily Owner closing digest after `NIGHTLY_REPORT_TIME`.
- `/api/jobs/loyalty-expiry` *(daily 03:00 IST)* — Expires aged loyalty point batches.
- `/api/jobs/retention` *(daily 03:30 IST)* — Purges expired `OtpToken` rows, 90-day outbox logs, and 180-day resolved bug-report screenshots.

---

## 5. Pre-Launch Checklist & Rollback

- [ ] `NODE_ENV=production` configured; `DATABASE_URL` enforces `?sslmode=require` on a dedicated **production** Neon branch (never share with Preview).
- [ ] High-entropy `AUTH_SECRET`, `AUTH_COOKIE_SECRET`, `MFA_ENCRYPTION_KEY`, and `CRON_SECRET` configured in Vercel.
- [ ] `UPSTASH_REDIS_REST_*` and `AZURE_STORAGE_CONNECTION_STRING` set (never rely on memory/disk fallbacks in serverless prod).
- [ ] Owner initial `mustChangePassword` cleared on first login; `BUSINESS_*` legal/FSSAI/GSTIN metadata saved in Settings.
- [ ] Smoke check live URLs: `/`, `/b/fs-lpu/menu`, `/login`, `/staff/login`, `/kitchen`, `/api/realtime/stream`.

**Rollback:** Use **Vercel Dashboard -> Deployments -> Instant Rollback** (`< 30s`). For database corruption, recover via Neon Point-in-Time Recovery below rather than reverting applied migrations destructively.

---

## 6. Service Worker Caching Choice

Oven Xpress uses a lightweight custom `public/sw.js` paired with `src/app/manifest.ts` and `/sw.js` headers in `next.config.ts` (avoiding `@serwist/next` plugin overhead with Next.js 16 Turbopack). Authenticated and transactional paths (`/owner`, `/manager`, `/staff`, `/kitchen`, `/account`, `/cart`, `/checkout`, `/api/auth`, `/api/webhooks`, `/api/jobs`) strictly bypass SW caches.

---

## 7. Backup & Disaster Recovery

### Recovery Objectives (RPO & RTO)
| Failure Scenario | Target RPO | Target RTO | Mechanism |
| :--- | :--- | :--- | :--- |
| Bad SQL mutation / accidental delete | `<= 5 min` | `<= 30 min` | Neon Point-in-Time Recovery (PITR) into a new branch |
| Broken application release | `0` | `<= 5 min` | Vercel Instant Rollback |
| Offline accounting / GST tax archive | `<= 24 hrs` | `<= 60 min` | Streamed offline CSV exports (`orders`, `invoices`, `employees`, `inventory_ledger`) |
| Kitchen network drop during rush | `0` (DB intact) | Immediate | KDS local cache + exponential backoff polling + 80mm KOT thermal fallback |

### Neon PITR Scratch-Branch Restore Drill
1. Enable **>= 7-day PITR history** on Neon Launch/Scale for production `main`. Keep a separate Neon branch for Preview deploys.
2. Once monthly (off-peak before 10:30 AM or after 11:30 PM IST), create a non-destructive scratch branch at a past UTC timestamp:
   ```bash
   npx neonctl branches create \
     --project-id <NEON_PROJECT_ID> \
     --parent main \
     --name restore-drill-YYYY-MM-DD \
     --timestamp YYYY-MM-DDTHH:MM:00Z
   ```
3. Verify row counts (`Order`, `Invoice`, `Employee`, `StockTransaction`, `AuditLog`) against the scratch URL, then delete the scratch branch so storage does not accumulate. During a real incident, switch Vercel `DATABASE_URL` to the verified recovery branch and redeploy.

### Owner Offline Streaming CSV Exports
- **UI:** Log in as **OWNER** -> **Settings -> Offline Backups** (`/api/owner/backup/export?dataset=...`) to download CWE-1236 sanitized CSVs (logged to `AuditLog`).
- **CLI:**
  ```bash
  pnpm exec tsx scripts/export-critical-data.ts --dry-run
  pnpm exec tsx scripts/export-critical-data.ts --out=./backups/monthly-YYYY-MM
  ```
- **Monthly Sign-Off Checklist:** Confirm Neon PITR window >= 7 days, complete scratch drill, store encrypted offline CSV exports, verify Vercel rollback readiness, and confirm `/api/jobs/retention` cron logs show green runs.

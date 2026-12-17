# Oven Xpress — Production Deployment & Operational Runbook

## 1. System Architecture

Oven Xpress is an enterprise multi-branch restaurant operating system built with:
- **Application Framework**: Next.js 16 (App Router, Turbopack, React 19, Server Components & Server Actions)
- **Database Layer**: PostgreSQL (Neon Serverless PostgreSQL with connection pooling & SSL required)
- **ORM & Schema Engine**: Prisma ORM 6 (Prisma Client with TypeScript typings)
- **Authentication**: Stateless, secure HTTP-only encrypted session cookies with Bcrypt password hashing (12 rounds)
- **Deployment Platform**: Vercel Serverless / Edge Network (or containerized Node.js runtime)
- **Continuous Integration**: GitHub Actions automated pipeline

```
┌─────────────────────────────────────────────────────────────┐
│                      Client Browsers                        │
│            (Desktop POS, Mobile, Tablets, KDS)              │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTPS / TLS 1.3
                               ▼
┌─────────────────────────────────────────────────────────────┐
│               Vercel Edge / CDN / Proxy Gate                │
│             - Security Headers & CSRF Defense               │
│             - Route Authentication & Role Guards            │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                 Next.js 16 App Router                       │
│    - 115 App Page Routes + 40 API Route Handlers            │
│    - Server Actions with Strict Zod Validation              │
│    - Branch Scoping (`getAuthorizedBranchScope()`)          │
└──────────────────────────────┬──────────────────────────────┘
                               │ Pooled Connection (SSL)
                               ▼
┌─────────────────────────────────────────────────────────────┐
│              PostgreSQL (Managed Cloud / Neon)              │
│    - Relational Integrity & Compound Indexes                │
│    - `prisma.$transaction` for Atomic Operations            │
│    - Continuous WAL Archiving & Automated Snapshots         │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Deployment Platform & Runtime Specifications

- **Hosting Platform**: Vercel (Native Next.js integration)
- **Framework Preset**: Next.js
- **Node.js Version**: 20.x or 22.x LTS
- **Package Manager**: `pnpm` (configured via `package.json` packageManager and `pnpm-lock.yaml`)
- **Vercel Configuration (`vercel.json`)**:
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "framework": "nextjs",
    "buildCommand": "prisma generate && next build",
    "installCommand": "pnpm install"
  }
  ```

---

## 3. Build & Runtime Commands

| Operation | Command | Execution Context |
| :--- | :--- | :--- |
| **Dependency Installation** | `pnpm install --frozen-lockfile` | CI & Vercel Build Phase |
| **Prisma Generation** | `pnpm exec prisma generate` | Pre-build Hook |
| **Production Build** | `pnpm run build` (`prisma generate && next build`) | Vercel Deployment Pipeline |
| **Container Start** | `pnpm run start` (`next start`) | Standalone / Docker Node daemon |
| **Code Quality Audit** | `pnpm run lint` (`eslint .`) | Pre-deployment Gate |
| **Static Type Check** | `pnpm exec tsc --noEmit` | Pre-deployment Gate |

---

## 4. Required Environment Variables

All production environment variables must be configured directly within the deployment provider dashboard (Vercel Project Settings $\rightarrow$ Environment Variables) or secrets manager. **Never commit `.env` into Git.**

| Variable | Environment | Type | Description | Production Requirement |
| :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Server Only | Secret | PostgreSQL connection string with SSL | Managed cloud database instance (`sslmode=require`) |
| `AUTH_COOKIE_SECRET` / `AUTH_SECRET` | Server Only | Secret | 32+ character high-entropy key for sessions & signed cookies | Cryptographically generated string (`openssl rand -base64 32`) |
| `UPSTASH_REDIS_REST_URL` | Server Only | Secret | Upstash Redis REST API base URL for distributed rate limiting & cache | Required in multi-instance Vercel production |
| `UPSTASH_REDIS_REST_TOKEN` | Server Only | Secret | Upstash Redis REST bearer token | Required in multi-instance Vercel production |
| `NODE_ENV` | Server Only | String | Runtime environment mode | Must be set to `production` |
| `NEXT_PUBLIC_APP_URL` | Public / Browser | String | Canonical URL of deployed application | Production domain (e.g., `https://app.ovenxpress.com`) |
| `NEXT_PUBLIC_APP_NAME` | Public / Browser | String | Branding name | Defaults to `"Oven Xpress"` |
| `RESEND_API_KEY` | Server Only | Secret | Resend transactional email API key | Required for Email verification, resets, Nightly Digest |
| `MAIL_FROM` | Server Only | String | Sender header (`Oven Xpress <noreply@...>`) | Verified domain sender when Resend enabled |
| `MSG91_AUTH_KEY` | Server Only | Secret | MSG91 SMS Flow v5 API key | Required when `OTP_LOGIN_ENABLED=true` (India DLT approved) |
| `MSG91_TEMPLATE_ID` | Server Only | String | Approved DLT template ID for OTP/alerts | Required in production for SMS |
| `MSG91_SENDER_ID` | Server Only | String | 6-char DLT Header / Sender ID | Approved on DLT portal (3–7 business days) |
| `WHATSAPP_PROVIDER` | Server Only | String | `interakt` or `aisensy` | Required when `WHATSAPP_ALERTS_ENABLED=true` |
| `WHATSAPP_API_KEY` | Server Only | Secret | Interakt / AiSensy API credential | Required when `WHATSAPP_ALERTS_ENABLED=true` |
| `CRON_SECRET` | Server Only | Secret | Bearer token authenticating `/api/jobs/*` Vercel Cron triggers | Recommended in production |
| `QSTASH_CURRENT_SIGNING_KEY` | Server Only | Secret | Upstash QStash signature verification key | Required if using QStash webhooks |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | Server & Client | DSN | Sentry error monitoring DSN (PII scrubbed via `beforeSend`) | Optional; strongly recommended |
| `SENTRY_AUTH_TOKEN` | CI / Build | Secret | Enables CI/Vercel Sentry source-map upload | Optional for source maps |
| `NEXT_PUBLIC_POSTHOG_KEY` | Public / Browser | String | Consent-gated PostHog project key (no PII properties sent) | Optional analytics |
| `MFA_ENCRYPTION_KEY` | Server Only | Secret | 32+ char key (or 64-hex) encrypting stored TOTP secrets at rest | Required when any user enrolls 2FA |
| `GEMINI_API_KEY` | Server Only | Secret | Server-only Google Gemini API credential | Required only when `AI_COPILOT_ENABLED=true` |
| `GEMINI_MODEL` | Server Only | String | Gemini model ID (default `gemini-2.5-flash`) | Optional override |

> [!NOTE]
> **PWA Cache Choice (Task B5.3):** Oven Xpress uses a zero-plugin, hand-authored `public/sw.js` paired with `src/app/manifest.ts` and `/sw.js` security headers in `next.config.ts`, instead of `@serwist/next`, keeping Next.js 16 Turbopack builds clean and ensuring authenticated `/owner`, `/manager`, `/staff`, `/kitchen`, `/account`, `/cart`, and `/checkout` traffic strictly bypasses Service Worker caches.

### Scheduled Cron Endpoints (`/api/jobs/*`, Secured by `CRON_SECRET` or Upstash QStash)
- `/api/jobs/notifications`: Flushes WhatsApp/SMS `NotificationOutbox` retry queue (recommended: every 1–2 min).
- `/api/jobs/checkout-nudge`: Processes abandoned opt-in checkout reminders (`CART_NUDGE_ENABLED`, 22:00–08:00 IST quiet hours; recommended: every 10 min).
- `/api/jobs/nightly-report`: Dispatches Owner closing Email+WhatsApp summary after `NIGHTLY_REPORT_TIME` (recommended: every 15 min).
- `/api/jobs/loyalty-expiry`: Expires idle loyalty points after configurable months (recommended: daily 03:00 IST).
- `/api/jobs/retention`: Purges expired `OtpToken` rows, 90d sent/dead outbox rows, and 180d resolved bug-report media (recommended: daily 03:30 IST).

> [!CAUTION]
> Under no circumstances should `DATABASE_URL` or `AUTH_SECRET` be given a `NEXT_PUBLIC_` prefix. Only variables intended for public browser consumption may use `NEXT_PUBLIC_`.

---

## 5. Production Database Migration Strategy

### Migration Principles
1. **Zero Downtime**: Database changes must be non-destructive and backward-compatible with running instances.
2. **Schema Additions First**: Always deploy additive changes (new nullable columns, new tables) before deploying code that reads them.
3. **No Drop In Production**: Never issue `DROP TABLE` or `DROP COLUMN` in automated deployment scripts.

### Applied & Pending Migrations (`prisma/migrations/`)
All schema evolutions are additive SQL migrations (paired with idempotent runtime `ensure*Schema()` guards):
1. `00000000000000_baseline`
2. `20261209023905_branch_capacity_and_eta`
3. `20261209140000_session_history_timeline`
4. `20261216120000_bug_report_personal_issue`
5. `20261216153000_attendance_lunch_breaks`
6. `20261216170000_leave_requests`
7. `20261216183000_order_cancellation_requests`
8. `20261217020000_coupon_bill_fixed_type`
9. `20261217030000_otp_login_tokens`
10. `20261217040000_whatsapp_outbox_and_consent`
11. `20261217050000_gst_tax_invoices`
12. `20261217060000_qr_campaign_attribution`
13. `20261217070000_loyalty_and_referrals`
14. `20261217080000_campus_email_coupon_filter`
15. `20261217080100_campus_coupon_default_rule`
16. `20261217090000_nightly_report_runs`
17. `20261217100000_dpdp_privacy_consent`
18. `20261217110000_staff_totp_mfa`
19. `20261217120000_daypart_and_happy_hour`
20. `20261217130000_group_cart_links`
21. `20261217140000_checkout_nudge`

### Feature Flags (`SystemSetting`, All Default `false`)
Enable progressively from **Owner Settings -> Feature Flags** once external credentials are configured:
- Phase 2: `OTP_LOGIN_ENABLED`, `WHATSAPP_ALERTS_ENABLED`, `LOYALTY_ENABLED`, `NIGHTLY_REPORT_ENABLED`, `GST_INVOICES_ENABLED`
- Hardening & Phase 3: `MFA_REQUIRED_FOR_STAFF`, `DAYPART_MENUS_ENABLED`, `HAPPY_HOUR_ENABLED`, `GROUP_CART_ENABLED`, `CAMPUS_PWA_ENABLED`, `CART_NUDGE_ENABLED`, `AI_COPILOT_ENABLED` (with `AI_DAILY_BRANCH_BUDGET`, default `30`)

### Execution Sequence
1. **Review DDL Plan**: Run `pnpm exec prisma migrate diff` or validate against staging before executing against production.
2. **Apply Migration**: Run `pnpm exec prisma migrate deploy` for versioned `prisma/migrations` (or `pnpm exec prisma db push` in disposable local dev).
3. **Generate Client**: Run `pnpm exec prisma generate` to synchronize TypeScript bindings.
4. **Deploy Application**: Deploy Next.js build once database changes are verified active.

---

## 6. End-to-End Deployment Sequence

1. **Pre-Deployment Verification**:
   - Run `pnpm exec prisma validate`, security/seed guard (`pnpm exec tsx scripts/ci-check-secrets.ts`), TypeScript check (`pnpm exec tsc --noEmit`), ESLint (`pnpm run lint`), and production build (`pnpm run build`).
   - Required production secrets (configure in Vercel without committing `.env`): `DATABASE_URL`, `AUTH_SECRET`, `AUTH_COOKIE_SECRET` (for `src/proxy.ts` signed role cookies), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `NEXT_PUBLIC_APP_URL`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `AZURE_STORAGE_*` / `MFA_ENCRYPTION_KEY` / `RESEND_API_KEY` / `MSG91_*` / `WHATSAPP_*` / `GEMINI_API_KEY` / `CRON_SECRET`.
   - Note: `tests/`, `e2e/`, `playwright.config.ts`, `loadtest/`, `test-results/`, and `playwright-report/` were removed after final verification (`219/219` unit tests passed, `5` E2E smoke tests passed + `1` skipped live-DB E2E). See `CHANGELOG.md`.
2. **Git Release Tagging**:
   - Commit all audited code to `main`.
   - Tag release: `git tag -a v1.0.0-prod -m "Production Launch v1.0.0"`.
   - Push to GitHub: `git push origin main --tags`.
3. **CI/CD Execution**:
   - GitHub Actions workflow (`.github/workflows/ci.yml`) executes automated linting, type checks, and build test.
4. **Vercel Production Deployment**:
   - Vercel detects merge to `main`.
   - Executes install command: `pnpm install`.
   - Executes build command: `prisma generate && next build`.
   - Deploys optimized static and dynamic serverless lambdas.
5. **Post-Deployment Smoke Verification**:
   - Execute the operational & storefront smoke test checklist ([PRODUCTION-CHECKLIST.md](./PRODUCTION-CHECKLIST.md)), including `/b/fs-lpu/menu`, `/login`, `/staff/login`, `/api/webhooks/razorpay`, and `/api/realtime/stream`.

---

## 7. Rollback Procedures

### Application Rollback
In the event of an unexpected runtime failure after deployment:
1. Navigate to the **Vercel Dashboard $\rightarrow$ Deployments**.
2. Locate the previous stable production deployment.
3. Click the options menu (`...`) $\rightarrow$ **Instant Rollback**.
4. Traffic is immediately redirected to the previous build without rebuilding (effective within $< 30$ seconds).

### Database Rollback Strategy
> [!WARNING]
> Do NOT blindly attempt to reverse database schema changes. Data written during the failed release could be corrupted or lost if columns are abruptly removed.

- **Safe Rollback Protocol**:
  1. If the previous application code is backward-compatible with the schema additions, complete the application rollback first.
  2. If data corruption occurred, restore the database from the automated pre-deployment snapshot via the database provider management console (Neon Point-in-Time Recovery).
  3. Quarantine and audit affected transactional records via `/audit-logs`.

---

## 8. Post-Deployment Verification

Upon successful deployment to production:
1. Verify HTTPS and SSL certificate validity at the production domain.
2. Confirm session cookie attributes: `HttpOnly`, `Secure`, `SameSite=Lax`.
3. Test Owner login at `/login`.
4. Verify multi-branch metrics render correctly on `/dashboard`.
5. Confirm that changing an operational setting on `/settings` persists and produces a recorded event on `/audit-logs`.

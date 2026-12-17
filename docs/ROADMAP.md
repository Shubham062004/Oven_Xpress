# Product & Engineering Roadmap

Concise status of delivered capabilities, active payment boundary, upcoming backlog, and operating benchmarks for **Oven Xpress** (`Food Square, LPU`).

---

## 1. Delivered Phases (Complete)

- **Core Storefront & Multi-Branch ERP:** 4-role architecture (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`), whole-rupee INR catalog (`33+` campus items), Pickup vs Hostel Delivery toggle, `Asia/Kolkata` branch hours, inventory double-entry ledger, supplier POs, 4-punch attendance + leave workflow, expenses, payroll, reviews, and immutable `AuditLog`.
- **Phase 1 — MVP Polish & Rush Reliability:** Cached public storefront routes (`branches` / `menu:<slug>` cache tags), Upstash Redis distributed rate limiting, 5s ETag KDS polling, server-authoritative coupon math, atomic locked BOM deduction inside KDS `Start Preparing`, `mustChangePassword` enforcement across operational roles, and Staff confidential bug threads.
- **Phase 2 — Campus Growth & Trust Loop:** Resend transactional emails, Business FSSAI/GSTIN legal sync, Customer Phone OTP (`OTP_LOGIN_ENABLED`), WhatsApp/SMS `NotificationOutbox` alerts, counter QR pickup handover (`/orders/pickup`), FY sequential GST Tax Invoices + CSV exports, Loyalty & Referrals engine, `VERIFIED_CAMPUS_EMAIL` promos, Hostel UTM QR posters, and Owner Nightly Digest.
- **Hardening Block H & Phase 3 Scale:** India DPDP 2023 consent/portability/anonymization (`/account/privacy`), TOTP 2FA + backup codes, Neon PITR + streaming offline CSV exports, KDS offline backoff + 80mm KOT batch printing, Profit Margin & Cohort Retention reporting (`/reports/margins`), IST Day-Part Menus + Happy Hour, Group Carts (`/g/[code]`), Campus PWA (`public/sw.js`), Checkout Nudges, Gemini Flash Co-Pilot, and Role Permission Matrix.

*(All new Phase 2/3 growth toggles remain safely disabled behind `SystemSetting` flags until enabled in Owner Settings.)*

---

## 2. Active Priority Next Milestone: Payments Hardening (`// TODO(payments)`)

Online payment files were intentionally held out of scope during Phases 1–3 and marked cleanly with `// TODO(payments)`:
1. Allowlist Razorpay checkout origins cleanly in `next.config.ts` CSP if required by latest SDK frames.
2. Harden `verifyRazorpayPaymentAction()` and webhook handlers (`/api/webhooks/razorpay`) against mock tokens, ensure idempotent capture updates, and trigger `GST Invoice` + `Loyalty` + `Order Confirmed` alerts strictly upon confirmed capture.
3. Automate pre-prep partial/full Razorpay refunds on verified customer/manager cancellations with reconciliation sync.

---

## 3. Near-Term Engineering & Ops Backlog

| Priority | Item | Scope & Notes |
| :---: | :--- | :--- |
| **P1** | Code Modularization & Secret Fallback Cleanup | Split oversized `actions.ts` / `*-client.tsx` files (>1,200 lines), consolidate duplicated formatters/magic-byte validators, and enforce strict `AUTH_COOKIE_SECRET` without dev string fallbacks in prod paths. |
| **P1** | Real-Time Push Upgrade (Optional) | Replace or supplement 5s ETag polling with Pusher/Ably or Upstash Redis Pub/Sub if multi-kitchen concurrency demands `<1s` KDS push. |
| **P2** | WhatsApp Delivery Telemetry | Ingest Interakt/AiSensy delivery/read webhook callbacks onto `NotificationOutbox` rows for failed-ping visibility. |
| **P2** | Coupon/Menu Bulk Importer | CSV import/update helpers with strict Zod preview for multi-branch expansion beyond LPU. |

---

## 4. Target Architecture & Small-Scale Campus Benchmarks

- **Runtime Topology:** `Browser / Campus PWA` -> `Vercel Edge & src/proxy.ts` -> `Next.js 16 Server Components & Actions` -> `Neon PostgreSQL` (ACID + advisory locks) + `Upstash Redis/QStash` (rate limits, cache, scheduled jobs) + `Azure Blob Storage` (private media) + `Resend / MSG91 / WhatsApp / Sentry`.
- **Target Campus KPIs (`fs-lpu`):** Median kitchen prep `<= 14 min` (`readyAt - preparingAt`); counter pickup wait `<= 5 min`; 30-day repeat student rate `>= 35%`; food cost `% <= 35%` via `/reports/margins`.
- **Estimated Monthly Stack Cost (2,000–4,000 orders/mo):** ~**₹1,050 – ₹6,550 / month** fixed (Vercel + Neon + Upstash + Azure Blob + Resend + MSG91/WhatsApp utility fees) plus standard Razorpay MDR on online volume.

### Deliberately Deferred ("Do Not Build Yet")
- Native iOS/Android apps (responsive PWA + WhatsApp alerts deliver ~95% value without store overhead).
- Stored-value closed-loop wallet (triggers RBI PPI compliance; Loyalty Points achieves retention without regulatory burden).
- Conversational AI ordering bot or ML demand forecasting (search/veg filters + 28-day rolling averages convert better at 1–3 campus outlets).
- Third-party courier dispatch inside campus (`CR-01` deferred; external riders cannot easily enter internal LPU hostel corridors).

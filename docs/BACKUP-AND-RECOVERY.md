# Backup and Disaster Recovery Runbook — Oven Xpress

This runbook documents the actual backup and recovery procedures for **Oven Xpress** using existing platform infrastructure (Neon PostgreSQL, Vercel deployments, Azure Blob Storage, and local/offline CSV backups). It makes no assumptions about external backup tools or scripts not present in this repository.

---

## 1. Recovery Objectives (RPO & RTO)

| Failure Scenario | Target RPO (Max Data Loss) | Target RTO (Max Downtime) | Primary Recovery Mechanism |
| --- | --- | --- | --- |
| Accidental SQL update/delete or bad migration on Neon | `<= 5 minutes` (with Neon PITR enabled) | `<= 30 minutes` | Neon Point-in-Time Recovery (PITR) into a new branch + swap `DATABASE_URL` |
| Broken application release on Vercel | `0` (database unaffected) | `<= 5 minutes` | Vercel Instant Rollback to previous promoted deployment |
| Local laptop/POS offline export archive | `<= 24 hours` (daily/monthly export cadence) | `<= 60 minutes` (accounting & tax continuity) | Streamed offline CSV exports (`orders`, `invoices`, `employees`, `inventory_ledger`) |
| Single kitchen device offline or SSE/polling outage | `0` (orders live in Neon) | Immediate operational continuity | KDS Offline Cache + 1-click 80mm KOT paper fallback |

---

## 2. Neon PostgreSQL Point-in-Time Recovery (PITR) Settings

Oven Xpress runs **Prisma 6 on Neon PostgreSQL**. Neon continuously retains Write-Ahead Log (WAL) history up to your plan's restore window so you can branch or restore to any second within that window without manual `pg_dump` locks during rush hour.

### Required Neon Console Verification & Configuration
1. Open the **Neon Console** -> select your **Oven Xpress** project -> **Settings** -> **Storage / History Retention**.
2. Confirm **History Retention (PITR window)**:
   - **Neon Free tier**: limited short retention (verify exact hours in Console — typically 6–24h; **not recommended for live financial records**).
   - **Neon Launch plan**: configure **7 days** of PITR history retention (recommended minimum for launch).
   - **Neon Scale plan**: configure up to **14–30 days** if extended audit recovery windows are required.
3. Keep separate branches in Neon:
   - `main` (or `production`) — connected exclusively to Vercel **Production** environment variables.
   - `staging` / `preview` — connected to Vercel **Preview** deployments (never point Preview at production `main`).
4. Confirm SSL is enforced (`sslmode=require`) on every connection string, matching `src/lib/security/env-validation.ts`.

> **What Neon PITR does NOT back up:**
> - **Vercel Environment Variables** (`AUTH_SECRET`, `MFA_ENCRYPTION_KEY`, `OTP_HMAC_SECRET`, API keys) — keep an encrypted offline copy in a team password manager.
> - **Azure Blob Storage** (staff avatars and bug-report screenshots) — enable soft-delete / versioning directly in the Azure Storage Account Portal if screenshot retention beyond DB records is required.
> - **Upstash Redis** — only stores ephemeral sliding-window rate-limit counters; safe to reset on recovery.

---

## 3. Step-by-Step Restore Drill (Into a Scratch Branch)

Perform this non-destructive drill **once a month** (during off-peak hours, e.g., before 10:30 AM IST or after 11:30 PM IST). Never restore directly over production `main` before verifying data in a scratch branch.

### Option A: Using Neon Console (GUI)
1. Sign in to **Neon Console** -> **Branches** -> **Create branch**.
2. **Parent branch:** Select `main` (production).
3. **Name:** Enter `restore-drill-YYYY-MM-DD` (e.g., `restore-drill-2026-12-17`).
4. **Data inclusion -> Past state / Timestamp:** Choose a specific UTC/IST timestamp (e.g., 15 minutes before the drill, or right before a simulated mistake).
5. Click **Create branch** and copy the pooled & direct connection strings for `restore-drill-YYYY-MM-DD`.

### Option B: Using Neon CLI (`neonctl`)
```bash
# Authenticate once if not already logged in
npx neonctl auth

# List recent branches and confirm exact project ID
npx neonctl branches list --project-id <NEON_PROJECT_ID>

# Create a scratch restore branch at an exact ISO-8601 timestamp (convert IST UTC+05:30 to UTC Z)
npx neonctl branches create \
  --project-id <NEON_PROJECT_ID> \
  --parent main \
  --name restore-drill-2026-12-17 \
  --timestamp 2026-12-17T06:00:00Z

# Fetch the temporary connection string for verification
npx neonctl connection-string restore-drill-2026-12-17 --project-id <NEON_PROJECT_ID>
```

### Verification Against the Scratch Branch
1. Temporarily run verification **against the scratch URL only** (never export `DATABASE_URL` globally over a live prod shell):
   ```powershell
   # Windows PowerShell temporary verification (scoped to single process or test shell)
   $env:SCRATCH_DATABASE_URL = "<scratch-connection-string>"
   ```
   Run a read-only SQL/Prisma row check on `Order`, `Invoice`, `Employee`, `StockTransaction`, and `AuditLog` timestamps to confirm expected orders and invoices up to the target timestamp are intact.
2. Optionally boot a local dev server pointed at the scratch branch and log in as Owner to inspect `/orders`, `/reports`, and `/inventory`.
3. **Production cutover (ONLY during a real incident after verifying scratch integrity):**
   - Option 1 (Preferred in Neon): Create branch `recovery-YYYYMMDD-HHmm` at the clean timestamp, verify `prisma migrate status`, update Vercel `DATABASE_URL` & `DIRECT_URL` env vars to the verified recovery branch, and **Redeploy** Vercel Production.
   - Option 2: Neon **Branch Restore** (`main` <- timestamp) *only after* putting the storefront in maintenance or halting writes, because direct restore rewrites `main` in place and creates an automatic `main (backup)` branch.
4. **Cleanup after drill:** Delete `restore-drill-YYYY-MM-DD` from Neon Console -> **Branches** -> **Delete** so storage costs do not accumulate.

---

## 4. Offline Critical CSV Exports (Owner-Triggered, Streamed)

For accounting continuity, GST filing archives, and offline cold copies, the Owner can stream **Orders**, **GST Invoices**, **Employees**, and **Inventory Stock Ledgers** without loading full tables into memory. All exports use cursor pagination (`250` rows per batch) and CWE-1236 CSV formula sanitization (`sanitizeCsvCell`).

### Method 1: Owner Dashboard UI (No CLI Needed)
1. Log in as **OWNER** -> open **Settings** -> **Offline Backups** in the left navigation.
2. Optionally choose a branch (or leave **"All Branches (Global View)"** selected).
3. Click **Download CSV** on any dataset:
   - Orders & Totals (`/api/owner/backup/export?dataset=orders`)
   - GST Tax Invoices (`/api/owner/backup/export?dataset=invoices`)
   - Employees Roster (`/api/owner/backup/export?dataset=employees`)
   - Inventory Stock Ledger (`/api/owner/backup/export?dataset=inventory_ledger`)
4. Save the downloaded CSVs into an encrypted drive or password-protected offline archive. Every export is logged in `AuditLog`.

### Method 2: Streaming CLI Script (`scripts/export-critical-data.ts`)
Runs directly against the configured `DATABASE_URL` using Prisma cursor pagination + Node `WriteStream` backpressure (`backups/` is gitignored):

```bash
# Dry run first: verifies active OWNER account and counts rows without writing files
pnpm exec tsx scripts/export-critical-data.ts --dry-run

# Stream all 4 datasets into ./backups/export-YYYY-MM-DDTHH-mm-ss/
pnpm exec tsx scripts/export-critical-data.ts

# Custom output directory or specific datasets/branch
pnpm exec tsx scripts/export-critical-data.ts --out=./backups/monthly-2026-12 --datasets=orders,invoices --branch=<branchId>
```

---

## 5. Monthly Backup & Recovery Checklist

Complete on the **1st Monday of every month** (Owner or designated technical lead):

- [ ] **Verify Neon PITR Window:** Confirm Neon Console shows active >=7-day history retention and zero storage quota warnings.
- [ ] **Execute Scratch Restore Drill:** Branch `main` at a timestamp from 1 hour earlier into `restore-drill-YYYY-MM`, confirm latest orders/invoices match live expectations, then delete the scratch branch.
- [ ] **Run Streaming Offline CSV Backup:** Export `orders`, `invoices`, `employees`, and `inventory_ledger` via Owner **Settings -> Offline Backups** or `scripts/export-critical-data.ts` and move files to encrypted offline storage.
- [ ] **Verify Vercel Rollback Readiness:** Confirm the current Production deployment in Vercel has a clean green build and valid env vars (`AUTH_SECRET`, `MFA_ENCRYPTION_KEY`, `CRON_SECRET`, `DATABASE_URL`).
- [ ] **Confirm Automated Retention Cron:** Check Vercel Cron logs for `/api/jobs/retention` to confirm expired `OtpToken` and old `NotificationOutbox` cleanup completed without errors.
- [ ] **Record Drill Sign-off:** Log drill date, Neon scratch branch timestamp checked, offline backup hash/file count, and operator name below or in internal operations log.

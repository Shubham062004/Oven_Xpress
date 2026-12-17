# AI Engineering Prompts

Concise, project-calibrated prompt templates for working on **Oven Xpress** (`Next.js 16`, `React 19`, `Prisma 6`, `Tailwind v4`, `shadcn/ui`, `pnpm`).

---

## 1. Feature / Server Action Implementation

```markdown
Implement [Feature Name] in Oven Xpress.

Stack & Conventions:
- Next.js 16 App Router (Server Components default; 'use client' only where interactive)
- Prisma 6 (`src/lib/db/prisma.ts`) on Neon PostgreSQL, whole-rupee Int INR (`formatCurrency`)
- Asia/Kolkata (`IST`) timezone calculations via existing date helpers

Security & Integrity Requirements:
- Validate all payloads with Zod schemas
- Authenticate & authorize via `requirePermission()` / `requireRole()` + `getAuthorizedBranchScope()` + `isBranchAuthorized()`
- Wrap multi-step state + stock/financial writes in `prisma.$transaction`
- Log critical state transitions to `AuditLog` (never store secrets or raw PII)
- Call `revalidatePath` / `revalidateTag` for affected cached storefront/admin routes
- Keep `// TODO(payments)` Razorpay files untouched unless explicitly in scope

Deliverables:
- Files changed, edge cases handled (loading/empty/error), and verification output (`lint`, `tsc --noEmit`, `build`).
```

---

## 2. Prisma Schema & Additive Migration

```markdown
Design an additive Prisma schema change for [Model / Capability] in `prisma/schema.prisma`.

Constraints:
- Additive only: never drop live production columns/tables or edit previously applied migrations under `prisma/migrations/`
- Add appropriate `@@index` constraints for `branchId`, status, and date filters
- Use Postgres `pg_advisory_xact_lock` via tagged `$executeRaw` for sequential document numbers
- Feature-gate new user-facing behavior behind a typed `SystemSetting` boolean flag (default `false`) in `src/lib/settings/setting-definitions.ts`
```

---

## 3. Bug Fix & Root-Cause Analysis

```markdown
Investigate and fix [Bug Symptom] in Oven Xpress.

Reproduction:
- Portal / Route: [e.g. /kitchen, /b/fs-lpu/menu, /owner/coupons]
- Role & Viewport: [OWNER | MANAGER | STAFF | CUSTOMER, mobile/desktop]
- Observed vs Expected behavior: [...]

Instructions:
1. Trace server action / API route, client state, and cache invalidation path first.
2. Fix the root cause cleanly without breaking existing URLs, behavior, or `// TODO(payments)` boundaries.
3. Verify light/dark theme tokens, 0 TypeScript errors, and production build.
```

---

## 4. Security & Branch-Isolation Audit

```markdown
Audit [Module / Endpoint / Action] for security & tenancy flaws.

Check against Oven Xpress standards:
- Role boundary enforced in both `src/proxy.ts` and server action / route handler (`OWNER`, `MANAGER`, `STAFF`, `CUSTOMER`)
- Branch ID tampering neutralized (`getAuthorizedBranchScope` ignores forged client `branchId`)
- Uploaded files check magic bytes, file size limits, and sanitized keys
- Server recomputes prices, taxes, coupons, and loyalty deductions authoritatively
- Logs & audit entries mask PII (`maskEmail`, `maskPhone`, `sanitizeAuditData`)
- No hardcoded fallback secrets in production paths; no `NEXT_PUBLIC_` server secrets
```

---

## 5. Pre-Commit Verification Gate

Run cleanly before every push:

```bash
pnpm exec prisma validate
pnpm exec tsx scripts/ci-check-secrets.ts
pnpm run lint
pnpm exec tsc --noEmit
pnpm run build
```

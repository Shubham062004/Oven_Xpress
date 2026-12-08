# Bug Reports & Issue Feedback

## Purpose

Allows customers and guests to report technical bugs, checkout glitches, or UI issues via `/report-bug`, while providing Owners a triaged queue (`/owner/bug-reports` / `/bug-reports`) with diagnostic metadata and optional screenshots.

---

## 1. Endpoints & Access Control

- **Public Submission Form**: `/report-bug` (`src/components/customer/report-bug-form.tsx`) -> Server Action `submitBugReportAction` and `POST /api/bug-reports`.
- **Owner Management Console**: `/owner/bug-reports`, `/owner/bug-reports/[id]`, `/bug-reports` (`requireRole`/operational layout enforced; `GET /api/bug-reports` restricted strictly to `OWNER`, returning HTTP `403` for non-owners).

---

## 2. Anti-Abuse & Privacy Safeguards

- **Honeypot Protection**: Hidden `website` / `HONEYPOT_FIELD_NAME` inputs reject automated bots cleanly on both form action and API route.
- **Rate Limiting**: `checkRateLimit('bug-report:<ip>', 5 req / 15 min)` prevents spam flooding.
- **Screenshot Validation**: Optional up to 5MB PNG/JPG/WEBP stored via private blob/local fallback (`saveBugReportScreenshot`) and served at `/api/uploads/bug-reports/[filename]`.
- **Error Sanitization**: Unhandled 500 errors return generic safe messages and log internally — stack traces and Prisma internals are never returned to public callers.

---

## 3. Data Model (`BugReport`)

Generates idempotent report IDs (`BUG-YYYYMMDD-XXXX`) tracking `category` (`LOGIN_REGISTRATION`, `MENU`, `CART`, `CHECKOUT_PAYMENT`, `ORDER_TRACKING`, `ACCOUNT`, `UI_DISPLAY`, `OTHER`), `status` (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`), browser viewport/device metadata, reporter details, resolution notes, and triggers an `OWNER`-only notification upon submission.

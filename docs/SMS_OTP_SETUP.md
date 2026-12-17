# Phone OTP Login & India DLT SMS Setup

Oven Xpress supports passwordless 6-digit SMS OTP sign-in and account creation for **Customers only**. Staff, Branch Managers, and Owners continue signing in strictly via email and password.

## 1. India Telecom DLT Requirement (Important)
Under TRAI's DLT (Distributed Ledger Technology) regulations in India:
- Register your business **Entity ID**, **6-character Header / Sender ID** (e.g. `OVENXP`), and **SMS Content Template** (for OTP login) on a DLT portal (Jio, Airtel, Vilpower, or BSNL).
- DLT entity + template approval typically takes **3 to 7 business days**.
- Do not enable `OTP_LOGIN_ENABLED` in production until your MSG91 template ID is approved and linked to your DLT Entity ID.

## 2. Environment Variables
Set these variables in `.env` (local) and Vercel Project Environment Variables (production):
```env
MSG91_AUTH_KEY="your-msg91-authkey"
MSG91_TEMPLATE_ID="your-dlt-approved-template-id"
MSG91_SENDER_ID="OVENXP"
```

## 3. Enabling the Feature Flag
1. Sign in as **Owner** (`/owner` -> `/settings`).
2. Open the **Feature Flags** category.
3. Toggle **Phone OTP Customer Login (`OTP_LOGIN_ENABLED`)** to `true`.
4. Leave `false` during local dev without MSG91 — or set `true` locally when `NODE_ENV !== 'production'` to test OTP codes printed in the server console (never sent or exposed to clients in production).

## 4. Security Controls Built In
- **Customer-Only Enforcement:** Requests for phone numbers belonging to `STAFF`, `MANAGER`, or `OWNER` accounts silently avoid sending an OTP and return a generic response so no account role is leaked. Verification rejects non-customer accounts.
- **Throttling & Brute-Force Protection:** Max **3 OTP requests per phone per 15 minutes**, **30s resend cooldown**, per-IP rate limiting, **5-minute TTL**, max **5 attempts per code**, and constant-time HMAC-SHA256 verification.
- **Replay Protection:** Single atomic conditional DB update (`verifiedAt IS NULL`) prevents concurrent double-use of an OTP.

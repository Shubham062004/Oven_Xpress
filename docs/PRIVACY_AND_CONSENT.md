# Privacy, Consent & Data Retention (India DPDP Act 2023)

Oven Xpress implements consent management, self-service data portability, anonymizing account erasure, and automated PII retention cleanup aligned with India's Digital Personal Data Protection Act, 2023.

## 1. Consent Purposes (`ConsentLog`)
Stored in PostgreSQL (`ConsentLog` model via migration `20261217100000_dpdp_privacy_consent`) with versioned timestamps (`grantedAt`, `withdrawnAt`):
- `ESSENTIAL` — Always active for `ox_session`, CSRF safety, shopping cart, and counter pickup verification.
- `ANALYTICS` — Gates client analytics (`ox_consent_analytics`); zero analytics events transmit before explicit grant.
- `WHATSAPP_UPDATES` — Default OFF; synced with `User.whatsappOptIn` at checkout, profile, and `/account/privacy`.
- `MARKETING` — Optional promotional/campaign consent.

## 2. Customer Self-Service (`/account/privacy`)
- **Download My Data (JSON):** Generates a full JSON export of customer profile, addresses, orders, reviews, loyalty ledger, and consent timestamps (`PRIVACY_DATA_EXPORTED` audit log).
- **Delete & Anonymize Account:** Requires explicit `DELETE MY ACCOUNT` confirmation. Strips PII from `User`, `Customer`, `Order`, `CouponUsage`, and `Invoice.buyerName`, revokes sessions/tokens/wishlist, while preserving `Order` totals and `Invoice` rows required for Indian GST tax accounting (`PRIVACY_ACCOUNT_DELETED` audit log).

## 3. Automated Data Retention Cron (`/api/jobs/retention`)
Protected by `CRON_SECRET` Bearer auth or Upstash QStash HMAC signature:
- Purges expired `OtpToken` rows (`expiresAt < now`).
- Purges `NotificationOutbox` logs older than **90 days**.
- Deletes uploaded `BugReport` screenshots older than **180 days** from Azure Blob / local uploads while preserving ticket audit rows.

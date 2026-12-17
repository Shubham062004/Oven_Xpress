# Staff & Management Two-Factor Authentication (TOTP 2FA)

Oven Xpress supports RFC 6238 TOTP Two-Factor Authentication for operational staff (`OWNER`, `MANAGER`, and optional `STAFF`).

## 1. Environment & Feature Flag
- `MFA_ENCRYPTION_KEY`: 32+ character server secret in Vercel Environment Variables used for AES-256-GCM encryption of TOTP secrets at rest.
- `MFA_REQUIRED_FOR_STAFF` (`SystemSetting`, default `false`): When `true`, `OWNER` and `MANAGER` users without 2FA are automatically redirected to `/[role]/profile?tab=security&enrollMfa=1` after login until enrolled. `STAFF` enrollment remains optional.

## 2. Enrollment & Backup Codes
1. Open **Profile → Password & Security → Two-Factor Authentication (TOTP 2FA)**.
2. Click **Set Up Authenticator 2FA** to render the QR code (`otpauth://totp/Oven%20Xpress:...`) and manual Base32 secret.
3. Scan with Google Authenticator, Authy, or 1Password, and confirm with a 6-digit code.
4. Copy or save the **10 single-use backup codes** displayed once upon activation (stored as salted HMAC-SHA256 hashes).

## 3. Login & Recovery
- After password login succeeds on `/staff/login` or `/login`, a 5-minute signed `ox_mfa_challenge` cookie prompts for a 6-digit TOTP token or 8-character single-use backup code (rate-limited at 6 attempts / 15 min).
- If a Manager loses both their phone and backup codes, the Owner can open **System Users → [Manager] → Reset 2FA** (`MFA_RESET_BY_OWNER` audit log + active session revocation).

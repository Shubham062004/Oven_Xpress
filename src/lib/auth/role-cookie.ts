/**
 * Edge- & Node-compatible HMAC-SHA256 signing helper for ox_user_role cookie.
 * Prevents tampering with role routing hints on incoming requests.
 */

const VALID_ROLES = new Set(['owner', 'manager', 'staff', 'customer']);

let warnedMissingCookieSecret = false;

function getCookieSecret(): string {
  const secret =
    process.env.AUTH_COOKIE_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    '';

  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    if (!warnedMissingCookieSecret && process.env.NEXT_PHASE !== 'phase-production-build') {
      warnedMissingCookieSecret = true;
      console.warn(
        '[SECURITY][RoleCookie] AUTH_COOKIE_SECRET / SESSION_SECRET is unset in production; configure a dedicated secret env var.'
      );
    }
    // Fallback deterministic runtime key per process if env var is omitted
    return `ox-prod-${process.env.VERCEL_PROJECT_ID || process.env.DATABASE_URL?.slice(-16) || 'session-key'}`;
  }
  return 'ox-dev-role-cookie-signing-key';
}

async function computeHmacHex(payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(getCookieSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signRoleCookieValue(roleName: string): Promise<string> {
  const normalized = roleName.trim().toLowerCase();
  const safeRole = VALID_ROLES.has(normalized) ? normalized : 'customer';
  const sig = await computeHmacHex(safeRole);
  return `${safeRole}.${sig}`;
}

export async function verifyRoleCookieValue(
  rawCookie?: string | null
): Promise<'owner' | 'manager' | 'staff' | 'customer' | null> {
  if (!rawCookie) return null;
  const parts = rawCookie.split('.');
  if (parts.length !== 2) return null;

  const [rolePart, sigPart] = parts;
  const normalized = rolePart.trim().toLowerCase();
  if (!VALID_ROLES.has(normalized)) return null;

  const expectedSig = await computeHmacHex(normalized);
  if (!constantTimeEqual(sigPart, expectedSig)) return null;

  return normalized as 'owner' | 'manager' | 'staff' | 'customer';
}

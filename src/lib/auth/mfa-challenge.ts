import crypto from 'crypto';

export const MFA_CHALLENGE_COOKIE_NAME = 'ox_mfa_challenge';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface MfaChallengePayload {
  userId: string;
  portal: 'customer' | 'staff';
  callbackUrl: string;
  exp: number;
}

function getChallengeSigningSecret(): string {
  const s =
    process.env.MFA_ENCRYPTION_KEY?.trim() ||
    process.env.AUTH_COOKIE_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim();
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MFA signing secret missing in production.');
  }
  return 'dev-only-oven-xpress-mfa-challenge-secret';
}

export function signMfaChallengeToken(payload: {
  userId: string;
  portal: 'customer' | 'staff';
  callbackUrl: string;
  nowMs?: number;
}): string {
  const body: MfaChallengePayload = {
    userId: payload.userId,
    portal: payload.portal,
    callbackUrl: payload.callbackUrl,
    exp: (payload.nowMs ?? Date.now()) + CHALLENGE_TTL_MS,
  };
  const data = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getChallengeSigningSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyMfaChallengeToken(
  token?: string | null,
  nowMs: number = Date.now()
): MfaChallengePayload | null {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getChallengeSigningSecret())
    .update(data)
    .digest('base64url');

  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(data, 'base64url').toString('utf8')
    ) as MfaChallengePayload;
    if (!parsed.userId || typeof parsed.exp !== 'number' || nowMs > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

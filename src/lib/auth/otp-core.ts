import crypto from 'crypto';

export const OTP_LENGTH = 6;
export const OTP_EXPIRY_SECONDS = 300; // 5 minutes
export const OTP_EXPIRY_MS = OTP_EXPIRY_SECONDS * 1000;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;
export const OTP_RESEND_COOLDOWN_MS = OTP_RESEND_COOLDOWN_SECONDS * 1000;
export const OTP_MAX_REQUESTS_PER_WINDOW = 3;
export const OTP_REQUEST_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_MAX_VERIFY_ATTEMPTS = 5;

const DUMMY_OTP_HASH =
  '00000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000';

export function generateNumericOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashOtpIdentifier(value: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

export function hashOtpCode(otp: string, secret: string, saltHex?: string): string {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHmac('sha256', secret).update(`${salt}:${otp}`).digest('hex');
  return `${salt}:${digest}`;
}

export function verifyOtpHash(otp: string, storedHash: string, secret: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    // Perform a dummy fixed-length timing-safe check to minimize timing discrepancy
    const a = Buffer.alloc(32);
    const b = Buffer.alloc(32, 1);
    crypto.timingSafeEqual(a, b);
    return false;
  }

  const [salt, storedDigestHex] = parts;
  if (!salt || !storedDigestHex) {
    const a = Buffer.alloc(32);
    const b = Buffer.alloc(32, 1);
    crypto.timingSafeEqual(a, b);
    return false;
  }

  const computedDigest = crypto.createHmac('sha256', secret).update(`${salt}:${otp}`).digest();
  const storedDigest = Buffer.from(storedDigestHex, 'hex');

  if (storedDigest.length !== computedDigest.length) {
    const fallback = Buffer.alloc(computedDigest.length);
    crypto.timingSafeEqual(computedDigest, fallback);
    return false;
  }

  return crypto.timingSafeEqual(computedDigest, storedDigest);
}

export function checkOtpRequestThrottle(params: {
  recentCountInWindow: number;
  latestCreatedAt?: Date | null;
  now: Date;
}): { allowed: boolean; reason?: 'WINDOW_LIMIT' | 'COOLDOWN'; retryAfterSeconds?: number; error?: string } {
  if (params.recentCountInWindow >= OTP_MAX_REQUESTS_PER_WINDOW) {
    return {
      allowed: false,
      reason: 'WINDOW_LIMIT',
      retryAfterSeconds: Math.ceil(OTP_REQUEST_WINDOW_MS / 1000),
      error: 'Too many OTP requests for this mobile number. Please try again after 15 minutes.',
    };
  }

  if (params.latestCreatedAt) {
    const elapsedMs = params.now.getTime() - params.latestCreatedAt.getTime();
    if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000)
      );
      return {
        allowed: false,
        reason: 'COOLDOWN',
        retryAfterSeconds,
        error: `Please wait ${retryAfterSeconds}s before requesting a new code.`,
      };
    }
  }

  return { allowed: true };
}

export type OtpVerificationFailureReason =
  | 'INVALID_FORMAT'
  | 'NOT_FOUND'
  | 'REPLAYED'
  | 'EXPIRED'
  | 'MAX_ATTEMPTS'
  | 'MISMATCH'
  | 'ROLE_RESTRICTED'
  | 'ACCOUNT_INACTIVE';

export interface OtpTokenSnapshot {
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  verifiedAt: Date | null;
}

export type OtpVerificationEvaluation =
  | { valid: true }
  | {
      valid: false;
      reason: OtpVerificationFailureReason;
      incrementAttempt?: boolean;
      error: string;
    };

export function evaluateOtpAttempt(params: {
  otp: string;
  token: OtpTokenSnapshot | null;
  userRoleName?: string | null;
  userIsActive?: boolean;
  now: Date;
  secret: string;
}): OtpVerificationEvaluation {
  const cleanOtp = params.otp.trim();

  if (!/^\d{6}$/.test(cleanOtp)) {
    verifyOtpHash('000000', DUMMY_OTP_HASH, params.secret);
    return {
      valid: false,
      reason: 'INVALID_FORMAT',
      error: 'Please enter a valid 6-digit verification code.',
    };
  }

  const token = params.token;
  if (!token) {
    verifyOtpHash(cleanOtp, DUMMY_OTP_HASH, params.secret);
    return {
      valid: false,
      reason: 'NOT_FOUND',
      error: 'Invalid or expired verification code. Please request a new OTP.',
    };
  }

  if (token.verifiedAt !== null) {
    verifyOtpHash(cleanOtp, token.otpHash, params.secret);
    return {
      valid: false,
      reason: 'REPLAYED',
      error: 'Invalid or expired verification code. Please request a new OTP.',
    };
  }

  if (token.expiresAt.getTime() <= params.now.getTime()) {
    verifyOtpHash(cleanOtp, token.otpHash, params.secret);
    return {
      valid: false,
      reason: 'EXPIRED',
      error: 'This verification code has expired. Please request a new OTP.',
    };
  }

  if (token.attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
    verifyOtpHash(cleanOtp, token.otpHash, params.secret);
    return {
      valid: false,
      reason: 'MAX_ATTEMPTS',
      error: 'Too many invalid attempts. Please request a new verification code.',
    };
  }

  const isMatch = verifyOtpHash(cleanOtp, token.otpHash, params.secret);
  if (!isMatch) {
    const nextAttempts = token.attempts + 1;
    return {
      valid: false,
      reason: 'MISMATCH',
      incrementAttempt: true,
      error:
        nextAttempts >= OTP_MAX_VERIFY_ATTEMPTS
          ? 'Too many invalid attempts. Please request a new verification code.'
          : 'Invalid verification code. Please check and try again.',
    };
  }

  if (params.userRoleName && params.userRoleName.toUpperCase() !== 'CUSTOMER') {
    return {
      valid: false,
      reason: 'ROLE_RESTRICTED',
      error: 'Staff, manager, and owner accounts must sign in using email and password.',
    };
  }

  if (params.userIsActive === false) {
    return {
      valid: false,
      reason: 'ACCOUNT_INACTIVE',
      error: 'Your account is deactivated. Please contact your restaurant administrator.',
    };
  }

  return { valid: true };
}

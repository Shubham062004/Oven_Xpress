import crypto from 'crypto';
import { generateSecret, generateSync, generateURI, verifySync } from 'otplib';

const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function resolveMfaRawKey(keyOverride?: string): string {
  const explicit = (keyOverride ?? process.env.MFA_ENCRYPTION_KEY ?? '').trim();
  if (explicit.length >= 16) {
    return explicit;
  }

  if (process.env.NODE_ENV === 'production') {
    const fallbackSecret =
      process.env.AUTH_COOKIE_SECRET?.trim() || process.env.AUTH_SECRET?.trim() || '';
    if (fallbackSecret.length >= 16) {
      return `ox-mfa-fallback:${fallbackSecret}`;
    }
    throw new Error(
      'MFA_ENCRYPTION_KEY (minimum 16 characters) must be configured in production.'
    );
  }

  return 'dev-only-oven-xpress-mfa-encryption-key-do-not-use-in-prod';
}

function deriveAes256Key(keyOverride?: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(resolveMfaRawKey(keyOverride))
    .digest();
}

export function encryptTotpSecret(
  plaintextSecret: string,
  keyOverride?: string
): string {
  const key = deriveAes256Key(keyOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintextSecret.trim(), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(
  encryptedPayload: string,
  keyOverride?: string
): string {
  const parts = encryptedPayload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted TOTP secret payload.');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = deriveAes256Key(keyOverride);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateTotpBase32Secret(): string {
  return generateSecret();
}

export function buildTotpOtpAuthUri(params: {
  email: string;
  secret: string;
  issuer?: string;
}): string {
  return generateURI({
    issuer: params.issuer || 'Oven Xpress',
    label: params.email,
    secret: params.secret,
  });
}

export function verifyTotpTokenCode(secret: string, code: string): boolean {
  const clean = code.replace(/\s+/g, '').replace(/-/g, '');
  if (!/^\d{6}$/.test(clean)) {
    return false;
  }
  try {
    const res = verifySync({
      secret,
      token: clean,
      epochTolerance: 30,
    });
    return Boolean(res?.valid);
  } catch {
    return false;
  }
}

export function generateCurrentTotpCode(secret: string): string {
  return generateSync({ secret });
}

export function hashBackupCode(
  code: string,
  keyOverride?: string
): string {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto
    .createHmac('sha256', deriveAes256Key(keyOverride))
    .update(`ox-backup:${clean}`)
    .digest('hex');
}

export function generateBackupRecoveryCodes(
  count = 10,
  keyOverride?: string
): {
  plaintextCodes: string[];
  hashedCodes: string[];
} {
  const plaintextCodes: string[] = [];
  const hashedCodes: string[] = [];

  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += BACKUP_ALPHABET[bytes[j] % BACKUP_ALPHABET.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plaintextCodes.push(formatted);
    hashedCodes.push(hashBackupCode(formatted, keyOverride));
  }

  return { plaintextCodes, hashedCodes };
}

export function consumeBackupRecoveryCode(params: {
  inputCode: string;
  storedHashes: string[];
  keyOverride?: string;
}): {
  matched: boolean;
  remainingHashes: string[];
} {
  const clean = params.inputCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 6) {
    return { matched: false, remainingHashes: params.storedHashes };
  }

  const candidateHex = hashBackupCode(clean, params.keyOverride);
  const candidateBuf = Buffer.from(candidateHex, 'hex');

  let matchIdx = -1;
  for (let i = 0; i < params.storedHashes.length; i++) {
    const target = params.storedHashes[i];
    if (typeof target !== 'string' || target.length !== candidateHex.length) {
      continue;
    }
    const targetBuf = Buffer.from(target, 'hex');
    if (
      targetBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      matchIdx = i;
      break;
    }
  }

  if (matchIdx === -1) {
    return { matched: false, remainingHashes: params.storedHashes };
  }

  return {
    matched: true,
    remainingHashes: params.storedHashes.filter((_, idx) => idx !== matchIdx),
  };
}

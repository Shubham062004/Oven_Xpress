import crypto from 'crypto';
import QRCode from 'qrcode';

// Base32-like unambiguous alphabet (excludes 0/O, 1/I/L to prevent misreads at counter)
const PICKUP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PICKUP_CODE_LENGTH = 8;

function getPickupSigningSecret(overrideSecret?: string): string {
  if (overrideSecret) {
    return overrideSecret;
  }
  return (
    process.env.AUTH_COOKIE_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    'dev-oven-xpress-pickup-hmac-secret'
  );
}

export function normalizePickupCodeInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function formatPickupShortCode(code: string): string {
  const clean = normalizePickupCodeInput(code);
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean;
}

/**
 * Deterministically derives an unguessable 8-char HMAC pickup code from orderId.
 */
export function generateSignedPickupCode(orderId: string, secretOverride?: string): string {
  const secret = getPickupSigningSecret(secretOverride);
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`ox-pickup:v1:${orderId}`)
    .digest();

  let out = '';
  for (let i = 0; i < PICKUP_CODE_LENGTH; i++) {
    out += PICKUP_ALPHABET[digest[i] % PICKUP_ALPHABET.length];
  }
  return out;
}

export function buildPickupQrPayload(params: {
  orderId: string;
  orderNumber: string;
  secretOverride?: string;
}): {
  shortCode: string;
  formattedCode: string;
  qrPayload: string;
} {
  const shortCode = generateSignedPickupCode(params.orderId, params.secretOverride);
  const formattedCode = formatPickupShortCode(shortCode);
  return {
    shortCode,
    formattedCode,
    qrPayload: `OX1:${params.orderNumber.toUpperCase()}:${shortCode}`,
  };
}

export function parsePickupScanOrInput(raw: string): {
  kind: 'QR_TOKEN' | 'SHORT_CODE' | 'INVALID';
  orderNumber?: string;
  shortCode?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'INVALID' };
  }

  const qrMatch = trimmed.match(/^OX1:([A-Z0-9-]+):([A-Z0-9-]+)$/i);
  if (qrMatch) {
    const orderNumber = qrMatch[1].toUpperCase();
    const shortCode = normalizePickupCodeInput(qrMatch[2]);
    if (shortCode.length !== PICKUP_CODE_LENGTH) {
      return { kind: 'INVALID' };
    }
    return {
      kind: 'QR_TOKEN',
      orderNumber,
      shortCode,
    };
  }

  const cleanCode = normalizePickupCodeInput(trimmed);
  if (cleanCode.length === PICKUP_CODE_LENGTH) {
    return {
      kind: 'SHORT_CODE',
      shortCode: cleanCode,
    };
  }

  return { kind: 'INVALID' };
}

export function verifySignedPickupCode(params: {
  orderId: string;
  candidateCode: string;
  secretOverride?: string;
}): boolean {
  const expected = generateSignedPickupCode(params.orderId, params.secretOverride);
  const actual = normalizePickupCodeInput(params.candidateCode);
  const bufExpected = Buffer.from(expected, 'utf8');
  const bufActual = Buffer.from(actual, 'utf8');
  if (bufExpected.length !== bufActual.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufExpected, bufActual);
}

export async function generatePickupQrDataUrl(qrPayload: string): Promise<string> {
  return QRCode.toDataURL(qrPayload, {
    width: 220,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  });
}

export function evaluatePickupOrderState(params: {
  order: {
    id: string;
    orderNumber: string;
    branchId: string;
    branchName: string;
    status: string;
    completedAt: Date | null;
  };
  isAuthorizedBranch: boolean;
  activeBranchId?: string | null;
  candidateCode: string;
  secretOverride?: string;
}):
  | { ok: true }
  | {
      ok: false;
      code:
        | 'TAMPERED_OR_INVALID'
        | 'WRONG_BRANCH'
        | 'ALREADY_COMPLETED'
        | 'CANCELLED'
        | 'NOT_READY';
      error: string;
    } {
  if (
    !verifySignedPickupCode({
      orderId: params.order.id,
      candidateCode: params.candidateCode,
      secretOverride: params.secretOverride,
    })
  ) {
    return {
      ok: false,
      code: 'TAMPERED_OR_INVALID',
      error: 'Invalid or tampered pickup verification code.',
    };
  }

  if (
    !params.isAuthorizedBranch ||
    (params.activeBranchId && params.order.branchId !== params.activeBranchId)
  ) {
    return {
      ok: false,
      code: 'WRONG_BRANCH',
      error: `Wrong branch: Order ${params.order.orderNumber} belongs to ${params.order.branchName}.`,
    };
  }

  if (params.order.status === 'COMPLETED') {
    return {
      ok: false,
      code: 'ALREADY_COMPLETED',
      error: `Already handed over: Order ${params.order.orderNumber} was completed earlier.`,
    };
  }

  if (params.order.status === 'CANCELLED') {
    return {
      ok: false,
      code: 'CANCELLED',
      error: `Order ${params.order.orderNumber} is cancelled. Do not hand over.`,
    };
  }

  if (params.order.status !== 'READY') {
    return {
      ok: false,
      code: 'NOT_READY',
      error: `Order ${params.order.orderNumber} is currently ${params.order.status}. Mark it READY before handing over.`,
    };
  }

  return { ok: true };
}

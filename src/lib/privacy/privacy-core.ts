import crypto from 'crypto';

export type ConsentPurposeKey =
  | 'ESSENTIAL'
  | 'ANALYTICS'
  | 'WHATSAPP_UPDATES'
  | 'MARKETING';

export const CONSENT_POLICY_VERSION = '2026-12';
export const DPDP_CHOICE_STORAGE_KEY = 'ox_dpdp_consent_v1';

export const OUTBOX_RETENTION_DAYS = 90;
export const BUG_MEDIA_RETENTION_DAYS = 180;

export interface StoredCookieConsentPrefs {
  essential: true;
  analytics: boolean;
  marketing: boolean;
  version: string;
  anonymousId: string;
  updatedAt: string;
}

export function buildAnonymizedUserFields(userId: string): {
  digest: string;
  name: string;
  email: string;
  customerPhone: string;
  orderPhone: string;
} {
  const digest = crypto
    .createHash('sha256')
    .update(`ox-dpdp-erasure:${userId}:${Date.now()}`)
    .digest('hex')
    .slice(0, 12);

  return {
    digest,
    name: 'Deleted Customer',
    email: `deleted_${digest}@anonymized.ovenxpress.local`,
    customerPhone: `ANON-${digest}`,
    orderPhone: `ANON-${digest.slice(0, 8)}`,
  };
}

export function computeRetentionCutoffs(now: Date = new Date()): {
  otpExpiredBefore: Date;
  outboxCutoff: Date;
  bugMediaCutoff: Date;
} {
  return {
    otpExpiredBefore: now,
    outboxCutoff: new Date(now.getTime() - OUTBOX_RETENTION_DAYS * 24 * 60 * 60 * 1000),
    bugMediaCutoff: new Date(now.getTime() - BUG_MEDIA_RETENTION_DAYS * 24 * 60 * 60 * 1000),
  };
}

export function extractBugReportFilename(screenshotUrl?: string | null): string | null {
  if (!screenshotUrl || typeof screenshotUrl !== 'string') return null;
  const clean = screenshotUrl.split('?')[0].trim();
  const match = clean.match(/\/api\/uploads\/bug-reports\/([A-Za-z0-9._-]+)$/);
  if (match) return match[1];
  if (/^[A-Za-z0-9._-]+$/.test(clean)) return clean;
  return null;
}

export function sanitizePrivacyExportJson(payload: Record<string, unknown>): string {
  return JSON.stringify(payload, null, 2);
}

/**
 * Centralized PII masking helpers for server logs, notifications, and audit descriptions.
 * Never log raw emails, full phone numbers, passwords, OTPs, or secret tokens.
 */

export function maskEmail(rawEmail?: string | null): string {
  const email = (rawEmail || '').trim();
  if (!email) return '***';
  const atIdx = email.indexOf('@');
  if (atIdx <= 0) {
    return `${email.slice(0, 2)}***`;
  }
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain || '***'}`;
}

export function maskPhone(rawPhone?: string | null): string {
  const phone = (rawPhone || '').trim();
  if (!phone) return '******';
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) {
    return '****';
  }
  const tail = digits.slice(-4);
  if (phone.startsWith('+') && digits.length > 10) {
    const cc = digits.slice(0, digits.length - 10);
    return `+${cc}******${tail}`;
  }
  return `******${tail}`;
}

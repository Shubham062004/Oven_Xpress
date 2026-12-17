/**
 * Shared phone, pincode, and identity normalization utilities.
 * Keeps client input sanitization and server/Zod validation consistent across
 * customer checkout, registration, profiles, employees, branches, and suppliers.
 */

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const TEN_DIGIT_CONTACT_REGEX = /^\d{10}$/;
const INDIAN_PINCODE_REGEX = /^[1-9]\d{5}$/;

/**
 * Strips formatting separators (spaces, hyphens, parentheses, dots).
 */
function stripSeparators(raw: string): string {
  return raw.replace(/[\s\-().]/g, '').trim();
}

/**
 * Normalizes an Indian 10-digit mobile number (starting with 6-9).
 * Accepts optional explicit +91 or leading 0 prefix when it cleanly resolves
 * to a 10-digit mobile number. Rejects <10 or >10 core digit inputs cleanly.
 */
export function normalizeIndianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = stripSeparators(raw);
  if (!cleaned) return null;

  let tenDigit = cleaned;
  if (cleaned.startsWith('+91')) {
    tenDigit = cleaned.slice(3);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    tenDigit = cleaned.slice(1);
  }

  return INDIAN_MOBILE_REGEX.test(tenDigit) ? tenDigit : null;
}

export function isValidIndianMobile(raw: string | null | undefined): boolean {
  return normalizeIndianPhone(raw) !== null;
}

/**
 * Formats a valid Indian mobile number into strict E.164 format (+91XXXXXXXXXX).
 */
export function toE164IndianPhone(raw: string | null | undefined): string | null {
  const tenDigit = normalizeIndianPhone(raw);
  return tenDigit ? `+91${tenDigit}` : null;
}

/**
 * Normalizes general 10-digit Indian business/landline phone numbers
 * (e.g. Branch STD+landline or mobile). Accepts optional +91 or 0 prefix
 * that resolves to exact 10 digits, rejecting >10 digit inputs.
 */
export function normalizeTenDigitContactPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = stripSeparators(raw);
  if (!cleaned) return null;

  let tenDigit = cleaned;
  if (cleaned.startsWith('+91')) {
    tenDigit = cleaned.slice(3);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    tenDigit = cleaned.slice(1);
  }

  return TEN_DIGIT_CONTACT_REGEX.test(tenDigit) ? tenDigit : null;
}

export function isValidTenDigitContactPhone(raw: string | null | undefined): boolean {
  return normalizeTenDigitContactPhone(raw) !== null;
}

/**
 * UI input helper: strips non-digits and restricts strictly to 10 digits.
 * If the user pastes "+919876543210" / "+91 98765 43210" / "09876543210",
 * cleanly extracts the 10-digit number while blocking 11th+ typed digits.
 */
export function sanitizePhoneInput(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if ((trimmed.startsWith('+91') || (trimmed.startsWith('91') && digits.length === 12)) && digits.length >= 12) {
    return digits.slice(2, 12);
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return digits.slice(1, 11);
  }
  return digits.slice(0, 10);
}

/**
 * UI helper for Indian 6-digit PIN codes.
 */
export function sanitizePincodeInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function isValidIndianPincode(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return INDIAN_PINCODE_REGEX.test(raw.trim());
}

/**
 * Produces historical/legacy stored variants of a 10-digit number so uniqueness
 * lookups match existing rows stored with or without +91 spacing.
 */
export function buildPhoneMatchVariants(rawOrNormalized: string): string[] {
  const trimmed = rawOrNormalized.trim();
  const tenDigit =
    normalizeTenDigitContactPhone(trimmed) ||
    (() => {
      const d = trimmed.replace(/\D/g, '');
      return d.length >= 10 ? d.slice(-10) : '';
    })();

  if (!tenDigit) {
    return trimmed ? [trimmed] : [];
  }

  const variants = new Set<string>([
    tenDigit,
    `+91${tenDigit}`,
    `+91 ${tenDigit}`,
    `+91-${tenDigit}`,
    `+91 ${tenDigit.slice(0, 5)} ${tenDigit.slice(5)}`,
    `0${tenDigit}`,
  ]);

  if (trimmed) {
    variants.add(trimmed);
  }

  return Array.from(variants);
}

export function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeEmployeeCode(code: string): string {
  return code.trim().toUpperCase();
}

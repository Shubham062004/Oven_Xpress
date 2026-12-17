export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const FSSAI_REGEX = /^[0-9]{14}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SAC_CODE_REGEX = /^[0-9]{4,8}$/;
export const INSTAGRAM_HANDLE_REGEX = /^[A-Za-z0-9._]{1,30}$/;

const PLACEHOLDER_TOKEN_REGEX = /\[(?:PLACEHOLDER[^\]]*|[A-Z][A-Z0-9_\s,./-]{2,})\]/i;

export interface SettingValidationResult<T = string> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Sanitizes a public-facing business setting string so blank values or
 * leftover template tokens (e.g. `[LEGAL BUSINESS NAME]`, `[FSSAI_NO]`)
 * return `null` instead of rendering placeholder text in the storefront UI.
 */
export function sanitizePublicBusinessField(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (PLACEHOLDER_TOKEN_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function validateOptionalString(opts: { max: number; errorMsg?: string }) {
  return (val: unknown): SettingValidationResult<string> => {
    if (typeof val !== 'string') {
      return { success: false, error: 'Value must be a string' };
    }
    const trimmed = val.trim();
    if (!trimmed) {
      return { success: true, data: '' };
    }
    if (PLACEHOLDER_TOKEN_REGEX.test(trimmed)) {
      return { success: false, error: 'Replace placeholder brackets with real details or leave blank' };
    }
    if (trimmed.length > opts.max) {
      return {
        success: false,
        error: opts.errorMsg || `Must be at most ${opts.max} characters`,
      };
    }
    return { success: true, data: trimmed };
  };
}

export function validateOptionalGstin(val: unknown): SettingValidationResult<string> {
  if (typeof val !== 'string') {
    return { success: false, error: 'GSTIN must be a string' };
  }
  const normalized = val.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) {
    return { success: true, data: '' };
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return {
      success: false,
      error: 'GSTIN must be a valid 15-character tax ID (e.g. 03ABCDE1234F1Z5), or leave blank',
    };
  }
  return { success: true, data: normalized };
}

export function validateOptionalFssai(val: unknown): SettingValidationResult<string> {
  if (typeof val !== 'string') {
    return { success: false, error: 'FSSAI License Number must be a string' };
  }
  const normalized = val.trim().replace(/[\s-]+/g, '');
  if (!normalized) {
    return { success: true, data: '' };
  }
  if (!FSSAI_REGEX.test(normalized)) {
    return {
      success: false,
      error: 'FSSAI License Number must be exactly 14 digits, or leave blank',
    };
  }
  return { success: true, data: normalized };
}

export function validateOptionalEmail(val: unknown): SettingValidationResult<string> {
  if (typeof val !== 'string') {
    return { success: false, error: 'Email must be a string' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { success: true, data: '' };
  }
  if (trimmed.length > 100 || !EMAIL_REGEX.test(trimmed)) {
    return { success: false, error: 'Must be a valid email address, or leave blank' };
  }
  return { success: true, data: trimmed };
}

export function validateOptionalPhone(val: unknown): SettingValidationResult<string> {
  if (typeof val !== 'string') {
    return { success: false, error: 'Phone number must be a string' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { success: true, data: '' };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.length > 25 || digits.length < 10 || digits.length > 15) {
    return { success: false, error: 'Phone must contain 10 to 15 digits, or leave blank' };
  }
  return { success: true, data: trimmed };
}

export function validateOptionalSacCode(val: unknown): SettingValidationResult<string> {
  if (typeof val !== 'string') {
    return { success: false, error: 'SAC code must be a string' };
  }
  const normalized = val.trim().replace(/\s+/g, '');
  if (!normalized) {
    return { success: true, data: '' };
  }
  if (!SAC_CODE_REGEX.test(normalized)) {
    return { success: false, error: 'SAC/HSN code must be 4 to 8 digits (e.g. 996331)' };
  }
  return { success: true, data: normalized };
}

export function validateOptionalInstagramHandle(val: unknown): SettingValidationResult<string> {
  if (typeof val !== 'string') {
    return { success: false, error: 'Instagram handle must be a string' };
  }
  const normalized = val.trim().replace(/^@+/, '');
  if (!normalized) {
    return { success: true, data: '' };
  }
  if (!INSTAGRAM_HANDLE_REGEX.test(normalized)) {
    return {
      success: false,
      error: 'Instagram handle may contain letters, numbers, dots, and underscores (max 30 chars)',
    };
  }
  return { success: true, data: normalized };
}

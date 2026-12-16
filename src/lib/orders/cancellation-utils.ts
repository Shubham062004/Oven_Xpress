import { ROLES } from '@/lib/permissions/definitions';

export const DEFAULT_STOCK_CANCELLATION_CUSTOMER_REASON =
  'One or more items in your order are currently unavailable at this branch.';

export const DEFAULT_OPERATIONAL_CANCELLATION_CUSTOMER_REASON =
  'Order cancelled by the branch due to an unavoidable operational constraint.';

export const CUSTOMER_CANCELLATION_REASON_PRESETS: readonly string[] = [
  'One or more items in your order are currently unavailable at this branch.',
  'Our kitchen is temporarily unable to fulfill your order due to high demand.',
  'An ingredient needed for your dish just ran out at the kitchen.',
  'Order cancelled at customer or branch manager request.',
];

const INTERNAL_STOCK_LEAK_RE =
  /(missing stock:|cancelled by kitchen due to insufficient|insufficient (?:branch )?inventory|\bneed\s+[\d.]+\s+[a-z]+\s*,\s*have\s+[\d.]+\s+[a-z]+|\bE2E\b\s+\w+\s+\d{6,})/i;

const KEYBOARD_SMASH_RE = /(?:asdf|qwer|zxcv|hjkl|bnm,)/i;
const REPEATED_CHAR_RE = /(.)\1{4,}/;

/**
 * Checks whether a role may cancel an order directly (without needing approval).
 * STAFF are strictly prevented from directly cancelling any order — they can
 * only submit a cancellation request to the Branch Manager & Owner.
 */
export function canDirectlyCancelOrderRole(role?: string | null): boolean {
  const upper = (role || '').toUpperCase();
  return upper === ROLES.OWNER || upper === ROLES.MANAGER;
}

/**
 * Sanitizes any persisted or submitted cancellation reason before displaying it
 * to a customer (on /track, /account/orders, or customer notifications).
 * Masks internal inventory quantities, test SKU strings, and raw keysmash notes.
 */
export function sanitizeCustomerCancellationReason(
  rawReason?: string | null
): string | null {
  if (!rawReason) return null;
  const trimmed = rawReason.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  if (INTERNAL_STOCK_LEAK_RE.test(trimmed)) {
    return DEFAULT_STOCK_CANCELLATION_CUSTOMER_REASON;
  }

  // Catch legacy single-word gibberish / test keysmashes saved by mistake
  const words = trimmed.split(' ').filter(Boolean);
  if (
    (words.length === 1 && KEYBOARD_SMASH_RE.test(trimmed)) ||
    REPEATED_CHAR_RE.test(trimmed)
  ) {
    return DEFAULT_OPERATIONAL_CANCELLATION_CUSTOMER_REASON;
  }

  return trimmed.slice(0, 240);
}

/**
 * Validates that a Branch Manager / Owner entering a customer-facing cancellation
 * reason has typed a polite, appropriate human-readable explanation rather than
 * internal stock syntax or keyboard gibberish.
 */
export function validateAppropriateCancellationReason(
  rawReason?: string | null
): { ok: true; reason: string } | { ok: false; error: string } {
  const normalized = (rawReason ?? '').replace(/\s+/g, ' ').trim();

  if (normalized.length < 8) {
    return {
      ok: false,
      error:
        'Please provide a clear customer-facing cancellation reason (at least 8 characters).',
    };
  }

  if (normalized.length > 240) {
    return {
      ok: false,
      error: 'Customer cancellation reason cannot exceed 240 characters.',
    };
  }

  if (INTERNAL_STOCK_LEAK_RE.test(normalized)) {
    return {
      ok: false,
      error:
        'Please enter a polite customer-facing reason without internal ingredient stock numbers.',
    };
  }

  const words = normalized.split(' ').filter((w) => /[a-z0-9]/i.test(w));
  if (words.length < 2) {
    return {
      ok: false,
      error:
        'Please write a complete customer-facing reason (at least 2 words) or choose a preset.',
    };
  }

  if (REPEATED_CHAR_RE.test(normalized)) {
    return {
      ok: false,
      error: 'Please enter a valid customer-facing cancellation reason.',
    };
  }

  // Reject clear keyboard-row gibberish inside short phrases
  const hasKeyboardSmashWord = words.some((w) => KEYBOARD_SMASH_RE.test(w));
  if (hasKeyboardSmashWord) {
    return {
      ok: false,
      error:
        'Please provide a genuine customer-facing reason instead of placeholder text.',
    };
  }

  return { ok: true, reason: normalized };
}

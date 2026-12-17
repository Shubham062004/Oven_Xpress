import type {
  CouponDiscountType,
  CouponUserFilter,
  CreateCouponInput,
} from './coupon-types';

export interface NormalizedCouponPayload {
  code: string;
  title: string;
  description: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  freeItemName: string | null;
  requiresInstruction: boolean;
  instructionPrompt: string | null;
  allBranches: boolean;
  branchIds: string[];
  userFilter: CouponUserFilter;
  targetedUserIds: string[];
  maxUsesPerUser: number | null;
  totalMaxUses: number | null;
  isActive: boolean;
  startDate: Date | null;
  endDate: Date | null;
}

export const VALID_COUPON_USER_FILTERS: readonly CouponUserFilter[] = [
  'ALL_USERS',
  'FIRST_ORDER_ONLY',
  'JOINED_LAST_10_DAYS',
  'JOINED_LAST_30_DAYS',
  'SPECIFIC_USERS',
  'VERIFIED_CAMPUS_EMAIL',
];

export const DEFAULT_CAMPUS_EMAIL_ALLOWLIST = 'lpu.in,lpu.co.in';

export function parseCampusEmailAllowlist(raw?: string | null): string[] {
  const source = raw && raw.trim().length > 0 ? raw : DEFAULT_CAMPUS_EMAIL_ALLOWLIST;
  const cleaned = source
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase().replace(/^@+/, ''))
    .filter((entry) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(entry));
  if (cleaned.length === 0) {
    return ['lpu.in', 'lpu.co.in'];
  }
  return Array.from(new Set(cleaned));
}

export function isVerifiedCampusEmailEligible(params: {
  email?: string | null;
  emailVerified?: Date | boolean | string | null;
  allowlistRaw?: string | null;
}): {
  eligible: boolean;
  reason?: 'EMAIL_MISSING' | 'EMAIL_NOT_VERIFIED' | 'DOMAIN_NOT_ALLOWED';
  normalizedDomain?: string;
  allowlist: string[];
} {
  const allowlist = parseCampusEmailAllowlist(params.allowlistRaw);
  const email = (params.email || '').trim().toLowerCase();
  const atIndex = email.lastIndexOf('@');
  if (!email || atIndex <= 0 || atIndex === email.length - 1) {
    return {
      eligible: false,
      reason: 'EMAIL_MISSING',
      allowlist,
    };
  }

  const domain = email.slice(atIndex + 1);
  const isVerified =
    params.emailVerified instanceof Date
      ? true
      : typeof params.emailVerified === 'string'
        ? params.emailVerified.trim().length > 0
        : Boolean(params.emailVerified);

  const matchesAllowlist = allowlist.some(
    (allowed) => domain === allowed || domain.endsWith(`.${allowed}`)
  );

  if (!matchesAllowlist) {
    return {
      eligible: false,
      reason: 'DOMAIN_NOT_ALLOWED',
      normalizedDomain: domain,
      allowlist,
    };
  }

  if (!isVerified) {
    return {
      eligible: false,
      reason: 'EMAIL_NOT_VERIFIED',
      normalizedDomain: domain,
      allowlist,
    };
  }

  return {
    eligible: true,
    normalizedDomain: domain,
    allowlist,
  };
}

const VALID_COUPON_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,23}$/;

/**
 * Validates and normalizes create/edit coupon payloads consistently between
 * Owner client form and server actions. Prevents accidental ₹0 flat/0% coupons
 * and enforces valid percentages, caps, schedules, branch, and user scopes.
 */
export function validateAndNormalizeCouponInput(
  input: CreateCouponInput
):
  | { ok: true; data: NormalizedCouponPayload }
  | { ok: false; error: string } {
  const code = (input.code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!VALID_COUPON_CODE_RE.test(code)) {
    return {
      ok: false,
      error:
        'Coupon code must be 2–24 characters using letters, numbers, hyphens (-), or underscores (_).',
    };
  }

  const title = (input.title || '').trim();
  if (title.length < 2 || title.length > 120) {
    return {
      ok: false,
      error: 'Offer headline must be between 2 and 120 characters.',
    };
  }

  const discountType = input.discountType;
  const discountValue = Number(input.discountValue ?? 0);
  const minOrderAmount = Number(input.minOrderAmount ?? 0);

  if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
    return {
      ok: false,
      error: 'Minimum order amount must be ₹0 or greater.',
    };
  }

  if (discountType === 'FIXED_AMOUNT' || discountType === 'BILL_FIXED') {
    if (!Number.isFinite(discountValue) || discountValue < 1) {
      return {
        ok: false,
        error: 'Flat discount amount must be at least ₹1.',
      };
    }
  } else if (discountType === 'PERCENTAGE') {
    if (!Number.isFinite(discountValue) || discountValue < 1 || discountValue > 100) {
      return {
        ok: false,
        error: 'Percentage discount must be between 1% and 100%.',
      };
    }
  } else if (discountType === 'FREE_ITEM') {
    if (!input.freeItemName?.trim() || input.freeItemName.trim().length < 2) {
      return {
        ok: false,
        error: 'Please enter the complimentary item name (e.g. Choco Lava Cake).',
      };
    }
    if (!Number.isFinite(discountValue) || discountValue < 0) {
      return {
        ok: false,
        error: 'Estimated free item value must be ₹0 or greater.',
      };
    }
  }

  const maxDiscountAmount =
    discountType === 'PERCENTAGE' &&
    input.maxDiscountAmount !== undefined &&
    input.maxDiscountAmount !== null &&
    Number(input.maxDiscountAmount) > 0
      ? Number(input.maxDiscountAmount)
      : null;

  if (
    discountType === 'PERCENTAGE' &&
    input.maxDiscountAmount !== undefined &&
    input.maxDiscountAmount !== null &&
    (!Number.isFinite(Number(input.maxDiscountAmount)) ||
      Number(input.maxDiscountAmount) < 0)
  ) {
    return {
      ok: false,
      error: 'Max discount cap must be a positive rupee amount.',
    };
  }

  const allBranches = Boolean(input.allBranches);
  const branchIds = allBranches
    ? []
    : Array.from(new Set((input.branchIds || []).filter(Boolean)));

  if (!allBranches && branchIds.length === 0) {
    return {
      ok: false,
      error: 'Select at least one branch or enable All Branches.',
    };
  }

  if (!VALID_COUPON_USER_FILTERS.includes(input.userFilter)) {
    return {
      ok: false,
      error: 'Invalid audience restriction selected.',
    };
  }

  const targetedUserIds =
    input.userFilter === 'SPECIFIC_USERS'
      ? Array.from(new Set((input.targetedUserIds || []).filter(Boolean)))
      : [];

  if (input.userFilter === 'SPECIFIC_USERS' && targetedUserIds.length === 0) {
    return {
      ok: false,
      error: 'Select at least one customer account for Targeted Customers.',
    };
  }

  const maxUsesPerUser =
    input.maxUsesPerUser !== undefined &&
    input.maxUsesPerUser !== null &&
    Number(input.maxUsesPerUser) > 0
      ? Math.floor(Number(input.maxUsesPerUser))
      : null;

  const totalMaxUses =
    input.totalMaxUses !== undefined &&
    input.totalMaxUses !== null &&
    Number(input.totalMaxUses) > 0
      ? Math.floor(Number(input.totalMaxUses))
      : null;

  if (totalMaxUses !== null && maxUsesPerUser !== null && totalMaxUses < maxUsesPerUser) {
    return {
      ok: false,
      error: 'Total redemption limit cannot be less than uses per customer.',
    };
  }

  let startDate: Date | null = null;
  let endDate: Date | null = null;
  if (input.startDate) {
    const parsedStart = new Date(input.startDate);
    if (!Number.isFinite(parsedStart.getTime())) {
      return { ok: false, error: 'Invalid start date.' };
    }
    startDate = parsedStart;
  }
  if (input.endDate) {
    const parsedEnd = new Date(input.endDate);
    if (!Number.isFinite(parsedEnd.getTime())) {
      return { ok: false, error: 'Invalid expiry date.' };
    }
    endDate = parsedEnd;
  }
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    return {
      ok: false,
      error: 'Expiry date must be on or after the start date.',
    };
  }

  return {
    ok: true,
    data: {
      code,
      title,
      description: input.description?.trim() || null,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      freeItemName:
        discountType === 'FREE_ITEM' ? input.freeItemName?.trim() || null : null,
      requiresInstruction:
        discountType === 'FREE_ITEM' && Boolean(input.requiresInstruction),
      instructionPrompt:
        discountType === 'FREE_ITEM' && Boolean(input.requiresInstruction)
          ? input.instructionPrompt?.trim() || null
          : null,
      allBranches,
      branchIds,
      userFilter: input.userFilter,
      targetedUserIds,
      maxUsesPerUser,
      totalMaxUses,
      isActive: input.isActive ?? true,
      startDate,
      endDate,
    },
  };
}

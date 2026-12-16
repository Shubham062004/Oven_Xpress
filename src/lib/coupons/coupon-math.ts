/**
 * Shared browser-safe coupon discount & eligibility helpers.
 * Used identically across server validation, cart display, and unit tests.
 */

export type NormalizedDiscountType = 'percentage' | 'fixed' | 'bill_fixed' | 'free_item';

export function normalizeCouponDiscountType(raw: string): NormalizedDiscountType {
  const upper = raw.trim().toUpperCase();
  if (upper === 'PERCENTAGE') return 'percentage';
  if (upper === 'BILL_FIXED') return 'bill_fixed';
  if (upper === 'FREE_ITEM') return 'free_item';
  return 'fixed';
}

export interface ComputeCouponDiscountInput {
  discountType: string;
  discountValue: number;
  maxDiscountAmount?: number | null;
  subtotal: number;
  /** Complete pre-discount bill (items + GST + packaging + delivery) for BILL_FIXED coupons. */
  billTotal?: number;
}

export function computeCouponDiscount({
  discountType,
  discountValue,
  maxDiscountAmount,
  subtotal,
  billTotal,
}: ComputeCouponDiscountInput): number {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const safeValue = Math.max(0, Number(discountValue) || 0);
  const kind = normalizeCouponDiscountType(discountType);

  if (safeSubtotal <= 0 || kind === 'free_item') {
    return 0;
  }

  if (kind === 'percentage') {
    const rawDiscount = (safeSubtotal * safeValue) / 100;
    const cappedByMax =
      maxDiscountAmount !== null &&
      maxDiscountAmount !== undefined &&
      Number(maxDiscountAmount) > 0
        ? Math.min(rawDiscount, Number(maxDiscountAmount))
        : rawDiscount;
    const bounded = Math.min(cappedByMax, safeSubtotal);
    return Math.round(bounded * 100) / 100;
  }

  if (kind === 'bill_fixed') {
    const ceiling =
      billTotal !== undefined && Number.isFinite(Number(billTotal))
        ? Math.max(safeSubtotal, Number(billTotal))
        : safeSubtotal;
    const billFixed = Math.min(safeValue, ceiling);
    return Math.round(billFixed * 100) / 100;
  }

  const fixed = Math.min(safeValue, safeSubtotal);
  return Math.round(fixed * 100) / 100;
}

export interface CouponRuleEvaluationInput {
  code: string;
  isActive: boolean;
  startDate?: Date | null;
  endDate?: Date | null;
  minOrderAmount: number;
  discountType: string;
  discountValue: number;
  maxDiscountAmount?: number | null;
  subtotal: number;
  billTotal?: number;
  now?: Date;
}

export type CouponRuleEvaluationResult =
  | { valid: true; discountType: NormalizedDiscountType; discountAmount: number; percentage?: number }
  | { valid: false; message: string };

export function evaluateBasicCouponRules(
  input: CouponRuleEvaluationInput
): CouponRuleEvaluationResult {
  if (!input.isActive) {
    return { valid: false, message: 'Invalid or inactive coupon code' };
  }

  const now = input.now ?? new Date();
  if (input.startDate && input.startDate > now) {
    return { valid: false, message: 'This coupon offer has not started yet' };
  }
  if (input.endDate && input.endDate < now) {
    return { valid: false, message: 'This coupon code has expired' };
  }

  const minOrder = Math.max(0, Number(input.minOrderAmount) || 0);
  if (input.subtotal < minOrder) {
    return {
      valid: false,
      message: `Minimum order amount of ₹${minOrder} required to use "${input.code}"`,
    };
  }

  const discountType = normalizeCouponDiscountType(input.discountType);
  const discountAmount = computeCouponDiscount({
    discountType,
    discountValue: input.discountValue,
    maxDiscountAmount: input.maxDiscountAmount,
    subtotal: input.subtotal,
    billTotal: input.billTotal,
  });

  return {
    valid: true,
    discountType,
    discountAmount,
    percentage: discountType === 'percentage' ? Number(input.discountValue) : undefined,
  };
}

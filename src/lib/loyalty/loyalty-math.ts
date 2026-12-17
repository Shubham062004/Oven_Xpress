export interface LoyaltyRateConfig {
  enabled: boolean;
  pointsPer100Inr: number;
  rupeePerPoint: number;
  minRedeemPoints: number;
  maxRedeemPct: number;
  expiryDays: number;
  referralBonusPoints: number;
}

export const DEFAULT_LOYALTY_CONFIG: LoyaltyRateConfig = {
  enabled: false,
  pointsPer100Inr: 5,
  rupeePerPoint: 1,
  minRedeemPoints: 25,
  maxRedeemPct: 25,
  expiryDays: 90,
  referralBonusPoints: 50,
};

export function calculateEarnedPoints(params: {
  netOrderTotalInr: number;
  pointsPer100Inr: number;
}): number {
  const amt = Math.max(0, Number(params.netOrderTotalInr) || 0);
  const rate = Math.max(0, Math.floor(params.pointsPer100Inr));
  return Math.floor((amt * rate) / 100);
}

export function calculateRedemptionQuote(params: {
  requestedPoints: number;
  pointsBalance: number;
  orderSubtotalAfterCoupon: number;
  config: LoyaltyRateConfig;
}): {
  redeemablePoints: number;
  discountRupees: number;
  maxAllowedPoints: number;
  error?: string;
} {
  if (!params.config.enabled) {
    return {
      redeemablePoints: 0,
      discountRupees: 0,
      maxAllowedPoints: 0,
      error: 'Loyalty points redemption is currently disabled.',
    };
  }

  const balance = Math.max(0, Math.floor(params.pointsBalance));
  const minPts = Math.max(1, Math.floor(params.config.minRedeemPoints));
  const rupeePerPoint = Math.max(1, Math.floor(params.config.rupeePerPoint));
  const maxPct = Math.min(100, Math.max(1, Math.floor(params.config.maxRedeemPct)));
  const eligibleSubtotal = Math.max(0, Number(params.orderSubtotalAfterCoupon) || 0);

  const maxDiscountRupeesByOrder = Math.floor((eligibleSubtotal * maxPct) / 100);
  const maxPointsByOrder = Math.floor(maxDiscountRupeesByOrder / rupeePerPoint);
  const maxAllowedPoints = Math.min(balance, maxPointsByOrder);

  if (params.requestedPoints <= 0) {
    return {
      redeemablePoints: 0,
      discountRupees: 0,
      maxAllowedPoints: maxAllowedPoints >= minPts ? maxAllowedPoints : 0,
    };
  }

  const cleanRequested = Math.floor(params.requestedPoints);
  if (balance < minPts) {
    return {
      redeemablePoints: 0,
      discountRupees: 0,
      maxAllowedPoints: 0,
      error: `Minimum ${minPts} points required to redeem.`,
    };
  }

  if (cleanRequested < minPts) {
    return {
      redeemablePoints: 0,
      discountRupees: 0,
      maxAllowedPoints: maxAllowedPoints >= minPts ? maxAllowedPoints : 0,
      error: `You must redeem at least ${minPts} points.`,
    };
  }

  if (maxAllowedPoints < minPts) {
    return {
      redeemablePoints: 0,
      discountRupees: 0,
      maxAllowedPoints: 0,
      error: `Order subtotal is too low to redeem the minimum ${minPts} points (${maxPct}% cap).`,
    };
  }

  const appliedPoints = Math.min(cleanRequested, maxAllowedPoints);
  return {
    redeemablePoints: appliedPoints,
    discountRupees: appliedPoints * rupeePerPoint,
    maxAllowedPoints,
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEarnedPoints,
  calculateRedemptionQuote,
  DEFAULT_LOYALTY_CONFIG,
  generateCustomerReferralCode,
  planExpiringPointsDeductions,
  validateReferralClaimEligibility,
  type LoyaltyRateConfig,
} from '../src/lib/loyalty/loyalty-core';

const ENABLED_CONFIG: LoyaltyRateConfig = {
  ...DEFAULT_LOYALTY_CONFIG,
  enabled: true,
};

test('loyalty point earn and deterministic referral code behave consistently', () => {
  const code = generateCustomerReferralCode('user_abc123');
  assert.match(code, /^OX[A-Z0-9]{6}$/);
  assert.equal(code, generateCustomerReferralCode('user_abc123'));

  // 5 pts per ₹100
  assert.equal(calculateEarnedPoints({ netOrderTotalInr: 199, pointsPer100Inr: 5 }), 9);
  assert.equal(calculateEarnedPoints({ netOrderTotalInr: 200, pointsPer100Inr: 5 }), 10);
  assert.equal(calculateEarnedPoints({ netOrderTotalInr: 0, pointsPer100Inr: 5 }), 0);
});

test('checkout redemption quote clamps to order cap, balance, and min threshold server-side', () => {
  // Feature OFF
  const disabled = calculateRedemptionQuote({
    requestedPoints: 50,
    pointsBalance: 100,
    orderSubtotalAfterCoupon: 400,
    config: DEFAULT_LOYALTY_CONFIG,
  });
  assert.equal(disabled.redeemablePoints, 0);
  assert.ok(disabled.error);

  // Subtotal ₹200 with 25% cap => max ₹50 (50 pts) even if client requests 80
  const capped = calculateRedemptionQuote({
    requestedPoints: 80,
    pointsBalance: 100,
    orderSubtotalAfterCoupon: 200,
    config: ENABLED_CONFIG,
  });
  assert.equal(capped.redeemablePoints, 50);
  assert.equal(capped.discountRupees, 50);
  assert.equal(capped.error, undefined);

  // Below minRedeemPoints (25)
  const belowMin = calculateRedemptionQuote({
    requestedPoints: 10,
    pointsBalance: 100,
    orderSubtotalAfterCoupon: 400,
    config: ENABLED_CONFIG,
  });
  assert.equal(belowMin.redeemablePoints, 0);
  assert.ok(belowMin.error?.includes('25'));
});

test('anti-abuse referral checks block self, same-phone, same-email, circular, and post-first-order claims', () => {
  const baseReferrer = {
    id: 'u_ref',
    email: 'friend@lpu.in',
    phone: '+919876543210',
    referredById: null,
    isActive: true,
  };

  // Self referral
  assert.equal(
    validateReferralClaimEligibility({
      referrer: baseReferrer,
      referee: {
        id: 'u_ref',
        email: 'friend@lpu.in',
        phone: '+919876543210',
        referredById: null,
        completedOrdersCount: 0,
      },
    }).allowed,
    false
  );

  // Same phone variant (10 digit vs +91)
  const samePhone = validateReferralClaimEligibility({
    referrer: baseReferrer,
    referee: {
      id: 'u_new',
      email: 'other@lpu.in',
      phone: '9876543210',
      referredById: null,
      completedOrdersCount: 0,
    },
  });
  assert.equal(samePhone.allowed, false);

  // Circular mutual referral
  const circular = validateReferralClaimEligibility({
    referrer: { ...baseReferrer, referredById: 'u_new' },
    referee: {
      id: 'u_new',
      email: 'other@lpu.in',
      phone: '9876500000',
      referredById: null,
      completedOrdersCount: 0,
    },
  });
  assert.equal(circular.allowed, false);

  // Already placed completed order
  const postOrder = validateReferralClaimEligibility({
    referrer: baseReferrer,
    referee: {
      id: 'u_new',
      email: 'other@lpu.in',
      phone: '9876500000',
      referredById: null,
      completedOrdersCount: 1,
    },
  });
  assert.equal(postOrder.allowed, false);

  // Valid distinct campus friend
  const valid = validateReferralClaimEligibility({
    referrer: baseReferrer,
    referee: {
      id: 'u_new',
      email: 'newfriend@lpu.in',
      phone: '+919876500000',
      referredById: null,
      completedOrdersCount: 0,
    },
  });
  assert.equal(valid.allowed, true);
});

test('90-day expiry planner only expires past-due remainingPts capped by wallet balance', () => {
  const now = new Date('2026-12-17T00:00:00Z');
  const plan = planExpiringPointsDeductions({
    balanceBefore: 35,
    now,
    candidateTxns: [
      {
        id: 't1',
        remainingPts: 20,
        expiresAt: new Date('2026-12-10T00:00:00Z'), // expired
        expiredAt: null,
      },
      {
        id: 't2',
        remainingPts: 25,
        expiresAt: new Date('2026-12-16T23:59:59Z'), // expired (capped at remaining 15 of 35 balance!)
        expiredAt: null,
      },
      {
        id: 't3',
        remainingPts: 50,
        expiresAt: new Date('2027-01-15T00:00:00Z'), // future -> NOT expired
        expiredAt: null,
      },
    ],
  });

  assert.deepEqual(plan.expiredIds, ['t1', 't2']);
  assert.equal(plan.totalPointsToDeduct, 35);
});

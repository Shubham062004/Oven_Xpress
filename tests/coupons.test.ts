import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCouponDiscount,
  evaluateBasicCouponRules,
} from '../src/lib/coupons/coupon-math';
import { calculateOrderPricingBreakdown } from '../src/lib/customer/pricing';

describe('Coupon pricing & validation rules', () => {
  it('computes percentage coupons accurately without any hardcoded 250 cap when maxDiscountAmount is omitted', () => {
    const discount = computeCouponDiscount({
      discountType: 'PERCENTAGE',
      discountValue: 20,
      maxDiscountAmount: null,
      subtotal: 2000,
    });
    assert.equal(discount, 400);
  });

  it('caps percentage coupons cleanly when maxDiscountAmount is configured', () => {
    const discount = computeCouponDiscount({
      discountType: 'percentage',
      discountValue: 25,
      maxDiscountAmount: 150,
      subtotal: 1200,
    });
    assert.equal(discount, 150);
  });

  it('bounds fixed coupons to cart subtotal', () => {
    assert.equal(
      computeCouponDiscount({
        discountType: 'FIXED_AMOUNT',
        discountValue: 100,
        subtotal: 75,
      }),
      75
    );
    assert.equal(
      computeCouponDiscount({
        discountType: 'fixed',
        discountValue: 50,
        subtotal: 400,
      }),
      50
    );
  });

  it('returns 0 rupee discount for free_item coupons while validating eligibility', () => {
    const res = evaluateBasicCouponRules({
      code: 'BIRTHDAY',
      isActive: true,
      minOrderAmount: 1500,
      discountType: 'FREE_ITEM',
      discountValue: 0,
      subtotal: 1600,
    });
    assert.equal(res.valid, true);
    if (res.valid) {
      assert.equal(res.discountType, 'free_item');
      assert.equal(res.discountAmount, 0);
    }
  });

  it('rejects coupons below minimum order amount', () => {
    const res = evaluateBasicCouponRules({
      code: 'FIRST50',
      isActive: true,
      minOrderAmount: 150,
      discountType: 'FIXED_AMOUNT',
      discountValue: 50,
      subtotal: 120,
    });
    assert.equal(res.valid, false);
    if (!res.valid) {
      assert.match(res.message, /150/);
    }
  });

  it('rejects expired or not-yet-started coupons cleanly', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    const expired = evaluateBasicCouponRules({
      code: 'EXPIRED',
      isActive: true,
      endDate: new Date('2026-12-01T00:00:00Z'),
      minOrderAmount: 0,
      discountType: 'FIXED_AMOUNT',
      discountValue: 50,
      subtotal: 500,
      now,
    });
    assert.equal(expired.valid, false);
    if (!expired.valid) {
      assert.match(expired.message, /expired/i);
    }

    const future = evaluateBasicCouponRules({
      code: 'SOON',
      isActive: true,
      startDate: new Date('2026-12-20T00:00:00Z'),
      minOrderAmount: 0,
      discountType: 'PERCENTAGE',
      discountValue: 10,
      subtotal: 500,
      now,
    });
    assert.equal(future.valid, false);
    if (!future.valid) {
      assert.match(future.message, /not started/i);
    }
  });

  it('applies BILL_FIXED across complete bill (items + packaging + delivery + GST) instead of clamping at item subtotal', () => {
    // Exact scenario: ₹10 item + ₹10 packaging with ₹15 PACKING15 coupon
    const preBillNoGst = calculateOrderPricingBreakdown({
      subtotal: 10,
      discountAmount: 0,
      discountScope: 'BILL',
      orderType: 'TAKEAWAY',
      config: { gstPercent: 0, packagingCharge: 10 },
    });
    assert.equal(preBillNoGst.total, 20);

    // Item-only FIXED_AMOUNT caps at ₹10 item subtotal
    const itemOnlyDiscount = computeCouponDiscount({
      discountType: 'FIXED_AMOUNT',
      discountValue: 15,
      subtotal: 10,
      billTotal: preBillNoGst.total,
    });
    assert.equal(itemOnlyDiscount, 10);

    // Full-bill BILL_FIXED gives the full ₹15 off against the ₹20 total bill
    const fullBillDiscount = computeCouponDiscount({
      discountType: 'BILL_FIXED',
      discountValue: 15,
      subtotal: 10,
      billTotal: preBillNoGst.total,
    });
    assert.equal(fullBillDiscount, 15);

    const finalBreakdown = calculateOrderPricingBreakdown({
      subtotal: 10,
      discountAmount: fullBillDiscount,
      discountScope: 'BILL',
      orderType: 'TAKEAWAY',
      config: { gstPercent: 0, packagingCharge: 10 },
    });
    assert.equal(finalBreakdown.discount, 15);
    assert.equal(finalBreakdown.total, 5);
  });

  it('caps BILL_FIXED at total gross bill (including delivery & GST) so total never goes negative', () => {
    const preDeliveryBill = calculateOrderPricingBreakdown({
      subtotal: 10,
      discountAmount: 0,
      discountScope: 'BILL',
      orderType: 'DELIVERY',
      config: { gstPercent: 5, packagingCharge: 10, deliveryFee: 30, freeDeliveryAbove: 499 },
    });
    // 10 + 1 (5% of 10 rounded) + 10 + 30 = 51
    assert.equal(preDeliveryBill.total, 51);

    const overCoupon = computeCouponDiscount({
      discountType: 'BILL_FIXED',
      discountValue: 100,
      subtotal: 10,
      billTotal: preDeliveryBill.total,
    });
    assert.equal(overCoupon, 51);

    const breakdownZeroed = calculateOrderPricingBreakdown({
      subtotal: 10,
      discountAmount: overCoupon,
      discountScope: 'BILL',
      orderType: 'DELIVERY',
      config: { gstPercent: 5, packagingCharge: 10, deliveryFee: 30, freeDeliveryAbove: 499 },
    });
    assert.equal(breakdownZeroed.discount, 51);
    assert.equal(breakdownZeroed.total, 0);
  });
});

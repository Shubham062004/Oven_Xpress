import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  filterEffectiveRolePermissions,
} from '@/lib/permissions/definitions';
import {
  ROLE_ALLOWED_SUBPATHS,
  getRoleNavItems,
  mainNavItems,
} from '@/config/navigation';
import { validateAndNormalizeCouponInput } from '@/lib/coupons/coupon-validation';
import type { CreateCouponInput } from '@/lib/coupons/coupon-types';

function makeValidFlatCoupon(
  overrides: Partial<CreateCouponInput> = {}
): CreateCouponInput {
  return {
    code: 'save50',
    title: 'Flat ₹50 Off Campus Order',
    discountType: 'FIXED_AMOUNT',
    discountValue: 50,
    minOrderAmount: 199,
    allBranches: true,
    userFilter: 'ALL_USERS',
    maxUsesPerUser: 1,
    isActive: true,
    ...overrides,
  };
}

describe('Owner-only Coupon portal access control', () => {
  it('assigns COUPON_READ and COUPON_MANAGE defaults exclusively to OWNER', () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.OWNER.includes(PERMISSIONS.COUPON_READ), true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.OWNER.includes(PERMISSIONS.COUPON_MANAGE), true);

    assert.equal(DEFAULT_ROLE_PERMISSIONS.MANAGER.includes(PERMISSIONS.COUPON_READ), false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.MANAGER.includes(PERMISSIONS.COUPON_MANAGE), false);

    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF.includes(PERMISSIONS.COUPON_READ), false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.STAFF.includes(PERMISSIONS.COUPON_MANAGE), false);
  });

  it('strips coupon permissions for non-OWNER roles even if present in DB records', () => {
    const sample = [
      PERMISSIONS.DASHBOARD_READ,
      PERMISSIONS.COUPON_READ,
      PERMISSIONS.COUPON_MANAGE,
    ];

    const managerEffective = filterEffectiveRolePermissions('MANAGER', sample);
    assert.equal(managerEffective.includes(PERMISSIONS.COUPON_READ), false);
    assert.equal(managerEffective.includes(PERMISSIONS.COUPON_MANAGE), false);
    assert.equal(managerEffective.includes(PERMISSIONS.DASHBOARD_READ), true);

    const staffEffective = filterEffectiveRolePermissions('STAFF', sample);
    assert.equal(staffEffective.includes(PERMISSIONS.COUPON_READ), false);
    assert.equal(staffEffective.includes(PERMISSIONS.COUPON_MANAGE), false);

    const ownerEffective = filterEffectiveRolePermissions('OWNER', sample);
    assert.equal(ownerEffective.includes(PERMISSIONS.COUPON_READ), true);
    assert.equal(ownerEffective.includes(PERMISSIONS.COUPON_MANAGE), true);
  });

  it('restricts coupon routes and sidebar navigation strictly to OWNER', () => {
    assert.equal(ROLE_ALLOWED_SUBPATHS.owner.includes('coupons'), true);
    assert.equal(ROLE_ALLOWED_SUBPATHS.manager.includes('coupons'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('coupons'), false);

    const ownerNav = getRoleNavItems('OWNER', mainNavItems);
    const managerNav = getRoleNavItems('MANAGER', mainNavItems);

    assert.equal(
      ownerNav.some((item) => item.href === '/owner/coupons'),
      true
    );
    assert.equal(
      managerNav.some((item) => item.href.includes('coupons')),
      false
    );
  });
});

describe('Coupon input validation and normalization', () => {
  it('rejects ₹0 flat discounts so legacy ₹0 coupons cannot be created or saved incomplete', () => {
    const res = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ discountValue: 0 })
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /at least ₹1/i);
    }
  });

  it('rejects invalid coupon codes and short offer headlines', () => {
    const badCode = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ code: 'X' })
    );
    assert.equal(badCode.ok, false);

    const badTitle = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ title: 'A' })
    );
    assert.equal(badTitle.ok, false);
  });

  it('validates percentage bounds (1-100) and optional maxDiscountAmount cap', () => {
    const zeroPct = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ discountType: 'PERCENTAGE', discountValue: 0 })
    );
    assert.equal(zeroPct.ok, false);

    const overPct = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ discountType: 'PERCENTAGE', discountValue: 120 })
    );
    assert.equal(overPct.ok, false);

    const validPct = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        code: ' campus20 ',
        discountType: 'PERCENTAGE',
        discountValue: 20,
        maxDiscountAmount: 100,
      })
    );
    assert.equal(validPct.ok, true);
    if (validPct.ok) {
      assert.equal(validPct.data.code, 'CAMPUS20');
      assert.equal(validPct.data.discountType, 'PERCENTAGE');
      assert.equal(validPct.data.discountValue, 20);
      assert.equal(validPct.data.maxDiscountAmount, 100);
      assert.equal(validPct.data.freeItemName, null);
    }
  });

  it('requires free item name for FREE_ITEM coupons and preserves prompt settings', () => {
    const missingItem = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        discountType: 'FREE_ITEM',
        discountValue: 119,
        freeItemName: '',
      })
    );
    assert.equal(missingItem.ok, false);

    const validFree = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        code: 'birthday',
        discountType: 'FREE_ITEM',
        discountValue: 150,
        freeItemName: 'Choco Lava Cake',
        requiresInstruction: true,
        instructionPrompt: 'Name on cake',
      })
    );
    assert.equal(validFree.ok, true);
    if (validFree.ok) {
      assert.equal(validFree.data.freeItemName, 'Choco Lava Cake');
      assert.equal(validFree.data.requiresInstruction, true);
      assert.equal(validFree.data.instructionPrompt, 'Name on cake');
    }
  });

  it('enforces branch selection, specific user selection, usage cap ordering, and date range', () => {
    const noBranches = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ allBranches: false, branchIds: [] })
    );
    assert.equal(noBranches.ok, false);

    const noUsers = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ userFilter: 'SPECIFIC_USERS', targetedUserIds: [] })
    );
    assert.equal(noUsers.ok, false);

    const badCaps = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({ maxUsesPerUser: 5, totalMaxUses: 2 })
    );
    assert.equal(badCaps.ok, false);

    const badDates = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        startDate: '2026-12-20',
        endDate: '2026-12-10',
      })
    );
    assert.equal(badDates.ok, false);

    const validScoped = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        allBranches: false,
        branchIds: ['b1', 'b1'],
        userFilter: 'SPECIFIC_USERS',
        targetedUserIds: ['u1'],
        maxUsesPerUser: 1,
        totalMaxUses: 10,
        startDate: '2026-12-16',
        endDate: '2026-12-31',
      })
    );
    assert.equal(validScoped.ok, true);
    if (validScoped.ok) {
      assert.deepEqual(validScoped.data.branchIds, ['b1']);
      assert.deepEqual(validScoped.data.targetedUserIds, ['u1']);
    }
  });

  it('validates BILL_FIXED full-bill flat coupons while blocking ₹0 amounts', () => {
    const zeroBill = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        code: 'PACKING15',
        discountType: 'BILL_FIXED',
        discountValue: 0,
      })
    );
    assert.equal(zeroBill.ok, false);

    const validBill = validateAndNormalizeCouponInput(
      makeValidFlatCoupon({
        code: 'packing15',
        discountType: 'BILL_FIXED',
        discountValue: 15,
        minOrderAmount: 1,
      })
    );
    assert.equal(validBill.ok, true);
    if (validBill.ok) {
      assert.equal(validBill.data.code, 'PACKING15');
      assert.equal(validBill.data.discountType, 'BILL_FIXED');
      assert.equal(validBill.data.discountValue, 15);
      assert.equal(validBill.data.freeItemName, null);
      assert.equal(validBill.data.maxDiscountAmount, null);
    }
  });
});

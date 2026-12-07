import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OrderStatus } from '@prisma/client';
import { formatCurrency, toWholeRupees } from '../src/lib/utils/currency';
import { calculateOrderPricingBreakdown } from '../src/lib/customer/pricing';
import {
  formatIndianPhone,
  formatTime12Hour,
  getNextOpeningIsoIST,
  isBranchCurrentlyOpen,
  toTelHref,
} from '../src/lib/customer/branch-utils';
import {
  getRoleHomePath,
  isOperationalRole,
  PERMISSIONS,
  ROLES,
} from '../src/lib/permissions/definitions';
import { hasPermission, hasRole } from '../src/lib/permissions/check';
import {
  signRoleCookieValue,
  verifyRoleCookieValue,
} from '../src/lib/auth/role-cookie';
import {
  canCustomerCancelOrderStatus,
  isValidOrderStatusTransition,
} from '../src/lib/orders/transitions';
import type { AuthUser } from '../src/lib/auth/types';

describe('Currency formatting & normalization (INR)', () => {
  it('formats whole rupees in Indian locale without decimals', () => {
    assert.equal(formatCurrency(199), '₹199');
    assert.equal(formatCurrency(1299), '₹1,299');
    assert.equal(formatCurrency(0), '₹0');
    assert.equal(formatCurrency(null), '₹0');
    assert.equal(formatCurrency('invalid'), '₹0');
  });

  it('normalizes numbers cleanly to non-negative whole rupees', () => {
    assert.equal(toWholeRupees(199.6), 200);
    assert.equal(toWholeRupees(-50), 0);
    assert.equal(toWholeRupees('149'), 149);
  });
});

describe('Pricing breakdown calculation (Pickup vs Delivery)', () => {
  it('computes Pickup subtotal, GST (5%), packaging charge, and total with 0 delivery fee', () => {
    const res = calculateOrderPricingBreakdown({
      subtotal: 400,
      orderType: 'TAKEAWAY',
      config: {
        gstPercent: 5,
        packagingCharge: 15,
        deliveryFee: 30,
        freeDeliveryAbove: 499,
        minOrderValue: 99,
      },
    });

    assert.equal(res.subtotal, 400);
    assert.equal(res.discount, 0);
    assert.equal(res.taxableAmount, 400);
    assert.equal(res.gstAmount, 20);
    assert.equal(res.packagingCharge, 15);
    assert.equal(res.deliveryFee, 0);
    assert.equal(res.total, 435);
    assert.equal(res.meetsMinOrder, true);
  });

  it('applies delivery fee below threshold and waives it above free-delivery threshold', () => {
    const belowThreshold = calculateOrderPricingBreakdown({
      subtotal: 200,
      orderType: 'DELIVERY',
      config: {
        gstPercent: 5,
        packagingCharge: 15,
        deliveryFee: 25,
        freeDeliveryAbove: 399,
        minOrderValue: 99,
      },
    });
    assert.equal(belowThreshold.deliveryFee, 25);
    assert.equal(belowThreshold.amountForFreeDelivery, 199);
    assert.equal(belowThreshold.meetsMinOrder, true);
    assert.equal(belowThreshold.total, 200 + 10 + 15 + 25);

    const freeDelivery = calculateOrderPricingBreakdown({
      subtotal: 450,
      orderType: 'DELIVERY',
      config: {
        gstPercent: 5,
        packagingCharge: 15,
        deliveryFee: 25,
        freeDeliveryAbove: 399,
        minOrderValue: 99,
      },
    });
    assert.equal(freeDelivery.deliveryFee, 0);
    assert.equal(freeDelivery.amountForFreeDelivery, 0);
  });

  it('enforces minimum order value and clamps discounts cleanly', () => {
    const tooSmall = calculateOrderPricingBreakdown({
      subtotal: 70,
      discountAmount: 200,
      orderType: 'DELIVERY',
      config: { minOrderValue: 99 },
    });
    assert.equal(tooSmall.discount, 70);
    assert.equal(tooSmall.taxableAmount, 0);
    assert.equal(tooSmall.meetsMinOrder, false);
    assert.equal(tooSmall.minOrderShortfall, 29);
  });
});

describe('IST Operating Hours & Indian Phone Formatting', () => {
  it('computes open/closed accurately in Asia/Kolkata (UTC+05:30)', () => {
    // 10:00 AM IST = 04:30 UTC -> CLOSED (opens 11:00 AM IST)
    const morningBeforeOpen = new Date('2026-10-15T04:30:00.000Z');
    assert.equal(isBranchCurrentlyOpen('11:00', '23:00', morningBeforeOpen), false);

    // 2:30 PM IST = 09:00 UTC -> OPEN
    const afternoonOpen = new Date('2026-10-15T09:00:00.000Z');
    assert.equal(isBranchCurrentlyOpen('11:00', '23:00', afternoonOpen), true);

    // 11:15 PM IST = 17:45 UTC -> CLOSED
    const lateClosed = new Date('2026-10-15T17:45:00.000Z');
    assert.equal(isBranchCurrentlyOpen('11:00', '23:00', lateClosed), false);

    // Overnight branch schedule (11:00 to 01:00) at 12:30 AM IST (19:00 UTC prev day) -> OPEN
    const lateOvernightOpen = new Date('2026-10-15T19:00:00.000Z');
    assert.equal(isBranchCurrentlyOpen('11:00', '01:00', lateOvernightOpen), true);
  });

  it('formats times, tap-to-call numbers, and next opening ISO timestamp', () => {
    assert.equal(formatTime12Hour('11:00'), '11:00 AM');
    assert.equal(formatTime12Hour('23:00'), '11:00 PM');
    assert.equal(formatIndianPhone('8005497014'), '+91 80054 97014');
    assert.equal(toTelHref('8005497014'), 'tel:+918005497014');

    const nextOpenIso = getNextOpeningIsoIST('11:00', new Date('2026-10-15T04:00:00.000Z'));
    assert.equal(nextOpenIso, '2026-10-15T05:30:00.000Z');
  });
});

describe('Role Guards, Redirects & Signed Role Cookies', () => {
  const customerUser: AuthUser = {
    id: 'u-cust',
    name: 'Test Student',
    email: 'student@lpu.in',
    role: ROLES.CUSTOMER,
    permissions: [],
    isActive: true,
  };

  const staffUser: AuthUser = {
    id: 'u-staff',
    name: 'Kitchen Staff',
    email: 'staff@ovenxpress.in',
    role: ROLES.STAFF,
    permissions: [PERMISSIONS.KITCHEN_READ, PERMISSIONS.KITCHEN_START],
    isActive: true,
  };

  const ownerUser: AuthUser = {
    id: 'u-owner',
    name: 'Kitchen Owner',
    email: 'owner@ovenxpress.in',
    role: ROLES.OWNER,
    permissions: [],
    isActive: true,
  };

  it('distinguishes operational staff from customer accounts cleanly', () => {
    assert.equal(isOperationalRole(ROLES.CUSTOMER), false);
    assert.equal(isOperationalRole(ROLES.STAFF), true);
    assert.equal(isOperationalRole(ROLES.MANAGER), true);
    assert.equal(isOperationalRole(ROLES.OWNER), true);

    assert.equal(getRoleHomePath(ROLES.CUSTOMER), '/account');
    assert.equal(getRoleHomePath(ROLES.STAFF), '/staff');
    assert.equal(getRoleHomePath(ROLES.MANAGER), '/manager');
    assert.equal(getRoleHomePath(ROLES.OWNER), '/owner');
  });

  it('enforces role and permission assertions strictly', () => {
    assert.equal(hasRole(customerUser, [ROLES.STAFF, ROLES.MANAGER, ROLES.OWNER]), false);
    assert.equal(hasRole(staffUser, [ROLES.STAFF, ROLES.MANAGER, ROLES.OWNER]), true);
    assert.equal(hasPermission(customerUser, PERMISSIONS.ORDER_READ), false);
    assert.equal(hasPermission(staffUser, PERMISSIONS.KITCHEN_START), true);
    assert.equal(hasPermission(staffUser, PERMISSIONS.BRANCH_CREATE), false);
    assert.equal(hasPermission(ownerUser, PERMISSIONS.BRANCH_CREATE), true);
  });

  it('signs and verifies ox_user_role cookie and rejects tampered role values', async () => {
    const signedCustomer = await signRoleCookieValue('CUSTOMER');
    assert.equal(await verifyRoleCookieValue(signedCustomer), 'customer');

    const [, sig] = signedCustomer.split('.');
    const tamperedToOwner = `owner.${sig}`;
    assert.equal(await verifyRoleCookieValue(tamperedToOwner), null);
    assert.equal(await verifyRoleCookieValue('owner'), null);
  });
});

describe('Order Lifecycle State Machine Transitions', () => {
  it('permits forward kitchen flow & customer pre-prep cancellation only', () => {
    assert.equal(
      isValidOrderStatusTransition(OrderStatus.PENDING, OrderStatus.CONFIRMED),
      true
    );
    assert.equal(
      isValidOrderStatusTransition(OrderStatus.CONFIRMED, OrderStatus.PREPARING),
      true
    );
    assert.equal(
      isValidOrderStatusTransition(OrderStatus.PREPARING, OrderStatus.READY),
      true
    );
    assert.equal(
      isValidOrderStatusTransition(OrderStatus.READY, OrderStatus.COMPLETED),
      true
    );

    assert.equal(
      isValidOrderStatusTransition(OrderStatus.COMPLETED, OrderStatus.PREPARING),
      false
    );
    assert.equal(
      isValidOrderStatusTransition(OrderStatus.CANCELLED, OrderStatus.CONFIRMED),
      false
    );

    assert.equal(canCustomerCancelOrderStatus(OrderStatus.PENDING), true);
    assert.equal(canCustomerCancelOrderStatus(OrderStatus.CONFIRMED), true);
    assert.equal(canCustomerCancelOrderStatus(OrderStatus.PREPARING), false);
    assert.equal(canCustomerCancelOrderStatus(OrderStatus.READY), false);
  });
});

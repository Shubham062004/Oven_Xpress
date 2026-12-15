import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderFingerprint,
  extractStoredAddOnIds,
  formatMinutesAgoLabel,
  isPlacedKitchenOrderStatus,
  isStalePendingOrder,
} from '@/lib/orders/duplicate-order-utils';

describe('Duplicate order fingerprinting & pending order consistency helpers', () => {
  it('produces identical fingerprints regardless of item or add-on ordering', () => {
    const fpA = buildOrderFingerprint({
      branchId: 'branch-tb1',
      orderType: 'TAKEAWAY',
      items: [
        {
          menuItemId: 'item-garlic-bread',
          quantity: 1,
        },
        {
          menuItemId: 'item-pepperoni',
          quantity: 2,
          variantName: 'Medium (10")',
          addOnIds: ['extra-cheese', 'jalapenos'],
        },
      ],
    });

    const fpB = buildOrderFingerprint({
      branchId: 'branch-tb1',
      orderType: 'takeaway',
      items: [
        {
          menuItemId: 'item-pepperoni',
          quantity: 2,
          variantName: '  medium (10") ',
          addOnIds: ['JALAPENOS', 'Extra-Cheese'],
        },
        {
          menuItemId: 'item-garlic-bread',
          quantity: 1,
          variantName: null,
          addOnIds: [],
        },
      ],
    });

    assert.equal(fpA, fpB);
  });

  it('distinguishes fingerprints across quantities, variants, add-ons, order types, and branches', () => {
    const base = buildOrderFingerprint({
      branchId: 'branch-1',
      orderType: 'TAKEAWAY',
      items: [{ menuItemId: 'pizza-1', quantity: 1, variantName: 'Regular', addOnIds: ['dip-1'] }],
    });

    assert.notEqual(
      buildOrderFingerprint({
        branchId: 'branch-1',
        orderType: 'DELIVERY',
        items: [{ menuItemId: 'pizza-1', quantity: 1, variantName: 'Regular', addOnIds: ['dip-1'] }],
      }),
      base
    );

    assert.notEqual(
      buildOrderFingerprint({
        branchId: 'branch-1',
        orderType: 'TAKEAWAY',
        items: [{ menuItemId: 'pizza-1', quantity: 2, variantName: 'Regular', addOnIds: ['dip-1'] }],
      }),
      base
    );

    assert.notEqual(
      buildOrderFingerprint({
        branchId: 'branch-1',
        orderType: 'TAKEAWAY',
        items: [{ menuItemId: 'pizza-1', quantity: 1, variantName: 'Large', addOnIds: ['dip-1'] }],
      }),
      base
    );

    assert.notEqual(
      buildOrderFingerprint({
        branchId: 'branch-2',
        orderType: 'TAKEAWAY',
        items: [{ menuItemId: 'pizza-1', quantity: 1, variantName: 'Regular', addOnIds: ['dip-1'] }],
      }),
      base
    );
  });

  it('extracts canonical sorted add-on IDs from stored OrderItem JSON', () => {
    assert.deepEqual(extractStoredAddOnIds(null), []);
    assert.deepEqual(extractStoredAddOnIds([]), []);
    assert.deepEqual(
      extractStoredAddOnIds([
        { id: 'dip-2', name: 'Garlic Dip', price: 25 },
        { id: 'cheese-1', name: 'Extra Mozzarella', price: 45 },
      ]),
      ['cheese-1', 'dip-2']
    );
    assert.deepEqual(extractStoredAddOnIds([{ name: 'Olives' }, 'Jalapenos']), [
      'jalapenos',
      'olives',
    ]);
  });

  it('identifies stale unpaid PENDING orders while protecting paid or confirmed orders', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    const tenMinAgo = new Date('2026-12-15T11:50:00.000Z');
    const sixteenMinAgo = new Date('2026-12-15T11:44:00.000Z');

    assert.equal(
      isStalePendingOrder({ status: 'PENDING', createdAt: tenMinAgo, paymentStatus: 'PENDING' }, now),
      false
    );
    assert.equal(
      isStalePendingOrder(
        { status: 'PENDING', createdAt: sixteenMinAgo, paymentStatus: 'PENDING' },
        now
      ),
      true
    );
    assert.equal(
      isStalePendingOrder(
        { status: 'PENDING', createdAt: sixteenMinAgo, paymentStatus: 'SUCCESS' },
        now
      ),
      false
    );
    assert.equal(
      isStalePendingOrder(
        { status: 'CONFIRMED', createdAt: sixteenMinAgo, paymentStatus: 'PENDING' },
        now
      ),
      false
    );
  });

  it('matches kitchen/placed order status consistency rules', () => {
    assert.equal(isPlacedKitchenOrderStatus('CONFIRMED'), true);
    assert.equal(isPlacedKitchenOrderStatus('PREPARING'), true);
    assert.equal(isPlacedKitchenOrderStatus('READY'), true);
    assert.equal(isPlacedKitchenOrderStatus('COMPLETED'), true);
    assert.equal(isPlacedKitchenOrderStatus('PENDING'), false);
    assert.equal(isPlacedKitchenOrderStatus('CANCELLED'), false);
    assert.equal(isPlacedKitchenOrderStatus('REFUNDED'), false);
  });

  it('formats elapsed minute labels naturally', () => {
    assert.equal(formatMinutesAgoLabel(0), 'just now');
    assert.equal(formatMinutesAgoLabel(1), '1 minute ago');
    assert.equal(formatMinutesAgoLabel(4), '4 minutes ago');
  });
});

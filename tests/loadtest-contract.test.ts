import test from 'node:test';
import assert from 'node:assert/strict';
import { cashOrderSchema } from '../src/lib/customer/cash-order-schema';

test('cashOrderSchema accepts valid CASH order payload and strips paymentMethod tampering', () => {
  const result = cashOrderSchema.safeParse({
    branchId: 'branch-fs-lpu',
    orderType: 'TAKEAWAY',
    customerName: 'Rush Student',
    customerPhone: '9876543210',
    items: [{ menuItemId: 'item-1', quantity: 2 }],
    paymentMethod: 'UPI',
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal('paymentMethod' in result.data, false);
    assert.equal(result.data.items.length, 1);
  }
});

test('cashOrderSchema rejects empty carts or out-of-range item quantities', () => {
  const emptyCart = cashOrderSchema.safeParse({
    branchId: 'branch-fs-lpu',
    customerName: 'Student',
    customerPhone: '9876543210',
    items: [],
  });
  assert.equal(emptyCart.success, false);

  const oversized = cashOrderSchema.safeParse({
    branchId: 'branch-fs-lpu',
    customerName: 'Student',
    customerPhone: '9876543210',
    items: [{ menuItemId: 'item-1', quantity: 99 }],
  });
  assert.equal(oversized.success, false);
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canDirectlyCancelOrderRole,
  CUSTOMER_CANCELLATION_REASON_PRESETS,
  DEFAULT_OPERATIONAL_CANCELLATION_CUSTOMER_REASON,
  DEFAULT_STOCK_CANCELLATION_CUSTOMER_REASON,
  sanitizeCustomerCancellationReason,
  validateAppropriateCancellationReason,
} from '@/lib/orders/cancellation-utils';

describe('Customer cancellation reason sanitization & staff approval rules', () => {
  it('revokes direct order cancellation capability from STAFF and CUSTOMER while allowing MANAGER and OWNER', () => {
    assert.equal(canDirectlyCancelOrderRole('STAFF'), false);
    assert.equal(canDirectlyCancelOrderRole('staff'), false);
    assert.equal(canDirectlyCancelOrderRole('CUSTOMER'), false);
    assert.equal(canDirectlyCancelOrderRole('MANAGER'), true);
    assert.equal(canDirectlyCancelOrderRole('OWNER'), true);
  });

  it('masks internal Missing stock / E2E / quantity diagnostic strings from customer views', () => {
    const rawScreenshotLeak =
      'asdfghjkl; — Missing stock: E2E Flour 1790005335883 (need 1 KG, have 0 KG), Pizza Dough (need 0.25 KG, have 0 KG)';
    assert.equal(
      sanitizeCustomerCancellationReason(rawScreenshotLeak),
      DEFAULT_STOCK_CANCELLATION_CUSTOMER_REASON
    );

    assert.equal(
      sanitizeCustomerCancellationReason(
        'Cancelled by Kitchen due to insufficient inventory: Paneer (need 1 KG, have 0 KG)'
      ),
      DEFAULT_STOCK_CANCELLATION_CUSTOMER_REASON
    );

    assert.equal(
      sanitizeCustomerCancellationReason('asdfghjkl'),
      DEFAULT_OPERATIONAL_CANCELLATION_CUSTOMER_REASON
    );

    assert.equal(sanitizeCustomerCancellationReason('   '), null);
    assert.equal(sanitizeCustomerCancellationReason(null), null);
  });

  it('preserves appropriate customer-facing reasons cleanly', () => {
    const clean = 'One or more items in your order are currently unavailable at this branch.';
    assert.equal(sanitizeCustomerCancellationReason(clean), clean);
  });

  it('requires Branch Manager / Owner to enter a clear polite reason instead of gibberish or stock leaks', () => {
    assert.equal(validateAppropriateCancellationReason('').ok, false);
    assert.equal(validateAppropriateCancellationReason('cancel').ok, false);
    assert.equal(validateAppropriateCancellationReason('asdfghjkl;').ok, false);
    assert.equal(validateAppropriateCancellationReason('sorry asdfgh item out').ok, false);
    assert.equal(
      validateAppropriateCancellationReason(
        'Missing stock: Dough (need 1 KG, have 0 KG)'
      ).ok,
      false
    );

    for (const preset of CUSTOMER_CANCELLATION_REASON_PRESETS) {
      const check = validateAppropriateCancellationReason(preset);
      assert.equal(check.ok, true);
    }

    const customValid = validateAppropriateCancellationReason(
      'We are sorry — fresh pizza dough sold out just before your order.'
    );
    assert.equal(customValid.ok, true);
  });
});

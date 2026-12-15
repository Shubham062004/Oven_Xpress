import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPhoneMatchVariants,
  isValidIndianMobile,
  isValidIndianPincode,
  normalizeIndianPhone,
  normalizeTenDigitContactPhone,
  sanitizePhoneInput,
  sanitizePincodeInput,
} from '@/lib/utils/phone';
import { quickEmployeeInputSchema } from '@/lib/validations/employee';
import { registerSchema, updateProfileSchema } from '@/lib/validations/auth';
import { customerSchema } from '@/lib/validations/customers';
import { createOrderSchema } from '@/lib/validations/orders';

describe('Indian phone, PIN code & identity normalization guards', () => {
  it('accepts valid 10-digit Indian mobiles and explicit +91 / 0 prefixes', () => {
    assert.equal(normalizeIndianPhone('9876543210'), '9876543210');
    assert.equal(normalizeIndianPhone('+91 98765 43210'), '9876543210');
    assert.equal(normalizeIndianPhone('+919876543210'), '9876543210');
    assert.equal(normalizeIndianPhone('09876543210'), '9876543210');
    assert.equal(isValidIndianMobile('6123456789'), true);
  });

  it('rejects <10 digits, >10 digits, non-Indian prefixes, and garbage inputs', () => {
    assert.equal(normalizeIndianPhone('987654321'), null);
    assert.equal(normalizeIndianPhone('828585850505'), null);
    assert.equal(normalizeIndianPhone('585885858686'), null);
    assert.equal(normalizeIndianPhone('98765432101'), null);
    assert.equal(normalizeIndianPhone('5123456789'), null);
    assert.equal(normalizeIndianPhone('abc1234567'), null);
    assert.equal(isValidIndianMobile('1234567'), false);
  });

  it('caps UI phone and PIN code inputs cleanly without allowing extra digits', () => {
    assert.equal(sanitizePhoneInput('98765432101234'), '9876543210');
    assert.equal(sanitizePhoneInput('+91 98765 43210'), '9876543210');
    assert.equal(sanitizePhoneInput('09876543210'), '9876543210');
    assert.equal(sanitizePhoneInput('ab98-765 43210xx9'), '9876543210');

    assert.equal(sanitizePincodeInput('144411999'), '144411');
    assert.equal(isValidIndianPincode('144411'), true);
    assert.equal(isValidIndianPincode('044411'), false);
    assert.equal(isValidIndianPincode('14441'), false);
  });

  it('builds consistent phone variants for cross-format DB uniqueness checks', () => {
    const variants = buildPhoneMatchVariants('+91 98765 43210');
    assert.ok(variants.includes('9876543210'));
    assert.ok(variants.includes('+919876543210'));
    assert.ok(variants.includes('+91 98765 43210'));
    assert.ok(variants.includes('09876543210'));

    assert.equal(normalizeTenDigitContactPhone('+91 22 1234 5678'), '2212345678');
    assert.equal(normalizeTenDigitContactPhone('221234567890'), null);
  });

  it('enforces 10-digit phones and canonical email/ID in employee, auth, customer, and order schemas', () => {
    const badEmp = quickEmployeeInputSchema.safeParse({
      name: 'Rahul Sharma',
      email: 'Rahul@OvenXpress.com',
      phone: '987654321012',
      employeeCode: 'emp-101',
      joiningDate: '2026-12-15',
      salary: 18000,
    });
    assert.equal(badEmp.success, false);

    const goodEmp = quickEmployeeInputSchema.safeParse({
      name: 'Rahul Sharma',
      email: '  Rahul@OvenXpress.com ',
      phone: '+91 98765 43210',
      employeeCode: 'emp-101',
      joiningDate: '2026-12-15',
      salary: 18000,
    });
    assert.equal(goodEmp.success, true);
    if (goodEmp.success) {
      assert.equal(goodEmp.data.phone, '9876543210');
      assert.equal(goodEmp.data.email, 'rahul@ovenxpress.com');
      assert.equal(goodEmp.data.employeeCode, 'EMP-101');
    }

    assert.equal(
      registerSchema.safeParse({
        name: 'Asha Devi',
        email: 'asha@example.com',
        phone: '98765432101',
        password: 'StrongPassword@1',
        confirmPassword: 'StrongPassword@1',
      }).success,
      false
    );

    assert.equal(
      updateProfileSchema.safeParse({
        firstName: 'Asha',
        phone: '98765432101',
      }).success,
      false
    );

    assert.equal(
      customerSchema.safeParse({
        name: 'Pro Gamer',
        phone: '828585850505',
      }).success,
      false
    );

    assert.equal(
      createOrderSchema.safeParse({
        branchId: 'b1',
        orderType: 'DELIVERY',
        customerName: 'Pro Gamer',
        customerPhone: '585885858686',
        deliveryAddress: 'BH1 Room 204',
        items: [{ menuItemId: 'item-1', quantity: 1 }],
      }).success,
      false
    );
  });
});

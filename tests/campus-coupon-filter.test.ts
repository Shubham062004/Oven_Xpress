import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CAMPUS_EMAIL_ALLOWLIST,
  isVerifiedCampusEmailEligible,
  parseCampusEmailAllowlist,
  validateAndNormalizeCouponInput,
} from '../src/lib/coupons/coupon-validation';

describe('Verified campus email coupon filter', () => {
  it('parses configurable allowlist domains and normalizes casing and @ prefixes', () => {
    assert.deepEqual(parseCampusEmailAllowlist(undefined), ['lpu.in', 'lpu.co.in']);
    assert.deepEqual(
      parseCampusEmailAllowlist(' @LPU.IN, lpu.co.in ; alumni.lpu.in '),
      ['lpu.in', 'lpu.co.in', 'alumni.lpu.in']
    );
    assert.equal(DEFAULT_CAMPUS_EMAIL_ALLOWLIST, 'lpu.in,lpu.co.in');
  });

  it('requires both an allowed campus domain and verified email status', () => {
    const validVerified = isVerifiedCampusEmailEligible({
      email: 'student.2026@lpu.in',
      emailVerified: new Date('2026-12-01T10:00:00Z'),
      allowlistRaw: 'lpu.in,lpu.co.in',
    });
    assert.equal(validVerified.eligible, true);
    assert.equal(validVerified.normalizedDomain, 'lpu.in');

    const validSubdomain = isVerifiedCampusEmailEligible({
      email: 'hostel.lead@mail.lpu.co.in',
      emailVerified: new Date(),
      allowlistRaw: 'lpu.in,lpu.co.in',
    });
    assert.equal(validSubdomain.eligible, true);

    const unverifiedCampus = isVerifiedCampusEmailEligible({
      email: 'unverified@lpu.in',
      emailVerified: null,
      allowlistRaw: 'lpu.in,lpu.co.in',
    });
    assert.equal(unverifiedCampus.eligible, false);
    assert.equal(unverifiedCampus.reason, 'EMAIL_NOT_VERIFIED');
  });

  it('blocks lookalike domains and personal Gmail accounts even if verified', () => {
    const lookalike = isVerifiedCampusEmailEligible({
      email: 'attacker@notlpu.in',
      emailVerified: new Date(),
      allowlistRaw: 'lpu.in,lpu.co.in',
    });
    assert.equal(lookalike.eligible, false);
    assert.equal(lookalike.reason, 'DOMAIN_NOT_ALLOWED');

    const gmail = isVerifiedCampusEmailEligible({
      email: 'student@gmail.com',
      emailVerified: new Date(),
      allowlistRaw: 'lpu.in,lpu.co.in',
    });
    assert.equal(gmail.eligible, false);
    assert.equal(gmail.reason, 'DOMAIN_NOT_ALLOWED');
  });

  it('validates VERIFIED_CAMPUS_EMAIL coupon creation payloads cleanly', () => {
    const valid = validateAndNormalizeCouponInput({
      code: 'CAMPUS10',
      title: 'LPU Student Discount',
      discountType: 'PERCENTAGE',
      discountValue: 10,
      minOrderAmount: 199,
      maxDiscountAmount: 75,
      allBranches: true,
      userFilter: 'VERIFIED_CAMPUS_EMAIL',
      isActive: false,
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.data.userFilter, 'VERIFIED_CAMPUS_EMAIL');
      assert.equal(valid.data.isActive, false);
    }
  });
});

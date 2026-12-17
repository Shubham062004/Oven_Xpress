import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateOptionalFssai,
  validateOptionalGstin,
  validateOptionalEmail,
  validateOptionalPhone,
  validateOptionalInstagramHandle,
  sanitizePublicBusinessField,
} from '../src/lib/settings/legal-validators';
import { buildPublicBusinessInfoFromMap } from '../src/lib/settings/business-info-shared';
import { SETTING_DEFINITIONS } from '../src/lib/settings/setting-definitions';

test('validateOptionalGstin accepts blank or valid 15-char GSTIN and rejects malformed values', () => {
  assert.deepEqual(validateOptionalGstin('   '), { success: true, data: '' });

  const valid = validateOptionalGstin('03abcde1234f1z5');
  assert.equal(valid.success, true);
  assert.equal(valid.data, '03ABCDE1234F1Z5');

  const badLength = validateOptionalGstin('03ABCDE1234F1Z');
  assert.equal(badLength.success, false);

  const badFormat = validateOptionalGstin('ZZABCDE1234F1Z5');
  assert.equal(badFormat.success, false);

  const badMissingZ = validateOptionalGstin('03ABCDE1234F1A5');
  assert.equal(badMissingZ.success, false);
});

test('validateOptionalFssai accepts blank or 14 digits and rejects other lengths', () => {
  assert.deepEqual(validateOptionalFssai(''), { success: true, data: '' });

  const valid = validateOptionalFssai('1212 4001 0001 23');
  assert.equal(valid.success, true);
  assert.equal(valid.data, '12124001000123');

  assert.equal(validateOptionalFssai('1234567890123').success, false);
  assert.equal(validateOptionalFssai('123456789012345').success, false);
  assert.equal(validateOptionalFssai('1212400100012A').success, false);
});

test('validateOptionalEmail, phone, and instagram handle behave consistently', () => {
  assert.equal(validateOptionalEmail('').success, true);
  assert.equal(validateOptionalEmail('care@ovenxpress.in').success, true);
  assert.equal(validateOptionalEmail('not-an-email').success, false);

  assert.equal(validateOptionalPhone('').success, true);
  assert.equal(validateOptionalPhone('+91 80054 97014').success, true);
  assert.equal(validateOptionalPhone('12345').success, false);

  assert.deepEqual(validateOptionalInstagramHandle('@ovenxpress.lpu'), {
    success: true,
    data: 'ovenxpress.lpu',
  });
  assert.equal(validateOptionalInstagramHandle('bad handle!').success, false);
});

test('sanitizePublicBusinessField strips blanks and leftover template tokens', () => {
  assert.equal(sanitizePublicBusinessField(''), null);
  assert.equal(sanitizePublicBusinessField('   '), null);
  assert.equal(sanitizePublicBusinessField('[LEGAL BUSINESS NAME]'), null);
  assert.equal(sanitizePublicBusinessField('[FSSAI_NO]'), null);
  assert.equal(sanitizePublicBusinessField('[GSTIN]'), null);
  assert.equal(sanitizePublicBusinessField('[SUPPORT_EMAIL]'), null);
  assert.equal(sanitizePublicBusinessField('[PLACEHOLDER_TEXT]'), null);
  assert.equal(sanitizePublicBusinessField('Food Square Enterprises'), 'Food Square Enterprises');
});

test('buildPublicBusinessInfoFromMap hides empty legal fields and includes configured ones', () => {
  const emptyInfo = buildPublicBusinessInfoFromMap({});
  assert.equal(emptyInfo.legalName, null);
  assert.equal(emptyInfo.fssai, null);
  assert.equal(emptyInfo.gstin, null);
  assert.equal(emptyInfo.supportEmail, null);
  assert.equal(emptyInfo.whatsappNumber, null);
  assert.equal(emptyInfo.instagramHandle, null);
  assert.equal(emptyInfo.city, 'Phagwara');
  assert.equal(emptyInfo.state, 'Punjab');
  assert.equal(emptyInfo.postalCode, '144411');

  const populated = buildPublicBusinessInfoFromMap({
    BUSINESS_LEGAL_NAME: 'LPU Oven Xpress Foods LLP',
    BUSINESS_FSSAI: '12124001000123',
    BUSINESS_GSTIN: '03ABCDE1234F1Z5',
    BUSINESS_EMAIL: 'help@ovenxpress.in',
    BUSINESS_INSTAGRAM_HANDLE: '@ovenxpress.lpu',
  });
  assert.equal(populated.legalName, 'LPU Oven Xpress Foods LLP');
  assert.equal(populated.fssai, '12124001000123');
  assert.equal(populated.gstin, '03ABCDE1234F1Z5');
  assert.equal(populated.supportEmail, 'help@ovenxpress.in');
  assert.equal(populated.instagramHandle, 'ovenxpress.lpu');

  assert.equal(SETTING_DEFINITIONS.BUSINESS_GSTIN.validate('03ABCDE1234F1Z5').success, true);
  assert.equal(SETTING_DEFINITIONS.BUSINESS_FSSAI.validate('12124001000123').success, true);
});

test('public footer, legal pages, and homepage contain no bracket placeholders or TODO(owner) claims', () => {
  const filesToCheck = [
    'src/components/customer/customer-footer.tsx',
    'src/app/(customer)/privacy/page.tsx',
    'src/app/(customer)/terms/page.tsx',
    'src/app/(customer)/refund-policy/page.tsx',
    'src/app/(customer)/food-safety/page.tsx',
    'src/app/(customer)/contact/page.tsx',
    'src/app/(customer)/page.tsx',
  ];

  const forbidden = [
    '[LEGAL BUSINESS NAME]',
    '[FSSAI_NO]',
    '[GSTIN]',
    '[SUPPORT_EMAIL]',
    '[REGISTERED ADDRESS]',
    '[EFFECTIVE DATE]',
    '[JURISDICTION CITY, PUNJAB, INDIA]',
    'TODO(owner)',
    'FALLBACK_TESTIMONIALS',
    'volcanic stone',
    'zero palm oil',
    '100% whole milk mozzarella',
  ];

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    for (const token of forbidden) {
      assert.equal(
        content.includes(token),
        false,
        `${rel} must not contain leftover token "${token}"`
      );
    }
  }
});

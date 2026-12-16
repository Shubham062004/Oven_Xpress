import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUG_CATEGORIES,
  CUSTOMER_BUG_CATEGORIES,
  STAFF_BUG_CATEGORIES,
  createBugReportSchema,
} from '@/lib/validations/bug-reports';
import {
  deriveBugReportTitle,
  extractBugReportOrigin,
  formatOriginSummary,
  getBugCategoryLabel,
} from '@/lib/bug-reports/helpers';

describe('Bug reports categories, personal issue, and origin traceability', () => {
  it('exposes PERSONAL_ISSUE only to staff categories and hides it from customer portal', () => {
    const staffHasPersonal = STAFF_BUG_CATEGORIES.some(
      (cat) => cat.value === 'PERSONAL_ISSUE' && cat.label === 'Personal Issue'
    );
    const customerHasPersonal = CUSTOMER_BUG_CATEGORIES.some(
      (cat) => cat.value === 'PERSONAL_ISSUE'
    );

    assert.equal(staffHasPersonal, true);
    assert.equal(customerHasPersonal, false);
    assert.ok(BUG_CATEGORIES.some((cat) => cat.value === 'PERSONAL_ISSUE'));
    assert.equal(getBugCategoryLabel('PERSONAL_ISSUE'), 'Personal Issue');
  });

  it('validates simplified PERSONAL_ISSUE submissions without explicit title and with anonymous flag', () => {
    const validPersonal = createBugReportSchema.safeParse({
      category: 'PERSONAL_ISSUE',
      description:
        'My evening shift schedule overlapped with my university lab timings for the last three days.',
      isAnonymous: true,
    });
    assert.equal(validPersonal.success, true);

    const tooShort = createBugReportSchema.safeParse({
      category: 'PERSONAL_ISSUE',
      description: 'Short',
      isAnonymous: true,
    });
    assert.equal(tooShort.success, false);
  });

  it('derives concise titles from paragraph descriptions when title is omitted', () => {
    const derivedPersonal = deriveBugReportTitle(
      'PERSONAL_ISSUE',
      '',
      '  Need shift adjustment\n  during final exams next week at Food Square kitchen. '
    );
    assert.ok(derivedPersonal.startsWith('Personal Issue: Need shift adjustment'));
    assert.ok(derivedPersonal.length <= 120);

    const longText = 'A'.repeat(200);
    const truncated = deriveBugReportTitle('PERSONAL_ISSUE', undefined, longText);
    assert.equal(truncated.length, 120);
    assert.ok(truncated.endsWith('...'));

    const explicit = deriveBugReportTitle('MENU', 'Menu price badge clipped', longText);
    assert.equal(explicit, 'Menu price badge clipped');
  });

  it('preserves branch origin and actual sender traceability when report is marked Anonymous', () => {
    const deviceInfo = {
      isAnonymous: true,
      submittedAs: 'ANONYMOUS',
      originBranchId: 'branch_tb2',
      originBranchName: 'Test Branch 2',
      originBranchCode: 'TB2',
      originRole: 'STAFF',
      originDesignation: 'Kitchen',
      originEmployeeCode: 'EMP-201',
      originPath: '/staff/bug-reports/new',
      actualReporterId: 'user_201',
      actualReporterName: 'Staff 201',
      actualReporterEmail: 'staff201@gmail.com',
      viewport: '1526x730',
    };

    const origin = extractBugReportOrigin(
      deviceInfo,
      {
        id: 'user_201',
        name: 'Staff 201',
        email: 'staff201@gmail.com',
      },
      '/staff/bug-reports/new'
    );

    assert.equal(origin.isAnonymous, true);
    assert.equal(origin.originBranchName, 'Test Branch 2');
    assert.equal(origin.originBranchCode, 'TB2');
    assert.equal(origin.originRole, 'STAFF');
    assert.equal(origin.originDesignation, 'Kitchen');
    assert.equal(origin.actualReporterName, 'Staff 201');
    assert.equal(origin.actualReporterEmail, 'staff201@gmail.com');

    assert.equal(
      formatOriginSummary(origin),
      'Test Branch 2 (TB2) • STAFF • Kitchen'
    );
  });
});

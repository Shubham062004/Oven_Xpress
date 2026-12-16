import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUG_CATEGORIES,
  CUSTOMER_BUG_CATEGORIES,
  STAFF_BUG_CATEGORIES,
  createBugReportSchema,
} from '@/lib/validations/bug-reports';
import {
  appendThreadEntryToDeviceInfo,
  canCloseBugReport,
  canReopenBugReport,
  canViewBugReport,
  deriveBugReportTitle,
  extractBugReportOrigin,
  formatOriginSummary,
  getBugCategoryLabel,
  parseBugReportThread,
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

  it('restricts viewing, closing, and reopening strictly to creator and Owner', () => {
    const owner = { id: 'owner_1', role: 'OWNER' };
    const creator = { id: 'staff_201', role: 'STAFF' };
    const otherStaff = { id: 'staff_202', role: 'STAFF' };
    const manager = { id: 'mgr_1', role: 'MANAGER' };

    const openReport = { userId: 'staff_201', status: 'OPEN' };
    const closedReport = { userId: 'staff_201', status: 'CLOSED' };

    // View visibility: ONLY creator and Owner
    assert.equal(canViewBugReport(owner, openReport), true);
    assert.equal(canViewBugReport(creator, openReport), true);
    assert.equal(canViewBugReport(otherStaff, openReport), false);
    assert.equal(canViewBugReport(manager, openReport), false);
    assert.equal(canViewBugReport(null, openReport), false);
    assert.equal(canViewBugReport(creator, { userId: null }), false);

    // Close: ONLY creator and Owner when not CLOSED
    assert.equal(canCloseBugReport(creator, openReport), true);
    assert.equal(canCloseBugReport(owner, openReport), true);
    assert.equal(canCloseBugReport(otherStaff, openReport), false);
    assert.equal(canCloseBugReport(manager, openReport), false);
    assert.equal(canCloseBugReport(creator, closedReport), false);

    // Reopen: ONLY creator when status is CLOSED
    assert.equal(canReopenBugReport(creator, closedReport), true);
    assert.equal(canReopenBugReport(owner, closedReport), false);
    assert.equal(canReopenBugReport(manager, closedReport), false);
    assert.equal(canReopenBugReport(otherStaff, closedReport), false);
    assert.equal(canReopenBugReport(creator, openReport), false);
  });

  it('appends replies and close/reopen events cleanly without losing origin metadata', () => {
    const baseDeviceInfo = {
      isAnonymous: true,
      originBranchName: 'Test Branch 2',
      originBranchCode: 'TB2',
    };

    const afterOwnerReply = appendThreadEntryToDeviceInfo(baseDeviceInfo, {
      id: 'reply_1',
      authorId: 'owner_1',
      authorName: 'Owner',
      authorRole: 'OWNER',
      kind: 'REPLY',
      message: 'We have updated next week shift timings.',
      createdAt: '2026-12-16T08:00:00.000Z',
    });

    const afterClose = appendThreadEntryToDeviceInfo(afterOwnerReply, {
      id: 'close_1',
      authorId: 'owner_1',
      authorName: 'Owner',
      authorRole: 'OWNER',
      kind: 'CLOSED',
      message: 'Closed by Owner.',
      createdAt: '2026-12-16T08:05:00.000Z',
    });

    const afterReopen = appendThreadEntryToDeviceInfo(afterClose, {
      id: 'reopen_1',
      authorId: 'staff_201',
      authorName: 'Sender (Anonymous)',
      authorRole: 'STAFF',
      kind: 'REOPENED',
      message: 'Reopened by sender.',
      createdAt: '2026-12-16T08:10:00.000Z',
    });

    const parsed = parseBugReportThread(afterReopen.replies);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].kind, 'REPLY');
    assert.equal(parsed[1].kind, 'CLOSED');
    assert.equal(parsed[2].kind, 'REOPENED');
    assert.equal(afterReopen.isAnonymous, true);
    assert.equal(afterReopen.originBranchCode, 'TB2');

    // Legacy fallback synthesis
    const legacyParsed = parseBugReportThread(undefined, {
      resolutionNote: 'Legacy response',
      resolvedBy: 'Owner',
      resolvedAt: '2026-12-15T10:00:00.000Z',
      status: 'RESOLVED',
    });
    assert.equal(legacyParsed.length, 1);
    assert.equal(legacyParsed[0].message, 'Legacy response');
    assert.equal(legacyParsed[0].kind, 'REPLY');
  });
});

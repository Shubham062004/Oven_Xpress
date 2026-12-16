import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  enumerateCalendarDates,
  formatLeaveDateRange,
  getLeaveTypeLabel,
  parseStrictCalendarDate,
  validateAndCountLeaveDaysIST,
} from '@/lib/attendance/leave-utils';
import { ROLE_ALLOWED_SUBPATHS } from '@/config/navigation';

describe('Employee Leave Request workflow helpers & permissions', () => {
  it('validates IST leave date ranges, calendar boundaries, and inclusive day counts', () => {
    const single = validateAndCountLeaveDaysIST({
      startDateStr: '2026-12-16',
      endDateStr: '2026-12-16',
      todayIST: '2026-12-16',
    });
    assert.equal(single.ok, true);
    if (single.ok) {
      assert.equal(single.totalDays, 1);
    }

    const multi = validateAndCountLeaveDaysIST({
      startDateStr: '2026-12-30',
      endDateStr: '2027-01-02',
      todayIST: '2026-12-16',
    });
    assert.equal(multi.ok, true);
    if (multi.ok) {
      assert.equal(multi.totalDays, 4);
      const enumerated = enumerateCalendarDates(multi.startCalDate, multi.endCalDate);
      assert.deepEqual(
        enumerated.map((d) => d.toISOString().split('T')[0]),
        ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']
      );
    }

    const past = validateAndCountLeaveDaysIST({
      startDateStr: '2026-12-15',
      endDateStr: '2026-12-16',
      todayIST: '2026-12-16',
    });
    assert.equal(past.ok, false);

    const inverted = validateAndCountLeaveDaysIST({
      startDateStr: '2026-12-20',
      endDateStr: '2026-12-18',
      todayIST: '2026-12-16',
    });
    assert.equal(inverted.ok, false);

    const tooLong = validateAndCountLeaveDaysIST({
      startDateStr: '2026-12-16',
      endDateStr: '2027-02-01',
      todayIST: '2026-12-16',
    });
    assert.equal(tooLong.ok, false);

    assert.equal(parseStrictCalendarDate('2026-02-30'), null);
  });

  it('formats leave date ranges and leave type labels cleanly', () => {
    const start = parseStrictCalendarDate('2026-12-20')!;
    const end = parseStrictCalendarDate('2026-12-22')!;
    assert.match(formatLeaveDateRange(start, start), /20 Dec 2026/);
    assert.match(formatLeaveDateRange(start, end), /20 Dec.*22 Dec 2026/);
    assert.equal(getLeaveTypeLabel('SICK'), 'Sick Leave');
    assert.equal(getLeaveTypeLabel('EMERGENCY'), 'Emergency Leave');
  });

  it('allows staff to open /staff/notifications for leave status updates while keeping admin routes restricted', () => {
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('notifications'), true);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('orders'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('attendance'), false);
  });
});

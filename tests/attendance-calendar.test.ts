import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MONDAY_FIRST_WEEKDAYS,
  buildMondayFirstCalendarGrid,
  formatMonthTitle,
  getMonthKeyFromDateStr,
  shiftMonthKey,
} from '@/lib/attendance/calendar-utils';

describe('Monthly attendance Monday-first calendar grid', () => {
  it('renders December 2026 starting on Tuesday (1 leading empty slot under Mon)', () => {
    assert.deepEqual([...MONDAY_FIRST_WEEKDAYS], ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

    const cells = buildMondayFirstCalendarGrid({
      monthKey: '2026-12',
      todayIST: '2026-12-16',
      records: [
        {
          id: 'att-15',
          dateStr: '2026-12-15',
          dateLabel: 'Tue, 15 Dec',
          status: 'PRESENT',
          checkInIso: '2026-12-15T04:00:00.000Z',
          lunchOutIso: null,
          lunchInIso: null,
          checkOutIso: '2026-12-15T12:00:00.000Z',
          checkInTime: '09:30 AM',
          lunchOutTime: null,
          lunchInTime: null,
          checkOutTime: '05:30 PM',
          lateMinutes: 15,
          earlyDepartureMinutes: 0,
          lunchMinutes: 0,
          workedMinutes: 480,
          shiftName: 'Day Shift',
          note: null,
        },
        {
          id: 'att-06',
          dateStr: '2026-12-06',
          dateLabel: 'Sun, 6 Dec',
          status: 'ABSENT',
          checkInIso: null,
          lunchOutIso: null,
          lunchInIso: null,
          checkOutIso: null,
          checkInTime: null,
          lunchOutTime: null,
          lunchInTime: null,
          checkOutTime: null,
          lateMinutes: 0,
          earlyDepartureMinutes: 0,
          lunchMinutes: 0,
          workedMinutes: null,
          shiftName: null,
          note: null,
        },
      ],
      leaveRequests: [
        {
          id: 'lr-21',
          leaveType: 'CASUAL',
          leaveTypeLabel: 'Casual Leave',
          startDateStr: '2026-12-21',
          endDateStr: '2026-12-22',
          dateRangeLabel: '21 Dec – 22 Dec 2026',
          totalDays: 2,
          reason: 'Family event',
          status: 'APPROVED',
          reviewedByName: 'Owner',
          reviewedAtIso: '2026-12-16T08:00:00.000Z',
          reviewNote: null,
          createdAtIso: '2026-12-16T07:00:00.000Z',
        },
        {
          id: 'lr-24',
          leaveType: 'SICK',
          leaveTypeLabel: 'Sick Leave',
          startDateStr: '2026-12-24',
          endDateStr: '2026-12-24',
          dateRangeLabel: '24 Dec 2026',
          totalDays: 1,
          reason: 'Clinic visit',
          status: 'PENDING',
          reviewedByName: null,
          reviewedAtIso: null,
          reviewNote: null,
          createdAtIso: '2026-12-16T09:00:00.000Z',
        },
      ],
    });

    assert.equal(cells.length % 7, 0);
    assert.equal(cells[0]?.kind, 'EMPTY');
    assert.equal(cells[1]?.kind, 'DAY');
    assert.equal(cells[1]?.dayNumber, 1);

    const day15 = cells.find((c) => c.dateStr === '2026-12-15');
    assert.equal(day15?.visualState, 'PRESENT');
    assert.equal(day15?.isLate, true);

    const day16 = cells.find((c) => c.dateStr === '2026-12-16');
    assert.equal(day16?.isToday, true);

    const day06 = cells.find((c) => c.dateStr === '2026-12-06');
    assert.equal(day06?.visualState, 'ABSENT');

    const day21 = cells.find((c) => c.dateStr === '2026-12-21');
    const day22 = cells.find((c) => c.dateStr === '2026-12-22');
    assert.equal(day21?.visualState, 'LEAVE');
    assert.equal(day22?.visualState, 'LEAVE');

    const day24 = cells.find((c) => c.dateStr === '2026-12-24');
    assert.equal(day24?.visualState, 'PENDING_LEAVE');
  });

  it('shifts month keys accurately across year boundaries', () => {
    assert.equal(getMonthKeyFromDateStr('2026-12-16'), '2026-12');
    assert.equal(shiftMonthKey('2026-12', -1), '2026-11');
    assert.equal(shiftMonthKey('2026-01', -1), '2025-12');
    assert.equal(shiftMonthKey('2026-12', 1), '2027-01');
    assert.match(formatMonthTitle('2026-12'), /December 2026/);
  });
});

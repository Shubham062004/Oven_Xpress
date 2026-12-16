import type { StaffDashboardAttendanceRecord, StaffLeaveRequestItem } from '@/lib/reports/staff-dashboard-service';

export const MONDAY_FIRST_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export type CalendarDayVisualState =
  | 'PRESENT'
  | 'HALF_DAY'
  | 'LEAVE'
  | 'PENDING_LEAVE'
  | 'ABSENT'
  | 'NONE';

export interface CalendarDayCell {
  kind: 'EMPTY' | 'DAY';
  key: string;
  dayNumber?: number;
  dateStr?: string;
  isToday?: boolean;
  isFuture?: boolean;
  isLate?: boolean;
  visualState?: CalendarDayVisualState;
  record?: StaffDashboardAttendanceRecord | null;
  leaveRequest?: StaffLeaveRequestItem | null;
}

export function getMonthKeyFromDateStr(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(dateStr);
  return match ? `${match[1]}-${match[2]}` : '2026-12';
}

export function parseMonthKey(monthKey: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return null;
  return { year, month };
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  const shifted = new Date(Date.UTC(parsed.year, parsed.month - 1 + deltaMonths, 1, 0, 0, 0, 0));
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthTitle(monthKey: string): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, 1, 0, 0, 0, 0)).toLocaleDateString(
    'en-IN',
    {
      timeZone: 'UTC',
      month: 'long',
      year: 'numeric',
    }
  );
}

/**
 * Builds a Monday-first 7-column calendar grid for any `YYYY-MM` month,
 * mapping real Attendance rows and approved/pending LeaveRequests per date.
 */
export function buildMondayFirstCalendarGrid(params: {
  monthKey: string;
  todayIST: string;
  records: ReadonlyArray<StaffDashboardAttendanceRecord>;
  leaveRequests?: ReadonlyArray<StaffLeaveRequestItem>;
}): CalendarDayCell[] {
  const parsed = parseMonthKey(params.monthKey);
  if (!parsed) return [];

  const { year, month } = parsed;
  const firstDayUtc = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const leadingEmptyCount = (firstDayUtc.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(Date.UTC(year, month, 0, 0, 0, 0, 0)).getUTCDate();

  const recordByDate = new Map<string, StaffDashboardAttendanceRecord>();
  for (const rec of params.records) {
    recordByDate.set(rec.dateStr, rec);
  }

  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < leadingEmptyCount; i++) {
    cells.push({ kind: 'EMPTY', key: `empty-lead-${i}` });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const record = recordByDate.get(dateStr) ?? null;

    const matchingApprovedLeave =
      params.leaveRequests?.find(
        (lr) =>
          lr.status === 'APPROVED' &&
          dateStr >= lr.startDateStr &&
          dateStr <= lr.endDateStr
      ) ?? null;

    const matchingPendingLeave =
      params.leaveRequests?.find(
        (lr) =>
          lr.status === 'PENDING' &&
          dateStr >= lr.startDateStr &&
          dateStr <= lr.endDateStr
      ) ?? null;

    let visualState: CalendarDayVisualState = 'NONE';
    if (record) {
      if (record.status === 'PRESENT') visualState = 'PRESENT';
      else if (record.status === 'HALF_DAY') visualState = 'HALF_DAY';
      else if (record.status === 'LEAVE') visualState = 'LEAVE';
      else if (record.status === 'ABSENT') visualState = 'ABSENT';
    } else if (matchingApprovedLeave) {
      visualState = 'LEAVE';
    } else if (matchingPendingLeave) {
      visualState = 'PENDING_LEAVE';
    }

    cells.push({
      kind: 'DAY',
      key: dateStr,
      dayNumber: day,
      dateStr,
      isToday: dateStr === params.todayIST,
      isFuture: dateStr > params.todayIST,
      isLate: Boolean(record && record.lateMinutes > 0),
      visualState,
      record,
      leaveRequest: matchingApprovedLeave || matchingPendingLeave,
    });
  }

  const remainder = cells.length % 7;
  if (remainder > 0) {
    const trailing = 7 - remainder;
    for (let i = 0; i < trailing; i++) {
      cells.push({ kind: 'EMPTY', key: `empty-trail-${i}` });
    }
  }

  return cells;
}

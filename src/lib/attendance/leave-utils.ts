export type LeaveTypeCode = 'CASUAL' | 'SICK' | 'EMERGENCY' | 'UNPAID';
export type LeaveStatusCode = 'PENDING' | 'APPROVED' | 'DISAPPROVED';

export const LEAVE_TYPE_OPTIONS: Array<{
  value: LeaveTypeCode;
  label: string;
}> = [
  { value: 'CASUAL', label: 'Casual Leave' },
  { value: 'SICK', label: 'Sick Leave' },
  { value: 'EMERGENCY', label: 'Emergency Leave' },
  { value: 'UNPAID', label: 'Personal / Unpaid Leave' },
];

export const MAX_LEAVE_DAYS_PER_REQUEST = 30;

export function getLeaveTypeLabel(type: string): string {
  const match = LEAVE_TYPE_OPTIONS.find((opt) => opt.value === type);
  return match ? match.label : type;
}

export function parseStrictCalendarDate(dateStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function validateAndCountLeaveDaysIST(params: {
  startDateStr: string;
  endDateStr: string;
  todayIST: string;
}):
  | {
      ok: true;
      totalDays: number;
      startCalDate: Date;
      endCalDate: Date;
    }
  | {
      ok: false;
      error: string;
    } {
  const startCalDate = parseStrictCalendarDate(params.startDateStr);
  const endCalDate = parseStrictCalendarDate(params.endDateStr);
  const todayCalDate = parseStrictCalendarDate(params.todayIST);

  if (!startCalDate || !endCalDate || !todayCalDate) {
    return {
      ok: false,
      error: 'Please enter valid start and end dates (YYYY-MM-DD).',
    };
  }

  if (startCalDate.getTime() < todayCalDate.getTime()) {
    return {
      ok: false,
      error: 'Leave start date cannot be in the past.',
    };
  }

  if (endCalDate.getTime() < startCalDate.getTime()) {
    return {
      ok: false,
      error: 'Leave end date cannot be earlier than start date.',
    };
  }

  const totalDays =
    Math.round(
      (endCalDate.getTime() - startCalDate.getTime()) / (24 * 60 * 60 * 1000)
    ) + 1;

  if (totalDays > MAX_LEAVE_DAYS_PER_REQUEST) {
    return {
      ok: false,
      error: `Single leave application cannot exceed ${MAX_LEAVE_DAYS_PER_REQUEST} days.`,
    };
  }

  return {
    ok: true,
    totalDays,
    startCalDate,
    endCalDate,
  };
}

export function enumerateCalendarDates(startDate: Date, endDate: Date): Date[] {
  const dates: Date[] = [];
  const cursor = new Date(
    Date.UTC(
      startDate.getUTCFullYear(),
      startDate.getUTCMonth(),
      startDate.getUTCDate(),
      0,
      0,
      0,
      0
    )
  );
  const limit = Date.UTC(
    endDate.getUTCFullYear(),
    endDate.getUTCMonth(),
    endDate.getUTCDate(),
    0,
    0,
    0,
    0
  );

  while (cursor.getTime() <= limit && dates.length <= MAX_LEAVE_DAYS_PER_REQUEST) {
    dates.push(new Date(cursor.getTime()));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function formatLeaveDateRange(startIsoOrDate: Date | string, endIsoOrDate: Date | string): string {
  const start =
    startIsoOrDate instanceof Date ? startIsoOrDate : new Date(startIsoOrDate);
  const end = endIsoOrDate instanceof Date ? endIsoOrDate : new Date(endIsoOrDate);

  const fmtSingle = (d: Date) =>
    d.toLocaleDateString('en-IN', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  const sKey = start.toISOString().split('T')[0];
  const eKey = end.toISOString().split('T')[0];
  if (sKey === eKey) {
    return fmtSingle(start);
  }

  const sShort = start.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
  return `${sShort} – ${fmtSingle(end)}`;
}

import type { AttendanceStatus } from '@prisma/client';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export type SelfAttendancePhase =
  | 'NOT_STARTED'
  | 'WORKING_MORNING'
  | 'ON_LUNCH'
  | 'WORKING_EVENING'
  | 'COMPLETED';

/**
 * Converts a YYYY-MM-DD calendar date string into a canonical UTC midnight Date
 * matching Prisma @db.Date storage.
 */
export function parseISTCalendarDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 0, 0, 0, 0));
}

/**
 * Converts a YYYY-MM-DD calendar date string + HH:mm IST wall-clock time
 * into the exact UTC Date instant regardless of host server timezone.
 */
export function combineISTDateAndTime(dateStr: string, timeStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hours, minutes] = timeStr.split(':').map(Number);
  const utcMs =
    Date.UTC(year, (month || 1) - 1, day || 1, hours || 0, minutes || 0, 0, 0) -
    IST_OFFSET_MS;
  return new Date(utcMs);
}

/**
 * Computes closed lunch duration and net worked duration in whole minutes.
 */
export function calculateSelfAttendanceMetricsIST(
  dateStr: string,
  checkIn: Date | null,
  checkOut: Date | null,
  shift: { startTime: string; endTime: string } | null,
  lunchOut: Date | null = null,
  lunchIn: Date | null = null
): {
  lateMinutes: number;
  earlyDepartureMinutes: number;
  lunchMinutes: number;
  workedMinutes: number | null;
} {
  let lateMinutes = 0;
  let earlyDepartureMinutes = 0;
  let lunchMinutes = 0;
  let workedMinutes: number | null = null;

  if (lunchOut && lunchIn) {
    lunchMinutes = Math.max(
      0,
      Math.floor((lunchIn.getTime() - lunchOut.getTime()) / 60000)
    );
  }

  if (checkIn && checkOut) {
    const grossMinutes = Math.max(
      0,
      Math.floor((checkOut.getTime() - checkIn.getTime()) / 60000)
    );
    workedMinutes = Math.max(0, grossMinutes - lunchMinutes);
  }

  if (!shift) {
    return { lateMinutes, earlyDepartureMinutes, lunchMinutes, workedMinutes };
  }

  if (checkIn) {
    const shiftStart = combineISTDateAndTime(dateStr, shift.startTime);
    if (checkIn.getTime() > shiftStart.getTime()) {
      lateMinutes = Math.max(
        0,
        Math.floor((checkIn.getTime() - shiftStart.getTime()) / 60000)
      );
    }
  }

  if (checkOut) {
    let shiftEnd = combineISTDateAndTime(dateStr, shift.endTime);
    if (shift.endTime < shift.startTime) {
      shiftEnd = new Date(shiftEnd.getTime() + 24 * 60 * 60 * 1000);
    }
    if (checkOut.getTime() < shiftEnd.getTime()) {
      earlyDepartureMinutes = Math.max(
        0,
        Math.floor((shiftEnd.getTime() - checkOut.getTime()) / 60000)
      );
    }
  }

  return { lateMinutes, earlyDepartureMinutes, lunchMinutes, workedMinutes };
}

/**
 * Computes live real-time work seconds, lunch seconds, and current shift phase
 * from persisted punch timestamps (ISO strings or Date instances).
 */
export function computeLiveAttendanceDurations(
  timings: {
    checkIn?: Date | string | null;
    lunchOut?: Date | string | null;
    lunchIn?: Date | string | null;
    checkOut?: Date | string | null;
  } | null,
  nowMs: number
): {
  phase: SelfAttendancePhase;
  lunchSeconds: number;
  workedSeconds: number;
  lunchMinutes: number;
  workedMinutes: number;
} {
  const toMs = (v?: Date | string | null): number | null => {
    if (!v) return null;
    const ms = v instanceof Date ? v.getTime() : Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  };

  const checkInMs = toMs(timings?.checkIn);
  const lunchOutMs = toMs(timings?.lunchOut);
  const lunchInMs = toMs(timings?.lunchIn);
  const checkOutMs = toMs(timings?.checkOut);

  if (checkInMs === null) {
    return {
      phase: 'NOT_STARTED',
      lunchSeconds: 0,
      workedSeconds: 0,
      lunchMinutes: 0,
      workedMinutes: 0,
    };
  }

  let lunchSeconds = 0;
  if (lunchOutMs !== null && lunchInMs !== null) {
    lunchSeconds = Math.max(0, Math.floor((lunchInMs - lunchOutMs) / 1000));
  } else if (lunchOutMs !== null && lunchInMs === null) {
    const lunchEndRef = checkOutMs ?? nowMs;
    lunchSeconds = Math.max(0, Math.floor((lunchEndRef - lunchOutMs) / 1000));
  }

  const workEndRef = checkOutMs ?? nowMs;
  const grossSeconds = Math.max(0, Math.floor((workEndRef - checkInMs) / 1000));
  const workedSeconds = Math.max(0, grossSeconds - lunchSeconds);

  let phase: SelfAttendancePhase;
  if (checkOutMs !== null) {
    phase = 'COMPLETED';
  } else if (lunchOutMs !== null && lunchInMs === null) {
    phase = 'ON_LUNCH';
  } else if (lunchInMs !== null) {
    phase = 'WORKING_EVENING';
  } else {
    phase = 'WORKING_MORNING';
  }

  return {
    phase,
    lunchSeconds,
    workedSeconds,
    lunchMinutes: Math.floor(lunchSeconds / 60),
    workedMinutes: Math.floor(workedSeconds / 60),
  };
}

export function validateSelfCheckInEligibility(
  existing: {
    status: AttendanceStatus | string;
    checkIn: Date | null;
  } | null
): { allowed: true } | { allowed: false; reason: string } {
  if (!existing) {
    return { allowed: true };
  }
  if (existing.checkIn) {
    return {
      allowed: false,
      reason: 'Morning check-in has already been marked for today.',
    };
  }
  if (existing.status === 'LEAVE') {
    return {
      allowed: false,
      reason: 'Today is marked as Leave. Please contact your manager if this changed.',
    };
  }
  return { allowed: true };
}

export function validateSelfLunchOutEligibility(
  existing: {
    checkIn: Date | null;
    lunchOut: Date | null;
    checkOut: Date | null;
  } | null
): { allowed: true } | { allowed: false; reason: string } {
  if (!existing || !existing.checkIn) {
    return {
      allowed: false,
      reason: 'Please complete Morning Check-In before starting your lunch break.',
    };
  }
  if (existing.checkOut) {
    return {
      allowed: false,
      reason: 'Night check-out has already been recorded for today.',
    };
  }
  if (existing.lunchOut) {
    return {
      allowed: false,
      reason: 'Lunch break has already been started today.',
    };
  }
  return { allowed: true };
}

export function validateSelfLunchInEligibility(
  existing: {
    checkIn: Date | null;
    lunchOut: Date | null;
    lunchIn: Date | null;
    checkOut: Date | null;
  } | null
): { allowed: true } | { allowed: false; reason: string } {
  if (!existing || !existing.checkIn || !existing.lunchOut) {
    return {
      allowed: false,
      reason: 'Please mark Lunch Check-Out before checking back in from lunch.',
    };
  }
  if (existing.checkOut) {
    return {
      allowed: false,
      reason: 'Night check-out has already been recorded for today.',
    };
  }
  if (existing.lunchIn) {
    return {
      allowed: false,
      reason: 'Evening check-in from lunch has already been recorded.',
    };
  }
  return { allowed: true };
}

export function validateSelfCheckOutEligibility(
  existing: {
    checkIn: Date | null;
    lunchOut?: Date | null;
    lunchIn?: Date | null;
    checkOut: Date | null;
  } | null
): { allowed: true } | { allowed: false; reason: string } {
  if (!existing || !existing.checkIn) {
    return {
      allowed: false,
      reason: 'Please mark Morning Check-In first before checking out.',
    };
  }
  if (existing.checkOut) {
    return {
      allowed: false,
      reason: 'Night check-out has already been recorded for today.',
    };
  }
  if (existing.lunchOut && !existing.lunchIn) {
    return {
      allowed: false,
      reason: 'Please mark Evening Check-In (return from lunch) before Night Check-Out.',
    };
  }
  return { allowed: true };
}

/**
 * Formats an integer minute count into a concise duration label (e.g. "7h 45m").
 */
export function formatWorkedDuration(minutes: number | null): string | null {
  if (minutes === null || minutes < 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Formats live elapsed seconds cleanly (e.g. "4h 12m 08s" or "42m 15s").
 */
export function formatDurationWithSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}h ${pad(mins)}m ${pad(secs)}s`;
  }
  return `${mins}m ${pad(secs)}s`;
}

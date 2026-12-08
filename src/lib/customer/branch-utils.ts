/**
 * Pure browser-safe branch & IST hours utilities.
 * Zero server-only or database dependencies.
 * All IST calculations use explicit UTC + 05:30 math without relying on host OS timezone.
 */

export const DEFAULT_BRANCH_SLUG = 'fs-lpu';

const IST_OFFSET_MINUTES = 330; // +05:30 (India Standard Time, no DST)
const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;
const SLOT_MINUTES = 15;
const MAX_SCHEDULE_AHEAD_MS = 24 * 60 * 60 * 1000; // <= 1 day ahead

export interface ISTDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hours: number; // 0-23
  minutes: number; // 0-59
  seconds: number; // 0-59
  milliseconds: number;
  dayMinutes: number; // 0-1439
}

export function getISTDateParts(date: Date = new Date()): ISTDateParts {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hours,
    minutes,
    seconds: shifted.getUTCSeconds(),
    milliseconds: shifted.getUTCMilliseconds(),
    dayMinutes: hours * 60 + minutes,
  };
}

/**
 * Formats 24-hour "HH:mm" string into "11:00 AM" / "11:00 PM".
 */
export function formatTime12Hour(timeStr: string | null | undefined): string {
  if (!timeStr) return '11:00 AM';
  const [hStr, mStr] = timeStr.split(':');
  const hour24 = Number(hStr);
  const minute = Number(mStr ?? 0);
  if (!Number.isFinite(hour24)) return timeStr;

  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(Number.isFinite(minute) ? minute : 0).padStart(2, '0')} ${period}`;
}

export function isISTMinutesWithinHours(
  istDayMinutes: number,
  openingTime: string | null | undefined,
  closingTime: string | null | undefined
): boolean {
  if (!openingTime || !closingTime) return false;
  const [openH, openM] = openingTime.split(':').map(Number);
  const [closeH, closeM] = closingTime.split(':').map(Number);
  if (!Number.isFinite(openH) || !Number.isFinite(closeH)) return false;

  const openTotal = openH * 60 + (openM || 0);
  const closeTotal = closeH * 60 + (closeM || 0);

  if (closeTotal > openTotal) {
    return istDayMinutes >= openTotal && istDayMinutes < closeTotal;
  }
  // Overnight schedule (e.g., 11:00 to 01:00)
  return istDayMinutes >= openTotal || istDayMinutes < closeTotal;
}

/**
 * Computes whether a branch is open right now in Asia/Kolkata (IST, UTC+5:30).
 * Host timezone independent.
 */
export function isBranchCurrentlyOpen(
  openingTime: string | null,
  closingTime: string | null,
  referenceDate: Date = new Date()
): boolean {
  if (!openingTime || !closingTime) return false;
  const parts = getISTDateParts(referenceDate);
  return isISTMinutesWithinHours(parts.dayMinutes, openingTime, closingTime);
}

/**
 * Formats an Indian landline/mobile phone number for tap-to-call display (+91 XXXXX XXXXX).
 */
export function formatIndianPhone(rawPhone: string | null | undefined): string {
  const fallback = '+91 80054 97014';
  if (!rawPhone) return fallback;
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return rawPhone;
}

export function toTelHref(rawPhone: string | null | undefined): string {
  const formatted = formatIndianPhone(rawPhone);
  return `tel:${formatted.replace(/[^+\d]/g, '')}`;
}

/**
 * Returns an ISO timestamp string representing the next branch opening time in IST (+05:30).
 * Uses pure UTC <-> IST (+05:30) arithmetic so results never vary by server/host timezone.
 */
export function getNextOpeningIsoIST(
  openingTime: string | null | undefined,
  referenceDate: Date = new Date()
): string {
  const [openH = 11, openM = 0] = (openingTime || '11:00').split(':').map(Number);
  const safeH = Number.isFinite(openH) ? openH : 11;
  const safeM = Number.isFinite(openM) ? openM : 0;
  const parts = getISTDateParts(referenceDate);

  let candidateMs =
    Date.UTC(parts.year, parts.month - 1, parts.day, safeH, safeM, 0, 0) - IST_OFFSET_MS;

  if (candidateMs <= referenceDate.getTime()) {
    candidateMs =
      Date.UTC(parts.year, parts.month - 1, parts.day + 1, safeH, safeM, 0, 0) - IST_OFFSET_MS;
  }

  return new Date(candidateMs).toISOString();
}

/**
 * Rounds a reference timestamp plus lead minutes upward onto the next 15-minute IST slot boundary.
 */
export function roundUpToNext15MinSlotIST(
  referenceDate: Date = new Date(),
  minLeadMinutes: number = 30
): string {
  const earliestMs = referenceDate.getTime() + minLeadMinutes * 60_000;
  const slotMs = SLOT_MINUTES * 60_000;
  // Since IST (+05:30) is an integer multiple of 15 minutes from UTC,
  // 15-min UTC slot boundaries align identically with 15-min IST clock boundaries (:00, :15, :30, :45).
  const snappedMs = Math.ceil(earliestMs / slotMs) * slotMs;
  return new Date(snappedMs).toISOString();
}

/**
 * Validates customer scheduledFor timestamp against strict IST scheduling rules:
 * 1. Valid future timestamp
 * 2. <= 1 day (24 hours) ahead
 * 3. On exact 15-minute IST slot boundary (:00, :15, :30, :45, seconds=0)
 * 4. Within branch IST opening/closing hours
 */
export function validateScheduledForIST(
  rawScheduledFor: string,
  openingTime: string | null | undefined,
  closingTime: string | null | undefined,
  referenceDate: Date = new Date(),
  slotLengthMinutes: number = SLOT_MINUTES
): { valid: true; date: Date } | { valid: false; error: string } {
  const date = new Date(rawScheduledFor);
  if (Number.isNaN(date.getTime())) {
    return { valid: false, error: 'Invalid scheduled pickup/delivery time format.' };
  }

  const diffMs = date.getTime() - referenceDate.getTime();
  if (diffMs <= 0) {
    return { valid: false, error: 'Scheduled time must be in the future (IST).' };
  }

  if (diffMs > MAX_SCHEDULE_AHEAD_MS) {
    return {
      valid: false,
      error: 'Orders can only be scheduled up to 1 day (24 hours) in advance.',
    };
  }

  const safeSlotMinutes =
    Number.isFinite(slotLengthMinutes) && slotLengthMinutes >= 5 && slotLengthMinutes <= 60
      ? Math.floor(slotLengthMinutes)
      : SLOT_MINUTES;

  const ist = getISTDateParts(date);
  if (
    ist.seconds !== 0 ||
    ist.milliseconds !== 0 ||
    ist.dayMinutes % safeSlotMinutes !== 0
  ) {
    return {
      valid: false,
      error: `Scheduled time must align with a ${safeSlotMinutes}-minute IST preparation slot.`,
    };
  }

  const effectiveOpen = openingTime || '11:00';
  const effectiveClose = closingTime || '23:00';
  if (!isISTMinutesWithinHours(ist.dayMinutes, effectiveOpen, effectiveClose)) {
    return {
      valid: false,
      error: `Scheduled time must fall within branch operating hours (${formatTime12Hour(effectiveOpen)} – ${formatTime12Hour(effectiveClose)} IST).`,
    };
  }

  return { valid: true, date };
}

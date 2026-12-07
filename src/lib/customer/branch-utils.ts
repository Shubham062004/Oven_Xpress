/**
 * Pure browser-safe branch & IST hours utilities.
 * Zero server-only or database dependencies.
 */

export const DEFAULT_BRANCH_SLUG = 'fs-lpu';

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

/**
 * Computes whether a branch is open right now in Asia/Kolkata (IST, UTC+5:30).
 * Accepts an optional reference Date (useful for deterministic unit tests).
 */
export function isBranchCurrentlyOpen(
  openingTime: string | null,
  closingTime: string | null,
  referenceDate: Date = new Date()
): boolean {
  if (!openingTime || !closingTime) return false;
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(referenceDate);
    const istH = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const istM = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const istMinutes = (istH % 24) * 60 + istM;

    const [openH, openM] = openingTime.split(':').map(Number);
    const [closeH, closeM] = closingTime.split(':').map(Number);

    if (!Number.isFinite(openH) || !Number.isFinite(closeH)) return false;

    const openTotal = openH * 60 + (openM || 0);
    const closeTotal = closeH * 60 + (closeM || 0);

    if (closeTotal > openTotal) {
      return istMinutes >= openTotal && istMinutes < closeTotal;
    }
    // Overnight schedule (e.g., 11:00 to 01:00)
    return istMinutes >= openTotal || istMinutes < closeTotal;
  } catch {
    return false;
  }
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
 */
export function getNextOpeningIsoIST(
  openingTime: string | null | undefined,
  referenceDate: Date = new Date()
): string {
  const [openH = 11, openM = 0] = (openingTime || '11:00').split(':').map(Number);
  const istNow = new Date(
    referenceDate.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
  );
  const year = istNow.getFullYear();
  const month = String(istNow.getMonth() + 1).padStart(2, '0');
  const day = String(istNow.getDate()).padStart(2, '0');

  const candidate = new Date(
    `${year}-${month}-${day}T${String(openH).padStart(2, '0')}:${String(openM).padStart(2, '0')}:00+05:30`
  );
  if (candidate.getTime() <= referenceDate.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.toISOString();
}

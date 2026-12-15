const IST_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Formats a Date as YYYY-MM-DD in Asia/Kolkata (IST) regardless of host timezone.
 */
export function formatDateIST(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns the hour of day (0-23) in Asia/Kolkata (IST).
 */
export function getISTHour(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '0';
  const parsed = Number(hourStr);
  return Number.isFinite(parsed) ? parsed % 24 : 0;
}

/**
 * Returns exact UTC start/end timestamps corresponding to 00:00:00.000 IST and 23:59:59.999 IST
 * for a given YYYY-MM-DD calendar date.
 */
export function getISTDayBoundsUTC(dateStr: string): {
  startDateTime: Date;
  endDateTime: Date;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const startMs = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endMs = Date.UTC(y, (m || 1) - 1, d || 1, 23, 59, 59, 999) - IST_OFFSET_MS;
  return {
    startDateTime: new Date(startMs),
    endDateTime: new Date(endMs),
  };
}

/**
 * Shifts a YYYY-MM-DD date string by `deltaDays` calendar days safely.
 */
export function shiftISTDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0));
  return formatDateIST(shifted);
}

/**
 * Enumerates inclusive YYYY-MM-DD calendar strings between startDate and endDate.
 */
export function enumerateISTDateStrings(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  if (startDate > endDate) return result;
  let cursor = startDate;
  for (let i = 0; i < 400 && cursor <= endDate; i++) {
    result.push(cursor);
    cursor = shiftISTDateStr(cursor, 1);
  }
  return result;
}

/**
 * Formats a Date into a concise 12-hour IST time string (e.g. "04:25 PM").
 */
export function formatTimeIST(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

import {
  formatTime12Hour,
  getISTDateParts,
  isISTMinutesWithinHours,
} from './branch-utils';

const IST_OFFSET_MS = 330 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface CheckoutSlotItem {
  iso: string;
  dateKeyIST: string;
  dayLabel: 'Today' | 'Tomorrow';
  timeLabel: string;
  activeCount: number;
  maxConcurrentOrders: number;
  remaining: number;
  isFull: boolean;
}

export interface BranchLiveEtaInfo {
  activeOrderCount: number;
  maxConcurrentOrders: number;
  surgeExtraMinutesPerOrders: number;
  slotLengthMinutes: number;
  asapIsFull: boolean;
  asapRemaining: number;
  surgeAddedMinutes: number;
  isHighRush: boolean;
  livePickupEtaMinutes: number;
  liveDeliveryEtaMinutes: number;
}

export function clampSlotLengthMinutes(slotLengthMinutes?: number | null): number {
  const n = Math.floor(slotLengthMinutes ?? 15);
  if (!Number.isFinite(n) || n < 5) return 15;
  if (n > 60) return 60;
  return n;
}

export function calculateSurgeAddedMinutes(
  activeOrderCount: number,
  maxConcurrentOrders: number,
  surgeExtraMinutesPerOrders: number
): number {
  const safeMax = Math.max(1, Math.floor(maxConcurrentOrders || 15));
  const safeActive = Math.max(0, Math.floor(activeOrderCount || 0));
  const safeSurge = Math.max(0, Math.floor(surgeExtraMinutesPerOrders || 0));
  const halfCap = Math.floor(safeMax / 2);
  return Math.floor(Math.max(0, safeActive - halfCap) / 5) * safeSurge;
}

export function calculateLiveEtaMinutes(params: {
  baseMinutes: number;
  activeOrderCount: number;
  maxConcurrentOrders: number;
  surgeExtraMinutesPerOrders: number;
}): number {
  const surge = calculateSurgeAddedMinutes(
    params.activeOrderCount,
    params.maxConcurrentOrders,
    params.surgeExtraMinutesPerOrders
  );
  return Math.max(5, Math.round(params.baseMinutes || 15) + surge);
}

export function computeBranchLiveEtaInfo(params: {
  activeOrderCount: number;
  estimatedPickupMinutes: number;
  estimatedDeliveryMinutes: number;
  maxConcurrentOrders: number;
  surgeExtraMinutesPerOrders: number;
  slotLengthMinutes: number;
}): BranchLiveEtaInfo {
  const maxConcurrentOrders = Math.max(1, Math.floor(params.maxConcurrentOrders || 15));
  const activeOrderCount = Math.max(0, Math.floor(params.activeOrderCount || 0));
  const surgeExtraMinutesPerOrders = Math.max(
    0,
    Math.floor(params.surgeExtraMinutesPerOrders ?? 5)
  );
  const slotLengthMinutes = clampSlotLengthMinutes(params.slotLengthMinutes);

  const surgeAddedMinutes = calculateSurgeAddedMinutes(
    activeOrderCount,
    maxConcurrentOrders,
    surgeExtraMinutesPerOrders
  );

  const asapRemaining = Math.max(0, maxConcurrentOrders - activeOrderCount);

  return {
    activeOrderCount,
    maxConcurrentOrders,
    surgeExtraMinutesPerOrders,
    slotLengthMinutes,
    asapIsFull: activeOrderCount >= maxConcurrentOrders,
    asapRemaining,
    surgeAddedMinutes,
    isHighRush:
      surgeAddedMinutes > 0 || activeOrderCount >= Math.max(1, Math.ceil(maxConcurrentOrders * 0.6)),
    livePickupEtaMinutes: Math.max(
      5,
      Math.round(params.estimatedPickupMinutes || 15) + surgeAddedMinutes
    ),
    liveDeliveryEtaMinutes: Math.max(
      10,
      Math.round(params.estimatedDeliveryMinutes || 30) + surgeAddedMinutes
    ),
  };
}

export function istDateFromYMDAndMinutes(
  year: number,
  month: number,
  day: number,
  minutesSinceMidnight: number
): Date {
  const utcMidnightOfISTDate = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  return new Date(utcMidnightOfISTDate + minutesSinceMidnight * 60_000 - IST_OFFSET_MS);
}

/**
 * Computes the UTC [start, end) window aligned to IST slotLengthMinutes grid for any Date.
 */
export function getSlotWindowUTC(
  date: Date,
  slotLengthMinutes: number = 15
): { startUtc: Date; endUtc: Date; bucketKey: string } {
  const safeLen = clampSlotLengthMinutes(slotLengthMinutes);
  const ist = getISTDateParts(date);
  const bucketStartMinutes = Math.floor(ist.dayMinutes / safeLen) * safeLen;
  const startUtc = istDateFromYMDAndMinutes(
    ist.year,
    ist.month,
    ist.day,
    bucketStartMinutes
  );
  const endUtc = new Date(startUtc.getTime() + safeLen * 60_000);
  return {
    startUtc,
    endUtc,
    bucketKey: startUtc.toISOString(),
  };
}

function formatISTDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatMinutesAs24HHMM(dayMinutes: number): string {
  const wrapped = ((dayMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Generates Today & Tomorrow scheduled preparation slots in IST within the next 24 hours,
 * filtered to branch operating hours and annotated with live capacity remaining.
 */
export function buildCheckoutSlotsIST(params: {
  referenceDate?: Date;
  openingTime: string | null | undefined;
  closingTime: string | null | undefined;
  slotLengthMinutes: number;
  maxConcurrentOrders: number;
  slotCountsByBucketIso: Record<string, number>;
  minLeadMinutes?: number;
}): CheckoutSlotItem[] {
  const referenceDate = params.referenceDate ?? new Date();
  const safeLen = clampSlotLengthMinutes(params.slotLengthMinutes);
  const maxConcurrentOrders = Math.max(1, Math.floor(params.maxConcurrentOrders || 15));
  const minLeadMinutes = Math.max(15, Math.floor(params.minLeadMinutes ?? 25));

  const effectiveOpen = params.openingTime || '11:00';
  const effectiveClose = params.closingTime || '23:00';

  const todayIST = getISTDateParts(referenceDate);
  const todayDateKey = formatISTDateKey(todayIST.year, todayIST.month, todayIST.day);

  const earliestMs = referenceDate.getTime() + minLeadMinutes * 60_000;
  const latestMs = referenceDate.getTime() + ONE_DAY_MS;
  const slotMs = safeLen * 60_000;

  // Iterate cleanly along IST slot boundaries covering today & next 24h
  const firstCandidateMs = getSlotWindowUTC(new Date(earliestMs), safeLen).startUtc.getTime();
  const adjustedStartMs = firstCandidateMs < earliestMs ? firstCandidateMs + slotMs : firstCandidateMs;

  const slots: CheckoutSlotItem[] = [];
  for (let ms = adjustedStartMs; ms <= latestMs; ms += slotMs) {
    const slotDate = new Date(ms);
    const ist = getISTDateParts(slotDate);
    if (!isISTMinutesWithinHours(ist.dayMinutes, effectiveOpen, effectiveClose)) {
      continue;
    }

    const bucketKey = slotDate.toISOString();
    const dateKeyIST = formatISTDateKey(ist.year, ist.month, ist.day);
    const activeCount = params.slotCountsByBucketIso[bucketKey] ?? 0;
    const remaining = Math.max(0, maxConcurrentOrders - activeCount);

    slots.push({
      iso: bucketKey,
      dateKeyIST,
      dayLabel: dateKeyIST === todayDateKey ? 'Today' : 'Tomorrow',
      timeLabel: formatTime12Hour(formatMinutesAs24HHMM(ist.dayMinutes)),
      activeCount,
      maxConcurrentOrders,
      remaining,
      isFull: activeCount >= maxConcurrentOrders,
    });
  }

  return slots;
}

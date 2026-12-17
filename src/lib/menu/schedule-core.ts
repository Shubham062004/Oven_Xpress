export type HappyHourDiscountKind = 'PERCENTAGE' | 'FLAT';

export interface MenuScheduleRule {
  id: string;
  branchId: string;
  name: string;
  daysOfWeek: number[]; // 0 = Sun .. 6 = Sat
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  timezone: string;
  categoryIds: string[];
  menuItemIds: string[];
  isActive: boolean;
}

export interface HappyHourRuleDef {
  id: string;
  branchId: string;
  name: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  timezone: string;
  discountType: HappyHourDiscountKind;
  discountValue: number;
  categoryIds: string[];
  menuItemIds: string[];
  stackWithCoupons: boolean;
  isActive: boolean;
}

export interface LocalWeekdayTime {
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  minutesSinceMidnight: number; // 0 .. 1439
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  return h * 60 + m;
}

/**
 * Resolves dayOfWeek (0-6) and minutesSinceMidnight (0-1439) in an explicit IANA timezone
 * (defaulting to Asia/Kolkata), completely independent of host server timezone.
 */
export function getLocalWeekdayAndMinutes(
  now: Date = new Date(),
  timezone: string = 'Asia/Kolkata'
): LocalWeekdayTime {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'Asia/Kolkata',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(now);
  const wdStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '0';
  const minStr = parts.find((p) => p.type === 'minute')?.value ?? '0';
  const hour = Number.parseInt(hourStr, 10) % 24;
  const minute = Number.parseInt(minStr, 10);

  return {
    dayOfWeek: WEEKDAY_MAP[wdStr] ?? 1,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

/**
 * Determines whether a time window `[startTime, endTime)` is active right now.
 * Handles midnight-crossing windows (e.g. `22:00` -> `02:00`):
 *  - On day D, from 22:00..23:59 checks if D is in `daysOfWeek`
 *  - After midnight 00:00..01:59 on day (D+1), checks if yesterday (D) is in `daysOfWeek`
 */
export function isTimeWindowActive(
  windowDef: {
    daysOfWeek: number[];
    startTime: string;
    endTime: string;
    timezone?: string;
    isActive: boolean;
  },
  now: Date = new Date()
): boolean {
  if (!windowDef.isActive) return false;
  if (!Array.isArray(windowDef.daysOfWeek) || windowDef.daysOfWeek.length === 0) {
    return false;
  }

  const startMin = parseTimeToMinutes(windowDef.startTime);
  const endMin = parseTimeToMinutes(windowDef.endTime);
  if (startMin === null || endMin === null || startMin === endMin) {
    return false;
  }

  const local = getLocalWeekdayAndMinutes(now, windowDef.timezone || 'Asia/Kolkata');

  if (startMin < endMin) {
    // Same-day window (e.g. 07:30 -> 11:00)
    return (
      windowDef.daysOfWeek.includes(local.dayOfWeek) &&
      local.minutesSinceMidnight >= startMin &&
      local.minutesSinceMidnight < endMin
    );
  }

  // Overnight / midnight-crossing window (e.g. 22:00 -> 02:00)
  const yesterdayDow = (local.dayOfWeek + 6) % 7;
  if (local.minutesSinceMidnight >= startMin) {
    return windowDef.daysOfWeek.includes(local.dayOfWeek);
  }
  if (local.minutesSinceMidnight < endMin) {
    return windowDef.daysOfWeek.includes(yesterdayDow);
  }
  return false;
}

function targetMatchesRule(
  item: { id: string; categoryId: string },
  rule: { menuItemIds: string[]; categoryIds: string[] }
): boolean {
  const hasItemScope = rule.menuItemIds && rule.menuItemIds.length > 0;
  const hasCategoryScope = rule.categoryIds && rule.categoryIds.length > 0;
  if (!hasItemScope && !hasCategoryScope) {
    return true; // Global scope rule applies to all items (used for branch-wide happy hours)
  }
  return (
    (hasItemScope && rule.menuItemIds.includes(item.id)) ||
    (hasCategoryScope && rule.categoryIds.includes(item.categoryId))
  );
}

function targetMatchesDaypart(
  item: { id: string; categoryId: string },
  schedule: { menuItemIds: string[]; categoryIds: string[] }
): boolean {
  const hasItemScope = schedule.menuItemIds && schedule.menuItemIds.length > 0;
  const hasCategoryScope = schedule.categoryIds && schedule.categoryIds.length > 0;
  // Day-part schedule only restricts items/categories explicitly attached to it
  if (!hasItemScope && !hasCategoryScope) return false;
  return (
    (hasItemScope && schedule.menuItemIds.includes(item.id)) ||
    (hasCategoryScope && schedule.categoryIds.includes(item.categoryId))
  );
}

export interface EvaluatedItemPricingAndWindow {
  isAvailableInDaypart: boolean;
  daypartBadgeLabel: string | null;
  daypartUnavailableReason: string | null;
  basePrice: number;
  happyHourPrice: number;
  happyHourDiscountPerUnit: number;
  happyHourRule: HappyHourRuleDef | null;
  happyHourBadgeText: string | null;
}

export function formatTime24ToShortIst(hhmm: string): string {
  const m = parseTimeToMinutes(hhmm);
  if (m === null) return hhmm;
  const h24 = Math.floor(m / 60);
  const mins = m % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function evaluateItemScheduleAndHappyHour(params: {
  item: { id: string; name: string; categoryId: string; price: number };
  schedules: MenuScheduleRule[];
  happyHourRules: HappyHourRuleDef[];
  daypartEnabled: boolean;
  happyHourEnabled: boolean;
  now?: Date;
}): EvaluatedItemPricingAndWindow {
  const now = params.now ?? new Date();
  const basePrice = Math.max(0, Math.round(params.item.price));

  let isAvailableInDaypart = true;
  let daypartBadgeLabel: string | null = null;
  let daypartUnavailableReason: string | null = null;

  if (params.daypartEnabled) {
    const activeMatchingSchedules = params.schedules.filter(
      (s) => s.isActive && targetMatchesDaypart(params.item, s)
    );
    if (activeMatchingSchedules.length > 0) {
      const openNow = activeMatchingSchedules.find((s) => isTimeWindowActive(s, now));
      if (openNow) {
        daypartBadgeLabel = `${openNow.name} (${formatTime24ToShortIst(openNow.startTime)}–${formatTime24ToShortIst(openNow.endTime)})`;
      } else {
        isAvailableInDaypart = false;
        const nextWindow = activeMatchingSchedules[0];
        const windowStr = `${formatTime24ToShortIst(nextWindow.startTime)} – ${formatTime24ToShortIst(nextWindow.endTime)} IST`;
        daypartBadgeLabel = `${nextWindow.name} only (${windowStr})`;
        daypartUnavailableReason = `"${params.item.name}" is only available during ${nextWindow.name} (${windowStr}).`;
      }
    }
  }

  let bestDiscount = 0;
  let bestRule: HappyHourRuleDef | null = null;
  let badgeText: string | null = null;

  if (params.happyHourEnabled && basePrice > 0) {
    const activeRules = params.happyHourRules.filter(
      (r) =>
        r.isActive &&
        r.discountValue > 0 &&
        targetMatchesRule(params.item, r) &&
        isTimeWindowActive(r, now)
    );

    for (const rule of activeRules) {
      const disc =
        rule.discountType === 'PERCENTAGE'
          ? Math.min(basePrice, Math.round((basePrice * Math.min(90, rule.discountValue)) / 100))
          : Math.min(basePrice, Math.round(rule.discountValue));
      if (disc > bestDiscount) {
        bestDiscount = disc;
        bestRule = rule;
        badgeText =
          rule.discountType === 'PERCENTAGE'
            ? `Happy Hour ${rule.discountValue}% OFF`
            : `Happy Hour ₹${rule.discountValue} OFF`;
      }
    }
  }

  return {
    isAvailableInDaypart,
    daypartBadgeLabel,
    daypartUnavailableReason,
    basePrice,
    happyHourPrice: Math.max(0, basePrice - bestDiscount),
    happyHourDiscountPerUnit: bestDiscount,
    happyHourRule: bestRule,
    happyHourBadgeText: badgeText,
  };
}

/**
 * Resolves Happy Hour vs promo coupon stacking cleanly:
 * - If stackWithCoupons is true on all applied rules, both discounts apply.
 * - Otherwise, does NOT stack: picks whichever yields strictly greater total savings
 *   (with tie-break favoring coupon if equal so explicit user codes apply predictably).
 */
export function resolveHappyHourVsCouponStacking(params: {
  happyHourTotalDiscount: number;
  couponDiscount: number;
  allowStacking: boolean;
}): {
  useHappyHour: boolean;
  useCoupon: boolean;
  appliedHappyHourDiscount: number;
  appliedCouponDiscount: number;
  note: string | null;
} {
  const hh = Math.max(0, Math.round(params.happyHourTotalDiscount));
  const cp = Math.max(0, Math.round(params.couponDiscount));

  if (hh === 0 || cp === 0) {
    return {
      useHappyHour: hh > 0,
      useCoupon: cp > 0,
      appliedHappyHourDiscount: hh,
      appliedCouponDiscount: cp,
      note: null,
    };
  }

  if (params.allowStacking) {
    return {
      useHappyHour: true,
      useCoupon: true,
      appliedHappyHourDiscount: hh,
      appliedCouponDiscount: cp,
      note: null,
    };
  }

  if (hh > cp) {
    return {
      useHappyHour: true,
      useCoupon: false,
      appliedHappyHourDiscount: hh,
      appliedCouponDiscount: 0,
      note: 'Happy Hour discount (₹' + hh + ') applied automatically instead of coupon (non-stackable).',
    };
  }

  return {
    useHappyHour: false,
    useCoupon: true,
    appliedHappyHourDiscount: 0,
    appliedCouponDiscount: cp,
    note: 'Promo coupon (₹' + cp + ') applied instead of Happy Hour discount (non-stackable).',
  };
}

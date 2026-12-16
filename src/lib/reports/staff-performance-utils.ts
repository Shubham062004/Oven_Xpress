import { OrderStatus, type AttendanceStatus } from '@prisma/client';
import { calculateOrderMaxPrepMinutes } from '@/lib/kitchen/sla-utils';
import { getISTDayBoundsUTC, shiftISTDateStr } from './ist-date-utils';

export interface AttendanceRowForStats {
  id: string;
  date: Date;
  status: AttendanceStatus;
  checkIn: Date | null;
  lunchOut: Date | null;
  lunchIn: Date | null;
  checkOut: Date | null;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  note: string | null;
  shift?: { name: string } | null;
}

export interface MonthlyAttendanceStats {
  presentDays: number;
  halfDays: number;
  leaveDays: number;
  absentDays: number;
  lateDays: number;
  onTimeDays: number;
  onTimeRatePercent: number | null;
  totalLunchMinutes: number;
  totalWorkedMinutes: number;
  avgDailyWorkedMinutes: number | null;
  avgDailyLunchMinutes: number | null;
}

export interface PersonalKitchenAuditRow {
  orderId: string;
  toStatus: OrderStatus;
  notes: string | null;
  createdAt: Date;
  order: {
    preparingAt: Date | null;
    readyAt: Date | null;
    targetPrepMinutes?: number | null;
    items?: ReadonlyArray<{
      menuItem?: {
        preparationTimeMinutes?: number | null;
      } | null;
    }>;
  };
}

export interface PersonalKitchenPerformanceStats {
  ordersStarted: number;
  ordersReadied: number;
  ordersPassed: number;
  ordersHandled: number;
  avgPrepMinutes: number | null;
  onTimePrepRatePercent: number | null;
}

export interface IstMonthRanges {
  currentMonthStartStr: string;
  nextMonthStartStr: string;
  prevMonthStartStr: string;
  currentMonthLabel: string;
  prevMonthLabel: string;
  prevMonthStartUtc: Date;
  currentMonthStartUtc: Date;
  nextMonthStartUtc: Date;
}

/**
 * Resolves exact IST calendar month ranges for Current Month and Previous Month,
 * plus exact UTC bounds for timestamp-based queries (e.g. OrderAuditLog).
 */
export function getIstCurrentAndPrevMonthRanges(todayIST: string): IstMonthRanges {
  const [year, month] = todayIST.split('-').map(Number);

  const currentMonthStartStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthStartStr = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01`;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevMonthStartStr = `${String(prevYear).padStart(4, '0')}-${String(prevMonth).padStart(2, '0')}-01`;

  const formatMonthLabel = (y: number, m: number) =>
    new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)).toLocaleDateString('en-IN', {
      timeZone: 'UTC',
      month: 'long',
      year: 'numeric',
    });

  return {
    currentMonthStartStr,
    nextMonthStartStr,
    prevMonthStartStr,
    currentMonthLabel: formatMonthLabel(year, month),
    prevMonthLabel: formatMonthLabel(prevYear, prevMonth),
    prevMonthStartUtc: getISTDayBoundsUTC(prevMonthStartStr).startDateTime,
    currentMonthStartUtc: getISTDayBoundsUTC(currentMonthStartStr).startDateTime,
    nextMonthStartUtc: getISTDayBoundsUTC(nextMonthStartStr).startDateTime,
  };
}

export function getYesterdayIST(todayIST: string): string {
  return shiftISTDateStr(todayIST, -1);
}

export function computeRowLunchMinutes(lunchOut: Date | null, lunchIn: Date | null): number {
  if (!lunchOut || !lunchIn) return 0;
  return Math.max(0, Math.floor((lunchIn.getTime() - lunchOut.getTime()) / 60000));
}

export function computeRowNetWorkedMinutes(
  checkIn: Date | null,
  checkOut: Date | null,
  lunchOut: Date | null,
  lunchIn: Date | null
): number | null {
  if (!checkIn || !checkOut) return null;
  const gross = Math.max(0, Math.floor((checkOut.getTime() - checkIn.getTime()) / 60000));
  return Math.max(0, gross - computeRowLunchMinutes(lunchOut, lunchIn));
}

export function computeMonthlyAttendanceStats(
  rows: ReadonlyArray<AttendanceRowForStats>
): MonthlyAttendanceStats {
  let presentDays = 0;
  let halfDays = 0;
  let leaveDays = 0;
  let absentDays = 0;
  let lateDays = 0;
  let onTimeDays = 0;
  let checkedInShifts = 0;
  let totalLunchMinutes = 0;
  let lunchCount = 0;
  let totalWorkedMinutes = 0;
  let workedCount = 0;

  for (const row of rows) {
    if (row.status === 'PRESENT') presentDays += 1;
    else if (row.status === 'HALF_DAY') halfDays += 1;
    else if (row.status === 'LEAVE') leaveDays += 1;
    else if (row.status === 'ABSENT') absentDays += 1;

    if (row.checkIn) {
      checkedInShifts += 1;
      if (row.lateMinutes > 0) {
        lateDays += 1;
      } else {
        onTimeDays += 1;
      }
    }

    if (row.lunchOut && row.lunchIn) {
      totalLunchMinutes += computeRowLunchMinutes(row.lunchOut, row.lunchIn);
      lunchCount += 1;
    }

    const worked = computeRowNetWorkedMinutes(
      row.checkIn,
      row.checkOut,
      row.lunchOut,
      row.lunchIn
    );
    if (worked !== null) {
      totalWorkedMinutes += worked;
      workedCount += 1;
    }
  }

  return {
    presentDays,
    halfDays,
    leaveDays,
    absentDays,
    lateDays,
    onTimeDays,
    onTimeRatePercent:
      checkedInShifts > 0 ? Math.round((onTimeDays / checkedInShifts) * 100) : null,
    totalLunchMinutes,
    totalWorkedMinutes,
    avgDailyWorkedMinutes:
      workedCount > 0 ? Math.round(totalWorkedMinutes / workedCount) : null,
    avgDailyLunchMinutes:
      lunchCount > 0 ? Math.round(totalLunchMinutes / lunchCount) : null,
  };
}

/**
 * Computes an individual staff member's personal kitchen preparation & pass metrics
 * from OrderAuditLog transitions performed by their userId.
 */
export function computePersonalKitchenPerformance(
  logs: ReadonlyArray<PersonalKitchenAuditRow>
): PersonalKitchenPerformanceStats {
  const startedIds = new Set<string>();
  const readiedIds = new Set<string>();
  const passedIds = new Set<string>();
  const handledIds = new Set<string>();
  const readyTimingByOrder = new Map<string, { prepMinutes: number; onTime: boolean }>();

  for (const log of logs) {
    if (log.notes === 'KITCHEN_ITEM_CHECK') continue;

    if (log.toStatus === OrderStatus.PREPARING) {
      startedIds.add(log.orderId);
      handledIds.add(log.orderId);
    } else if (log.toStatus === OrderStatus.READY) {
      readiedIds.add(log.orderId);
      handledIds.add(log.orderId);

      if (log.order.preparingAt && log.order.readyAt && !readyTimingByOrder.has(log.orderId)) {
        const prepMinutes = Math.max(
          0,
          Math.round((log.order.readyAt.getTime() - log.order.preparingAt.getTime()) / 60000)
        );
        const slaTarget =
          log.order.targetPrepMinutes && log.order.targetPrepMinutes > 0
            ? log.order.targetPrepMinutes
            : calculateOrderMaxPrepMinutes(
                (log.order.items ?? []).map((item) => ({
                  preparationTimeMinutes: item.menuItem?.preparationTimeMinutes ?? null,
                }))
              );
        readyTimingByOrder.set(log.orderId, {
          prepMinutes,
          onTime: prepMinutes <= slaTarget,
        });
      }
    } else if (log.toStatus === OrderStatus.COMPLETED) {
      passedIds.add(log.orderId);
      handledIds.add(log.orderId);
    }
  }

  let avgPrepMinutes: number | null = null;
  let onTimePrepRatePercent: number | null = null;
  if (readyTimingByOrder.size > 0) {
    let totalPrep = 0;
    let onTimeCount = 0;
    for (const entry of readyTimingByOrder.values()) {
      totalPrep += entry.prepMinutes;
      if (entry.onTime) onTimeCount += 1;
    }
    avgPrepMinutes = Math.round(totalPrep / readyTimingByOrder.size);
    onTimePrepRatePercent = Math.round((onTimeCount / readyTimingByOrder.size) * 100);
  }

  return {
    ordersStarted: startedIds.size,
    ordersReadied: readiedIds.size,
    ordersPassed: passedIds.size,
    ordersHandled: handledIds.size,
    avgPrepMinutes,
    onTimePrepRatePercent,
  };
}

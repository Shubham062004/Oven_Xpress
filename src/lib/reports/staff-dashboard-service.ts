import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { OrderStatus } from '@prisma/client';
import {
  getOrSetCache,
  CACHE_KEYS,
  isDistributedCacheEnabled,
} from '@/lib/cache/cache-service';
import { formatDateIST, formatTimeIST, getISTDayBoundsUTC } from './ist-date-utils';
import { expireStalePendingOnlineOrders } from '@/lib/orders/pending-expiry';
import { ensureAttendanceLunchColumns } from '@/lib/attendance/schema-ensure';
import { ensureLeaveRequestSchema } from '@/lib/attendance/leave-schema-ensure';
import { formatLeaveDateRange, getLeaveTypeLabel } from '@/lib/attendance/leave-utils';
import { parseISTCalendarDate } from '@/lib/attendance/self-utils';
import {
  computeMonthlyAttendanceStats,
  computePersonalKitchenPerformance,
  computeRowLunchMinutes,
  computeRowNetWorkedMinutes,
  getIstCurrentAndPrevMonthRanges,
  getYesterdayIST,
  type MonthlyAttendanceStats,
  type PersonalKitchenPerformanceStats,
} from './staff-performance-utils';

export interface StaffDashboardAttendanceRecord {
  id: string;
  dateStr: string;
  dateLabel: string;
  status: string;
  checkInIso: string | null;
  lunchOutIso: string | null;
  lunchInIso: string | null;
  checkOutIso: string | null;
  checkInTime: string | null;
  lunchOutTime: string | null;
  lunchInTime: string | null;
  checkOutTime: string | null;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  lunchMinutes: number;
  workedMinutes: number | null;
  shiftName: string | null;
  note: string | null;
}

export interface StaffLeaveRequestItem {
  id: string;
  leaveType: string;
  leaveTypeLabel: string;
  startDateStr: string;
  endDateStr: string;
  dateRangeLabel: string;
  totalDays: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'DISAPPROVED';
  reviewedByName: string | null;
  reviewedAtIso: string | null;
  reviewNote: string | null;
  createdAtIso: string;
}

export interface StaffDashboardData {
  employee: {
    id: string | null;
    name: string;
    email: string;
    designation: string;
    employeeCode: string;
    branchName: string;
    branchId: string;
    employmentStatus: string;
    shift: {
      name: string;
      startTime: string;
      endTime: string;
    } | null;
  };
  todayIST: string;
  todayLabel: string;
  yesterdayIST: string;
  yesterdayLabel: string;
  todayAttendance: StaffDashboardAttendanceRecord | null;
  yesterdayAttendance: StaffDashboardAttendanceRecord | null;
  currentMonthAttendance: {
    label: string;
    stats: MonthlyAttendanceStats;
    records: StaffDashboardAttendanceRecord[];
  };
  previousMonthAttendance: {
    label: string;
    stats: MonthlyAttendanceStats;
    records: StaffDashboardAttendanceRecord[];
  };
  personalKitchen: {
    today: PersonalKitchenPerformanceStats;
    yesterday: PersonalKitchenPerformanceStats;
    currentMonth: PersonalKitchenPerformanceStats;
    previousMonth: PersonalKitchenPerformanceStats;
  };
  kitchenMetrics: {
    newOrdersCount: number;
    preparingCount: number;
    readyCount: number;
    totalActiveCount: number;
  };
  leaveRequests: StaffLeaveRequestItem[];
}

function formatCalendarLabelUTC(date: Date, includeYear = false): string {
  return date.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function mapAttendanceRecord(
  row: {
    id: string;
    date: Date;
    status: string;
    checkIn: Date | null;
    lunchOut: Date | null;
    lunchIn: Date | null;
    checkOut: Date | null;
    lateMinutes: number;
    earlyDepartureMinutes: number;
    note: string | null;
    shift: { name: string } | null;
  },
  fallbackShiftName: string | null = null
): StaffDashboardAttendanceRecord {
  return {
    id: row.id,
    dateStr: row.date.toISOString().split('T')[0],
    dateLabel: formatCalendarLabelUTC(row.date),
    status: row.status,
    checkInIso: row.checkIn ? row.checkIn.toISOString() : null,
    lunchOutIso: row.lunchOut ? row.lunchOut.toISOString() : null,
    lunchInIso: row.lunchIn ? row.lunchIn.toISOString() : null,
    checkOutIso: row.checkOut ? row.checkOut.toISOString() : null,
    checkInTime: row.checkIn ? formatTimeIST(row.checkIn) : null,
    lunchOutTime: row.lunchOut ? formatTimeIST(row.lunchOut) : null,
    lunchInTime: row.lunchIn ? formatTimeIST(row.lunchIn) : null,
    checkOutTime: row.checkOut ? formatTimeIST(row.checkOut) : null,
    lateMinutes: row.lateMinutes,
    earlyDepartureMinutes: row.earlyDepartureMinutes,
    lunchMinutes: computeRowLunchMinutes(row.lunchOut, row.lunchIn),
    workedMinutes: computeRowNetWorkedMinutes(
      row.checkIn,
      row.checkOut,
      row.lunchOut,
      row.lunchIn
    ),
    shiftName: row.shift?.name ?? fallbackShiftName,
    note: row.note,
  };
}

export async function getStaffDashboardData(userId: string): Promise<StaffDashboardData> {
  const fetcher = async () => {
    await Promise.all([
      ensureAttendanceLunchColumns(),
      ensureLeaveRequestSchema(),
    ]);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        employee: {
          select: {
            id: true,
            designation: true,
            employeeCode: true,
            employmentStatus: true,
            branchId: true,
            branch: { select: { name: true } },
            currentShift: {
              select: { name: true, startTime: true, endTime: true },
            },
          },
        },
      },
    });

    const branchId = user?.employee?.branchId;
    const employeeId = user?.employee?.id ?? null;

    const todayIST = formatDateIST(new Date());
    const yesterdayIST = getYesterdayIST(todayIST);
    const todayCalendarDate = parseISTCalendarDate(todayIST);
    const yesterdayCalendarDate = parseISTCalendarDate(yesterdayIST);

    const monthRanges = getIstCurrentAndPrevMonthRanges(todayIST);
    const prevMonthStartCal = parseISTCalendarDate(monthRanges.prevMonthStartStr);
    const currentMonthStartCal = parseISTCalendarDate(monthRanges.currentMonthStartStr);
    const nextMonthStartCal = parseISTCalendarDate(monthRanges.nextMonthStartStr);

    const { startDateTime: todayStartUtc, endDateTime: todayEndUtc } =
      getISTDayBoundsUTC(todayIST);
    const { startDateTime: yesterdayStartUtc, endDateTime: yesterdayEndUtc } =
      getISTDayBoundsUTC(yesterdayIST);

    const branchFilter = branchId ? { branchId } : {};
    await expireStalePendingOnlineOrders(branchId ? { branchId } : undefined);

    const [
      twoMonthAttendanceRows,
      twoMonthKitchenAuditRows,
      newOrdersCount,
      preparingCount,
      readyCount,
      leaveRows,
    ] = await Promise.all([
      employeeId
        ? prisma.attendance.findMany({
            where: {
              employeeId,
              date: {
                gte: prevMonthStartCal,
                lt: nextMonthStartCal,
              },
            },
            orderBy: { date: 'desc' },
            select: {
              id: true,
              date: true,
              status: true,
              checkIn: true,
              lunchOut: true,
              lunchIn: true,
              checkOut: true,
              lateMinutes: true,
              earlyDepartureMinutes: true,
              note: true,
              shift: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      prisma.orderAuditLog.findMany({
        where: {
          userId,
          createdAt: {
            gte: monthRanges.prevMonthStartUtc,
            lt: monthRanges.nextMonthStartUtc,
          },
          toStatus: {
            in: [OrderStatus.PREPARING, OrderStatus.READY, OrderStatus.COMPLETED],
          },
        },
        select: {
          orderId: true,
          toStatus: true,
          notes: true,
          createdAt: true,
          order: {
            select: {
              preparingAt: true,
              readyAt: true,
              items: {
                select: {
                  menuItem: {
                    select: {
                      preparationTimeMinutes: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      prisma.order.count({
        where: { ...branchFilter, status: OrderStatus.CONFIRMED },
      }),
      prisma.order.count({
        where: { ...branchFilter, status: OrderStatus.PREPARING },
      }),
      prisma.order.count({
        where: { ...branchFilter, status: OrderStatus.READY },
      }),
      employeeId
        ? prisma.leaveRequest.findMany({
            where: { employeeId },
            orderBy: { createdAt: 'desc' },
            take: 15,
            select: {
              id: true,
              leaveType: true,
              startDate: true,
              endDate: true,
              totalDays: true,
              reason: true,
              status: true,
              reviewedByName: true,
              reviewedAt: true,
              reviewNote: true,
              createdAt: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const currentMonthRowsRaw = twoMonthAttendanceRows.filter(
      (r) => r.date >= currentMonthStartCal && r.date < nextMonthStartCal
    );
    const prevMonthRowsRaw = twoMonthAttendanceRows.filter(
      (r) => r.date >= prevMonthStartCal && r.date < currentMonthStartCal
    );

    const todayRaw = twoMonthAttendanceRows.find(
      (r) => r.date.toISOString().split('T')[0] === todayIST
    );
    const yesterdayRaw = twoMonthAttendanceRows.find(
      (r) => r.date.toISOString().split('T')[0] === yesterdayIST
    );

    const fallbackShiftName = user?.employee?.currentShift?.name ?? null;

    const todayKitchenRows = twoMonthKitchenAuditRows.filter(
      (l) => l.createdAt >= todayStartUtc && l.createdAt <= todayEndUtc
    );
    const yesterdayKitchenRows = twoMonthKitchenAuditRows.filter(
      (l) => l.createdAt >= yesterdayStartUtc && l.createdAt <= yesterdayEndUtc
    );
    const currentMonthKitchenRows = twoMonthKitchenAuditRows.filter(
      (l) =>
        l.createdAt >= monthRanges.currentMonthStartUtc &&
        l.createdAt < monthRanges.nextMonthStartUtc
    );
    const prevMonthKitchenRows = twoMonthKitchenAuditRows.filter(
      (l) =>
        l.createdAt >= monthRanges.prevMonthStartUtc &&
        l.createdAt < monthRanges.currentMonthStartUtc
    );

    return {
      employee: {
        id: employeeId,
        name: user?.name || 'Staff Member',
        email: user?.email || '',
        designation: user?.employee?.designation || 'Kitchen Staff',
        employeeCode: user?.employee?.employeeCode || 'STF-001',
        branchName: user?.employee?.branch?.name || 'Assigned Branch',
        branchId: branchId || '',
        employmentStatus: user?.employee?.employmentStatus || 'ACTIVE',
        shift: user?.employee?.currentShift
          ? {
              name: user.employee.currentShift.name,
              startTime: user.employee.currentShift.startTime,
              endTime: user.employee.currentShift.endTime,
            }
          : null,
      },
      todayIST,
      todayLabel: formatCalendarLabelUTC(todayCalendarDate, true),
      yesterdayIST,
      yesterdayLabel: formatCalendarLabelUTC(yesterdayCalendarDate, false),
      todayAttendance: todayRaw ? mapAttendanceRecord(todayRaw, fallbackShiftName) : null,
      yesterdayAttendance: yesterdayRaw
        ? mapAttendanceRecord(yesterdayRaw, fallbackShiftName)
        : null,
      currentMonthAttendance: {
        label: monthRanges.currentMonthLabel,
        stats: computeMonthlyAttendanceStats(currentMonthRowsRaw),
        records: currentMonthRowsRaw.map((r) => mapAttendanceRecord(r, fallbackShiftName)),
      },
      previousMonthAttendance: {
        label: monthRanges.prevMonthLabel,
        stats: computeMonthlyAttendanceStats(prevMonthRowsRaw),
        records: prevMonthRowsRaw.map((r) => mapAttendanceRecord(r, fallbackShiftName)),
      },
      personalKitchen: {
        today: computePersonalKitchenPerformance(todayKitchenRows),
        yesterday: computePersonalKitchenPerformance(yesterdayKitchenRows),
        currentMonth: computePersonalKitchenPerformance(currentMonthKitchenRows),
        previousMonth: computePersonalKitchenPerformance(prevMonthKitchenRows),
      },
      kitchenMetrics: {
        newOrdersCount,
        preparingCount,
        readyCount,
        totalActiveCount: newOrdersCount + preparingCount + readyCount,
      },
      leaveRequests: leaveRows.map((lr) => ({
        id: lr.id,
        leaveType: lr.leaveType,
        leaveTypeLabel: getLeaveTypeLabel(lr.leaveType),
        startDateStr: lr.startDate.toISOString().split('T')[0],
        endDateStr: lr.endDate.toISOString().split('T')[0],
        dateRangeLabel: formatLeaveDateRange(lr.startDate, lr.endDate),
        totalDays: lr.totalDays,
        reason: lr.reason,
        status: lr.status,
        reviewedByName: lr.reviewedByName,
        reviewedAtIso: lr.reviewedAt ? lr.reviewedAt.toISOString() : null,
        reviewNote: lr.reviewNote,
        createdAtIso: lr.createdAt.toISOString(),
      })),
    };
  };

  if (isDistributedCacheEnabled() || process.env.NODE_ENV !== 'production') {
    return getOrSetCache(CACHE_KEYS.dashboardStaff(userId), 20, fetcher);
  }
  return fetcher();
}

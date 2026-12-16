'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { requireAuthOrActionError } from '@/lib/auth/guards';
import { isOperationalRole } from '@/lib/permissions/definitions';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import {
  CACHE_KEYS,
  deleteCache,
  invalidateDashboardCaches,
} from '@/lib/cache/cache-service';
import { publishAttendanceUpdated } from '@/lib/realtime/event-bus';
import { formatDateIST, formatTimeIST } from '@/lib/reports/ist-date-utils';
import {
  computeMonthlyAttendanceStats,
  computeRowLunchMinutes,
  computeRowNetWorkedMinutes,
  type MonthlyAttendanceStats,
} from '@/lib/reports/staff-performance-utils';
import type { StaffDashboardAttendanceRecord } from '@/lib/reports/staff-dashboard-service';
import { formatMonthTitle, parseMonthKey } from './calendar-utils';
import { ensureAttendanceLunchColumns } from './schema-ensure';
import {
  calculateSelfAttendanceMetricsIST,
  parseISTCalendarDate,
  validateSelfCheckInEligibility,
  validateSelfCheckOutEligibility,
  validateSelfLunchInEligibility,
  validateSelfLunchOutEligibility,
} from './self-utils';

export interface SelfAttendanceActionResult {
  success: boolean;
  error?: string;
  message?: string;
  data?: {
    id: string;
    status: string;
    checkInTime: string | null;
    lunchOutTime: string | null;
    lunchInTime: string | null;
    checkOutTime: string | null;
    lateMinutes: number;
    earlyDepartureMinutes: number;
  };
}

async function resolveActiveEmployeeForSelfAttendance() {
  const auth = await requireAuthOrActionError();
  if (!auth.ok) {
    return {
      ok: false as const,
      error:
        auth.errorResult.error ||
        auth.errorResult.message ||
        'Please sign in again.',
    };
  }

  const user = auth.user;
  if (!isOperationalRole(user.role)) {
    return {
      ok: false as const,
      error: 'Forbidden: Only operational team members can mark shift attendance.',
    };
  }

  await ensureAttendanceLunchColumns();

  const employee = await prisma.employee.findUnique({
    where: { userId: user.id },
    include: {
      branch: { select: { id: true, name: true } },
      currentShift: {
        select: { id: true, name: true, startTime: true, endTime: true },
      },
    },
  });

  if (!employee) {
    return {
      ok: false as const,
      error: 'Employee profile not linked to your account. Contact your manager.',
    };
  }

  if (employee.employmentStatus !== 'ACTIVE') {
    return {
      ok: false as const,
      error: 'Your employment status is currently inactive.',
    };
  }

  if (!employee.branchId) {
    return {
      ok: false as const,
      error: 'No branch is assigned to your account yet. Contact your manager.',
    };
  }

  return {
    ok: true as const,
    user,
    employee,
    branchId: employee.branchId,
  };
}

function appendNote(existingNote: string | null, label: string, note?: string): string | null {
  const trimmed = note?.trim().slice(0, 300);
  if (!trimmed) return existingNote;
  return existingNote ? `${existingNote} | ${label}: ${trimmed}` : trimmed;
}

async function finalizeAttendanceNotificationAndCache(params: {
  userId: string;
  branchId: string;
  employeeId: string;
  employeeName: string;
  eventType: 'CHECK_IN' | 'CHECK_OUT' | 'STATUS_CHANGE';
  now: Date;
}) {
  try {
    publishAttendanceUpdated({
      branchId: params.branchId,
      employeeId: params.employeeId,
      employeeName: params.employeeName,
      type: params.eventType,
      updatedAt: params.now.toISOString(),
    });
  } catch (realtimeErr) {
    console.error('[SelfAttendance] Realtime notify error:', realtimeErr);
  }

  await Promise.all([
    deleteCache(CACHE_KEYS.dashboardStaff(params.userId)),
    invalidateDashboardCaches(),
  ]);
  revalidatePath('/staff');
  revalidatePath('/attendance');
  revalidatePath('/kitchen');
  revalidatePath('/staff/kitchen');
}

/**
 * Step 1: Morning Check-In (starts daily shift).
 */
export async function markSelfCheckInAction(
  note?: string
): Promise<SelfAttendanceActionResult> {
  try {
    const ctx = await resolveActiveEmployeeForSelfAttendance();
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { user, employee, branchId } = ctx;
    const todayIST = formatDateIST(new Date());
    const calendarDate = parseISTCalendarDate(todayIST);
    const now = new Date();

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: { employeeId: employee.id, date: calendarDate },
      },
      select: {
        id: true,
        status: true,
        checkIn: true,
        lunchOut: true,
        lunchIn: true,
        checkOut: true,
        note: true,
      },
    });

    const eligibility = validateSelfCheckInEligibility(existing);
    if (!eligibility.allowed) {
      return { success: false, error: eligibility.reason };
    }

    const { lateMinutes } = calculateSelfAttendanceMetricsIST(
      todayIST,
      now,
      null,
      employee.currentShift
    );
    const nextNote = appendNote(existing?.note ?? null, 'Morning In', note);

    const record = await prisma.attendance.upsert({
      where: {
        employeeId_date: { employeeId: employee.id, date: calendarDate },
      },
      update: {
        checkIn: now,
        status: 'PRESENT',
        shiftId: employee.currentShiftId ?? null,
        lateMinutes,
        markedBy: `${user.name} (Self Check-In)`,
        ...(nextNote !== null ? { note: nextNote } : {}),
      },
      create: {
        employeeId: employee.id,
        branchId,
        shiftId: employee.currentShiftId ?? null,
        date: calendarDate,
        status: 'PRESENT',
        checkIn: now,
        lunchOut: null,
        lunchIn: null,
        checkOut: null,
        lateMinutes,
        earlyDepartureMinutes: 0,
        note: nextNote,
        markedBy: `${user.name} (Self Check-In)`,
      },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId,
      action: AUDIT_ACTIONS.ATTENDANCE_MARK,
      entityType: AUDIT_ENTITY_TYPES.ATTENDANCE,
      entityId: record.id,
      description: `${user.name} marked morning check-in on ${todayIST} (${formatTimeIST(now)} IST)`,
      afterData: {
        employeeCode: employee.employeeCode,
        date: todayIST,
        status: record.status,
        lateMinutes: record.lateMinutes,
      },
    }).catch((err: unknown) =>
      console.error('[SelfAttendance] Failed to log morning check-in audit:', err)
    );

    await finalizeAttendanceNotificationAndCache({
      userId: user.id,
      branchId,
      employeeId: employee.id,
      employeeName: `${employee.firstName} ${employee.lastName}`,
      eventType: 'CHECK_IN',
      now,
    });

    return {
      success: true,
      message: `Morning check-in recorded at ${formatTimeIST(now)} IST.`,
      data: {
        id: record.id,
        status: record.status,
        checkInTime: formatTimeIST(now),
        lunchOutTime: record.lunchOut ? formatTimeIST(record.lunchOut) : null,
        lunchInTime: record.lunchIn ? formatTimeIST(record.lunchIn) : null,
        checkOutTime: record.checkOut ? formatTimeIST(record.checkOut) : null,
        lateMinutes: record.lateMinutes,
        earlyDepartureMinutes: record.earlyDepartureMinutes,
      },
    };
  } catch (error) {
    console.error('[SelfAttendance] Morning check-in error:', error);
    return {
      success: false,
      error: 'Unable to mark morning check-in right now. Please try again.',
    };
  }
}

/**
 * Step 2: Lunch Check-Out (starts lunch break timer; pauses net work timer).
 */
export async function markSelfLunchOutAction(
  note?: string
): Promise<SelfAttendanceActionResult> {
  try {
    const ctx = await resolveActiveEmployeeForSelfAttendance();
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { user, employee, branchId } = ctx;
    const todayIST = formatDateIST(new Date());
    const calendarDate = parseISTCalendarDate(todayIST);
    const now = new Date();

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: { employeeId: employee.id, date: calendarDate },
      },
      select: {
        id: true,
        status: true,
        checkIn: true,
        lunchOut: true,
        lunchIn: true,
        checkOut: true,
        note: true,
        markedBy: true,
      },
    });

    const eligibility = validateSelfLunchOutEligibility(existing);
    if (!eligibility.allowed || !existing) {
      return {
        success: false,
        error: !eligibility.allowed ? eligibility.reason : 'Attendance record not found.',
      };
    }

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        lunchOut: now,
        note: appendNote(existing.note, 'Lunch Out', note),
        markedBy: existing.markedBy || `${user.name} (Self Lunch Out)`,
      },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId,
      action: AUDIT_ACTIONS.ATTENDANCE_UPDATE,
      entityType: AUDIT_ENTITY_TYPES.ATTENDANCE,
      entityId: updated.id,
      description: `${user.name} started lunch break on ${todayIST} (${formatTimeIST(now)} IST)`,
      afterData: {
        employeeCode: employee.employeeCode,
        date: todayIST,
        lunchOut: now.toISOString(),
      },
    }).catch((err: unknown) =>
      console.error('[SelfAttendance] Failed to log lunch-out audit:', err)
    );

    await finalizeAttendanceNotificationAndCache({
      userId: user.id,
      branchId,
      employeeId: employee.id,
      employeeName: `${employee.firstName} ${employee.lastName}`,
      eventType: 'STATUS_CHANGE',
      now,
    });

    return {
      success: true,
      message: `Lunch break started at ${formatTimeIST(now)} IST.`,
      data: {
        id: updated.id,
        status: updated.status,
        checkInTime: updated.checkIn ? formatTimeIST(updated.checkIn) : null,
        lunchOutTime: formatTimeIST(now),
        lunchInTime: null,
        checkOutTime: null,
        lateMinutes: updated.lateMinutes,
        earlyDepartureMinutes: updated.earlyDepartureMinutes,
      },
    };
  } catch (error) {
    console.error('[SelfAttendance] Lunch check-out error:', error);
    return {
      success: false,
      error: 'Unable to record lunch break start right now. Please try again.',
    };
  }
}

/**
 * Step 3: Evening Check-In (returns from lunch break; locks lunch spent & resumes work timer).
 */
export async function markSelfLunchInAction(
  note?: string
): Promise<SelfAttendanceActionResult> {
  try {
    const ctx = await resolveActiveEmployeeForSelfAttendance();
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { user, employee, branchId } = ctx;
    const todayIST = formatDateIST(new Date());
    const calendarDate = parseISTCalendarDate(todayIST);
    const now = new Date();

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: { employeeId: employee.id, date: calendarDate },
      },
      select: {
        id: true,
        status: true,
        checkIn: true,
        lunchOut: true,
        lunchIn: true,
        checkOut: true,
        note: true,
        markedBy: true,
      },
    });

    const eligibility = validateSelfLunchInEligibility(existing);
    if (!eligibility.allowed || !existing) {
      return {
        success: false,
        error: !eligibility.allowed ? eligibility.reason : 'Attendance record not found.',
      };
    }

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        lunchIn: now,
        note: appendNote(existing.note, 'Back from Lunch', note),
        markedBy: existing.markedBy || `${user.name} (Self Evening In)`,
      },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId,
      action: AUDIT_ACTIONS.ATTENDANCE_UPDATE,
      entityType: AUDIT_ENTITY_TYPES.ATTENDANCE,
      entityId: updated.id,
      description: `${user.name} returned from lunch on ${todayIST} (${formatTimeIST(now)} IST)`,
      afterData: {
        employeeCode: employee.employeeCode,
        date: todayIST,
        lunchIn: now.toISOString(),
      },
    }).catch((err: unknown) =>
      console.error('[SelfAttendance] Failed to log lunch-in audit:', err)
    );

    await finalizeAttendanceNotificationAndCache({
      userId: user.id,
      branchId,
      employeeId: employee.id,
      employeeName: `${employee.firstName} ${employee.lastName}`,
      eventType: 'CHECK_IN',
      now,
    });

    return {
      success: true,
      message: `Evening check-in (back from lunch) recorded at ${formatTimeIST(now)} IST.`,
      data: {
        id: updated.id,
        status: updated.status,
        checkInTime: updated.checkIn ? formatTimeIST(updated.checkIn) : null,
        lunchOutTime: updated.lunchOut ? formatTimeIST(updated.lunchOut) : null,
        lunchInTime: formatTimeIST(now),
        checkOutTime: null,
        lateMinutes: updated.lateMinutes,
        earlyDepartureMinutes: updated.earlyDepartureMinutes,
      },
    };
  } catch (error) {
    console.error('[SelfAttendance] Evening check-in error:', error);
    return {
      success: false,
      error: 'Unable to record return from lunch right now. Please try again.',
    };
  }
}

/**
 * Step 4: Night Check-Out (completes daily shift & locks total net work duration).
 */
export async function markSelfCheckOutAction(
  note?: string
): Promise<SelfAttendanceActionResult> {
  try {
    const ctx = await resolveActiveEmployeeForSelfAttendance();
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { user, employee, branchId } = ctx;
    const todayIST = formatDateIST(new Date());
    const calendarDate = parseISTCalendarDate(todayIST);
    const now = new Date();

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: { employeeId: employee.id, date: calendarDate },
      },
      include: {
        shift: {
          select: { startTime: true, endTime: true },
        },
      },
    });

    const eligibility = validateSelfCheckOutEligibility(existing);
    if (!eligibility.allowed || !existing) {
      return {
        success: false,
        error: !eligibility.allowed ? eligibility.reason : 'Attendance record not found.',
      };
    }

    const effectiveShift = existing.shift || employee.currentShift || null;
    const { earlyDepartureMinutes } = calculateSelfAttendanceMetricsIST(
      todayIST,
      existing.checkIn,
      now,
      effectiveShift,
      existing.lunchOut,
      existing.lunchIn
    );

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        checkOut: now,
        earlyDepartureMinutes,
        markedBy: existing.markedBy || `${user.name} (Self Check-Out)`,
        note: appendNote(existing.note, 'Night Out', note),
      },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId,
      action: AUDIT_ACTIONS.ATTENDANCE_UPDATE,
      entityType: AUDIT_ENTITY_TYPES.ATTENDANCE,
      entityId: updated.id,
      description: `${user.name} recorded night check-out on ${todayIST} (${formatTimeIST(now)} IST)`,
      afterData: {
        employeeCode: employee.employeeCode,
        date: todayIST,
        checkOut: now.toISOString(),
        earlyDepartureMinutes: updated.earlyDepartureMinutes,
      },
    }).catch((err: unknown) =>
      console.error('[SelfAttendance] Failed to log night check-out audit:', err)
    );

    await finalizeAttendanceNotificationAndCache({
      userId: user.id,
      branchId,
      employeeId: employee.id,
      employeeName: `${employee.firstName} ${employee.lastName}`,
      eventType: 'CHECK_OUT',
      now,
    });

    return {
      success: true,
      message: `Night check-out recorded at ${formatTimeIST(now)} IST.`,
      data: {
        id: updated.id,
        status: updated.status,
        checkInTime: updated.checkIn ? formatTimeIST(updated.checkIn) : null,
        lunchOutTime: updated.lunchOut ? formatTimeIST(updated.lunchOut) : null,
        lunchInTime: updated.lunchIn ? formatTimeIST(updated.lunchIn) : null,
        checkOutTime: formatTimeIST(now),
        lateMinutes: updated.lateMinutes,
        earlyDepartureMinutes: updated.earlyDepartureMinutes,
      },
    };
  } catch (error) {
    console.error('[SelfAttendance] Night check-out error:', error);
    return {
      success: false,
      error: 'Unable to record night check-out right now. Please try again.',
    };
  }
}

export interface MonthlyAttendanceDatasetResult {
  monthKey: string;
  label: string;
  stats: MonthlyAttendanceStats;
  records: StaffDashboardAttendanceRecord[];
}

/**
 * Fetches an authenticated operational user's attendance records & summary stats
 * for any requested `YYYY-MM` calendar month (for monthly calendar navigation).
 */
export async function getMyMonthlyAttendanceAction(
  monthKey: string
): Promise<{ success: boolean; data?: MonthlyAttendanceDatasetResult; error?: string }> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return {
        success: false,
        error:
          auth.errorResult.error ||
          auth.errorResult.message ||
          'Please sign in again.',
      };
    }

    const parsed = parseMonthKey(monthKey);
    if (!parsed) {
      return { success: false, error: 'Invalid month format.' };
    }

    await ensureAttendanceLunchColumns();

    const employee = await prisma.employee.findUnique({
      where: { userId: auth.user.id },
      select: {
        id: true,
        currentShift: { select: { name: true } },
      },
    });

    if (!employee) {
      return {
        success: true,
        data: {
          monthKey,
          label: formatMonthTitle(monthKey),
          stats: computeMonthlyAttendanceStats([]),
          records: [],
        },
      };
    }

    const monthStart = new Date(Date.UTC(parsed.year, parsed.month - 1, 1, 0, 0, 0, 0));
    const nextMonthStart = new Date(Date.UTC(parsed.year, parsed.month, 1, 0, 0, 0, 0));

    const rows = await prisma.attendance.findMany({
      where: {
        employeeId: employee.id,
        date: {
          gte: monthStart,
          lt: nextMonthStart,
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
    });

    const fallbackShiftName = employee.currentShift?.name ?? null;
    const records: StaffDashboardAttendanceRecord[] = rows.map((row) => ({
      id: row.id,
      dateStr: row.date.toISOString().split('T')[0],
      dateLabel: row.date.toLocaleDateString('en-IN', {
        timeZone: 'UTC',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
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
    }));

    return {
      success: true,
      data: {
        monthKey,
        label: formatMonthTitle(monthKey),
        stats: computeMonthlyAttendanceStats(rows),
        records,
      },
    };
  } catch (error) {
    console.error('[SelfAttendance] Monthly fetch error:', error);
    return {
      success: false,
      error: 'Unable to load monthly attendance.',
    };
  }
}

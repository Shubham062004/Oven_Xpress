'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { requirePermission, getAuthorizedBranchScope, isBranchAuthorized } from '@/lib/auth/guards';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { publishAttendanceUpdated } from '@/lib/realtime/event-bus';
import {
  attendanceRecordSchema,
  attendanceUpdateSchema,
  type AttendanceFilterInput,
} from '@/lib/validations/attendance';
import type { ActionResult } from '@/lib/auth/types';
import type { AttendanceStatus, ShiftStatus } from '@prisma/client';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { ensureAttendanceLunchColumns } from './schema-ensure';
import { ensureEmployeeCategorySchema } from '@/lib/employees/category-schema-ensure';
import { ensureLeaveRequestSchema } from './leave-schema-ensure';
import { formatDateIST } from '@/lib/reports/ist-date-utils';
import { combineISTDateAndTime } from './self-utils';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ShiftItem {
  id: string;
  name: string;
  branchId: string;
  startTime: string;
  endTime: string;
  status: ShiftStatus;
  createdAt: Date;
  updatedAt: Date;
  branch: {
    id: string;
    name: string;
    code: string;
    city: string;
  };
}

export interface AttendanceItem {
  id: string;
  employeeId: string;
  branchId: string;
  shiftId: string | null;
  date: Date;
  status: AttendanceStatus;
  checkIn: Date | null;
  lunchOut: Date | null;
  lunchIn: Date | null;
  checkOut: Date | null;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  note: string | null;
  markedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    employeeCode: string;
    designation: string;
  };
  branch: {
    id: string;
    name: string;
    code: string;
    city: string;
  };
  shift: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
  } | null;
}

export interface AttendanceSummary {
  date: string;
  totalEmployees: number;
  present: number;
  absent: number;
  halfDay: number;
  leave: number;
  late: number;
  earlyDeparture: number;
}

export interface AttendanceFormState extends ActionResult<AttendanceItem> {
  fieldErrors?: Record<string, string[]>;
}

// ─── Branch Scoping Authorization Helper ────────────────────────────────────



// ─── Calculation Helpers ───────────────────────────────────────────────────

function parseDateOnly(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

function combineDateAndTime(dateStr: string, timeStr: string): Date {
  return combineISTDateAndTime(dateStr, timeStr);
}

function calculateLateAndEarly(
  dateStr: string,
  checkIn: Date | null,
  checkOut: Date | null,
  shift: { startTime: string; endTime: string } | null
): { lateMinutes: number; earlyDepartureMinutes: number } {
  let lateMinutes = 0;
  let earlyDepartureMinutes = 0;

  if (!shift) {
    return { lateMinutes, earlyDepartureMinutes };
  }

  // Calculate Late Arrival
  if (checkIn) {
    const shiftStart = combineDateAndTime(dateStr, shift.startTime);
    if (checkIn.getTime() > shiftStart.getTime()) {
      lateMinutes = Math.max(
        0,
        Math.floor((checkIn.getTime() - shiftStart.getTime()) / 60000)
      );
    }
  }

  // Calculate Early Departure
  if (checkOut) {
    let shiftEnd = combineDateAndTime(dateStr, shift.endTime);
    // Overnight shift handling: if endTime is earlier than startTime, shift ends the next calendar day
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

  return { lateMinutes, earlyDepartureMinutes };
}

// ─── Shift Operations ───────────────────────────────────────────────────────

/**
 * Fetches shifts filtered by branch (scoped to user's authorized branches).
 */
export async function getShifts(
  branchId?: string
): Promise<ActionResult<ShiftItem[]>> {
  try {
    const user = await requirePermission(PERMISSIONS.SHIFT_READ);
    const scope = await getAuthorizedBranchScope(user);

    const where: Record<string, unknown> = {};

    if (branchId && branchId !== 'ALL') {
      if (!isBranchAuthorized(scope, branchId)) {
        return { success: false, error: 'Unauthorized branch access.' };
      }
      where.branchId = branchId;
    } else if (!scope.isAllBranches) {
      where.branchId = { in: scope.branchIds };
    }

    const shifts = await prisma.shift.findMany({
      where,
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
      },
      orderBy: [{ branch: { name: 'asc' } }, { startTime: 'asc' }],
    });

    return { success: true, data: shifts };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch shifts:', error);
    return { success: false, error: 'Failed to load shifts.' };
  }
}

// ─── Attendance Operations ─────────────────────────────────────────────────

/**
 * Fetches attendance records filtered by date, branch, employee, shift, and status.
 */
export async function getAttendanceRecords(
  filters?: AttendanceFilterInput
): Promise<ActionResult<AttendanceItem[]>> {
  try {
    await ensureAttendanceLunchColumns();
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const { date, branchId, employeeId, shiftId, status } = filters ?? {};

    const where: Record<string, unknown> = {};

    // Date filter: defaults to today if not provided
    const targetDate = date ? parseDateOnly(date) : parseDateOnly(new Date().toISOString().split('T')[0]);
    where.date = targetDate;

    // Branch scoping & filter
    if (branchId && branchId !== 'ALL') {
      if (!isBranchAuthorized(scope, branchId)) {
        return { success: false, error: 'Unauthorized branch access.' };
      }
      where.branchId = branchId;
    } else if (!scope.isAllBranches) {
      where.branchId = { in: scope.branchIds };
    }

    // Employee filter
    if (employeeId && employeeId !== 'ALL') {
      where.employeeId = employeeId;
    }

    // Shift filter
    if (shiftId && shiftId !== 'ALL') {
      where.shiftId = shiftId;
    }

    // Status filter
    if (status && status !== 'ALL') {
      where.status = status;
    }

    const records = await prisma.attendance.findMany({
      where,
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
        shift: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
          },
        },
      },
      orderBy: [{ employee: { firstName: 'asc' } }],
    });

    return { success: true, data: records };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch attendance records:', error);
    return { success: false, error: 'Failed to load attendance records.' };
  }
}

/**
 * Fetches single attendance record by ID.
 */
export async function getAttendanceById(
  id: string
): Promise<ActionResult<AttendanceItem>> {
  try {
    await ensureAttendanceLunchColumns();
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const record = await prisma.attendance.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
        shift: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });

    if (!record) {
      return { success: false, error: 'Attendance record not found.' };
    }

    if (!isBranchAuthorized(scope, record.branchId)) {
      return { success: false, error: 'Unauthorized to view this attendance record.' };
    }

    return { success: true, data: record };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch attendance record:', error);
    return { success: false, error: 'Failed to load attendance record.' };
  }
}

/**
 * Fetches attendance summary statistics for a given date and branch scope.
 */
export async function getAttendanceSummary(
  dateStr?: string,
  branchId?: string
): Promise<ActionResult<AttendanceSummary>> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const targetDate = dateStr
      ? parseDateOnly(dateStr)
      : parseDateOnly(new Date().toISOString().split('T')[0]);

    const branchFilter: Record<string, unknown> = {};
    if (branchId && branchId !== 'ALL') {
      if (!isBranchAuthorized(scope, branchId)) {
        return { success: false, error: 'Unauthorized branch access.' };
      }
      branchFilter.branchId = branchId;
    } else if (!scope.isAllBranches) {
      branchFilter.branchId = { in: scope.branchIds };
    }

    const [totalEmployees, records] = await Promise.all([
      prisma.employee.count({
        where: {
          employmentStatus: 'ACTIVE',
          ...branchFilter,
        },
      }),
      prisma.attendance.findMany({
        where: {
          date: targetDate,
          ...branchFilter,
        },
        select: {
          status: true,
          lateMinutes: true,
          earlyDepartureMinutes: true,
        },
      }),
    ]);

    let present = 0;
    let absent = 0;
    let halfDay = 0;
    let leave = 0;
    let late = 0;
    let earlyDeparture = 0;

    for (const r of records) {
      if (r.status === 'PRESENT') present++;
      if (r.status === 'ABSENT') absent++;
      if (r.status === 'HALF_DAY') halfDay++;
      if (r.status === 'LEAVE') leave++;
      if (r.lateMinutes > 0) late++;
      if (r.earlyDepartureMinutes > 0) earlyDeparture++;
    }

    return {
      success: true,
      data: {
        date: dateStr || new Date().toISOString().split('T')[0],
        totalEmployees,
        present,
        absent,
        halfDay,
        leave,
        late,
        earlyDeparture,
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch attendance summary:', error);
    return { success: false, error: 'Failed to calculate attendance summary.' };
  }
}

/**
 * Manually marks attendance for an employee.
 * Cross-validates that employee and shift belong to the specified branch.
 * Enforces single attendance record per employee per date.
 */
export async function markAttendance(
  data: Record<string, unknown>
): Promise<AttendanceFormState> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_CREATE);
    const scope = await getAuthorizedBranchScope(user);

    const parsed = attendanceRecordSchema.safeParse(data);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_form';
        if (!fieldErrors[key]) fieldErrors[key] = [];
        fieldErrors[key].push(issue.message);
      }
      return {
        success: false,
        error: 'Please fix the validation errors below.',
        fieldErrors,
      };
    }

    const input = parsed.data;

    // Verify branch scope authorization
    if (!isBranchAuthorized(scope, input.branchId)) {
      return { success: false, error: 'Unauthorized to record attendance for this branch.' };
    }

    // Cross-entity validation 1: Employee exists and belongs to branch
    const employee = await prisma.employee.findUnique({
      where: { id: input.employeeId },
      include: { branch: true },
    });

    if (!employee) {
      return { success: false, error: 'Selected employee does not exist.' };
    }

    if (employee.branchId !== input.branchId) {
      return {
        success: false,
        error: `Employee belongs to "${employee.branch?.name ?? 'Unassigned'}", not the selected branch.`,
      };
    }

    // Cross-entity validation 2: Shift exists and belongs to branch (if provided)
    let shift = null;
    if (input.shiftId) {
      shift = await prisma.shift.findUnique({
        where: { id: input.shiftId },
      });

      if (!shift) {
        return { success: false, error: 'Selected shift does not exist.' };
      }

      if (shift.branchId !== input.branchId) {
        return {
          success: false,
          error: 'The selected shift does not belong to this branch.',
        };
      }
    }

    // Normalize calendar date & enforce TODAY-only (IST) for Manager
    const todayIST = formatDateIST(new Date());
    if (user.role.toUpperCase() === 'MANAGER') {
      if (input.date !== todayIST) {
        return {
          success: false,
          error: 'Attendance can only be created or edited for today (IST). Past and future dates are view-only.',
        };
      }
      if (employee.userId === user.id) {
        return {
          success: false,
          error: 'Managers cannot manually mark their own attendance. Use My Attendance self check-in/out.',
        };
      }
    }

    const dateObj = parseDateOnly(input.date);

    // Enforce Uniqueness: check if attendance already exists for this employee on this date
    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: input.employeeId,
          date: dateObj,
        },
      },
    });

    if (existing) {
      return {
        success: false,
        error: 'An attendance record already exists for this employee on this date. Please edit the existing record instead.',
      };
    }

    await ensureAttendanceLunchColumns();

    // Convert time strings to full Date objects
    let checkInDate: Date | null = null;
    let lunchOutDate: Date | null = null;
    let lunchInDate: Date | null = null;
    let checkOutDate: Date | null = null;

    if (input.status === 'PRESENT' || input.status === 'HALF_DAY') {
      if (input.checkInTime) {
        checkInDate = combineDateAndTime(input.date, input.checkInTime);
      }
      if (input.lunchOutTime) {
        lunchOutDate = combineDateAndTime(input.date, input.lunchOutTime);
      }
      if (input.lunchInTime) {
        lunchInDate = combineDateAndTime(input.date, input.lunchInTime);
        if (input.lunchOutTime && input.lunchInTime < input.lunchOutTime) {
          lunchInDate = new Date(lunchInDate.getTime() + 24 * 60 * 60 * 1000);
        }
      }
      if (input.checkOutTime) {
        checkOutDate = combineDateAndTime(input.date, input.checkOutTime);
        // Handle overnight shift: if checkOutTime is earlier than checkInTime, add 1 day to checkOut
        if (input.checkInTime && input.checkOutTime < input.checkInTime) {
          checkOutDate = new Date(checkOutDate.getTime() + 24 * 60 * 60 * 1000);
        }
      }
    }

    // Calculate late arrival and early departure minutes
    const { lateMinutes, earlyDepartureMinutes } = calculateLateAndEarly(
      input.date,
      checkInDate,
      checkOutDate,
      shift
    );

    const record = await prisma.attendance.create({
      data: {
        employeeId: input.employeeId,
        branchId: input.branchId,
        shiftId: input.shiftId || null,
        date: dateObj,
        status: input.status,
        checkIn: checkInDate,
        lunchOut: lunchOutDate,
        lunchIn: lunchInDate,
        checkOut: checkOutDate,
        lateMinutes,
        earlyDepartureMinutes,
        note: input.note || null,
        markedBy: user.name,
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
        shift: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId: record.branchId,
      action: AUDIT_ACTIONS.ATTENDANCE_MARK,
      entityType: AUDIT_ENTITY_TYPES.ATTENDANCE,
      entityId: record.id,
      description: `Marked attendance for ${record.employee.firstName} ${record.employee.lastName} on ${input.date} as ${record.status}`,
      afterData: {
        employeeName: `${record.employee.firstName} ${record.employee.lastName}`,
        employeeCode: record.employee.employeeCode,
        date: input.date,
        status: record.status,
        lateMinutes: record.lateMinutes,
        earlyDepartureMinutes: record.earlyDepartureMinutes,
      },
    }).catch((e: unknown) => console.error('Failed to create attendance audit log:', e));

    revalidatePath('/attendance');
    revalidatePath('/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/staff');
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');

    // Emit real-time attendance update
    try {
      publishAttendanceUpdated({
        branchId: record.branchId,
        employeeId: record.employeeId,
        employeeName: `${record.employee.firstName} ${record.employee.lastName}`,
        type: 'STATUS_CHANGE',
        updatedAt: new Date().toISOString(),
      });
    } catch (realtimeErr) {
      console.error('[Realtime] Failed to emit attendance update:', realtimeErr);
    }

    return { success: true, data: record };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to mark attendance:', error);
    return { success: false, error: 'Failed to record attendance. Please try again.' };
  }
}

/**
 * Updates or corrects an existing attendance record.
 */
export async function updateAttendance(
  id: string,
  data: Record<string, unknown>
): Promise<AttendanceFormState> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_UPDATE);
    const scope = await getAuthorizedBranchScope(user);

    const parsed = attendanceUpdateSchema.safeParse(data);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_form';
        if (!fieldErrors[key]) fieldErrors[key] = [];
        fieldErrors[key].push(issue.message);
      }
      return {
        success: false,
        error: 'Please fix the validation errors below.',
        fieldErrors,
      };
    }

    const existing = await prisma.attendance.findUnique({
      where: { id },
      include: {
        employee: true,
        branch: true,
        shift: true,
      },
    });

    if (!existing) {
      return { success: false, error: 'Attendance record not found.' };
    }

    // Branch authorization check
    if (!isBranchAuthorized(scope, existing.branchId)) {
      return { success: false, error: 'Unauthorized to edit attendance for this branch.' };
    }

    const input = parsed.data;

    // Validate shift belongs to branch if changing shift
    let shift = existing.shift;
    const targetShiftId = input.shiftId !== undefined ? input.shiftId : existing.shiftId;

    if (input.shiftId && input.shiftId !== existing.shiftId) {
      const newShift = await prisma.shift.findUnique({
        where: { id: input.shiftId },
      });

      if (!newShift) {
        return { success: false, error: 'Selected shift does not exist.' };
      }

      if (newShift.branchId !== existing.branchId) {
        return { success: false, error: 'The selected shift does not belong to this branch.' };
      }

      shift = newShift;
    } else if (input.shiftId === null) {
      shift = null;
    }

    const dateStr = existing.date.toISOString().split('T')[0];
    const todayIST = formatDateIST(new Date());

    // Enforce TODAY-only (IST) and no-self-manual-edit for Manager
    if (user.role.toUpperCase() === 'MANAGER') {
      if (dateStr !== todayIST) {
        return {
          success: false,
          error: 'Attendance can only be created or edited for today (IST). Past and future dates are view-only.',
        };
      }
      if (existing.employee.userId === user.id) {
        return {
          success: false,
          error: 'Managers cannot manually edit their own attendance. Use My Attendance self check-in/out.',
        };
      }
    }

    await ensureAttendanceLunchColumns();

    // Compute timestamps
    let checkInDate: Date | null = null;
    let lunchOutDate: Date | null = null;
    let lunchInDate: Date | null = null;
    let checkOutDate: Date | null = null;

    if (input.status === 'PRESENT' || input.status === 'HALF_DAY') {
      if (input.checkInTime) {
        checkInDate = combineDateAndTime(dateStr, input.checkInTime);
      }
      if (input.lunchOutTime) {
        lunchOutDate = combineDateAndTime(dateStr, input.lunchOutTime);
      }
      if (input.lunchInTime) {
        lunchInDate = combineDateAndTime(dateStr, input.lunchInTime);
        if (input.lunchOutTime && input.lunchInTime < input.lunchOutTime) {
          lunchInDate = new Date(lunchInDate.getTime() + 24 * 60 * 60 * 1000);
        }
      }
      if (input.checkOutTime) {
        checkOutDate = combineDateAndTime(dateStr, input.checkOutTime);
        if (input.checkInTime && input.checkOutTime < input.checkInTime) {
          checkOutDate = new Date(checkOutDate.getTime() + 24 * 60 * 60 * 1000);
        }
      }
    }

    const { lateMinutes, earlyDepartureMinutes } = calculateLateAndEarly(
      dateStr,
      checkInDate,
      checkOutDate,
      shift
    );

    const updated = await prisma.attendance.update({
      where: { id },
      data: {
        shiftId: targetShiftId || null,
        status: input.status,
        checkIn: checkInDate,
        lunchOut: lunchOutDate,
        lunchIn: lunchInDate,
        checkOut: checkOutDate,
        lateMinutes,
        earlyDepartureMinutes,
        note: input.note !== undefined ? (input.note || null) : existing.note,
        markedBy: `${user.name}`,
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
        shift: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId: updated.branchId,
      action: AUDIT_ACTIONS.ATTENDANCE_UPDATE,
      entityType: AUDIT_ENTITY_TYPES.ATTENDANCE,
      entityId: updated.id,
      description: `Updated attendance for ${updated.employee.firstName} ${updated.employee.lastName} on ${dateStr} from ${existing.status} to ${updated.status}`,
      beforeData: {
        status: existing.status,
        lateMinutes: existing.lateMinutes,
        earlyDepartureMinutes: existing.earlyDepartureMinutes,
      },
      afterData: {
        status: updated.status,
        lateMinutes: updated.lateMinutes,
        earlyDepartureMinutes: updated.earlyDepartureMinutes,
      },
    }).catch((e: unknown) => console.error('Failed to create attendance update audit log:', e));

    revalidatePath('/attendance');
    revalidatePath(`/attendance/${id}`);
    revalidatePath('/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/staff');
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');

    // Emit real-time attendance update
    try {
      publishAttendanceUpdated({
        branchId: updated.branchId,
        employeeId: updated.employeeId,
        employeeName: `${updated.employee.firstName} ${updated.employee.lastName}`,
        type: 'STATUS_CHANGE',
        updatedAt: new Date().toISOString(),
      });
    } catch (realtimeErr) {
      console.error('[Realtime] Failed to emit attendance update:', realtimeErr);
    }

    return { success: true, data: updated };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to update attendance record:', error);
    return { success: false, error: 'Failed to update attendance record.' };
  }
}

/**
 * 1-click Quick Check-In for current date and time.
 */
export async function quickCheckIn(
  employeeId: string,
  shiftId?: string
): Promise<ActionResult<AttendanceItem>> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_CREATE);
    const scope = await getAuthorizedBranchScope(user);

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { currentShift: true, branch: true },
    });

    if (!employee) {
      return { success: false, error: 'Employee not found.' };
    }

    if (!employee.branchId) {
      return { success: false, error: 'Employee is not assigned to any branch yet. Please assign a branch first.' };
    }

    if (!isBranchAuthorized(scope, employee.branchId)) {
      return { success: false, error: 'Unauthorized to check in staff for this branch.' };
    }

    if (user.role.toUpperCase() === 'MANAGER' && employee.userId === user.id) {
      return {
        success: false,
        error: 'Managers cannot manually mark their own attendance. Use My Attendance self check-in/out.',
      };
    }

    const todayStr = formatDateIST(new Date());
    const today = parseDateOnly(todayStr);
    const now = new Date();

    const targetShiftId = shiftId || employee.currentShiftId || null;
    let shift = null;
    if (targetShiftId) {
      shift = await prisma.shift.findUnique({ where: { id: targetShiftId } });
    }

    const { lateMinutes } = calculateLateAndEarly(todayStr, now, null, shift);

    const record = await prisma.attendance.upsert({
      where: {
        employeeId_date: {
          employeeId,
          date: today,
        },
      },
      update: {
        checkIn: now,
        status: 'PRESENT',
        shiftId: targetShiftId,
        lateMinutes,
        markedBy: user.name,
      },
      create: {
        employeeId,
        branchId: employee.branchId,
        shiftId: targetShiftId,
        date: today,
        status: 'PRESENT',
        checkIn: now,
        checkOut: null,
        lateMinutes,
        earlyDepartureMinutes: 0,
        markedBy: user.name,
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
        shift: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });

    revalidatePath('/attendance');
    revalidatePath('/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/staff');
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');
    return { success: true, data: record };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to quick check-in:', error);
    return { success: false, error: 'Failed to record check-in.' };
  }
}

/**
 * 1-click Quick Check-Out for existing attendance record.
 */
export async function quickCheckOut(
  attendanceId: string
): Promise<ActionResult<AttendanceItem>> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_UPDATE);
    const scope = await getAuthorizedBranchScope(user);

    const attendance = await prisma.attendance.findUnique({
      where: { id: attendanceId },
      include: { shift: true },
    });

    if (!attendance) {
      return { success: false, error: 'Attendance record not found.' };
    }

    if (!isBranchAuthorized(scope, attendance.branchId)) {
      return { success: false, error: 'Unauthorized to update this attendance record.' };
    }

    const dateStr = attendance.date.toISOString().split('T')[0];
    const now = new Date();

    const { earlyDepartureMinutes } = calculateLateAndEarly(
      dateStr,
      attendance.checkIn,
      now,
      attendance.shift
    );

    const record = await prisma.attendance.update({
      where: { id: attendanceId },
      data: {
        checkOut: now,
        earlyDepartureMinutes,
        markedBy: `${user.name} (Check-out)`,
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
          },
        },
        shift: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });

    revalidatePath('/attendance');
    revalidatePath(`/attendance/${attendanceId}`);
    revalidatePath('/staff');
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');
    return { success: true, data: record };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to quick check-out:', error);
    return { success: false, error: 'Failed to record check-out.' };
  }
}

// ─── Auxiliary Helpers ──────────────────────────────────────────────────────

/**
 * Returns active branches authorized for the current user.
 */
export async function getAuthorizedBranches(): Promise<
  ActionResult<Array<{ id: string; name: string; code: string; city: string }>>
> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const where: Record<string, unknown> = { status: 'ACTIVE' };
    if (!scope.isAllBranches) {
      where.id = { in: scope.branchIds };
    }

    const branches = await prisma.branch.findMany({
      where,
      select: { id: true, name: true, code: true, city: true },
      orderBy: { name: 'asc' },
    });

    return { success: true, data: branches };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load authorized branches:', error);
    return { success: false, error: 'Failed to load branches.' };
  }
}

/**
 * Returns active employees belonging to authorized branch(es).
 */
export async function getAuthorizedEmployees(
  branchId?: string
): Promise<
  ActionResult<
    Array<{
      id: string;
      firstName: string;
      lastName: string;
      employeeCode: string;
      designation: string;
      branchId: string | null;
      currentShiftId: string | null;
    }>
  >
> {
  try {
    const user = await requirePermission(PERMISSIONS.ATTENDANCE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const where: Record<string, unknown> = { employmentStatus: 'ACTIVE' };
    if (branchId && branchId !== 'ALL') {
      if (!isBranchAuthorized(scope, branchId)) {
        return { success: false, error: 'Unauthorized branch.' };
      }
      where.branchId = branchId;
    } else if (!scope.isAllBranches) {
      where.branchId = { in: scope.branchIds };
    }

    const employees = await prisma.employee.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        designation: true,
        branchId: true,
        currentShiftId: true,
      },
      orderBy: { firstName: 'asc' },
    });

    return { success: true, data: employees };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load employees for attendance:', error);
    return { success: false, error: 'Failed to load employees.' };
  }
}

export interface ManagerEmployeeAttendanceRow {
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string;
  designation: string;
  branchId: string | null;
  userId: string | null;
  isSelf: boolean;
  currentShiftId: string | null;
  categories: Array<{ id: string; name: string }>;
  attendance: AttendanceItem | null;
  displayStatus: 'PRESENT' | 'HALF_DAY' | 'LEAVE' | 'ABSENT' | 'NONE';
  isLate: boolean;
  lateMinutes: number;
  hasApprovedLeave: boolean;
  markedBy: string | null;
  markedAt: string | null;
}

export interface ManagerAttendanceKPIs {
  date: string;
  totalStaff: number;
  present: number;
  absent: number;
  onLeave: number;
  late: number;
}

export interface ManagerEmployeesAttendanceSnapshot {
  date: string;
  todayIST: string;
  kpis: ManagerAttendanceKPIs;
  rows: ManagerEmployeeAttendanceRow[];
}

/**
 * Fetches unified active staff + attendance + approved leave + categories snapshot
 * for a selected IST calendar date (used by /manager/employees).
 */
export async function getManagerEmployeesAttendanceSnapshot(
  dateStr?: string
): Promise<ActionResult<ManagerEmployeesAttendanceSnapshot>> {
  try {
    await Promise.all([
      ensureAttendanceLunchColumns(),
      ensureLeaveRequestSchema(),
      ensureEmployeeCategorySchema(),
    ]);

    const user = await requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const todayIST = formatDateIST(new Date());
    const targetDateStr =
      dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : todayIST;
    const targetDate = parseDateOnly(targetDateStr);
    const isFutureDate = targetDateStr > todayIST;

    const branchWhere: Record<string, unknown> = {};
    if (!scope.isAllBranches) {
      branchWhere.branchId = { in: scope.branchIds };
    }

    const [employees, attendances, approvedLeaves] = await Promise.all([
      prisma.employee.findMany({
        where: {
          employmentStatus: 'ACTIVE',
          ...branchWhere,
        },
        include: {
          branch: {
            select: { id: true, name: true, code: true, city: true },
          },
          categories: {
            select: {
              category: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ employeeCode: 'asc' }, { firstName: 'asc' }],
      }),
      prisma.attendance.findMany({
        where: {
          date: targetDate,
          ...branchWhere,
        },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeCode: true,
              designation: true,
            },
          },
          branch: {
            select: { id: true, name: true, code: true, city: true },
          },
          shift: {
            select: { id: true, name: true, startTime: true, endTime: true },
          },
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          status: 'APPROVED',
          startDate: { lte: targetDate },
          endDate: { gte: targetDate },
          ...branchWhere,
        },
        select: { employeeId: true },
      }),
    ]);

    const attendanceByEmployee = new Map<string, AttendanceItem>();
    for (const a of attendances) {
      attendanceByEmployee.set(a.employeeId, a);
    }
    const approvedLeaveSet = new Set(approvedLeaves.map((l) => l.employeeId));

    let present = 0;
    let absent = 0;
    let onLeave = 0;
    let late = 0;

    const rows: ManagerEmployeeAttendanceRow[] = employees.map((emp) => {
      const att = attendanceByEmployee.get(emp.id) ?? null;
      const hasApprovedLeave = approvedLeaveSet.has(emp.id);

      let displayStatus: 'PRESENT' | 'HALF_DAY' | 'LEAVE' | 'ABSENT' | 'NONE';
      if (att) {
        if (att.status === 'PRESENT') displayStatus = 'PRESENT';
        else if (att.status === 'HALF_DAY') displayStatus = 'HALF_DAY';
        else if (att.status === 'LEAVE') displayStatus = 'LEAVE';
        else displayStatus = 'ABSENT';
      } else if (hasApprovedLeave) {
        displayStatus = 'LEAVE';
      } else if (isFutureDate) {
        displayStatus = 'NONE';
      } else {
        displayStatus = 'ABSENT';
      }

      const lateMinutes = att?.lateMinutes ?? 0;
      const isLate = lateMinutes > 0;

      if (displayStatus === 'PRESENT' || displayStatus === 'HALF_DAY') {
        present++;
      } else if (displayStatus === 'LEAVE') {
        onLeave++;
      } else if (displayStatus === 'ABSENT') {
        absent++;
      }
      if (isLate) {
        late++;
      }

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        firstName: emp.firstName,
        lastName: emp.lastName,
        email: emp.email,
        phone: emp.phone,
        designation: emp.designation,
        branchId: emp.branchId,
        userId: emp.userId,
        isSelf: !!emp.userId && emp.userId === user.id,
        currentShiftId: emp.currentShiftId,
        categories: emp.categories.map((c) => c.category),
        attendance: att,
        displayStatus,
        isLate,
        lateMinutes,
        hasApprovedLeave,
        markedBy: att?.markedBy ?? (hasApprovedLeave ? 'Approved Leave' : null),
        markedAt: att ? att.updatedAt.toISOString() : null,
      };
    });

    return {
      success: true,
      data: {
        date: targetDateStr,
        todayIST,
        kpis: {
          date: targetDateStr,
          totalStaff: employees.length,
          present,
          absent,
          onLeave,
          late,
        },
        rows,
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load manager employees attendance snapshot:', error);
    return {
      success: false,
      error: 'Failed to load staff attendance data.',
    };
  }
}

function isRedirectError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as Record<string, unknown>).digest === 'string' &&
    ((error as Record<string, string>).digest.startsWith('NEXT_REDIRECT') ||
      (error as Record<string, string>).digest === 'DYNAMIC_SERVER_USAGE')
  );
}

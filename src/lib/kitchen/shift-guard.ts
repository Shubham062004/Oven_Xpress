import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { ensureAttendanceLunchColumns } from '@/lib/attendance/schema-ensure';
import { parseISTCalendarDate } from '@/lib/attendance/self-utils';
import { ROLES } from '@/lib/permissions/definitions';
import { formatDateIST } from '@/lib/reports/ist-date-utils';
import {
  evaluateStaffKitchenAccess,
  KITCHEN_SHIFT_LOCK_CODE,
  type StaffKitchenAccessStatus,
} from '@/lib/kitchen/shift-guard-utils';

export { KITCHEN_SHIFT_LOCK_CODE, type StaffKitchenAccessStatus };

/**
 * Verifies against PostgreSQL whether the current authenticated user is allowed
 * to access the Kitchen Display or perform kitchen order/stock operations right now.
 *
 * - Owners & Managers are immediately exempt.
 * - Staff members MUST have an active today (IST) check-in and must NOT be on lunch break or checked out.
 */
export async function verifyStaffKitchenAccess(user: {
  id: string;
  role: string;
}): Promise<StaffKitchenAccessStatus> {
  if ((user.role || '').toUpperCase() !== ROLES.STAFF) {
    return evaluateStaffKitchenAccess({
      role: user.role,
      employee: null,
      attendance: null,
    });
  }

  await ensureAttendanceLunchColumns();

  const employee = await prisma.employee.findUnique({
    where: { userId: user.id },
    select: {
      id: true,
      employmentStatus: true,
    },
  });

  if (!employee) {
    return evaluateStaffKitchenAccess({
      role: user.role,
      employee: null,
      attendance: null,
    });
  }

  const todayIST = formatDateIST(new Date());
  const calendarDate = parseISTCalendarDate(todayIST);

  const attendance = await prisma.attendance.findUnique({
    where: {
      employeeId_date: {
        employeeId: employee.id,
        date: calendarDate,
      },
    },
    select: {
      status: true,
      checkIn: true,
      lunchOut: true,
      lunchIn: true,
      checkOut: true,
    },
  });

  return evaluateStaffKitchenAccess({
    role: user.role,
    employee,
    attendance,
  });
}

/**
 * Convenience guard for kitchen Server Actions: returns a standardized failure
 * payload (`code: KITCHEN_SHIFT_LOCK_CODE`) when a STAFF user is not actively
 * checked into their shift, or `null` when access is permitted.
 */
export async function checkKitchenShiftLock(user: {
  id: string;
  role: string;
}): Promise<{ success: false; code: typeof KITCHEN_SHIFT_LOCK_CODE; error: string } | null> {
  const access = await verifyStaffKitchenAccess(user);
  if (!access.allowed) {
    return {
      success: false,
      code: KITCHEN_SHIFT_LOCK_CODE,
      error: access.message,
    };
  }
  return null;
}


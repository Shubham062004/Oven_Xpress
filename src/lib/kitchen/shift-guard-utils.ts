import {
  computeLiveAttendanceDurations,
  type SelfAttendancePhase,
} from '@/lib/attendance/self-utils';
import { ROLES } from '@/lib/permissions/definitions';
import { formatTimeIST } from '@/lib/reports/ist-date-utils';

export const KITCHEN_SHIFT_LOCK_CODE = 'SHIFT_CHECKIN_REQUIRED' as const;

export type StaffKitchenLockReason =
  | 'ALLOWED'
  | 'ROLE_EXEMPT'
  | 'NO_EMPLOYEE'
  | 'INACTIVE_EMPLOYEE'
  | 'NOT_CHECKED_IN'
  | 'ON_LUNCH_BREAK'
  | 'SHIFT_COMPLETED'
  | 'ON_LEAVE';

export interface StaffKitchenAccessStatus {
  allowed: boolean;
  phase: SelfAttendancePhase;
  reasonCode: StaffKitchenLockReason;
  title: string;
  message: string;
  checkInTime: string | null;
  lunchOutTime: string | null;
  lunchInTime: string | null;
  checkOutTime: string | null;
}

export interface StaffKitchenAttendanceSnapshot {
  status: string;
  checkIn: Date | string | null;
  lunchOut: Date | string | null;
  lunchIn: Date | string | null;
  checkOut: Date | string | null;
}

function formatOptionalIST(value?: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? formatTimeIST(date) : null;
}

/**
 * Evaluates whether a user may access the Kitchen Display System or perform any
 * kitchen activity based on their role and active shift check-in state.
 *
 * Strictly enforced for `STAFF`:
 * - Must have an ACTIVE employee record
 * - Must have completed Morning Check-In (`checkIn` present)
 * - Must NOT currently be on lunch break (`lunchOut && !lunchIn`)
 * - Must NOT have already completed Night Check-Out (`checkOut` present)
 * - Must NOT be marked LEAVE or ABSENT without active working duty
 *
 * Non-staff roles (`MANAGER`, `OWNER`) remain exempt from shift clock gating.
 */
export function evaluateStaffKitchenAccess(params: {
  role: string;
  employee: { id: string; employmentStatus: string } | null;
  attendance: StaffKitchenAttendanceSnapshot | null;
  nowMs?: number;
}): StaffKitchenAccessStatus {
  const roleUpper = (params.role || '').toUpperCase();

  if (roleUpper !== ROLES.STAFF) {
    return {
      allowed: true,
      phase: 'WORKING_MORNING',
      reasonCode: 'ROLE_EXEMPT',
      title: 'Authorized',
      message: 'Management role is exempt from staff shift check-in gating.',
      checkInTime: null,
      lunchOutTime: null,
      lunchInTime: null,
      checkOutTime: null,
    };
  }

  if (!params.employee) {
    return {
      allowed: false,
      phase: 'NOT_STARTED',
      reasonCode: 'NO_EMPLOYEE',
      title: 'Kitchen Locked — Profile Not Linked',
      message:
        'Your employee profile is not linked yet. Contact your branch manager before accessing the kitchen.',
      checkInTime: null,
      lunchOutTime: null,
      lunchInTime: null,
      checkOutTime: null,
    };
  }

  if (params.employee.employmentStatus !== 'ACTIVE') {
    return {
      allowed: false,
      phase: 'NOT_STARTED',
      reasonCode: 'INACTIVE_EMPLOYEE',
      title: 'Kitchen Locked — Account Inactive',
      message:
        'Your employment status is currently inactive, so kitchen access and actions are disabled.',
      checkInTime: null,
      lunchOutTime: null,
      lunchInTime: null,
      checkOutTime: null,
    };
  }

  const attendance = params.attendance;
  const checkInTime = formatOptionalIST(attendance?.checkIn);
  const lunchOutTime = formatOptionalIST(attendance?.lunchOut);
  const lunchInTime = formatOptionalIST(attendance?.lunchIn);
  const checkOutTime = formatOptionalIST(attendance?.checkOut);

  if (attendance?.status === 'LEAVE') {
    return {
      allowed: false,
      phase: 'NOT_STARTED',
      reasonCode: 'ON_LEAVE',
      title: 'Kitchen Locked — On Leave Today',
      message:
        'Today is marked as Leave on your attendance record. Kitchen access and actions are disabled.',
      checkInTime,
      lunchOutTime,
      lunchInTime,
      checkOutTime,
    };
  }

  if (!attendance || !attendance.checkIn) {
    return {
      allowed: false,
      phase: 'NOT_STARTED',
      reasonCode: 'NOT_CHECKED_IN',
      title: 'Kitchen Locked — Check-In Required',
      message:
        'Complete Morning Check-In on your Staff Dashboard before opening the Kitchen Display or preparing orders.',
      checkInTime,
      lunchOutTime,
      lunchInTime,
      checkOutTime,
    };
  }

  if (attendance.status === 'ABSENT') {
    return {
      allowed: false,
      phase: 'NOT_STARTED',
      reasonCode: 'NOT_CHECKED_IN',
      title: 'Kitchen Locked — Not Checked In',
      message:
        'Your attendance today is marked Absent. Check in or contact your manager before performing kitchen actions.',
      checkInTime,
      lunchOutTime,
      lunchInTime,
      checkOutTime,
    };
  }

  const timings = computeLiveAttendanceDurations(
    {
      checkIn: attendance.checkIn,
      lunchOut: attendance.lunchOut,
      lunchIn: attendance.lunchIn,
      checkOut: attendance.checkOut,
    },
    params.nowMs ?? Date.now()
  );

  if (timings.phase === 'ON_LUNCH') {
    return {
      allowed: false,
      phase: 'ON_LUNCH',
      reasonCode: 'ON_LUNCH_BREAK',
      title: 'Kitchen Paused — On Lunch Break',
      message:
        'You are clocked out for your lunch break. All kitchen views and actions stay locked until you mark End Break (Evening Check-In).',
      checkInTime,
      lunchOutTime,
      lunchInTime,
      checkOutTime,
    };
  }

  if (timings.phase === 'COMPLETED') {
    return {
      allowed: false,
      phase: 'COMPLETED',
      reasonCode: 'SHIFT_COMPLETED',
      title: 'Kitchen Locked — Shift Checked Out',
      message:
        'Your shift has already ended for today (Night Check-Out recorded). Kitchen access is locked until your next check-in.',
      checkInTime,
      lunchOutTime,
      lunchInTime,
      checkOutTime,
    };
  }

  if (timings.phase === 'WORKING_MORNING' || timings.phase === 'WORKING_EVENING') {
    return {
      allowed: true,
      phase: timings.phase,
      reasonCode: 'ALLOWED',
      title: 'On Duty',
      message: 'Active checked-in shift verified.',
      checkInTime,
      lunchOutTime,
      lunchInTime,
      checkOutTime,
    };
  }

  return {
    allowed: false,
    phase: timings.phase,
    reasonCode: 'NOT_CHECKED_IN',
    title: 'Kitchen Locked — Check-In Required',
    message:
      'Active checked-in duty could not be verified. Please check in from your Staff Dashboard.',
    checkInTime,
    lunchOutTime,
    lunchInTime,
    checkOutTime,
  };
}

'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AttendanceStatus, LeaveRequestStatus, LeaveType, NotificationType } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireAuthOrActionError } from '@/lib/auth/guards';
import { ROLES, isOperationalRole } from '@/lib/permissions/definitions';
import { createNotification } from '@/lib/notifications/notification-service';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS } from '@/lib/audit/audit-types';
import {
  CACHE_KEYS,
  deleteCache,
  invalidateDashboardCaches,
} from '@/lib/cache/cache-service';
import { publishAttendanceUpdated } from '@/lib/realtime/event-bus';
import { formatDateIST } from '@/lib/reports/ist-date-utils';
import { ensureLeaveRequestSchema } from './leave-schema-ensure';
import {
  enumerateCalendarDates,
  formatLeaveDateRange,
  getLeaveTypeLabel,
  validateAndCountLeaveDaysIST,
} from './leave-utils';

const applyLeaveSchema = z.object({
  leaveType: z.nativeEnum(LeaveType),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid start date'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid end date'),
  reason: z
    .string()
    .trim()
    .min(5, 'Please write a brief reason (at least 5 characters).')
    .max(500, 'Reason cannot exceed 500 characters.'),
});

const reviewLeaveSchema = z.object({
  leaveRequestId: z.string().min(1, 'Leave request ID is required'),
  decision: z.enum(['APPROVED', 'DISAPPROVED']),
  reviewNote: z
    .string()
    .trim()
    .max(300, 'Note cannot exceed 300 characters.')
    .optional(),
});

export interface LeaveActionResult {
  success: boolean;
  error?: string;
  message?: string;
  data?: {
    id: string;
    status: string;
    totalDays?: number;
  };
}

/**
 * Staff/Manager action: submits a leave request and notifies the Owner ONLY.
 */
export async function applyForLeaveAction(input: {
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<LeaveActionResult> {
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

    const user = auth.user;
    if (!isOperationalRole(user.role)) {
      return {
        success: false,
        error: 'Forbidden: Operational account required.',
      };
    }

    if (user.role.toUpperCase() === ROLES.OWNER) {
      return {
        success: false,
        error: 'Owners cannot submit employee leave approval requests.',
      };
    }

    const parsed = applyLeaveSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid leave request details.',
      };
    }

    await ensureLeaveRequestSchema();

    const todayIST = formatDateIST(new Date());
    const rangeCheck = validateAndCountLeaveDaysIST({
      startDateStr: parsed.data.startDate,
      endDateStr: parsed.data.endDate,
      todayIST,
    });
    if (!rangeCheck.ok) {
      return { success: false, error: rangeCheck.error };
    }

    const employee = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        employmentStatus: true,
        branchId: true,
        branch: { select: { name: true, code: true } },
      },
    });

    if (!employee) {
      return {
        success: false,
        error: 'Employee profile not linked to your account. Contact your manager.',
      };
    }

    if (employee.employmentStatus !== 'ACTIVE') {
      return {
        success: false,
        error: 'Your employment status is inactive.',
      };
    }

    if (!employee.branchId) {
      return {
        success: false,
        error: 'No branch assigned to your account yet.',
      };
    }

    // Prevent overlapping PENDING or APPROVED leave applications
    const overlapping = await prisma.leaveRequest.findFirst({
      where: {
        employeeId: employee.id,
        status: { in: [LeaveRequestStatus.PENDING, LeaveRequestStatus.APPROVED] },
        startDate: { lte: rangeCheck.endCalDate },
        endDate: { gte: rangeCheck.startCalDate },
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        status: true,
      },
    });

    if (overlapping) {
      const existingRange = formatLeaveDateRange(
        overlapping.startDate,
        overlapping.endDate
      );
      return {
        success: false,
        error: `You already have a ${overlapping.status.toLowerCase()} leave for ${existingRange}.`,
      };
    }

    const created = await prisma.leaveRequest.create({
      data: {
        employeeId: employee.id,
        userId: user.id,
        branchId: employee.branchId,
        leaveType: parsed.data.leaveType,
        startDate: rangeCheck.startCalDate,
        endDate: rangeCheck.endCalDate,
        totalDays: rangeCheck.totalDays,
        reason: parsed.data.reason,
        status: LeaveRequestStatus.PENDING,
      },
    });

    const employeeFullName =
      `${employee.firstName} ${employee.lastName}`.trim() || user.name;
    const leaveLabel = getLeaveTypeLabel(parsed.data.leaveType);
    const dateRangeLabel = formatLeaveDateRange(
      created.startDate,
      created.endDate
    );
    const branchLabel = employee.branch
      ? `${employee.branch.name} (${employee.branch.code})`
      : 'Assigned Branch';

    // Notify ONLY active OWNER accounts
    const owners = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { name: ROLES.OWNER },
      },
      select: { id: true },
    });

    for (const owner of owners) {
      await createNotification({
        recipientUserId: owner.id,
        branchId: employee.branchId,
        type: NotificationType.LEAVE_REQUEST,
        severity: 'WARNING',
        title: `Leave Request: ${employeeFullName}`,
        message: `${leaveLabel} • ${dateRangeLabel} (${created.totalDays} ${created.totalDays === 1 ? 'day' : 'days'}) • ${branchLabel} — "${parsed.data.reason}"`,
        entityType: 'LEAVE_REQUEST',
        entityId: created.id,
        actionUrl: '/owner/notifications',
        dedupeKey: `leave-request:${created.id}:owner:${owner.id}`,
      });
    }

    await createAuditLog({
      actorUserId: user.id,
      branchId: employee.branchId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'LEAVE_REQUEST',
      entityId: created.id,
      description: `${employeeFullName} applied for ${leaveLabel} (${dateRangeLabel})`,
      afterData: {
        leaveType: created.leaveType,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        totalDays: created.totalDays,
        status: created.status,
      },
    });

    await deleteCache(CACHE_KEYS.dashboardStaff(user.id));
    await invalidateDashboardCaches();
    revalidatePath('/staff');
    revalidatePath('/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/owner');
    revalidatePath('/owner/employees');
    revalidatePath('/owner/notifications');
    revalidatePath('/notifications');

    return {
      success: true,
      message: `Leave application sent to Owner for ${dateRangeLabel}.`,
      data: {
        id: created.id,
        status: created.status,
        totalDays: created.totalDays,
      },
    };
  } catch (error) {
    console.error('applyForLeaveAction error:', error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Failed to submit leave application.',
    };
  }
}

/**
 * Owner-only action: approves or disapproves a pending leave request directly from Owner notifications
 * and notifies the applicant employee of the final decision.
 */
export async function reviewLeaveRequestAction(input: {
  leaveRequestId: string;
  decision: 'APPROVED' | 'DISAPPROVED';
  reviewNote?: string;
}): Promise<LeaveActionResult> {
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

    const user = auth.user;
    if (user.role.toUpperCase() !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Forbidden: Only Owner can approve or disapprove leave requests.',
      };
    }

    const parsed = reviewLeaveSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid review request.',
      };
    }

    await ensureLeaveRequestSchema();

    const now = new Date();
    const trimmedNote = parsed.data.reviewNote?.trim() || null;
    const nextStatus =
      parsed.data.decision === 'APPROVED'
        ? LeaveRequestStatus.APPROVED
        : LeaveRequestStatus.DISAPPROVED;

    const txResult = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "LeaveRequest" WHERE "id" = ${parsed.data.leaveRequestId} FOR UPDATE
      `;
      if (locked.length === 0) {
        return { ok: false as const, error: 'Leave request not found.' };
      }

      const existing = await tx.leaveRequest.findUnique({
        where: { id: parsed.data.leaveRequestId },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeCode: true,
              currentShiftId: true,
            },
          },
        },
      });

      if (!existing) {
        return { ok: false as const, error: 'Leave request not found.' };
      }

      if (existing.status !== LeaveRequestStatus.PENDING) {
        return {
          ok: false as const,
          error: `Leave request was already ${existing.status.toLowerCase()}.`,
        };
      }

      const updated = await tx.leaveRequest.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          reviewedByUserId: user.id,
          reviewedByName: user.name,
          reviewedAt: now,
          reviewNote: trimmedNote,
        },
      });

      // If approved, record AttendanceStatus.LEAVE for every date in range
      if (nextStatus === LeaveRequestStatus.APPROVED) {
        const leaveDates = enumerateCalendarDates(
          existing.startDate,
          existing.endDate
        );
        const leaveLabel = getLeaveTypeLabel(existing.leaveType);
        const leaveNote = `Approved ${leaveLabel}${trimmedNote ? `: ${trimmedNote}` : ''}`;

        for (const dayDate of leaveDates) {
          const existingAtt = await tx.attendance.findUnique({
            where: {
              employeeId_date: {
                employeeId: existing.employeeId,
                date: dayDate,
              },
            },
            select: { id: true, checkIn: true },
          });

          if (!existingAtt) {
            await tx.attendance.create({
              data: {
                employeeId: existing.employeeId,
                branchId: existing.branchId,
                shiftId: existing.employee.currentShiftId,
                date: dayDate,
                status: AttendanceStatus.LEAVE,
                note: leaveNote,
                markedBy: user.name,
              },
            });
          } else if (!existingAtt.checkIn) {
            await tx.attendance.update({
              where: { id: existingAtt.id },
              data: {
                status: AttendanceStatus.LEAVE,
                note: leaveNote,
                markedBy: user.name,
              },
            });
          }
        }
      }

      // Resolve Owner's pending leave request notifications for this entity
      await tx.notification.updateMany({
        where: {
          entityType: 'LEAVE_REQUEST',
          entityId: existing.id,
          isDismissed: false,
        },
        data: {
          isRead: true,
          readAt: now,
          isDismissed: true,
          dismissedAt: now,
        },
      });

      return {
        ok: true as const,
        existing,
        updated,
      };
    });

    if (!txResult.ok) {
      return { success: false, error: txResult.error };
    }

    const { existing, updated } = txResult;
    const employeeFullName =
      `${existing.employee.firstName} ${existing.employee.lastName}`.trim();
    const leaveLabel = getLeaveTypeLabel(existing.leaveType);
    const dateRangeLabel = formatLeaveDateRange(
      existing.startDate,
      existing.endDate
    );
    const isApproved = nextStatus === LeaveRequestStatus.APPROVED;

    // Notify the applicant employee of their leave status
    await createNotification({
      recipientUserId: existing.userId,
      branchId: existing.branchId,
      type: NotificationType.LEAVE_STATUS,
      severity: isApproved ? 'INFO' : 'WARNING',
      title: isApproved
        ? 'Leave Request Approved ✓'
        : 'Leave Request Disapproved',
      message: `Your ${leaveLabel} request (${dateRangeLabel}, ${existing.totalDays} ${existing.totalDays === 1 ? 'day' : 'days'}) has been ${isApproved ? 'approved' : 'disapproved'} by ${user.name}.${trimmedNote ? ` Note: "${trimmedNote}"` : ''}`,
      entityType: 'LEAVE_STATUS',
      entityId: existing.id,
      actionUrl: '/staff#leave-requests',
      dedupeKey: `leave-status:${existing.id}:${nextStatus}`,
    });

    if (isApproved) {
      try {
        publishAttendanceUpdated({
          branchId: existing.branchId,
          employeeId: existing.employeeId,
          employeeName: employeeFullName,
          type: 'STATUS_CHANGE',
          updatedAt: now.toISOString(),
        });
      } catch {
        // Ignore SSE emit errors cleanly
      }
    }

    await createAuditLog({
      actorUserId: user.id,
      branchId: existing.branchId,
      action: isApproved ? AUDIT_ACTIONS.APPROVE : AUDIT_ACTIONS.REJECT,
      entityType: 'LEAVE_REQUEST',
      entityId: existing.id,
      description: `${user.name} ${isApproved ? 'approved' : 'disapproved'} ${employeeFullName}'s ${leaveLabel} request (${dateRangeLabel})`,
      beforeData: { status: LeaveRequestStatus.PENDING },
      afterData: {
        status: nextStatus,
        reviewedByName: user.name,
        reviewNote: trimmedNote,
      },
    });

    await deleteCache(CACHE_KEYS.dashboardStaff(existing.userId));
    await invalidateDashboardCaches();
    revalidatePath('/staff');
    revalidatePath('/attendance');
    revalidatePath('/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');
    revalidatePath('/owner');
    revalidatePath('/owner/employees');
    revalidatePath('/owner/notifications');
    revalidatePath('/notifications');

    return {
      success: true,
      message: `Leave request ${isApproved ? 'approved' : 'disapproved'} and ${employeeFullName} notified.`,
      data: {
        id: updated.id,
        status: updated.status,
      },
    };
  } catch (error) {
    console.error('reviewLeaveRequestAction error:', error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Failed to process leave decision.',
    };
  }
}

export interface LeaveRequestSummaryItem {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  branchName: string;
  userRole: string;
  leaveType: string;
  startDateStr: string;
  endDateStr: string;
  totalDays: number;
  reason: string;
  status: string;
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAtIso: string;
}

/**
 * Fetches the authenticated employee/manager's own leave requests.
 */
export async function getMyLeaveRequestsAction(): Promise<{
  success: boolean;
  data?: LeaveRequestSummaryItem[];
  error?: string;
}> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return { success: false, error: 'Please sign in again.' };
    }
    await ensureLeaveRequestSchema();

    const rows = await prisma.leaveRequest.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: { select: { name: true } },
        user: { select: { role: { select: { name: true } } } },
      },
    });

    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        employeeId: r.employeeId,
        employeeName: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
        employeeCode: r.employee.employeeCode,
        designation: r.employee.designation,
        branchName: r.branch.name,
        userRole: r.user.role.name,
        leaveType: r.leaveType,
        startDateStr: r.startDate.toISOString().split('T')[0],
        endDateStr: r.endDate.toISOString().split('T')[0],
        totalDays: r.totalDays,
        reason: r.reason,
        status: r.status,
        reviewedByName: r.reviewedByName,
        reviewNote: r.reviewNote,
        createdAtIso: r.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('getMyLeaveRequestsAction error:', error);
    return { success: false, error: 'Failed to load leave requests.' };
  }
}

/**
 * Owner-only: fetches pending and recent leave requests (managers & staff).
 */
export async function getOwnerLeaveRequestsAction(): Promise<{
  success: boolean;
  data?: LeaveRequestSummaryItem[];
  error?: string;
}> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok || auth.user.role.toUpperCase() !== ROLES.OWNER) {
      return { success: false, error: 'Forbidden: Owner access required.' };
    }
    await ensureLeaveRequestSchema();

    const rows = await prisma.leaveRequest.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 40,
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: true,
          },
        },
        branch: { select: { name: true } },
        user: { select: { role: { select: { name: true } } } },
      },
    });

    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        employeeId: r.employeeId,
        employeeName: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
        employeeCode: r.employee.employeeCode,
        designation: r.employee.designation,
        branchName: r.branch.name,
        userRole: r.user.role.name,
        leaveType: r.leaveType,
        startDateStr: r.startDate.toISOString().split('T')[0],
        endDateStr: r.endDate.toISOString().split('T')[0],
        totalDays: r.totalDays,
        reason: r.reason,
        status: r.status,
        reviewedByName: r.reviewedByName,
        reviewNote: r.reviewNote,
        createdAtIso: r.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('getOwnerLeaveRequestsAction error:', error);
    return { success: false, error: 'Failed to load leave requests.' };
  }
}

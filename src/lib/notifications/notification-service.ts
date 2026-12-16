import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { Prisma } from '@prisma/client';
import { resolveEligibleRecipients } from './recipient-resolver';
import { publishNotification } from '@/lib/realtime/event-bus';
import { getRoleHomePath } from '@/lib/permissions/definitions';
import type {
  NotificationItem,
  NotificationListResponse,
  NotificationFilterParams,
  CreateNotificationInput,
  NotificationType,
  NotificationSeverity,
  LeaveRequestNotificationMeta,
  OrderCancellationRequestNotificationMeta,
} from './types';
import { ensureLeaveRequestSchema } from '@/lib/attendance/leave-schema-ensure';
import { ensureOrderCancellationSchema } from '@/lib/kitchen/cancellation-schema-ensure';

function mapNotificationToItem(notification: {
  id: string;
  recipientUserId: string;
  branchId: string | null;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: Date | null;
  isDismissed: boolean;
  dismissedAt: Date | null;
  dedupeKey: string | null;
  createdAt: Date;
  updatedAt: Date;
  branch?: {
    name: string;
    code: string;
  } | null;
}): NotificationItem {
  return {
    id: notification.id,
    recipientUserId: notification.recipientUserId,
    branchId: notification.branchId,
    branchName: notification.branch?.name ?? null,
    branchCode: notification.branch?.code ?? null,
    type: notification.type,
    severity: notification.severity,
    title: notification.title,
    message: notification.message,
    entityType: notification.entityType,
    entityId: notification.entityId,
    actionUrl: notification.actionUrl,
    isRead: notification.isRead,
    readAt: notification.readAt ? notification.readAt.toISOString() : null,
    isDismissed: notification.isDismissed,
    dismissedAt: notification.dismissedAt ? notification.dismissedAt.toISOString() : null,
    dedupeKey: notification.dedupeKey,
    createdAt: notification.createdAt.toISOString(),
    updatedAt: notification.updatedAt.toISOString(),
  };
}

/**
 * Creates a single notification with deterministic deduplication check.
 * If an active (non-dismissed) notification with the same dedupeKey exists, returns null.
 */
export async function createNotification(input: {
  recipientUserId: string;
  branchId?: string | null;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  entityType?: string | null;
  entityId?: string | null;
  actionUrl?: string | null;
  dedupeKey?: string | null;
}): Promise<NotificationItem | null> {
  const dedupeKey =
    input.dedupeKey ||
    `${input.recipientUserId}:${input.type}:${input.branchId || 'global'}:${input.entityType || ''}:${input.entityId || ''}`;

  // Check if an active, non-dismissed notification with this exact key already exists
  const existing = await prisma.notification.findFirst({
    where: {
      dedupeKey,
      isDismissed: false,
    },
    select: { id: true },
  });

  if (existing) {
    return null; // Deduplicated: avoid repeated spam
  }

  const notification = await prisma.notification.create({
    data: {
      recipientUserId: input.recipientUserId,
      branchId: input.branchId || null,
      type: input.type,
      severity: input.severity,
      title: input.title,
      message: input.message,
      entityType: input.entityType || null,
      entityId: input.entityId || null,
      actionUrl: input.actionUrl || null,
      dedupeKey,
    },
    include: {
      branch: {
        select: {
          name: true,
          code: true,
        },
      },
    },
  });

  // Emit real-time notification to user
  try {
    publishNotification({
      id: notification.id,
      title: notification.title,
      message: notification.message,
      type: notification.type,
      link: notification.actionUrl,
      targetUserId: notification.recipientUserId,
      createdAt: notification.createdAt.toISOString(),
    });
  } catch (realtimeErr) {
    console.error('[Realtime] Failed to emit notification event:', realtimeErr);
  }

  return mapNotificationToItem(notification);
}

/**
 * Resolves all eligible recipients based on required permissions and branch scope,
 * and creates deduplicated notifications for each.
 */
export async function createNotificationsForEligibleUsers(
  input: CreateNotificationInput
): Promise<number> {
  const recipients = await resolveEligibleRecipients(
    input.requiredPermission,
    input.branchId
  );

  let createdCount = 0;
  for (const recipient of recipients) {
    const created = await createNotification({
      recipientUserId: recipient.id,
      branchId: input.branchId,
      type: input.type,
      severity: input.severity,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId,
      actionUrl: input.actionUrl,
    });
    if (created) {
      createdCount++;
    }
  }

  return createdCount;
}

/**
 * Automatically marks notifications as dismissed/resolved when the underlying
 * business entity changes state (e.g., expense approved, order paid, stock replenished).
 */
export async function resolveNotificationsForEntity(
  entityType: string,
  entityId: string
): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: {
      entityType,
      entityId,
      isDismissed: false,
    },
    data: {
      isDismissed: true,
      dismissedAt: new Date(),
    },
  });

  return result.count;
}

/**
 * Ensures a non-blocking "Complete Your Staff Profile" notification exists
 * for an employee whose personal details are still pending, or resolves it
 * automatically once all details are complete.
 */
export async function syncEmployeeProfileNotification(input: {
  userId: string;
  employeeId: string;
  branchId?: string | null;
  roleName?: string | null;
  missingFields: string[];
}): Promise<void> {
  if (input.missingFields.length === 0) {
    await resolveNotificationsForEntity('EMPLOYEE_PROFILE', input.employeeId);
    return;
  }

  const dedupeKey = `profile-incomplete:${input.userId}`;
  const existing = await prisma.notification.findFirst({
    where: { dedupeKey },
    select: { id: true },
  });
  if (existing) {
    return;
  }

  const roleHome = getRoleHomePath(input.roleName);
  await createNotification({
    recipientUserId: input.userId,
    branchId: input.branchId ?? null,
    type: 'OPERATIONAL_EXCEPTION',
    severity: 'WARNING',
    title: 'Complete Your Staff Profile',
    message: `Please add your ${input.missingFields.join(', ')} anytime from Edit Profile.`,
    entityType: 'EMPLOYEE_PROFILE',
    entityId: input.employeeId,
    actionUrl: `${roleHome}/profile?tab=edit`,
    dedupeKey,
  });
}

/**
 * Retrieves paginated notifications for an authenticated user with filtering.
 */
export async function getNotifications(
  userId: string,
  params: NotificationFilterParams,
  options?: {
    isOwner?: boolean;
    userRole?: string;
    userBranchIds?: string[];
  }
): Promise<NotificationListResponse> {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 20));
  const skip = (page - 1) * limit;

  const where: Prisma.NotificationWhereInput = {
    recipientUserId: userId,
  };

  if (params.type && params.type !== 'ALL') {
    where.type = params.type;
  }

  if (params.severity && params.severity !== 'ALL') {
    where.severity = params.severity;
  }

  if (params.branchId) {
    where.branchId = params.branchId;
  }

  if (params.isRead !== undefined) {
    where.isRead = params.isRead;
  }

  if (params.isDismissed !== undefined) {
    where.isDismissed = params.isDismissed;
  }

  if (params.search?.trim()) {
    const q = params.search.trim();
    where.OR = [
      { title: { contains: q, mode: 'insensitive' } },
      { message: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total, statsCounts] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      include: {
        branch: {
          select: {
            name: true,
            code: true,
          },
        },
      },
    }),
    prisma.notification.count({ where }),
    prisma.notification.groupBy({
      by: ['severity', 'isRead'],
      where: {
        recipientUserId: userId,
        isDismissed: false,
      },
      _count: true,
    }),
  ]);

  let unread = 0;
  let critical = 0;
  let warning = 0;
  let info = 0;

  for (const group of statsCounts) {
    const count = group._count;
    if (!group.isRead) {
      unread += count;
    }
    if (group.severity === 'CRITICAL') critical += count;
    else if (group.severity === 'WARNING') warning += count;
    else if (group.severity === 'INFO') info += count;
  }

  const leaveRequestIds = Array.from(
    new Set(
      items
        .filter(
          (n) =>
            (n.entityType === 'LEAVE_REQUEST' || n.type === 'LEAVE_REQUEST') &&
            Boolean(n.entityId)
        )
        .map((n) => n.entityId as string)
    )
  );

  const leaveMetaById = new Map<string, LeaveRequestNotificationMeta>();
  if (leaveRequestIds.length > 0) {
    try {
      await ensureLeaveRequestSchema();
      const leaveRows = await prisma.leaveRequest.findMany({
        where: { id: { in: leaveRequestIds } },
        select: {
          id: true,
          leaveType: true,
          startDate: true,
          endDate: true,
          totalDays: true,
          reason: true,
          status: true,
          reviewedByName: true,
          reviewNote: true,
          employee: {
            select: {
              firstName: true,
              lastName: true,
              employeeCode: true,
            },
          },
        },
      });
      for (const lr of leaveRows) {
        leaveMetaById.set(lr.id, {
          id: lr.id,
          employeeName: `${lr.employee.firstName} ${lr.employee.lastName}`.trim(),
          employeeCode: lr.employee.employeeCode,
          leaveType: lr.leaveType,
          startDate: lr.startDate.toISOString().split('T')[0],
          endDate: lr.endDate.toISOString().split('T')[0],
          totalDays: lr.totalDays,
          reason: lr.reason,
          status: lr.status,
          reviewedByName: lr.reviewedByName,
          reviewNote: lr.reviewNote,
          canReview: Boolean(options?.isOwner && lr.status === 'PENDING'),
        });
      }
    } catch (err) {
      console.error('[notifications] Failed loading leave metadata:', err);
    }
  }

  const cancelRequestIds = Array.from(
    new Set(
      items
        .filter(
          (n) =>
            (n.entityType === 'ORDER_CANCELLATION_REQUEST' ||
              n.type === 'ORDER_CANCELLATION_REQUEST') &&
            Boolean(n.entityId)
        )
        .map((n) => n.entityId as string)
    )
  );

  const cancelMetaById = new Map<string, OrderCancellationRequestNotificationMeta>();
  if (cancelRequestIds.length > 0) {
    try {
      await ensureOrderCancellationSchema();
      const reqRows = await prisma.orderCancellationRequest.findMany({
        where: { id: { in: cancelRequestIds } },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              customerName: true,
              totalAmount: true,
            },
          },
          branch: { select: { name: true } },
        },
      });
      const roleUpper = (options?.userRole || '').toUpperCase();
      const canOwnerReview = Boolean(options?.isOwner || roleUpper === 'OWNER');
      for (const req of reqRows) {
        const isBranchManagerForReq =
          roleUpper === 'MANAGER' &&
          Boolean(options?.userBranchIds?.includes(req.branchId));
        cancelMetaById.set(req.id, {
          id: req.id,
          orderId: req.order.id,
          orderNumber: req.order.orderNumber,
          branchId: req.branchId,
          branchName: req.branch.name,
          customerName: req.order.customerName || 'Customer',
          totalAmount: Number(req.order.totalAmount),
          requestedByName: req.requestedByName,
          staffNote: req.staffNote,
          status: req.status,
          customerReason: req.customerReason,
          reviewedByName: req.reviewedByName,
          reviewNote: req.reviewNote,
          canReview:
            req.status === 'PENDING' &&
            (canOwnerReview || isBranchManagerForReq),
        });
      }
    } catch (err) {
      console.error('[notifications] Failed loading order cancellation metadata:', err);
    }
  }

  const notifications = items.map((item) => {
    const mapped = mapNotificationToItem(item);
    if (
      (item.entityType === 'LEAVE_REQUEST' || item.type === 'LEAVE_REQUEST') &&
      item.entityId
    ) {
      mapped.leaveRequestMeta = leaveMetaById.get(item.entityId) ?? null;
    }
    if (
      (item.entityType === 'ORDER_CANCELLATION_REQUEST' ||
        item.type === 'ORDER_CANCELLATION_REQUEST') &&
      item.entityId
    ) {
      mapped.orderCancellationMeta = cancelMetaById.get(item.entityId) ?? null;
    }
    return mapped;
  });

  return {
    notifications,
    stats: {
      total,
      unread,
      critical,
      warning,
      info,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Gets the lightweight unread notification count for the authenticated user.
 */
export async function getUnreadNotificationCount(userId: string): Promise<number> {
  return await prisma.notification.count({
    where: {
      recipientUserId: userId,
      isRead: false,
      isDismissed: false,
    },
  });
}

/**
 * Marks a single notification as read.
 */
export async function markNotificationAsRead(
  userId: string,
  notificationId: string
): Promise<boolean> {
  const result = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      recipientUserId: userId,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });

  return result.count > 0;
}

/**
 * Marks all notifications for a user as read (optional branch filter).
 */
export async function markAllNotificationsAsRead(
  userId: string,
  branchId?: string
): Promise<number> {
  const where: Prisma.NotificationWhereInput = {
    recipientUserId: userId,
    isRead: false,
  };

  if (branchId) {
    where.branchId = branchId;
  }

  const result = await prisma.notification.updateMany({
    where,
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });

  return result.count;
}

/**
 * Dismisses a notification.
 */
export async function dismissNotification(
  userId: string,
  notificationId: string
): Promise<boolean> {
  const result = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      recipientUserId: userId,
      isDismissed: false,
    },
    data: {
      isDismissed: true,
      dismissedAt: new Date(),
    },
  });

  return result.count > 0;
}

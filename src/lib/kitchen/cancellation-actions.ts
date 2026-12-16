'use server';

import { revalidatePath } from 'next/cache';
import {
  NotificationSeverity,
  NotificationType,
  OrderCancellationRequestStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import {
  getAuthorizedBranchScope,
  isBranchAuthorized,
  requireAuthOrActionError,
} from '@/lib/auth/guards';
import type { ActionResult } from '@/lib/auth/types';
import { invalidateDashboardCaches } from '@/lib/cache/cache-service';
import { hasAnyPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import {
  createNotification,
  resolveNotificationsForEntity,
} from '@/lib/notifications/notification-service';
import { checkKitchenShiftLock } from '@/lib/kitchen/shift-guard';
import { ensureOrderCancellationSchema } from '@/lib/kitchen/cancellation-schema-ensure';
import { executeApprovedOrderCancellation } from '@/lib/kitchen/order-cancel-execution';
import type { InsufficientStockDetail } from '@/lib/kitchen/types';
import {
  canDirectlyCancelOrderRole,
  validateAppropriateCancellationReason,
} from '@/lib/orders/cancellation-utils';

/**
 * Allows Kitchen Staff (who do NOT have direct order cancellation authority)
 * to submit a cancellation request when an order cannot be fulfilled.
 *
 * The order stays active until a Branch Manager (for that branch) or Owner
 * reviews the request, approves it, and supplies an appropriate customer-facing reason.
 */
export async function requestKitchenOrderCancellation(input: {
  orderId: string;
  staffNote?: string;
  shortages?: InsufficientStockDetail[];
}): Promise<
  ActionResult<{
    requestId: string;
    orderId: string;
    orderNumber: string;
    notifiedCount: number;
    alreadyPending?: boolean;
  }>
> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return {
        success: false,
        code: auth.errorResult.code,
        error: auth.errorResult.error || auth.errorResult.message || 'Authentication required',
      };
    }
    const user = auth.user;

    if (
      !hasAnyPermission(user, [
        PERMISSIONS.KITCHEN_START,
        PERMISSIONS.KITCHEN_READY,
        PERMISSIONS.ORDER_CANCEL,
        PERMISSIONS.ORDER_STATUS,
      ])
    ) {
      return {
        success: false,
        error: 'Insufficient permissions to request kitchen order cancellation.',
      };
    }

    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;

    await ensureOrderCancellationSchema();

    const scope = await getAuthorizedBranchScope(user);
    const order = await prisma.order.findUnique({
      where: { id: input.orderId },
      select: {
        id: true,
        orderNumber: true,
        branchId: true,
        status: true,
        customerName: true,
        customerPhone: true,
        totalAmount: true,
        branch: { select: { name: true, code: true } },
      },
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    if (!isBranchAuthorized(scope, order.branchId)) {
      return { success: false, error: 'Unauthorized branch access' };
    }

    if (
      order.status !== OrderStatus.CONFIRMED &&
      order.status !== OrderStatus.PREPARING
    ) {
      return {
        success: false,
        error: `Cannot request cancellation while order is ${order.status}.`,
      };
    }

    const trimmedNote = (input.staffNote ?? '').replace(/\s+/g, ' ').trim();
    const shortageList = input.shortages ?? [];

    if (shortageList.length === 0 && trimmedNote.length < 3) {
      return {
        success: false,
        error: 'Please add a short internal note explaining why the order cannot be prepared.',
      };
    }

    const existingPending = await prisma.orderCancellationRequest.findFirst({
      where: {
        orderId: order.id,
        status: OrderCancellationRequestStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, requestedByName: true },
    });

    if (existingPending) {
      return {
        success: true,
        data: {
          requestId: existingPending.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          notifiedCount: 0,
          alreadyPending: true,
        },
        message: `Cancellation request already submitted by ${existingPending.requestedByName}. Awaiting Branch Manager approval.`,
      };
    }

    const shortageSummary = shortageList
      .slice(0, 6)
      .map(
        (s) =>
          `${s.ingredientName} (need ${s.requiredQuantity} ${s.unit}, have ${s.availableQuantity} ${s.unit})`
      )
      .join(', ');

    const effectiveStaffNote =
      trimmedNote ||
      (shortageSummary
        ? `Insufficient stock reported on KDS: ${shortageSummary}`
        : 'Kitchen staff requested cancellation');

    const createdRequest = await prisma.orderCancellationRequest.create({
      data: {
        orderId: order.id,
        branchId: order.branchId,
        requestedByUserId: user.id,
        requestedByName: user.name,
        staffNote: effectiveStaffNote.slice(0, 400),
        shortagesJson:
          shortageList.length > 0
            ? (shortageList as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        status: OrderCancellationRequestStatus.PENDING,
      },
      select: { id: true },
    });

    await prisma.orderAuditLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        performedBy: user.name,
        userId: user.id,
        notes: `ORDER_CANCELLATION_REQUESTED: ${effectiveStaffNote}`,
        metadata: {
          cancellationRequestId: createdRequest.id,
          staffNote: effectiveStaffNote,
          shortages: shortageList.map((s) => ({
            ingredientId: s.ingredientId,
            ingredientName: s.ingredientName,
            requiredQuantity: s.requiredQuantity,
            availableQuantity: s.availableQuantity,
            unit: s.unit,
          })),
        },
      },
    });

    // Notify ALL active Branch Managers for this branch AND ALL active Owners
    const recipients = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          { role: { name: 'OWNER' } },
          {
            role: { name: 'MANAGER' },
            employee: {
              is: {
                branchId: order.branchId,
                employmentStatus: 'ACTIVE',
              },
            },
          },
        ],
      },
      select: { id: true, role: { select: { name: true } } },
    });

    const amountLabel = `₹${Number(order.totalAmount).toLocaleString('en-IN')}`;
    const shortageDetailsText = shortageSummary
      ? ` Missing stock: ${shortageSummary}.`
      : '';
    const noteText = trimmedNote ? ` Staff note: "${trimmedNote}".` : '';

    let notifiedCount = 0;
    await Promise.all(
      recipients.map(async (recipient) => {
        const notifUrl =
          recipient.role.name === 'OWNER'
            ? '/owner/notifications'
            : '/manager/notifications';
        const created = await createNotification({
          recipientUserId: recipient.id,
          branchId: order.branchId,
          type: NotificationType.ORDER_CANCELLATION_REQUEST,
          severity: NotificationSeverity.CRITICAL,
          title: `Cancel Request: Order #${order.orderNumber}`,
          message: `${order.branch.name}: ${user.name} (${user.role}) requested to cancel Order #${order.orderNumber} (${order.customerName || 'Customer'}, ${amountLabel}).${noteText}${shortageDetailsText} Approve with a customer reason to cancel, or reject to fulfill.`,
          entityType: 'ORDER_CANCELLATION_REQUEST',
          entityId: createdRequest.id,
          actionUrl: notifUrl,
          dedupeKey: `order-cancel-req:${createdRequest.id}:${recipient.id}`,
        });
        if (created) notifiedCount += 1;
      })
    );

    await invalidateDashboardCaches();
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');
    revalidatePath('/notifications');
    revalidatePath('/manager');
    revalidatePath('/manager/notifications');
    revalidatePath('/owner');
    revalidatePath('/owner/notifications');

    return {
      success: true,
      data: {
        requestId: createdRequest.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        notifiedCount,
      },
      message: `Cancellation request sent to Branch Manager & Owner for Order #${order.orderNumber}. Order stays active until approved.`,
    };
  } catch (error) {
    console.error('[Kitchen] Failed to submit cancellation request:', error);
    return {
      success: false,
      error: 'Unable to submit cancellation request right now. Please try again.',
    };
  }
}

/**
 * Branch Manager or Owner action to approve (with an appropriate customer-facing reason)
 * or reject a staff member's order cancellation request.
 */
export async function reviewOrderCancellationRequest(input: {
  requestId: string;
  decision: 'APPROVED' | 'REJECTED';
  customerReason?: string;
  reviewNote?: string;
}): Promise<
  ActionResult<{
    requestId: string;
    orderId: string;
    orderNumber: string;
    decision: 'APPROVED' | 'REJECTED';
    recoveryUrl?: string;
  }>
> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return {
        success: false,
        error: auth.errorResult.error || auth.errorResult.message || 'Authentication required',
      };
    }
    const user = auth.user;

    if (
      !canDirectlyCancelOrderRole(user.role) ||
      !hasAnyPermission(user, [PERMISSIONS.ORDER_CANCEL, PERMISSIONS.ORDER_STATUS])
    ) {
      return {
        success: false,
        error: 'Forbidden: Only Branch Managers or Owners can approve or reject order cancellations.',
      };
    }

    await ensureOrderCancellationSchema();

    const cancelReq = await prisma.orderCancellationRequest.findUnique({
      where: { id: input.requestId },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            branchId: true,
            status: true,
          },
        },
        branch: { select: { name: true } },
      },
    });

    if (!cancelReq) {
      return { success: false, error: 'Cancellation request not found.' };
    }

    const scope = await getAuthorizedBranchScope(user);
    if (!isBranchAuthorized(scope, cancelReq.branchId)) {
      return { success: false, error: 'Unauthorized branch access.' };
    }

    if (cancelReq.status !== OrderCancellationRequestStatus.PENDING) {
      return {
        success: false,
        error: `This cancellation request has already been ${cancelReq.status.toLowerCase()}.`,
      };
    }

    if (input.decision === 'APPROVED') {
      const reasonValidation = validateAppropriateCancellationReason(
        input.customerReason
      );
      if (!reasonValidation.ok) {
        return { success: false, error: reasonValidation.error };
      }

      const rawShortages = Array.isArray(cancelReq.shortagesJson)
        ? (cancelReq.shortagesJson as unknown as InsufficientStockDetail[])
        : [];

      const outcome = await executeApprovedOrderCancellation({
        orderId: cancelReq.orderId,
        reviewer: { id: user.id, name: user.name, role: user.role },
        customerReason: reasonValidation.reason,
        internalNote: cancelReq.staffNote,
        shortages: rawShortages,
        cancellationRequestId: cancelReq.id,
        requestedByUserId: cancelReq.requestedByUserId,
        requestedByName: cancelReq.requestedByName,
        reviewNote: input.reviewNote?.trim() || undefined,
      });

      if (!outcome.success) {
        return { success: false, error: outcome.error };
      }

      return {
        success: true,
        data: {
          requestId: cancelReq.id,
          orderId: outcome.data.orderId,
          orderNumber: outcome.data.orderNumber,
          decision: 'APPROVED',
          recoveryUrl: outcome.data.recoveryUrl,
        },
        message: `Order #${outcome.data.orderNumber} cancelled with customer reason.`,
      };
    }

    // REJECTED: Keep the order active on kitchen display and inform the requesting staff
    const reviewNote = (input.reviewNote ?? '').trim().slice(0, 300) || null;
    await prisma.orderCancellationRequest.update({
      where: { id: cancelReq.id },
      data: {
        status: OrderCancellationRequestStatus.REJECTED,
        reviewedByUserId: user.id,
        reviewedByName: user.name,
        reviewedByRole: user.role,
        reviewNote,
        reviewedAt: new Date(),
      },
    });

    await prisma.orderAuditLog.create({
      data: {
        orderId: cancelReq.orderId,
        fromStatus: cancelReq.order.status,
        toStatus: cancelReq.order.status,
        performedBy: user.name,
        userId: user.id,
        notes: `ORDER_CANCELLATION_REJECTED${reviewNote ? `: ${reviewNote}` : ''}`,
        metadata: { cancellationRequestId: cancelReq.id },
      },
    });

    await resolveNotificationsForEntity(
      'ORDER_CANCELLATION_REQUEST',
      cancelReq.id
    ).catch(() => {});

    try {
      await createNotification({
        recipientUserId: cancelReq.requestedByUserId,
        branchId: cancelReq.branchId,
        type: NotificationType.OPERATIONAL_EXCEPTION,
        severity: NotificationSeverity.WARNING,
        title: `Cancellation Rejected: #${cancelReq.order.orderNumber}`,
        message: `${user.name} kept Order #${cancelReq.order.orderNumber} active — please continue preparation.${reviewNote ? ` Note: "${reviewNote}"` : ''}`,
        entityType: 'Order',
        entityId: cancelReq.orderId,
        actionUrl: '/staff/kitchen',
        dedupeKey: `staff-cancel-rejected:${cancelReq.id}:${cancelReq.requestedByUserId}`,
      });
    } catch {
      // Non-fatal
    }

    await invalidateDashboardCaches();
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');
    revalidatePath('/notifications');
    revalidatePath('/manager/notifications');
    revalidatePath('/owner/notifications');

    return {
      success: true,
      data: {
        requestId: cancelReq.id,
        orderId: cancelReq.orderId,
        orderNumber: cancelReq.order.orderNumber,
        decision: 'REJECTED',
      },
      message: `Cancellation request rejected — Order #${cancelReq.order.orderNumber} remains active.`,
    };
  } catch (error) {
    console.error('[Kitchen] Failed to review cancellation request:', error);
    return {
      success: false,
      error: 'Unable to review order cancellation request right now.',
    };
  }
}

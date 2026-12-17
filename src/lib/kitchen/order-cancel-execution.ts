import 'server-only';

import { revalidatePath } from 'next/cache';
import {
  NotificationSeverity,
  NotificationType,
  OrderCancellationRequestStatus,
  OrderStatus,
  OrderType,
  PaymentStatus,
  TableStatus,
} from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { buildRecoveryCouponUrl } from '@/lib/coupons/recovery-utils';
import { invalidateDashboardCaches, invalidateStockCaches } from '@/lib/cache/cache-service';
import {
  createNotification,
  resolveNotificationsForEntity,
} from '@/lib/notifications/notification-service';
import {
  publishKitchenStatusChanged,
  publishOrderStatusChanged,
} from '@/lib/realtime/event-bus';
import type { InsufficientStockDetail } from '@/lib/kitchen/types';
import { ensureOrderCancellationSchema } from '@/lib/kitchen/cancellation-schema-ensure';
import { sanitizeCustomerCancellationReason } from '@/lib/orders/cancellation-utils';
import { reverseLoyaltyOnOrderCancelled } from '@/lib/loyalty/loyalty-service';

const CANCEL_TX_OPTIONS = {
  maxWait: 10000,
  timeout: 25000,
} as const;

export async function resolveCustomerUserIdForOrder(order: {
  createdBy: string;
  customerPhone: string | null;
  customer: { userId: string | null } | null;
}): Promise<string | null> {
  let resolvedCustomerUserId = order.customer?.userId ?? null;

  if (!resolvedCustomerUserId && order.createdBy) {
    const creatorUser = await prisma.user.findUnique({
      where: { id: order.createdBy },
      select: { id: true, isActive: true, role: { select: { name: true } } },
    });
    if (
      creatorUser &&
      creatorUser.isActive &&
      creatorUser.role.name === 'CUSTOMER'
    ) {
      resolvedCustomerUserId = creatorUser.id;
    }
  }

  if (!resolvedCustomerUserId && order.customerPhone) {
    const phoneMatch = await prisma.user.findFirst({
      where: {
        phone: order.customerPhone,
        isActive: true,
        role: { name: 'CUSTOMER' },
      },
      select: { id: true },
    });
    if (phoneMatch) {
      resolvedCustomerUserId = phoneMatch.id;
    }
  }

  return resolvedCustomerUserId;
}

export async function executeApprovedOrderCancellation(params: {
  orderId: string;
  reviewer: { id: string; name: string; role: string };
  customerReason: string;
  internalNote?: string;
  shortages?: InsufficientStockDetail[];
  cancellationRequestId?: string;
  requestedByUserId?: string;
  requestedByName?: string;
  reviewNote?: string;
}): Promise<{
  success: true;
  data: {
    orderId: string;
    orderNumber: string;
    status: OrderStatus;
    ownerNotifiedCount: number;
    customerUserId: string | null;
    recoveryUrl: string;
  };
} | { success: false; error: string }> {
  await ensureOrderCancellationSchema();

  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    select: {
      id: true,
      orderNumber: true,
      branchId: true,
      status: true,
      orderType: true,
      tableId: true,
      customerId: true,
      customerName: true,
      customerPhone: true,
      totalAmount: true,
      createdBy: true,
      branch: { select: { name: true, slug: true } },
      customer: {
        select: {
          id: true,
          userId: true,
          name: true,
          phone: true,
          email: true,
        },
      },
      payments: {
        select: { id: true, method: true, status: true },
      },
    },
  });

  if (!order) {
    return { success: false, error: 'Order not found' };
  }

  const resolvedCustomerUserId = await resolveCustomerUserIdForOrder(order);
  const displayCustomerName = order.customerName || 'Customer';
  const safeCustomerReason =
    sanitizeCustomerCancellationReason(params.customerReason) || params.customerReason;

  const shortageList = params.shortages ?? [];
  const shortageSummary = shortageList
    .slice(0, 6)
    .map(
      (s) =>
        `${s.ingredientName} (need ${s.requiredQuantity} ${s.unit}, have ${s.availableQuantity} ${s.unit})`
    )
    .join(', ');
  const extraCount =
    shortageList.length > 6 ? ` (+${shortageList.length - 6} more)` : '';

  if (order.status === OrderStatus.CANCELLED) {
    if (params.cancellationRequestId) {
      await prisma.orderCancellationRequest.updateMany({
        where: {
          id: params.cancellationRequestId,
          status: OrderCancellationRequestStatus.PENDING,
        },
        data: {
          status: OrderCancellationRequestStatus.APPROVED,
          reviewedByUserId: params.reviewer.id,
          reviewedByName: params.reviewer.name,
          reviewedByRole: params.reviewer.role,
          customerReason: safeCustomerReason,
          reviewNote: params.reviewNote ?? null,
          reviewedAt: new Date(),
        },
      });
      await resolveNotificationsForEntity(
        'ORDER_CANCELLATION_REQUEST',
        params.cancellationRequestId
      ).catch(() => {});
    }

    const recoveryUrl = buildRecoveryCouponUrl({
      orderNumber: order.orderNumber,
      branchId: order.branchId,
      branchName: order.branch.name,
      customerUserId: resolvedCustomerUserId,
      customerName: displayCustomerName,
      customerPhone: order.customerPhone,
      reason: safeCustomerReason,
    });
    return {
      success: true,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: OrderStatus.CANCELLED,
        ownerNotifiedCount: 0,
        customerUserId: resolvedCustomerUserId,
        recoveryUrl,
      },
    };
  }

  if (
    order.status === OrderStatus.COMPLETED ||
    order.status === OrderStatus.REFUNDED ||
    order.status === OrderStatus.READY
  ) {
    return {
      success: false,
      error: `Cannot cancel order in ${order.status} status.`,
    };
  }

  const prevStatus = order.status;
  const now = new Date();
  const hasPaidPayment = order.payments.some(
    (p) => p.status === PaymentStatus.SUCCESS
  );

  const internalAuditDetails = [
    `Customer reason: ${safeCustomerReason}`,
    params.internalNote ? `Staff note: ${params.internalNote}` : null,
    shortageSummary ? `Internal stock shortage: ${shortageSummary}${extraCount}` : null,
    params.reviewNote ? `Manager review note: ${params.reviewNote}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const pendingRequestIds: string[] = [];

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;

      const freshOrder = await tx.order.findUnique({
        where: { id: order.id },
        select: { status: true },
      });

      if (!freshOrder || freshOrder.status === OrderStatus.CANCELLED) {
        return;
      }

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: now,
          cancelledBy: params.reviewer.id,
          cancellationReason: safeCustomerReason,
        },
      });

      const pendingReqs = await tx.orderCancellationRequest.findMany({
        where: {
          orderId: order.id,
          status: OrderCancellationRequestStatus.PENDING,
        },
        select: { id: true },
      });
      pendingRequestIds.push(...pendingReqs.map((r) => r.id));

      if (pendingReqs.length > 0 || params.cancellationRequestId) {
        await tx.orderCancellationRequest.updateMany({
          where: {
            OR: [
              ...(params.cancellationRequestId
                ? [{ id: params.cancellationRequestId }]
                : []),
              {
                orderId: order.id,
                status: OrderCancellationRequestStatus.PENDING,
              },
            ],
            status: OrderCancellationRequestStatus.PENDING,
          },
          data: {
            status: OrderCancellationRequestStatus.APPROVED,
            reviewedByUserId: params.reviewer.id,
            reviewedByName: params.reviewer.name,
            reviewedByRole: params.reviewer.role,
            customerReason: safeCustomerReason,
            reviewNote: params.reviewNote ?? null,
            reviewedAt: now,
          },
        });
      }

      await tx.payment.updateMany({
        where: {
          orderId: order.id,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: { status: PaymentStatus.CANCELLED },
      });

      if (order.tableId && order.orderType === OrderType.DINE_IN) {
        const remainingTableOrders = await tx.order.count({
          where: {
            tableId: order.tableId,
            id: { not: order.id },
            status: {
              in: [
                OrderStatus.PENDING,
                OrderStatus.CONFIRMED,
                OrderStatus.PREPARING,
                OrderStatus.READY,
              ],
            },
          },
        });
        if (remainingTableOrders === 0) {
          await tx.restaurantTable.updateMany({
            where: { id: order.tableId },
            data: { status: TableStatus.AVAILABLE },
          });
        }
      }

      await tx.orderAuditLog.create({
        data: {
          orderId: order.id,
          fromStatus: prevStatus,
          toStatus: OrderStatus.CANCELLED,
          performedBy: params.reviewer.name,
          userId: params.reviewer.id,
          notes: internalAuditDetails,
          metadata: {
            reasonType: params.cancellationRequestId
              ? 'STAFF_REQUEST_MANAGER_APPROVED'
              : shortageList.length > 0
                ? 'INSUFFICIENT_INVENTORY'
                : 'MANAGER_KITCHEN_CANCELLATION',
            customerReason: safeCustomerReason,
            requestedByName: params.requestedByName ?? null,
            customerUserId: resolvedCustomerUserId,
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

      await tx.auditLog.create({
        data: {
          actorUserId: params.reviewer.id,
          branchId: order.branchId,
          action: params.cancellationRequestId
            ? 'ORDER_CANCELLED_MANAGER_APPROVED'
            : 'ORDER_CANCELLED_INSUFFICIENT_STOCK',
          entityType: 'Order',
          entityId: order.id,
          description: `Order #${order.orderNumber} (${displayCustomerName}) cancelled by ${params.reviewer.name} (${params.reviewer.role}). ${internalAuditDetails}`,
          afterData: {
            orderNumber: order.orderNumber,
            status: OrderStatus.CANCELLED,
            cancellationReason: safeCustomerReason,
            internalNote: params.internalNote ?? null,
            customerUserId: resolvedCustomerUserId,
          },
        },
      });
    },
    CANCEL_TX_OPTIONS
  );

  void reverseLoyaltyOnOrderCancelled(order.id);

  for (const reqId of pendingRequestIds) {
    await resolveNotificationsForEntity('ORDER_CANCELLATION_REQUEST', reqId).catch(
      () => {}
    );
  }
  if (params.cancellationRequestId && !pendingRequestIds.includes(params.cancellationRequestId)) {
    await resolveNotificationsForEntity(
      'ORDER_CANCELLATION_REQUEST',
      params.cancellationRequestId
    ).catch(() => {});
  }

  const recoveryUrl = buildRecoveryCouponUrl({
    orderNumber: order.orderNumber,
    branchId: order.branchId,
    branchName: order.branch.name,
    customerUserId: resolvedCustomerUserId,
    customerName: displayCustomerName,
    customerPhone: order.customerPhone,
    reason: shortageSummary
      ? `${safeCustomerReason} (${shortageSummary}${extraCount})`
      : safeCustomerReason,
  });

  try {
    await invalidateStockCaches();
    await invalidateDashboardCaches();
    revalidatePath('/kitchen');
    revalidatePath('/staff/kitchen');
    revalidatePath('/orders');
    revalidatePath(`/orders/${order.id}`);
    revalidatePath('/owner');
    revalidatePath('/manager');
    revalidatePath('/notifications');
    revalidatePath('/manager/notifications');
    revalidatePath('/owner/notifications');
    revalidatePath('/account/orders');
    revalidatePath(`/track/${order.orderNumber}`);
  } catch {
    // Ignore outside request context
  }

  try {
    publishKitchenStatusChanged({
      orderId: order.id,
      orderNumber: order.orderNumber,
      branchId: order.branchId,
      status: OrderStatus.CANCELLED,
      updatedAt: now.toISOString(),
    });
    publishOrderStatusChanged({
      orderId: order.id,
      orderNumber: order.orderNumber,
      branchId: order.branchId,
      fromStatus: prevStatus,
      toStatus: OrderStatus.CANCELLED,
      orderType: order.orderType,
      updatedAt: now.toISOString(),
    });
  } catch (realtimeErr) {
    console.error('[Realtime] Failed to publish order cancellation event:', realtimeErr);
  }

  // Notify Owners with private recovery coupon link
  let ownerNotifiedCount = 0;
  try {
    const owners = await prisma.user.findMany({
      where: { isActive: true, role: { name: 'OWNER' } },
      select: { id: true },
    });

    const orderAmountStr = `₹${Number(order.totalAmount).toLocaleString('en-IN')}`;
    const refundNote = hasPaidPayment
      ? ' Online payment was already captured — please also review refund.'
      : '';
    const accountNote = resolvedCustomerUserId
      ? 'Click "Give Recovery Coupon" to issue a private coupon locked strictly to this customer.'
      : 'Guest order (no linked account yet) — contact customer or issue a targeted coupon once registered.';
    const originActorNote = params.requestedByName
      ? `requested by ${params.requestedByName} and approved by ${params.reviewer.name}`
      : `cancelled by ${params.reviewer.name}`;
    const internalShortageInfo = shortageSummary
      ? ` Internal stock detail: ${shortageSummary}${extraCount}.`
      : '';

    await Promise.all(
      owners.map(async (owner) => {
        const notif = await createNotification({
          recipientUserId: owner.id,
          branchId: order.branchId,
          type: NotificationType.OPERATIONAL_EXCEPTION,
          severity: NotificationSeverity.CRITICAL,
          title: `Order #${order.orderNumber} Cancelled`,
          message: `${order.branch.name}: Order for ${displayCustomerName} (${order.customerPhone || 'No phone'}, ${orderAmountStr}) was ${originActorNote}. Customer reason: "${safeCustomerReason}".${internalShortageInfo}${refundNote} ${accountNote}`,
          entityType: 'Order',
          entityId: order.id,
          actionUrl: recoveryUrl,
          dedupeKey: `order-stock-cancel:${order.id}:${owner.id}`,
        });
        if (notif) ownerNotifiedCount += 1;
      })
    );
  } catch (notifErr) {
    console.error('[Kitchen] Failed to notify owners about order cancellation:', notifErr);
  }

  // Notify requesting staff member that the manager/owner approved the cancellation
  if (
    params.requestedByUserId &&
    params.requestedByUserId !== params.reviewer.id
  ) {
    try {
      await createNotification({
        recipientUserId: params.requestedByUserId,
        branchId: order.branchId,
        type: NotificationType.OPERATIONAL_EXCEPTION,
        severity: NotificationSeverity.INFO,
        title: `Cancellation Approved: #${order.orderNumber}`,
        message: `${params.reviewer.name} approved cancellation for Order #${order.orderNumber} with customer reason: "${safeCustomerReason}".`,
        entityType: 'Order',
        entityId: order.id,
        actionUrl: '/staff/kitchen',
        dedupeKey: `staff-cancel-approved:${order.id}:${params.requestedByUserId}`,
      });
    } catch {
      // Non-fatal
    }
  }

  // Notify registered customer with polite, clean customer-facing reason only
  if (resolvedCustomerUserId) {
    try {
      await createNotification({
        recipientUserId: resolvedCustomerUserId,
        branchId: order.branchId,
        type: NotificationType.OPERATIONAL_EXCEPTION,
        severity: NotificationSeverity.WARNING,
        title: `Order #${order.orderNumber} Cancelled`,
        message: `We're sorry — ${order.branch.name} had to cancel your order. Reason: ${safeCustomerReason}`,
        entityType: 'Order',
        entityId: order.id,
        actionUrl: `/track/${order.orderNumber}`,
        dedupeKey: `cust-order-cancel:${order.id}:${resolvedCustomerUserId}`,
      });
    } catch (custNotifErr) {
      console.error(
        '[Kitchen] Failed to notify customer about order cancellation:',
        custNotifErr
      );
    }
  }

  return {
    success: true,
    data: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: OrderStatus.CANCELLED,
      ownerNotifiedCount,
      customerUserId: resolvedCustomerUserId,
      recoveryUrl,
    },
  };
}

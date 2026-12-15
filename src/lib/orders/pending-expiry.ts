import 'server-only';
import { OrderStatus, PaymentStatus, type Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { STALE_PENDING_ORDER_MINUTES } from '@/lib/orders/duplicate-order-utils';

/**
 * Automatically expires abandoned unpaid PENDING online orders older than
 * STALE_PENDING_ORDER_MINUTES so they do not linger across dashboards or history.
 * Strictly skips any order that has a SUCCESS payment record.
 */
export async function expireStalePendingOnlineOrders(options?: {
  branchId?: Prisma.OrderWhereInput['branchId'];
  userId?: string;
  customerId?: string;
}): Promise<number> {
  try {
    const now = new Date();
    const cutoff = new Date(now.getTime() - STALE_PENDING_ORDER_MINUTES * 60 * 1000);

    const actorScopeOr: Array<Record<string, unknown>> = [];
    if (options?.userId) {
      actorScopeOr.push({ createdBy: options.userId });
    }
    if (options?.customerId) {
      actorScopeOr.push({ customerId: options.customerId });
    }

    const staleOrders = await prisma.order.findMany({
      where: {
        status: OrderStatus.PENDING,
        createdAt: { lt: cutoff },
        ...(options?.branchId ? { branchId: options.branchId } : {}),
        ...(actorScopeOr.length > 0 ? { OR: actorScopeOr } : {}),
        payments: {
          none: {
            status: PaymentStatus.SUCCESS,
          },
        },
      },
      select: {
        id: true,
      },
      take: 100,
    });

    if (staleOrders.length === 0) {
      return 0;
    }

    const orderIds = staleOrders.map((o) => o.id);

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: {
          id: { in: orderIds },
          status: OrderStatus.PENDING,
        },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: now,
          cancellationReason: `Unpaid online payment expired after ${STALE_PENDING_ORDER_MINUTES} minutes`,
        },
      });

      if (updated.count > 0) {
        await tx.payment.updateMany({
          where: {
            orderId: { in: orderIds },
            status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
          },
          data: {
            status: PaymentStatus.CANCELLED,
            notes: 'Online checkout session timed out before payment completion',
          },
        });

        await tx.orderAuditLog.createMany({
          data: orderIds.map((orderId) => ({
            orderId,
            fromStatus: OrderStatus.PENDING,
            toStatus: OrderStatus.CANCELLED,
            performedBy: 'SYSTEM',
            notes: `Auto-cancelled abandoned unpaid PENDING order after ${STALE_PENDING_ORDER_MINUTES} minutes.`,
          })),
        });
      }

      return updated.count;
    });

    return result;
  } catch (err) {
    console.error('[expireStalePendingOnlineOrders] Non-fatal error:', err);
    return 0;
  }
}

'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { OrderStatus, OrderType, TableStatus } from '@prisma/client';
import {
  getAuthorizedBranchScope,
  isBranchAuthorized,
  requireAuthOrActionError,
} from '@/lib/auth/guards';
import { hasAnyPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { checkKitchenShiftLock } from '@/lib/kitchen/shift-guard';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { invalidateDashboardCaches } from '@/lib/cache/cache-service';
import {
  publishKitchenStatusChanged,
  publishOrderStatusChanged,
} from '@/lib/realtime/event-bus';
import {
  evaluatePickupOrderState,
  formatPickupShortCode,
  generateSignedPickupCode,
  parsePickupScanOrInput,
  verifySignedPickupCode,
} from '@/lib/orders/pickup-code';
import { ensureInvoiceSchema } from '@/lib/invoices/invoice-schema-ensure';
import { ensureOrderInvoice } from '@/lib/invoices/invoice-service';
import { ensureLoyaltySchema } from '@/lib/loyalty/loyalty-schema-ensure';
import { awardLoyaltyOnOrderCompleted } from '@/lib/loyalty/loyalty-service';

export interface PickupVerifiedOrderPreview {
  id: string;
  orderNumber: string;
  branchId: string;
  branchName: string;
  status: OrderStatus;
  orderType: OrderType;
  customerName: string;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  formattedCode: string;
  readyAt: string | null;
  completedAt: string | null;
  items: {
    id: string;
    itemName: string;
    variantName: string | null;
    quantity: number;
  }[];
}

export interface VerifyPickupResult {
  success: boolean;
  canHandOver?: boolean;
  code?:
    | 'INVALID_INPUT'
    | 'TAMPERED_OR_INVALID'
    | 'NOT_FOUND'
    | 'WRONG_BRANCH'
    | 'ALREADY_COMPLETED'
    | 'CANCELLED'
    | 'NOT_READY';
  error?: string;
  order?: PickupVerifiedOrderPreview;
}

export interface HandOverPickupResult {
  success: boolean;
  code?: string;
  error?: string;
  orderNumber?: string;
}

function toPreview(order: {
  id: string;
  orderNumber: string;
  branchId: string;
  branch: { name: string };
  status: OrderStatus;
  orderType: OrderType;
  customerName: string | null;
  totalAmount: unknown;
  readyAt: Date | null;
  completedAt: Date | null;
  payments: { method: string; status: string }[];
  items: { id: string; itemName: string; variantName: string | null; quantity: number }[];
}): PickupVerifiedOrderPreview {
  const latestPayment = order.payments[0];
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    branchId: order.branchId,
    branchName: order.branch.name,
    status: order.status,
    orderType: order.orderType,
    customerName: order.customerName || 'Guest Customer',
    totalAmount: Number(order.totalAmount),
    paymentMethod: latestPayment?.method || 'CASH',
    paymentStatus: latestPayment?.status || 'PENDING',
    formattedCode: formatPickupShortCode(generateSignedPickupCode(order.id)),
    readyAt: order.readyAt?.toISOString() ?? null,
    completedAt: order.completedAt?.toISOString() ?? null,
    items: order.items.map((it) => ({
      id: it.id,
      itemName: it.itemName,
      variantName: it.variantName,
      quantity: it.quantity,
    })),
  };
}

export async function verifyPickupCodeAction(input: {
  rawCode: string;
  activeBranchId?: string | null;
}): Promise<VerifyPickupResult> {
  const auth = await requireAuthOrActionError();
  if (!auth.ok) {
    return {
      success: false,
      error: auth.errorResult.error || 'Authentication required.',
    };
  }
  const user = auth.user;
  if (
    !hasAnyPermission(user, [
      PERMISSIONS.KITCHEN_COMPLETE,
      PERMISSIONS.ORDER_STATUS,
      PERMISSIONS.KITCHEN_READ,
    ])
  ) {
    return {
      success: false,
      error: 'Unauthorized: Missing counter pickup verification permission.',
    };
  }

  const shiftLock = await checkKitchenShiftLock(user);
  if (shiftLock) {
    return {
      success: false,
      error: shiftLock.error || 'Shift check-in required to verify counter pickups.',
    };
  }

  const parsed = parsePickupScanOrInput(input.rawCode);
  if (parsed.kind === 'INVALID' || !parsed.shortCode) {
    return {
      success: false,
      code: 'INVALID_INPUT',
      error: 'Enter the 8-character pickup code (e.g. K7M9-P2X4) or scan the customer QR.',
    };
  }

  const scope = await getAuthorizedBranchScope(user);
  await Promise.all([ensureInvoiceSchema(), ensureLoyaltySchema()]);

  const includeShape = {
    branch: { select: { name: true } },
    payments: {
      orderBy: { createdAt: 'desc' as const },
      take: 1,
      select: { method: true, status: true },
    },
    items: {
      select: { id: true, itemName: true, variantName: true, quantity: true },
    },
  };

  let matchedOrder: Awaited<
    ReturnType<
      typeof prisma.order.findUnique<{
        where: { orderNumber: string };
        include: typeof includeShape;
      }>
    >
  > = null;

  if (parsed.kind === 'QR_TOKEN' && parsed.orderNumber) {
    matchedOrder = await prisma.order.findUnique({
      where: { orderNumber: parsed.orderNumber },
      include: includeShape,
    });
  } else {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const candidates = await prisma.order.findMany({
      where: {
        createdAt: { gte: sevenDaysAgo },
      },
      orderBy: { createdAt: 'desc' },
      take: 400,
      include: includeShape,
    });

    for (const c of candidates) {
      if (
        verifySignedPickupCode({
          orderId: c.id,
          candidateCode: parsed.shortCode,
        })
      ) {
        matchedOrder = c;
        break;
      }
    }
  }

  if (!matchedOrder) {
    return {
      success: false,
      code: 'NOT_FOUND',
      error: 'No matching order found for this pickup code.',
    };
  }

  const evalResult = evaluatePickupOrderState({
    order: {
      id: matchedOrder.id,
      orderNumber: matchedOrder.orderNumber,
      branchId: matchedOrder.branchId,
      branchName: matchedOrder.branch.name,
      status: matchedOrder.status,
      completedAt: matchedOrder.completedAt,
    },
    isAuthorizedBranch: isBranchAuthorized(scope, matchedOrder.branchId),
    activeBranchId: input.activeBranchId,
    candidateCode: parsed.shortCode,
  });

  const preview = toPreview(matchedOrder);

  if (!evalResult.ok) {
    return {
      success: evalResult.code === 'NOT_READY',
      canHandOver: false,
      code: evalResult.code,
      error: evalResult.error,
      order:
        evalResult.code === 'WRONG_BRANCH' || evalResult.code === 'TAMPERED_OR_INVALID'
          ? undefined
          : preview,
    };
  }

  return {
    success: true,
    canHandOver: true,
    order: preview,
  };
}

export async function handOverPickupOrderAction(input: {
  orderId: string;
  rawCode: string;
  activeBranchId?: string | null;
}): Promise<HandOverPickupResult> {
  const auth = await requireAuthOrActionError();
  if (!auth.ok) {
    return {
      success: false,
      error: auth.errorResult.error || 'Authentication required.',
    };
  }
  const user = auth.user;
  if (
    !hasAnyPermission(user, [
      PERMISSIONS.KITCHEN_COMPLETE,
      PERMISSIONS.ORDER_STATUS,
    ])
  ) {
    return {
      success: false,
      error: 'Unauthorized: Missing order completion permission.',
    };
  }

  const shiftLock = await checkKitchenShiftLock(user);
  if (shiftLock) {
    return {
      success: false,
      error: shiftLock.error || 'Shift check-in required to complete handovers.',
    };
  }

  const parsed = parsePickupScanOrInput(input.rawCode);
  if (parsed.kind === 'INVALID' || !parsed.shortCode) {
    return {
      success: false,
      code: 'INVALID_INPUT',
      error: 'Invalid pickup verification code.',
    };
  }

  const scope = await getAuthorizedBranchScope(user);
  await Promise.all([ensureInvoiceSchema(), ensureLoyaltySchema()]);

  try {
    const txRes = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT "id" FROM "Order" WHERE "id" = ${input.orderId} FOR UPDATE`;

      const order = await tx.order.findUnique({
        where: { id: input.orderId },
        include: {
          branch: { select: { name: true } },
        },
      });

      if (!order) {
        return { ok: false as const, code: 'NOT_FOUND', error: 'Order not found.' };
      }

      const evalResult = evaluatePickupOrderState({
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          branchId: order.branchId,
          branchName: order.branch.name,
          status: order.status,
          completedAt: order.completedAt,
        },
        isAuthorizedBranch: isBranchAuthorized(scope, order.branchId),
        activeBranchId: input.activeBranchId,
        candidateCode: parsed.shortCode!,
      });

      if (!evalResult.ok) {
        return {
          ok: false as const,
          code: evalResult.code,
          error: evalResult.error,
        };
      }

      const now = new Date();
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.COMPLETED,
          completedAt: now,
          completedBy: user.name,
        },
      });

      if (order.orderType === OrderType.DINE_IN && order.tableId) {
        await tx.restaurantTable.updateMany({
          where: { id: order.tableId },
          data: { status: TableStatus.CLEANING },
        });
      }

      await tx.orderAuditLog.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.READY,
          toStatus: OrderStatus.COMPLETED,
          performedBy: user.name,
          userId: user.id,
          notes: `Counter QR pickup verified and handed over by ${user.name}.`,
          metadata: {
            pickupCodeVerified: true,
            method: parsed.kind,
          },
        },
      });

      await createAuditLog(
        {
          actorUserId: user.id,
          branchId: order.branchId,
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGE,
          entityType: AUDIT_ENTITY_TYPES.ORDER,
          entityId: order.id,
          description: `Verified counter pickup code and handed over order ${order.orderNumber} (READY -> COMPLETED)`,
          beforeData: { status: OrderStatus.READY },
          afterData: { status: OrderStatus.COMPLETED, pickupVerifiedBy: user.name },
        },
        tx
      );

      return {
        ok: true as const,
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        orderType: order.orderType,
      };
    });

    if (!txRes.ok) {
      return {
        success: false,
        code: txRes.code,
        error: txRes.error,
      };
    }

    await invalidateDashboardCaches();
    try {
      revalidatePath('/kitchen');
      revalidatePath('/orders');
      revalidatePath('/orders/pickup');
      revalidatePath(`/track/${txRes.orderNumber}`);
      revalidatePath('/owner');
      revalidatePath('/manager');
    } catch {
      // Ignore outside request context
    }

    try {
      publishKitchenStatusChanged({
        orderId: txRes.orderId,
        orderNumber: txRes.orderNumber,
        branchId: txRes.branchId,
        status: OrderStatus.COMPLETED,
        updatedAt: new Date().toISOString(),
      });
      publishOrderStatusChanged({
        orderId: txRes.orderId,
        orderNumber: txRes.orderNumber,
        branchId: txRes.branchId,
        fromStatus: OrderStatus.READY,
        toStatus: OrderStatus.COMPLETED,
        orderType: txRes.orderType,
        updatedAt: new Date().toISOString(),
      });

      // Auto-issue GST tax invoice upon verified counter completion
      // // TODO(payments): also trigger invoice issuance upon confirmed Razorpay payment capture
      void ensureOrderInvoice(txRes.orderId);
      // // TODO(payments): optionally award loyalty upon paid settlement
      void awardLoyaltyOnOrderCompleted(txRes.orderId);
    } catch {
      // Non-blocking
    }

    return {
      success: true,
      orderNumber: txRes.orderNumber,
    };
  } catch (err) {
    console.error('[Pickup] Handover error:', err);
    return {
      success: false,
      error: 'Failed to complete counter pickup handover.',
    };
  }
}

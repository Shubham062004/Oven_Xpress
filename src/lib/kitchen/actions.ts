'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { revalidateMenuCaches } from '@/lib/customer/revalidate-storefront';
import {
  requirePermission,
  requireAuthentication,
  requireAuthOrActionError,
  getAuthorizedBranchScope,
  isBranchAuthorized,
} from '@/lib/auth/guards';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { hasPermission, hasAnyPermission } from '@/lib/permissions/check';
import {
  publishKitchenStatusChanged,
  publishOrderStatusChanged,
} from '@/lib/realtime/event-bus';
import { createNotification } from '@/lib/notifications/notification-service';
import { evaluateAndAuto86MenuItems } from '@/lib/inventory/auto-86-service';
import { convertRecipeQuantity } from '@/lib/inventory/unit-utils';
import type { ActionResult } from '@/lib/auth/types';
import type {
  KitchenBoardData,
  KitchenOrderCardData,
  KitchenOrderItem,
  KitchenStartOrderResult,
  InsufficientStockDetail,
} from '@/lib/kitchen/types';
import {
  OrderStatus,
  OrderType,
  PaymentStatus,
  TableStatus,
  StockTransactionType,
  IngredientUnit,
  NotificationSeverity,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { isScheduledOrderReadyForKitchen } from '@/lib/kitchen/schedule-utils';
import {
  calculateOrderMaxPrepMinutes,
  getReadyStageTimeoutMinutes,
  type KitchenItemPrepState,
} from '@/lib/kitchen/sla-utils';
import { isValidOrderStatusTransition } from '@/lib/orders/transitions';
import { buildRecoveryCouponUrl } from '@/lib/coupons/recovery-utils';
import {
  invalidateDashboardCaches,
  invalidateStockCaches,
} from '@/lib/cache/cache-service';
import {
  buildIngredientStockMap,
  formatKitchenActionError,
} from '@/lib/kitchen/action-utils';
import {
  areAllOrderItemsApprovedGreen,
  buildOrderItemUnitStates,
} from '@/lib/kitchen/unit-utils';
import { checkKitchenShiftLock } from '@/lib/kitchen/shift-guard';

const KITCHEN_TX_OPTIONS = {
  maxWait: 10000,
  timeout: 25000,
} as const;

async function safeRevalidateKitchenPaths(
  orderId: string,
  includeInventory: boolean = false
): Promise<void> {
  try {
    if (includeInventory) {
      await invalidateStockCaches();
    } else {
      await invalidateDashboardCaches();
    }
    revalidatePath('/kitchen');
    revalidatePath('/orders');
    revalidatePath('/owner');
    revalidatePath('/manager');
    revalidatePath('/staff');
    revalidatePath(`/orders/${orderId}`);
    if (includeInventory) {
      revalidatePath('/inventory');
    }
  } catch (err) {
    console.error(
      '[Kitchen] Post-commit cache/path revalidation warning:',
      err
    );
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

/**
 * Fetches active kitchen display queue grouped into New (Confirmed), Preparing, and Ready.
 * Sorted chronologically (oldest active order first) with strict branch authorization.
 */
export async function getKitchenOrders(
  branchId?: string,
  orderTypeFilter?: string
): Promise<ActionResult<KitchenBoardData>> {
  try {
    const user = await requirePermission(PERMISSIONS.KITCHEN_READ);
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    let branchWhere: Prisma.OrderWhereInput['branchId'] | undefined;
    if (!scope.isAllBranches) {
      if (branchId && !scope.branchIds.includes(branchId)) {
        return { success: false, error: 'Unauthorized branch access' };
      }
      branchWhere = { in: scope.branchIds };
    } else if (branchId && branchId !== 'ALL') {
      branchWhere = branchId;
    }

    const typeWhere: Prisma.OrderWhereInput['orderType'] | undefined =
      orderTypeFilter && orderTypeFilter !== 'ALL'
        ? (orderTypeFilter as OrderType)
        : undefined;

    // Fetch active kitchen orders
    const orders = await prisma.order.findMany({
      where: {
        ...(branchWhere && { branchId: branchWhere }),
        ...(typeWhere && { orderType: typeWhere }),
        status: {
          in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY],
        },
      },
      orderBy: [{ createdAt: 'asc' }, { orderNumber: 'asc' }],
      include: {
        branch: { select: { id: true, name: true, code: true } },
        table: { select: { id: true, tableNumber: true } },
        auditLogs: {
          where: { notes: 'KITCHEN_ITEM_CHECK' },
          orderBy: { createdAt: 'desc' },
          take: 250,
          select: { metadata: true, createdAt: true, performedBy: true },
        },
        items: {
          include: {
            menuItem: {
              select: {
                id: true,
                name: true,
                preparationTimeMinutes: true,
                categoryId: true,
                category: { select: { id: true, name: true } },
                _count: { select: { recipeIngredients: true } },
              },
            },
          },
        },
      },
    });

    const now = new Date();

    const formattedOrders: KitchenOrderCardData[] = orders.map((o) => {
      const createdDate = new Date(o.createdAt);
      const elapsedMinutes = Math.max(
        0,
        Math.floor((now.getTime() - createdDate.getTime()) / (1000 * 60))
      );

      let prepMinutes: number | null = null;
      if (o.preparingAt) {
        prepMinutes = Math.max(
          0,
          Math.floor(
            (now.getTime() - new Date(o.preparingAt).getTime()) / (1000 * 60)
          )
        );
      }

      const targetPrepMinutes = calculateOrderMaxPrepMinutes(
        o.items.map((item) => ({
          preparationTimeMinutes: item.menuItem.preparationTimeMinutes,
        }))
      );
      let hasMissingRecipe = false;

      const items: KitchenOrderItem[] = o.items.map((item) => {
        const itemHasRecipe = (item.menuItem._count.recipeIngredients || 0) > 0;
        if (!itemHasRecipe) {
          hasMissingRecipe = true;
        }

        const prepTime = item.menuItem.preparationTimeMinutes || 0;
        const unitInfo = buildOrderItemUnitStates({
          orderItemId: item.id,
          quantity: item.quantity,
          logsNewestFirst: o.auditLogs,
        });

        return {
          id: item.id,
          menuItemId: item.menuItemId,
          itemName: item.itemName,
          categoryId: item.menuItem.category?.id ?? item.menuItem.categoryId ?? null,
          categoryName: item.menuItem.category?.name ?? null,
          quantity: item.quantity,
          notes: item.notes,
          preparationTimeMinutes: prepTime,
          hasRecipe: itemHasRecipe,
          prepState: unitInfo.aggregatePrepState,
          prepCheckedAt: unitInfo.latestCheckedAt,
          prepCheckCount: unitInfo.checkCount,
          unitStates: unitInfo.unitStates,
          approvedUnitsCount: unitInfo.approvedUnitsCount,
          allUnitsApproved: unitInfo.allUnitsApproved,
        };
      });

      return {
        id: o.id,
        orderNumber: o.orderNumber,
        branchId: o.branchId,
        branchName: o.branch.name,
        branchCode: o.branch.code,
        orderType: o.orderType,
        status: o.status,
        tableId: o.tableId,
        tableNumber: o.table ? o.table.tableNumber : null,
        customerName: o.customerName,
        deliveryNotes: o.deliveryNotes,
        notes: o.notes,
        createdAt: o.createdAt.toISOString(),
        scheduledFor: o.scheduledFor?.toISOString() || null,
        confirmedAt: o.confirmedAt?.toISOString() || null,
        preparingAt: o.preparingAt?.toISOString() || null,
        readyAt: o.readyAt?.toISOString() || null,
        elapsedMinutes,
        prepMinutes,
        targetPrepMinutes,
        readyTimeoutMinutes: getReadyStageTimeoutMinutes(o.orderType),
        inventoryConsumed: o.inventoryConsumed,
        hasMissingRecipe,
        items,
      };
    });

    const newOrders = formattedOrders.filter(
      (o) =>
        o.status === OrderStatus.CONFIRMED &&
        isScheduledOrderReadyForKitchen(
          o.scheduledFor,
          o.targetPrepMinutes,
          now
        )
    );
    const upcomingOrders = formattedOrders.filter(
      (o) =>
        o.status === OrderStatus.CONFIRMED &&
        !isScheduledOrderReadyForKitchen(
          o.scheduledFor,
          o.targetPrepMinutes,
          now
        )
    );
    const preparingOrders = formattedOrders.filter(
      (o) => o.status === OrderStatus.PREPARING
    );
    const readyOrders = formattedOrders.filter(
      (o) => o.status === OrderStatus.READY
    );

    return {
      success: true,
      data: {
        stats: {
          newOrdersCount: newOrders.length,
          upcomingOrdersCount: upcomingOrders.length,
          preparingOrdersCount: preparingOrders.length,
          readyOrdersCount: readyOrders.length,
          totalActiveCount: formattedOrders.length,
        },
        newOrders,
        upcomingOrders,
        preparingOrders,
        readyOrders,
        lastSyncedAt: now.toISOString(),
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to get kitchen orders:', error);
    return { success: false, error: 'Failed to retrieve kitchen orders' };
  }
}

/**
 * Starts order preparation in the kitchen.
 * Atomically verifies Recipe BOM and branch stock, creates StockTransaction(CONSUMPTION)
 * records, guards against double-consumption (idempotency), updates timestamps, and creates audit log.
 */
export async function startOrderPreparation(
  orderId: string
): Promise<ActionResult<KitchenStartOrderResult>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return {
        success: false,
        code: auth.errorResult.code,
        error: auth.errorResult.error,
        message: auth.errorResult.message,
      };
    }
    const user = auth.user;
    if (!hasPermission(user, PERMISSIONS.KITCHEN_START)) {
      return {
        success: false,
        error: 'Unauthorized: Missing kitchen preparation permission.',
      };
    }
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    type TxOutcome =
      | { kind: 'ERROR'; error: string }
      | {
          kind: 'ALREADY_PREPARING';
          order: { id: string; inventoryConsumed: boolean };
        }
      | {
          kind: 'ALREADY_CONSUMED';
          order: {
            id: string;
            orderNumber: string;
            branchId: string;
            orderType: OrderType;
          };
          updated: { id: string };
        }
      | {
          kind: 'SHORTAGE';
          orderId: string;
          status: OrderStatus;
          shortages: InsufficientStockDetail[];
          error: string;
        }
      | {
          kind: 'STARTED';
          order: {
            id: string;
            orderNumber: string;
            branchId: string;
            orderType: OrderType;
          };
          updated: { id: string };
          ingredientsDeducted: number;
          consumedIngredientIds: string[];
          missingRecipeItemNames: string[];
        };

    // Single atomic transaction with FOR UPDATE row lock + branch stock advisory lock
    const txResult: TxOutcome = await prisma.$transaction(async (tx) => {
      // 1. Lock this exact Order row exclusively to prevent double-click / concurrent start races
      await tx.$executeRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;

      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            include: {
              menuItem: {
                include: {
                  recipeIngredients: {
                    include: {
                      ingredient: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (!order) {
        return { kind: 'ERROR', error: 'Order not found' };
      }

      if (!isBranchAuthorized(scope, order.branchId)) {
        return { kind: 'ERROR', error: 'Unauthorized branch access' };
      }

      if (order.status !== OrderStatus.CONFIRMED) {
        if (order.status === OrderStatus.PREPARING) {
          return {
            kind: 'ALREADY_PREPARING',
            order: { id: order.id, inventoryConsumed: order.inventoryConsumed },
          };
        }
        return {
          kind: 'ERROR',
          error: `Cannot start preparation: order is currently ${order.status}. Only CONFIRMED orders can be prepared.`,
        };
      }

      // 2. Idempotency Check INSIDE the transaction lock
      if (order.inventoryConsumed) {
        const updated = await tx.order.update({
          where: { id: order.id },
          data: {
            status: OrderStatus.PREPARING,
            preparingAt: order.preparingAt || new Date(),
            preparedBy: user.name,
          },
        });

        await tx.orderAuditLog.create({
          data: {
            orderId: order.id,
            fromStatus: OrderStatus.CONFIRMED,
            toStatus: OrderStatus.PREPARING,
            performedBy: user.name,
            userId: user.id,
            notes:
              'KDS: Order moved to preparing (Inventory was already consumed).',
          },
        });

        return {
          kind: 'ALREADY_CONSUMED',
          order: {
            id: order.id,
            orderNumber: order.orderNumber,
            branchId: order.branchId,
            orderType: order.orderType,
          },
          updated: { id: updated.id },
        };
      }

      // 3. Acquire per-branch stock advisory lock using $executeRaw (void return type must not use $queryRaw)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kds-stock:${order.branchId}`}))`;

      // 4. Resolve Recipe BOM for all ordered items
      const missingRecipeItemNames: string[] = [];
      const requiredMap = new Map<
        string,
        {
          ingredientId: string;
          ingredientName: string;
          baseUnit: IngredientUnit;
          totalRequired: number;
        }
      >();

      for (const item of order.items) {
        const recipes = item.menuItem.recipeIngredients;
        if (!recipes || recipes.length === 0) {
          missingRecipeItemNames.push(item.itemName);
          continue;
        }

        for (const recipe of recipes) {
          const converted = convertRecipeQuantity(
            recipe.quantity.toNumber() * item.quantity,
            recipe.unit,
            recipe.ingredient.unit
          );

          const existing = requiredMap.get(recipe.ingredientId);
          if (existing) {
            existing.totalRequired += converted;
          } else {
            requiredMap.set(recipe.ingredientId, {
              ingredientId: recipe.ingredientId,
              ingredientName: recipe.ingredient.name,
              baseUnit: recipe.ingredient.unit,
              totalRequired: converted,
            });
          }
        }
      }

      const requiredIngredientIds = Array.from(requiredMap.keys());

      // 5. Verify stock availability in ONE batched query INSIDE the transaction & lock
      const shortages: InsufficientStockDetail[] = [];
      if (requiredIngredientIds.length > 0) {
        const stockGroups = await tx.stockTransaction.groupBy({
          by: ['ingredientId', 'type'],
          where: {
            branchId: order.branchId,
            ingredientId: { in: requiredIngredientIds },
          },
          _sum: { quantity: true },
        });
        const stockMap = buildIngredientStockMap(stockGroups);

        for (const [ingredientId, req] of requiredMap.entries()) {
          const currentStock = stockMap.get(ingredientId) ?? 0;
          const roundedReq = Math.round(req.totalRequired * 1000) / 1000;
          if (currentStock < roundedReq) {
            shortages.push({
              ingredientId,
              ingredientName: req.ingredientName,
              requiredQuantity: roundedReq,
              availableQuantity: currentStock,
              unit: req.baseUnit,
            });
          }
        }
      }

      if (shortages.length > 0) {
        const shortageDetails = shortages
          .map(
            (s) =>
              `${s.ingredientName} — Required: ${s.requiredQuantity} ${s.unit}, Available: ${s.availableQuantity} ${s.unit}`
          )
          .join('; ');

        return {
          kind: 'SHORTAGE',
          orderId: order.id,
          status: order.status,
          shortages,
          error: `Insufficient inventory to start this order: ${shortageDetails}`,
        };
      }

      // 6. Atomic Batched Execution: Ensure InventoryItems, create CONSUMPTION rows, update order & audit log
      const now = new Date();
      if (requiredIngredientIds.length > 0) {
        const existingInvItems = await tx.inventoryItem.findMany({
          where: {
            branchId: order.branchId,
            ingredientId: { in: requiredIngredientIds },
          },
          select: { ingredientId: true },
        });
        const existingInvSet = new Set(
          existingInvItems.map((item) => item.ingredientId)
        );

        const missingInvRows = requiredIngredientIds
          .filter((ingId) => !existingInvSet.has(ingId))
          .map((ingId) => ({
            branchId: order.branchId,
            ingredientId: ingId,
            minimumStock: 0,
            reorderLevel: 0,
          }));

        if (missingInvRows.length > 0) {
          await tx.inventoryItem.createMany({
            data: missingInvRows,
            skipDuplicates: true,
          });
        }

        const stockTxRows = Array.from(requiredMap.values())
          .map((req) => ({
            branchId: order.branchId,
            ingredientId: req.ingredientId,
            type: StockTransactionType.CONSUMPTION,
            quantity: new Prisma.Decimal(
              (Math.round(req.totalRequired * 1000) / 1000).toFixed(3)
            ),
            unit: req.baseUnit,
            referenceId: order.id,
            note: `KDS Order ${order.orderNumber} preparation`,
            performedBy: user.name,
            createdAt: now,
          }))
          .filter((row) => Number(row.quantity) > 0);

        if (stockTxRows.length > 0) {
          await tx.stockTransaction.createMany({ data: stockTxRows });
        }
      }

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.PREPARING,
          preparingAt: now,
          preparedBy: user.name,
          inventoryConsumed: true,
          inventoryConsumedAt: now,
        },
      });

      await tx.orderAuditLog.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.CONFIRMED,
          toStatus: OrderStatus.PREPARING,
          performedBy: user.name,
          userId: user.id,
          notes: `KDS: Order preparation started. Consumed ${requiredMap.size} ingredient(s).`,
          metadata: {
            consumedIngredients: Array.from(requiredMap.values()).map((r) => ({
              ingredientId: r.ingredientId,
              name: r.ingredientName,
              quantity: r.totalRequired,
              unit: r.baseUnit,
            })),
            missingRecipeItems: missingRecipeItemNames,
          },
        },
      });

      return {
        kind: 'STARTED',
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          branchId: order.branchId,
          orderType: order.orderType,
        },
        updated: { id: updatedOrder.id },
        ingredientsDeducted: requiredMap.size,
        consumedIngredientIds: Array.from(requiredMap.keys()),
        missingRecipeItemNames,
      };
    }, KITCHEN_TX_OPTIONS);

    if (txResult.kind === 'ERROR') {
      return { success: false, error: txResult.error };
    }

    if (txResult.kind === 'ALREADY_PREPARING') {
      return {
        success: true,
        data: {
          orderId: txResult.order.id,
          status: OrderStatus.PREPARING,
          inventoryConsumed: txResult.order.inventoryConsumed,
          ingredientsDeducted: 0,
          warnings: ['Order is already in preparation.'],
        },
      };
    }

    if (txResult.kind === 'ALREADY_CONSUMED') {
      await safeRevalidateKitchenPaths(txResult.order.id);

      return {
        success: true,
        data: {
          orderId: txResult.updated.id,
          status: OrderStatus.PREPARING,
          inventoryConsumed: true,
          ingredientsDeducted: 0,
          warnings: [
            'Inventory was previously consumed for this order. No duplicate deduction occurred.',
          ],
        },
      };
    }

    if (txResult.kind === 'SHORTAGE') {
      return {
        success: false,
        error: txResult.error,
        data: {
          orderId: txResult.orderId,
          status: txResult.status,
          inventoryConsumed: false,
          ingredientsDeducted: 0,
          shortages: txResult.shortages,
        },
      };
    }

    await safeRevalidateKitchenPaths(txResult.order.id, true);

    // Emit real-time kitchen status update
    try {
      publishKitchenStatusChanged({
        orderId: txResult.updated.id,
        orderNumber: txResult.order.orderNumber,
        branchId: txResult.order.branchId,
        status: OrderStatus.PREPARING,
        preparedBy: user.name,
        updatedAt: new Date().toISOString(),
      });
      publishOrderStatusChanged({
        orderId: txResult.updated.id,
        orderNumber: txResult.order.orderNumber,
        branchId: txResult.order.branchId,
        fromStatus: OrderStatus.CONFIRMED,
        toStatus: OrderStatus.PREPARING,
        orderType: txResult.order.orderType,
        updatedAt: new Date().toISOString(),
      });
    } catch (realtimeErr) {
      console.error(
        '[Realtime] Failed to emit kitchen start event:',
        realtimeErr
      );
    }

    const warnings: string[] = [];
    if (txResult.missingRecipeItemNames.length > 0) {
      warnings.push(
        `Items without recipes: ${txResult.missingRecipeItemNames.join(', ')}. No ingredients were deducted for these items.`
      );
    }

    // Auto-"86" branch dishes if tracked ingredient stock dropped below 1 portion BOM need
    if (txResult.consumedIngredientIds.length > 0) {
      try {
        const auto86Res = await evaluateAndAuto86MenuItems({
          branchId: txResult.order.branchId,
          ingredientIds: txResult.consumedIngredientIds,
          triggeredBy: user.name,
        });
        if (auto86Res.disabledItems.length > 0) {
          warnings.push(
            `Auto-marked Sold Out: ${auto86Res.disabledItems
              .map((d) => d.menuItemName)
              .join(', ')}.`
          );
        }
      } catch (auto86Err) {
        console.error('[Kitchen] Auto-86 stock evaluation error:', auto86Err);
      }
    }

    return {
      success: true,
      data: {
        orderId: txResult.updated.id,
        status: OrderStatus.PREPARING,
        inventoryConsumed: true,
        ingredientsDeducted: txResult.ingredientsDeducted,
        warnings: warnings.length > 0 ? warnings : undefined,
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to start order preparation:', error);
    return {
      success: false,
      error: formatKitchenActionError(
        error,
        'Failed to start order preparation'
      ),
    };
  }
}

/**
 * Marks an order as READY in the kitchen.
 * Records readyAt timestamp and updates audit log.
 */
export async function markOrderReady(
  orderId: string
): Promise<ActionResult<{ orderId: string; status: OrderStatus }>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return {
        success: false,
        code: auth.errorResult.code,
        error: auth.errorResult.error,
        message: auth.errorResult.message,
      };
    }
    const user = auth.user;
    if (!hasPermission(user, PERMISSIONS.KITCHEN_READY)) {
      return {
        success: false,
        error: 'Unauthorized: Missing permission to mark orders ready.',
      };
    }
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    type ReadyTxOutcome =
      | { kind: 'ERROR'; error: string }
      | { kind: 'ALREADY_READY'; orderId: string }
      | {
          kind: 'MARKED_READY';
          order: {
            id: string;
            branchId: string;
            orderNumber: string;
            orderType: OrderType;
            customerUserId: string | null;
          };
        };

    const txResult: ReadyTxOutcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;

      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          branchId: true,
          status: true,
          orderNumber: true,
          orderType: true,
          customer: {
            select: {
              userId: true,
            },
          },
          items: {
            select: {
              id: true,
              quantity: true,
            },
          },
          auditLogs: {
            where: { notes: 'KITCHEN_ITEM_CHECK' },
            orderBy: { createdAt: 'desc' },
            take: 250,
            select: { metadata: true, createdAt: true, performedBy: true },
          },
        },
      });

      if (!order) {
        return { kind: 'ERROR', error: 'Order not found' };
      }

      if (!isBranchAuthorized(scope, order.branchId)) {
        return { kind: 'ERROR', error: 'Unauthorized branch access' };
      }

      if (order.status === OrderStatus.READY) {
        return { kind: 'ALREADY_READY', orderId: order.id };
      }

      if (order.status !== OrderStatus.PREPARING) {
        return {
          kind: 'ERROR',
          error: `Cannot mark ready: order is currently ${order.status}. Only PREPARING orders can be marked READY.`,
        };
      }

      const itemsForGreenCheck = order.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        unitStates: buildOrderItemUnitStates({
          orderItemId: item.id,
          quantity: item.quantity,
          logsNewestFirst: order.auditLogs,
        }).unitStates,
      }));

      if (!areAllOrderItemsApprovedGreen(itemsForGreenCheck)) {
        return {
          kind: 'ERROR',
          error:
            'All kitchen items must be approved green by staff before moving the order to Ready for Service.',
        };
      }

      const now = new Date();
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.READY,
          readyAt: now,
          readyBy: user.name,
        },
      });

      await tx.orderAuditLog.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.PREPARING,
          toStatus: OrderStatus.READY,
          performedBy: user.name,
          userId: user.id,
          notes: 'KDS: Order marked READY for serving / delivery dispatch.',
        },
      });

      return {
        kind: 'MARKED_READY',
        order: {
          id: order.id,
          branchId: order.branchId,
          orderNumber: order.orderNumber,
          orderType: order.orderType,
          customerUserId: order.customer?.userId ?? null,
        },
      };
    }, KITCHEN_TX_OPTIONS);

    if (txResult.kind === 'ERROR') {
      return { success: false, error: txResult.error };
    }

    if (txResult.kind === 'ALREADY_READY') {
      await safeRevalidateKitchenPaths(txResult.orderId);
      return {
        success: true,
        data: { orderId: txResult.orderId, status: OrderStatus.READY },
      };
    }

    const order = txResult.order;
    await safeRevalidateKitchenPaths(order.id);

    // Emit real-time kitchen ready update
    try {
      publishKitchenStatusChanged({
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        status: OrderStatus.READY,
        readyAt: new Date().toISOString(),
        preparedBy: user.name,
        updatedAt: new Date().toISOString(),
      });
      publishOrderStatusChanged({
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        fromStatus: OrderStatus.PREPARING,
        toStatus: OrderStatus.READY,
        orderType: order.orderType,
        updatedAt: new Date().toISOString(),
      });

      if (order.customerUserId) {
        await createNotification({
          recipientUserId: order.customerUserId,
          branchId: order.branchId,
          type: NotificationType.ORDER_READY,
          severity: NotificationSeverity.INFO,
          title: `Order ${order.orderNumber} is Ready!`,
          message:
            order.orderType === OrderType.DELIVERY
              ? 'Your meal is packed and out for hostel/campus delivery.'
              : 'Your meal is packed and ready at the Xpress Pickup counter.',
          entityType: 'ORDER',
          entityId: order.id,
          actionUrl: `/track/${order.orderNumber}`,
          dedupeKey: `order-ready:${order.id}`,
        });
      }
    } catch (realtimeErr) {
      console.error(
        '[Realtime] Failed to emit kitchen ready event:',
        realtimeErr
      );
    }

    return {
      success: true,
      data: { orderId: order.id, status: OrderStatus.READY },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to mark order ready:', error);
    return {
      success: false,
      error: formatKitchenActionError(error, 'Failed to mark order ready'),
    };
  }
}

/**
 * Completes a ready order from the kitchen interface if authorized.
 * Enforces kitchen.complete or order.status permissions and table cleanup for dine-in.
 */
export async function completeKitchenOrder(
  orderId: string
): Promise<ActionResult<{ orderId: string; status: OrderStatus }>> {
  try {
    const auth = await requireAuthOrActionError();
    if (!auth.ok) {
      return {
        success: false,
        code: auth.errorResult.code,
        error: auth.errorResult.error,
        message: auth.errorResult.message,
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
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    type CompleteTxOutcome =
      | { kind: 'ERROR'; error: string }
      | { kind: 'ALREADY_COMPLETED'; orderId: string }
      | {
          kind: 'COMPLETED';
          order: {
            id: string;
            branchId: string;
            orderNumber: string;
            orderType: OrderType;
          };
        };

    const txResult: CompleteTxOutcome = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;

        const order = await tx.order.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            branchId: true,
            status: true,
            orderType: true,
            tableId: true,
            orderNumber: true,
          },
        });

        if (!order) {
          return { kind: 'ERROR', error: 'Order not found' };
        }

        if (!isBranchAuthorized(scope, order.branchId)) {
          return { kind: 'ERROR', error: 'Unauthorized branch access' };
        }

        if (order.status === OrderStatus.COMPLETED) {
          return { kind: 'ALREADY_COMPLETED', orderId: order.id };
        }

        if (order.status !== OrderStatus.READY) {
          return {
            kind: 'ERROR',
            error: `Cannot complete order: order is currently ${order.status}. Only READY orders can be completed.`,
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

        // Free table to CLEANING if Dine-in (updateMany safely avoids P2025 if table missing)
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
            notes: 'KDS: Order completed and finalized.',
          },
        });

        return {
          kind: 'COMPLETED',
          order: {
            id: order.id,
            branchId: order.branchId,
            orderNumber: order.orderNumber,
            orderType: order.orderType,
          },
        };
      },
      KITCHEN_TX_OPTIONS
    );

    if (txResult.kind === 'ERROR') {
      return { success: false, error: txResult.error };
    }

    if (txResult.kind === 'ALREADY_COMPLETED') {
      await safeRevalidateKitchenPaths(txResult.orderId);
      return {
        success: true,
        data: { orderId: txResult.orderId, status: OrderStatus.COMPLETED },
      };
    }

    const order = txResult.order;
    await safeRevalidateKitchenPaths(order.id);

    // Emit real-time kitchen completed update
    try {
      publishKitchenStatusChanged({
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        status: OrderStatus.COMPLETED,
        updatedAt: new Date().toISOString(),
      });
      publishOrderStatusChanged({
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        fromStatus: OrderStatus.READY,
        toStatus: OrderStatus.COMPLETED,
        orderType: order.orderType,
        updatedAt: new Date().toISOString(),
      });
    } catch (realtimeErr) {
      console.error(
        '[Realtime] Failed to emit kitchen completed event:',
        realtimeErr
      );
    }

    return {
      success: true,
      data: { orderId: order.id, status: OrderStatus.COMPLETED },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to complete kitchen order:', error);
    return {
      success: false,
      error: formatKitchenActionError(
        error,
        'Failed to complete kitchen order'
      ),
    };
  }
}

export interface KitchenStockItem {
  id: string;
  name: string;
  categoryName: string;
  isAvailable: boolean;
}

/**
 * Fetches menu items and their branch availability for quick 86/out-of-stock toggles in KDS.
 */
export async function getKitchenBranchStock(
  branchId: string
): Promise<ActionResult<KitchenStockItem[]>> {
  try {
    const user = await requireAuthentication();
    if (
      !hasPermission(user, PERMISSIONS.KITCHEN_READ) &&
      !hasPermission(user, PERMISSIONS.MENU_BRANCH_UPDATE)
    ) {
      return {
        success: false,
        error: 'Forbidden: Missing kitchen/menu permission',
      };
    }
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    if (!isBranchAuthorized(scope, branchId)) {
      return { success: false, error: 'Unauthorized branch access' };
    }

    const items = await prisma.menuItem.findMany({
      where: { status: 'ACTIVE' },
      orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        isAvailable: true,
        category: { select: { name: true } },
        branchAvailability: {
          where: { branchId },
          select: { isAvailable: true },
        },
      },
    });

    return {
      success: true,
      data: items.map((item) => ({
        id: item.id,
        name: item.name,
        categoryName: item.category.name,
        isAvailable:
          item.branchAvailability[0]?.isAvailable ?? item.isAvailable ?? true,
      })),
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { success: false, error: 'Failed to load branch stock list' };
  }
}

/**
 * Toggles a menu item in/out of stock at a branch directly from the Kitchen Display.
 */
export async function toggleKitchenMenuItemStock(
  branchId: string,
  menuItemId: string,
  isAvailable: boolean
): Promise<ActionResult> {
  try {
    const user = await requireAuthentication();
    if (
      !hasPermission(user, PERMISSIONS.KITCHEN_START) &&
      !hasPermission(user, PERMISSIONS.MENU_BRANCH_UPDATE)
    ) {
      return {
        success: false,
        error: 'Forbidden: Missing kitchen/menu update permission',
      };
    }
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    if (!isBranchAuthorized(scope, branchId)) {
      return { success: false, error: 'Unauthorized branch access' };
    }

    await prisma.branchMenuItem.upsert({
      where: { branchId_menuItemId: { branchId, menuItemId } },
      create: { branchId, menuItemId, isAvailable },
      update: { isAvailable },
    });

    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      select: { slug: true },
    });

    revalidatePath('/kitchen');
    revalidatePath('/menu');
    revalidateMenuCaches(branch?.slug);

    return { success: true };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { success: false, error: 'Failed to update stock status' };
  }
}

/**
 * Records a chef's per-dish checkpoint confirmation ("READY" or "NOT_READY")
 * during active preparation. Strictly prevents pressing "NOT_READY" once the
 * order's overall max preparation timeout has already elapsed.
 */
export async function updateKitchenItemPrepStatus(input: {
  orderId: string;
  orderItemId: string;
  unitIndex?: number;
  state: KitchenItemPrepState;
}): Promise<
  ActionResult<{
    orderId: string;
    orderItemId: string;
    unitIndex: number | null;
    state: KitchenItemPrepState;
    checkedAt: string;
    orderAutoPromotedToReady: boolean;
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
      !hasAnyPermission(user, [
        PERMISSIONS.KITCHEN_START,
        PERMISSIONS.KITCHEN_READY,
      ])
    ) {
      return {
        success: false,
        error: 'Insufficient permissions to update dish preparation state',
      };
    }
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    type ItemCheckTxOutcome =
      | { kind: 'ERROR'; error: string }
      | { kind: 'ALREADY_READY'; checkedAt: string; unitIndex: number | null }
      | {
          kind: 'RECORDED';
          order: {
            id: string;
            orderNumber: string;
            branchId: string;
            orderType: OrderType;
            customerUserId: string | null;
          };
          targetItemId: string;
          unitIndex: number | null;
          checkedAt: string;
          autoPromotedToReady: boolean;
        };

    const txResult: ItemCheckTxOutcome = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT "id" FROM "Order" WHERE "id" = ${input.orderId} FOR UPDATE`;

        const order = await tx.order.findUnique({
          where: { id: input.orderId },
          select: {
            id: true,
            orderNumber: true,
            branchId: true,
            orderType: true,
            status: true,
            preparingAt: true,
            createdAt: true,
            customer: { select: { userId: true } },
            items: {
              select: {
                id: true,
                itemName: true,
                quantity: true,
                menuItem: { select: { preparationTimeMinutes: true } },
              },
            },
          },
        });

        if (!order) {
          return { kind: 'ERROR', error: 'Order not found' };
        }

        if (!isBranchAuthorized(scope, order.branchId)) {
          return {
            kind: 'ERROR',
            error: 'Unauthorized access to this branch order',
          };
        }

        const resolvedUnitIndex =
          typeof input.unitIndex === 'number' ? input.unitIndex : null;

        if (order.status === OrderStatus.READY && input.state === 'READY') {
          return {
            kind: 'ALREADY_READY',
            checkedAt: new Date().toISOString(),
            unitIndex: resolvedUnitIndex,
          };
        }

        if (order.status !== OrderStatus.PREPARING) {
          return {
            kind: 'ERROR',
            error:
              'Dish approvals can only be recorded while the order is in preparation',
          };
        }

        const targetItem = order.items.find((i) => i.id === input.orderItemId);
        if (!targetItem) {
          return { kind: 'ERROR', error: 'Order dish not found' };
        }

        if (resolvedUnitIndex !== null) {
          if (
            !Number.isInteger(resolvedUnitIndex) ||
            resolvedUnitIndex < 1 ||
            resolvedUnitIndex > targetItem.quantity
          ) {
            return { kind: 'ERROR', error: 'Invalid dish unit index' };
          }
        }

        const orderMaxPrepMinutes = calculateOrderMaxPrepMinutes(
          order.items.map((i) => ({
            preparationTimeMinutes: i.menuItem.preparationTimeMinutes,
          }))
        );

        if (input.state === 'NOT_READY') {
          const startMs = new Date(order.preparingAt || order.createdAt).getTime();
          const elapsedSeconds = Math.max(
            0,
            Math.floor((Date.now() - startMs) / 1000)
          );
          if (elapsedSeconds >= orderMaxPrepMinutes * 60) {
            return {
              kind: 'ERROR',
              error: `Max preparation timeout (${orderMaxPrepMinutes} min) has elapsed — further delay is disabled.`,
            };
          }
        }

        const now = new Date();
        await tx.orderAuditLog.create({
          data: {
            orderId: order.id,
            fromStatus: OrderStatus.PREPARING,
            toStatus: OrderStatus.PREPARING,
            performedBy: user.name,
            userId: user.id,
            notes: 'KITCHEN_ITEM_CHECK',
            metadata: {
              orderItemId: targetItem.id,
              ...(resolvedUnitIndex !== null ? { unitIndex: resolvedUnitIndex } : {}),
              itemName: targetItem.itemName,
              state: input.state,
              checkedAt: now.toISOString(),
              checkedBy: user.name,
            },
          },
        });

        let autoPromotedToReady = false;
        if (input.state === 'READY') {
          const checkLogs = await tx.orderAuditLog.findMany({
            where: {
              orderId: order.id,
              notes: 'KITCHEN_ITEM_CHECK',
            },
            orderBy: { createdAt: 'desc' },
            select: {
              metadata: true,
              createdAt: true,
              performedBy: true,
            },
          });

          const evaluatedItems = order.items.map((item) => ({
            id: item.id,
            quantity: item.quantity,
            unitStates: buildOrderItemUnitStates({
              orderItemId: item.id,
              quantity: item.quantity,
              logsNewestFirst: checkLogs,
            }).unitStates,
          }));

          if (areAllOrderItemsApprovedGreen(evaluatedItems)) {
            await tx.order.update({
              where: { id: order.id },
              data: {
                status: OrderStatus.READY,
                readyAt: now,
                readyBy: user.name,
              },
            });

            await tx.orderAuditLog.create({
              data: {
                orderId: order.id,
                fromStatus: OrderStatus.PREPARING,
                toStatus: OrderStatus.READY,
                performedBy: user.name,
                userId: user.id,
                notes:
                  'KDS: All kitchen items approved green — automatically moved to Ready for Service.',
              },
            });

            autoPromotedToReady = true;
          }
        }

        return {
          kind: 'RECORDED',
          order: {
            id: order.id,
            orderNumber: order.orderNumber,
            branchId: order.branchId,
            orderType: order.orderType,
            customerUserId: order.customer?.userId ?? null,
          },
          targetItemId: targetItem.id,
          unitIndex: resolvedUnitIndex,
          checkedAt: now.toISOString(),
          autoPromotedToReady,
        };
      },
      KITCHEN_TX_OPTIONS
    );

    if (txResult.kind === 'ERROR') {
      return { success: false, error: txResult.error };
    }

    if (txResult.kind === 'ALREADY_READY') {
      await safeRevalidateKitchenPaths(input.orderId);
      return {
        success: true,
        data: {
          orderId: input.orderId,
          orderItemId: input.orderItemId,
          unitIndex: txResult.unitIndex,
          state: 'READY',
          checkedAt: txResult.checkedAt,
          orderAutoPromotedToReady: true,
        },
      };
    }

    const { order, targetItemId, unitIndex, checkedAt, autoPromotedToReady } = txResult;
    await safeRevalidateKitchenPaths(order.id);

    try {
      if (autoPromotedToReady) {
        publishKitchenStatusChanged({
          orderId: order.id,
          orderNumber: order.orderNumber,
          branchId: order.branchId,
          status: OrderStatus.READY,
          readyAt: checkedAt,
          preparedBy: user.name,
          updatedAt: checkedAt,
        });
        publishOrderStatusChanged({
          orderId: order.id,
          orderNumber: order.orderNumber,
          branchId: order.branchId,
          fromStatus: OrderStatus.PREPARING,
          toStatus: OrderStatus.READY,
          orderType: order.orderType,
          updatedAt: checkedAt,
        });

        if (order.customerUserId) {
          await createNotification({
            recipientUserId: order.customerUserId,
            branchId: order.branchId,
            type: NotificationType.ORDER_READY,
            severity: NotificationSeverity.INFO,
            title: `Order ${order.orderNumber} is Ready!`,
            message:
              order.orderType === OrderType.DELIVERY
                ? 'Your meal is packed and out for hostel/campus delivery.'
                : 'Your meal is packed and ready at the Xpress Pickup counter.',
            entityType: 'ORDER',
            entityId: order.id,
            actionUrl: `/track/${order.orderNumber}`,
            dedupeKey: `order-ready:${order.id}`,
          });
        }
      } else {
        publishKitchenStatusChanged({
          orderId: order.id,
          orderNumber: order.orderNumber,
          branchId: order.branchId,
          status: OrderStatus.PREPARING,
          updatedAt: checkedAt,
        });
      }
    } catch (realtimeErr) {
      console.error(
        '[Realtime] Failed to publish dish check update:',
        realtimeErr
      );
    }

    return {
      success: true,
      data: {
        orderId: order.id,
        orderItemId: targetItemId,
        unitIndex,
        state: input.state,
        checkedAt,
        orderAutoPromotedToReady: autoPromotedToReady,
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('[Kitchen] Failed to record dish checkpoint:', error);
    return {
      success: false,
      error: formatKitchenActionError(
        error,
        'Failed to record dish readiness check'
      ),
    };
  }
}

/**
 * Cancels a CONFIRMED or PREPARING kitchen order that cannot be fulfilled due to
 * insufficient ingredient inventory, records an audit trail, emits real-time
 * cancellation events, and sends a high-priority notification to all active OWNERS
 * with a direct 1-click button to issue a customer-specific recovery coupon.
 */
export async function cancelUnfulfillableKitchenOrder(input: {
  orderId: string;
  reason?: string;
  shortages?: InsufficientStockDetail[];
}): Promise<
  ActionResult<{
    orderId: string;
    orderNumber: string;
    status: OrderStatus;
    ownerNotifiedCount: number;
    customerUserId: string | null;
    recoveryUrl: string;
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
      !hasAnyPermission(user, [
        PERMISSIONS.KITCHEN_START,
        PERMISSIONS.ORDER_CANCEL,
        PERMISSIONS.ORDER_STATUS,
      ])
    ) {
      return {
        success: false,
        error:
          'Insufficient permissions to cancel unfulfillable kitchen orders',
      };
    }
    const shiftLock = await checkKitchenShiftLock(user);
    if (shiftLock) return shiftLock;
    const scope = await getAuthorizedBranchScope(user);

    const order = await prisma.order.findUnique({
      where: { id: input.orderId },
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
        inventoryConsumed: true,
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

    if (!isBranchAuthorized(scope, order.branchId)) {
      return {
        success: false,
        error: 'Unauthorized access to this branch order',
      };
    }

    const displayCustomerName = order.customerName || 'Customer';

    if (order.status === OrderStatus.CANCELLED) {
      const recoveryUrl = buildRecoveryCouponUrl({
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        branchName: order.branch.name,
        customerUserId: order.customer?.userId || null,
        customerName: displayCustomerName,
        customerPhone: order.customerPhone,
        reason: 'Insufficient branch inventory',
      });
      return {
        success: true,
        data: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: OrderStatus.CANCELLED,
          ownerNotifiedCount: 0,
          customerUserId: order.customer?.userId || null,
          recoveryUrl,
        },
      };
    }

    if (
      (order.status !== OrderStatus.CONFIRMED &&
        order.status !== OrderStatus.PREPARING) ||
      !isValidOrderStatusTransition(order.status, OrderStatus.CANCELLED)
    ) {
      return {
        success: false,
        error: `Cannot cancel order in ${order.status} status from Kitchen Shortage flow.`,
      };
    }

    // Resolve registered CUSTOMER User account for targeted recovery coupon
    let resolvedCustomerUserId: string | null = order.customer?.userId ?? null;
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
        resolvedCustomerUserId = creatorUser.id ?? null;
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

    const shortageList = input.shortages ?? [];
    const shortageSummary = shortageList
      .slice(0, 6)
      .map(
        (s) =>
          `${s.ingredientName} (need ${s.requiredQuantity} ${s.unit}, have ${s.availableQuantity} ${s.unit})`
      )
      .join(', ');
    const extraCount =
      shortageList.length > 6 ? ` (+${shortageList.length - 6} more)` : '';

    const customReason = input.reason?.trim();
    const cancellationReason =
      customReason && shortageSummary
        ? `${customReason} — Missing stock: ${shortageSummary}${extraCount}`
        : shortageSummary
          ? `Cancelled by Kitchen due to insufficient inventory: ${shortageSummary}${extraCount}`
          : customReason ||
            'Cancelled by Kitchen due to insufficient branch inventory';

    const prevStatus = order.status;
    const now = new Date();
    const hasPaidPayment = order.payments.some(
      (p) => p.status === PaymentStatus.SUCCESS
    );

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: now,
          cancelledBy: user.id,
          cancellationReason,
        },
      });

      // Only cancel pending/failed payment attempts; leave captured payments untouched for refund workflow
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
          performedBy: user.name,
          userId: user.id,
          notes: cancellationReason,
          metadata: {
            reasonType: 'INSUFFICIENT_INVENTORY',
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
          actorUserId: user.id,
          branchId: order.branchId,
          action: 'ORDER_CANCELLED_INSUFFICIENT_STOCK',
          entityType: 'Order',
          entityId: order.id,
          description: `Order #${order.orderNumber} (${order.customerName}) cancelled due to insufficient inventory: ${cancellationReason}`,
          afterData: {
            orderNumber: order.orderNumber,
            status: OrderStatus.CANCELLED,
            cancellationReason,
            customerUserId: resolvedCustomerUserId,
          },
        },
      });
    }, KITCHEN_TX_OPTIONS);

    const recoveryUrl = buildRecoveryCouponUrl({
      orderNumber: order.orderNumber,
      branchId: order.branchId,
      branchName: order.branch.name,
      customerUserId: resolvedCustomerUserId,
      customerName: displayCustomerName,
      customerPhone: order.customerPhone,
      reason: shortageSummary
        ? `${shortageSummary}${extraCount}`
        : cancellationReason,
    });

    await safeRevalidateKitchenPaths(order.id, true);
    try {
      revalidatePath('/account/orders');
      revalidatePath(`/track/${order.orderNumber}`);
    } catch {
      // Ignore outside request context
    }

    // Real-time board & customer tracking events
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
      console.error(
        '[Realtime] Failed to publish stock cancellation event:',
        realtimeErr
      );
    }

    // Notify all active OWNERS so they know WHY this order was cancelled and can issue a customer-specific coupon
    let ownerNotifiedCount = 0;
    try {
      const owners = await prisma.user.findMany({
        where: {
          isActive: true,
          role: { name: 'OWNER' },
        },
        select: { id: true },
      });

      const orderAmountStr = `₹${Number(order.totalAmount).toLocaleString('en-IN')}`;
      const refundNote = hasPaidPayment
        ? ' Online payment was already captured — please also review refund.'
        : '';
      const accountNote = resolvedCustomerUserId
        ? 'Click "Give Recovery Coupon" to issue a private coupon locked strictly to this customer.'
        : 'Guest order (no linked account yet) — contact customer or issue a targeted coupon once registered.';

      await Promise.all(
        owners.map(async (owner) => {
          const notif = await createNotification({
            recipientUserId: owner.id,
            branchId: order.branchId,
            type: NotificationType.OPERATIONAL_EXCEPTION,
            severity: NotificationSeverity.CRITICAL,
            title: `Order #${order.orderNumber} Cancelled — Out of Stock`,
            message: `${order.branch.name}: Order for ${order.customerName} (${order.customerPhone}, ${orderAmountStr}) was cancelled by ${user.name}. Reason: ${cancellationReason}.${refundNote} ${accountNote}`,
            entityType: 'Order',
            entityId: order.id,
            actionUrl: recoveryUrl,
            dedupeKey: `order-stock-cancel:${order.id}:${owner.id}`,
          });
          if (notif) ownerNotifiedCount += 1;
        })
      );
    } catch (notifErr) {
      console.error(
        '[Kitchen] Failed to notify owners about stock cancellation:',
        notifErr
      );
    }

    // Notify the customer account too if they are registered
    if (resolvedCustomerUserId) {
      try {
        await createNotification({
          recipientUserId: resolvedCustomerUserId,
          branchId: order.branchId,
          type: NotificationType.OPERATIONAL_EXCEPTION,
          severity: NotificationSeverity.WARNING,
          title: `Order #${order.orderNumber} Cancelled`,
          message: `We're sorry — ${order.branch.name} had to cancel your order (${cancellationReason}).`,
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
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('[Kitchen] Failed to cancel unfulfillable order:', error);
    return {
      success: false,
      error: formatKitchenActionError(
        error,
        'Failed to cancel unfulfillable order'
      ),
    };
  }
}

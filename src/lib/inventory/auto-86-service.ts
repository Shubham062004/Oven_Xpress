import 'server-only';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import {
  NotificationSeverity,
  NotificationType,
  StockTransactionType,
} from '@prisma/client';
import { getSetting } from '@/lib/settings/settings-service';
import { revalidateMenuCaches } from '@/lib/customer/revalidate-storefront';
import { createNotificationsForEligibleUsers } from '@/lib/notifications/notification-service';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { evaluateIngredientStockoutCandidates } from './auto-86-utils';

const IN_TYPES: StockTransactionType[] = [
  StockTransactionType.OPENING,
  StockTransactionType.RECEIPT,
  StockTransactionType.ADJUSTMENT_IN,
  StockTransactionType.TRANSFER_IN,
];

const OUT_TYPES: StockTransactionType[] = [
  StockTransactionType.CONSUMPTION,
  StockTransactionType.WASTAGE,
  StockTransactionType.DAMAGE,
  StockTransactionType.ADJUSTMENT_OUT,
  StockTransactionType.TRANSFER_OUT,
];

async function getCurrentIngredientStock(
  branchId: string,
  ingredientId: string
): Promise<number> {
  const groups = await prisma.stockTransaction.groupBy({
    by: ['type'],
    where: { branchId, ingredientId },
    _sum: { quantity: true },
  });

  let current = 0;
  for (const g of groups) {
    const qty = Number(g._sum.quantity || 0);
    if (IN_TYPES.includes(g.type)) current += qty;
    else if (OUT_TYPES.includes(g.type)) current -= qty;
  }
  return Math.round(current * 1000) / 1000;
}

export interface Auto86DisabledMenuItem {
  menuItemId: string;
  menuItemName: string;
  ingredientId: string;
  ingredientName: string;
  remainingStock: number;
  requiredPerPortion: number;
  unit: string;
}

/**
 * Evaluates deducted/reduced ingredients at a branch and automatically marks dependent
 * BranchMenuItem records Sold Out (isAvailable = false) if tracked stock falls below 1 portion.
 */
export async function evaluateAndAuto86MenuItems(params: {
  branchId: string;
  ingredientIds: string[];
  triggeredBy?: string;
  overrideSettingEnabled?: boolean;
}): Promise<{ disabledItems: Auto86DisabledMenuItem[] }> {
  const uniqueIngredientIds = [...new Set(params.ingredientIds.filter(Boolean))];
  if (uniqueIngredientIds.length === 0) {
    return { disabledItems: [] };
  }

  const autoDisableEnabled =
    params.overrideSettingEnabled !== undefined
      ? params.overrideSettingEnabled
      : await getSetting<boolean>('INVENTORY_AUTO_DISABLE_MENU_ON_STOCKOUT', params.branchId);

  if (!autoDisableEnabled) {
    return { disabledItems: [] };
  }

  const disabledItems: Auto86DisabledMenuItem[] = [];
  const disabledMenuItemIds = new Set<string>();

  for (const ingredientId of uniqueIngredientIds) {
    const [invItem, openingCount, ingredient] = await Promise.all([
      prisma.inventoryItem.findUnique({
        where: {
          branchId_ingredientId: { branchId: params.branchId, ingredientId },
        },
        select: { minimumStock: true },
      }),
      prisma.stockTransaction.count({
        where: {
          branchId: params.branchId,
          ingredientId,
          type: StockTransactionType.OPENING,
        },
      }),
      prisma.ingredient.findUnique({
        where: { id: ingredientId },
        select: { id: true, name: true, unit: true },
      }),
    ]);

    if (!ingredient) continue;

    const isActivelyTracked = Number(invItem?.minimumStock ?? 0) > 0 || openingCount > 0;
    if (!isActivelyTracked) continue;

    const remainingStock = await getCurrentIngredientStock(params.branchId, ingredientId);

    const recipeRows = await prisma.recipeIngredient.findMany({
      where: {
        ingredientId,
        menuItem: { status: 'ACTIVE' },
      },
      include: {
        menuItem: {
          select: {
            id: true,
            name: true,
            isAvailable: true,
            branchAvailability: {
              where: { branchId: params.branchId },
              select: { isAvailable: true },
            },
          },
        },
      },
    });

    const candidates = evaluateIngredientStockoutCandidates({
      autoDisableEnabled: true,
      isActivelyTracked: true,
      remainingStock,
      recipeLines: recipeRows.map((row) => ({
        menuItemId: row.menuItemId,
        menuItemName: row.menuItem.name,
        recipeQuantity: Number(row.quantity),
        recipeUnit: row.unit,
        ingredientBaseUnit: ingredient.unit,
        currentlyAvailable:
          row.menuItem.branchAvailability[0]?.isAvailable ?? row.menuItem.isAvailable ?? true,
      })),
    });

    for (const cand of candidates) {
      if (disabledMenuItemIds.has(cand.menuItemId)) continue;

      await prisma.branchMenuItem.upsert({
        where: {
          branchId_menuItemId: {
            branchId: params.branchId,
            menuItemId: cand.menuItemId,
          },
        },
        create: {
          branchId: params.branchId,
          menuItemId: cand.menuItemId,
          isAvailable: false,
        },
        update: {
          isAvailable: false,
        },
      });

      disabledMenuItemIds.add(cand.menuItemId);
      disabledItems.push({
        menuItemId: cand.menuItemId,
        menuItemName: cand.menuItemName,
        ingredientId: ingredient.id,
        ingredientName: ingredient.name,
        remainingStock,
        requiredPerPortion: cand.singlePortionRequired,
        unit: ingredient.unit,
      });
    }
  }

  if (disabledItems.length > 0) {
    const branch = await prisma.branch.findUnique({
      where: { id: params.branchId },
      select: { slug: true, code: true, name: true },
    });
    const branchSlug = branch?.slug || branch?.code?.toLowerCase();

    revalidateMenuCaches(branchSlug);
    revalidatePath('/kitchen');
    revalidatePath('/menu');

    const itemNames = disabledItems.map((d) => d.menuItemName).join(', ');
    const triggerIng = disabledItems[0].ingredientName;

    try {
      await createNotificationsForEligibleUsers({
        branchId: params.branchId,
        requiredPermission: PERMISSIONS.MENU_BRANCH_UPDATE,
        type: NotificationType.OUT_OF_STOCK,
        severity: NotificationSeverity.CRITICAL,
        title: `Auto-86: ${disabledItems.length} dish(es) marked Sold Out`,
        message: `${itemNames} automatically set unavailable at ${branch?.name || 'branch'} after "${triggerIng}" dropped below 1 portion (${disabledItems[0].remainingStock} ${disabledItems[0].unit} left). Re-enable via /kitchen or /menu once restocked.`,
        entityType: 'BranchMenuItem',
        entityId: disabledItems[0].menuItemId,
        actionUrl: '/kitchen',
      });
    } catch (notifyErr) {
      console.error('[Auto86] Failed to emit OUT_OF_STOCK notification:', notifyErr);
    }
  }

  return { disabledItems };
}

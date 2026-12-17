import type { KitchenItemPrepState } from './sla-utils';

export interface KitchenItemUnitState {
  unitIndex: number; // 1-based index: 1..quantity
  prepState: KitchenItemPrepState;
  prepCheckedAt: string | null;
  checkedByName: string | null;
}

export interface KitchenItemCheckLogInput {
  metadata: unknown;
  createdAt: Date | string;
  performedBy?: string | null;
}

export interface KitchenOrderItemForUnits {
  id: string;
  quantity: number;
  unitStates: ReadonlyArray<KitchenItemUnitState>;
}

export interface StaffExpandedKitchenUnit<TOrder, TItem> {
  key: string;
  order: TOrder;
  item: TItem;
  unitIndex: number;
  totalUnitsOfItem: number;
  customerAttribution: string;
  unitState: KitchenItemUnitState;
}

export interface ManagerBulkItemSummary {
  key: string;
  menuItemId: string;
  itemName: string;
  variantName: string | null;
  displayName: string;
  totalQuantity: number;
  approvedUnits: number;
  pendingUnits: number;
  allApproved: boolean;
  orderCount: number;
}

/**
 * Reconstructs unit-by-unit kitchen approval states (1..quantity) from
 * newest-first KITCHEN_ITEM_CHECK audit logs. Supports both per-unit checks
 * (`metadata.unitIndex`) and legacy whole-line checks (`unitIndex` omitted).
 */
export function buildOrderItemUnitStates(params: {
  orderItemId: string;
  quantity: number;
  logsNewestFirst: ReadonlyArray<KitchenItemCheckLogInput>;
}): {
  unitStates: KitchenItemUnitState[];
  approvedUnitsCount: number;
  allUnitsApproved: boolean;
  aggregatePrepState: KitchenItemPrepState;
  latestCheckedAt: string | null;
  checkCount: number;
} {
  const safeQty = Math.max(1, Math.floor(params.quantity || 1));
  const resolvedSlots: Array<KitchenItemUnitState | null> = Array.from(
    { length: safeQty },
    () => null
  );
  let remainingUnset = safeQty;
  let latestCheckedAt: string | null = null;
  let checkCount = 0;

  for (const log of params.logsNewestFirst) {
    const meta =
      log.metadata && typeof log.metadata === 'object' && !Array.isArray(log.metadata)
        ? (log.metadata as Record<string, unknown>)
        : null;
    if (!meta || meta.orderItemId !== params.orderItemId) {
      continue;
    }

    const rawState = meta.state;
    if (rawState !== 'READY' && rawState !== 'NOT_READY' && rawState !== 'PENDING') {
      continue;
    }

    checkCount += 1;
    const timestampIso =
      log.createdAt instanceof Date
        ? log.createdAt.toISOString()
        : String(log.createdAt);
    if (!latestCheckedAt) {
      latestCheckedAt = timestampIso;
    }
    const actorName =
      typeof meta.checkedBy === 'string' && meta.checkedBy.trim()
        ? meta.checkedBy.trim()
        : log.performedBy?.trim() || null;

    if (remainingUnset === 0) {
      continue;
    }

    const rawUnitIndex = meta.unitIndex;
    if (
      typeof rawUnitIndex === 'number' &&
      Number.isInteger(rawUnitIndex) &&
      rawUnitIndex >= 1 &&
      rawUnitIndex <= safeQty
    ) {
      const slotIdx = rawUnitIndex - 1;
      if (resolvedSlots[slotIdx] === null) {
        resolvedSlots[slotIdx] = {
          unitIndex: rawUnitIndex,
          prepState: rawState,
          prepCheckedAt: timestampIso,
          checkedByName: actorName,
        };
        remainingUnset -= 1;
      }
    } else if (rawUnitIndex === undefined || rawUnitIndex === null) {
      // Whole-line check applies to any remaining units not overridden by newer logs
      for (let i = 0; i < safeQty; i++) {
        if (resolvedSlots[i] === null) {
          resolvedSlots[i] = {
            unitIndex: i + 1,
            prepState: rawState,
            prepCheckedAt: timestampIso,
            checkedByName: actorName,
          };
          remainingUnset -= 1;
        }
      }
    }
  }

  const unitStates: KitchenItemUnitState[] = resolvedSlots.map((slot, index) => {
    if (slot) return slot;
    return {
      unitIndex: index + 1,
      prepState: 'PENDING',
      prepCheckedAt: null,
      checkedByName: null,
    };
  });

  const approvedUnitsCount = unitStates.filter((u) => u.prepState === 'READY').length;
  const allUnitsApproved = approvedUnitsCount >= safeQty;
  const hasNotReady = unitStates.some((u) => u.prepState === 'NOT_READY');
  const aggregatePrepState: KitchenItemPrepState = allUnitsApproved
    ? 'READY'
    : hasNotReady
      ? 'NOT_READY'
      : 'PENDING';

  return {
    unitStates,
    approvedUnitsCount,
    allUnitsApproved,
    aggregatePrepState,
    latestCheckedAt,
    checkCount,
  };
}

/**
 * Returns true iff the order has at least one item and EVERY individual unit
 * across EVERY order item has been approved READY.
 */
export function areAllOrderItemsApprovedGreen(
  items: ReadonlyArray<KitchenOrderItemForUnits>
): boolean {
  if (items.length === 0) return false;
  for (const item of items) {
    const qty = Math.max(1, Math.floor(item.quantity || 1));
    if (item.unitStates.length < qty) return false;
    for (let i = 0; i < qty; i++) {
      if (item.unitStates[i]?.prepState !== 'READY') {
        return false;
      }
    }
  }
  return true;
}

/**
 * Counts approved units vs total units for an entire order.
 */
export function getOrderUnitApprovalProgress(
  items: ReadonlyArray<KitchenOrderItemForUnits>
): { approvedUnits: number; totalUnits: number; allApproved: boolean } {
  let approvedUnits = 0;
  let totalUnits = 0;
  for (const item of items) {
    const qty = Math.max(1, Math.floor(item.quantity || 1));
    totalUnits += qty;
    for (let i = 0; i < qty; i++) {
      if (item.unitStates[i]?.prepState === 'READY') {
        approvedUnits += 1;
      }
    }
  }
  return {
    approvedUnits,
    totalUnits,
    allApproved: totalUnits > 0 && approvedUnits >= totalUnits,
  };
}

/**
 * Resolves a human-readable customer label for Staff "burger by user" cards.
 */
export function formatCustomerAttribution(order: {
  customerName?: string | null;
  tableNumber?: string | null;
  orderNumber: string;
}): string {
  const cleaned = order.customerName?.trim();
  if (cleaned) return cleaned;
  if (order.tableNumber) return `Table ${order.tableNumber}`;
  return `Order #${order.orderNumber}`;
}

/**
 * Expands multi-quantity order lines into separate 1-per-unit items for Staff KDS.
 * e.g. Rahul ordering 2 Burgers + 1 Pizza ->
 * [Burger #1 by Rahul, Burger #2 by Rahul, Pizza by Rahul].
 */
export function expandOrderItemsToUnitsForStaff<
  TOrder extends {
    id: string;
    orderNumber: string;
    customerName?: string | null;
    tableNumber?: string | null;
    items: ReadonlyArray<{
      id: string;
      quantity: number;
      unitStates: ReadonlyArray<KitchenItemUnitState>;
    }>;
  },
>(
  orders: ReadonlyArray<TOrder>
): Array<StaffExpandedKitchenUnit<TOrder, TOrder['items'][number]>> {
  type TItem = TOrder['items'][number];
  const units: Array<StaffExpandedKitchenUnit<TOrder, TItem>> = [];

  for (const order of orders) {
    const customerAttribution = formatCustomerAttribution(order);
    for (const item of order.items as ReadonlyArray<TItem>) {
      const safeQty = Math.max(1, Math.floor(item.quantity || 1));
      for (let idx = 0; idx < safeQty; idx++) {
        const unitIndex = idx + 1;
        const unitState: KitchenItemUnitState = item.unitStates[idx] ?? {
          unitIndex,
          prepState: 'PENDING',
          prepCheckedAt: null,
          checkedByName: null,
        };
        units.push({
          key: `${order.id}:${item.id}:${unitIndex}`,
          order,
          item,
          unitIndex,
          totalUnitsOfItem: safeQty,
          customerAttribution,
          unitState,
        });
      }
    }
  }

  return units;
}

/**
 * Aggregates active CONFIRMED / PREPARING kitchen items into variant-aware batch counts
 * for tablet KDS headers (e.g. "Margherita (Medium) ×6, Classic Fries ×9").
 */
export function aggregateBulkItemsForManager<
  TOrder extends {
    id: string;
    items: ReadonlyArray<{
      menuItemId: string;
      itemName: string;
      variantName?: string | null;
      quantity: number;
      approvedUnitsCount: number;
    }>;
  },
>(orders: ReadonlyArray<TOrder>): ManagerBulkItemSummary[] {
  const byDish = new Map<
    string,
    {
      key: string;
      menuItemId: string;
      itemName: string;
      variantName: string | null;
      displayName: string;
      totalQuantity: number;
      approvedUnits: number;
      orderIds: Set<string>;
    }
  >();

  for (const order of orders) {
    for (const item of order.items) {
      const cleanVariant = item.variantName?.trim() || null;
      const normalizedKey = `${item.menuItemId}::${item.itemName.trim().toLowerCase()}::${(cleanVariant || '').toLowerCase()}`;
      const displayName = cleanVariant ? `${item.itemName} (${cleanVariant})` : item.itemName;
      const qty = Math.max(1, Math.floor(item.quantity || 1));
      const approved = Math.min(qty, Math.max(0, item.approvedUnitsCount || 0));

      const existing = byDish.get(normalizedKey);
      if (existing) {
        existing.totalQuantity += qty;
        existing.approvedUnits += approved;
        existing.orderIds.add(order.id);
      } else {
        byDish.set(normalizedKey, {
          key: normalizedKey,
          menuItemId: item.menuItemId,
          itemName: item.itemName,
          variantName: cleanVariant,
          displayName,
          totalQuantity: qty,
          approvedUnits: approved,
          orderIds: new Set([order.id]),
        });
      }
    }
  }

  return Array.from(byDish.values())
    .map((entry) => {
      const pendingUnits = Math.max(0, entry.totalQuantity - entry.approvedUnits);
      return {
        key: entry.key,
        menuItemId: entry.menuItemId,
        itemName: entry.itemName,
        variantName: entry.variantName,
        displayName: entry.displayName,
        totalQuantity: entry.totalQuantity,
        approvedUnits: entry.approvedUnits,
        pendingUnits,
        allApproved: entry.totalQuantity > 0 && entry.approvedUnits >= entry.totalQuantity,
        orderCount: entry.orderIds.size,
      };
    })
    .sort((a, b) => {
      if (a.allApproved !== b.allApproved) {
        return a.allApproved ? 1 : -1;
      }
      return b.totalQuantity - a.totalQuantity;
    });
}

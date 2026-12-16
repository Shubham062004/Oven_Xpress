import type {
  KitchenBoardData,
  KitchenCategoryOption,
  KitchenOrderCardData,
  KitchenOrderItem,
} from './types';

/**
 * Merges active branch/system MenuCategories with any category present on live orders,
 * deduplicating by id and preserving initial display order.
 */
export function mergeKitchenCategoryOptions(
  baseCategories: ReadonlyArray<KitchenCategoryOption>,
  boardData: KitchenBoardData
): KitchenCategoryOption[] {
  const seen = new Map<string, KitchenCategoryOption>();
  for (const cat of baseCategories) {
    if (cat.id && cat.name && !seen.has(cat.id)) {
      seen.set(cat.id, cat);
    }
  }

  const allOrders = [
    ...boardData.newOrders,
    ...boardData.upcomingOrders,
    ...boardData.preparingOrders,
    ...boardData.readyOrders,
  ];

  for (const order of allOrders) {
    for (const item of order.items) {
      if (item.categoryId && item.categoryName && !seen.has(item.categoryId)) {
        seen.set(item.categoryId, {
          id: item.categoryId,
          name: item.categoryName,
        });
      }
    }
  }

  return Array.from(seen.values());
}

export function itemMatchesFoodCategory(
  item: Pick<KitchenOrderItem, 'categoryId'>,
  categoryFilter: string
): boolean {
  if (!categoryFilter || categoryFilter === 'ALL') return true;
  return item.categoryId === categoryFilter;
}

export function orderHasFoodCategory(
  order: Pick<KitchenOrderCardData, 'items'>,
  categoryFilter: string
): boolean {
  if (!categoryFilter || categoryFilter === 'ALL') return true;
  return order.items.some((item) => itemMatchesFoodCategory(item, categoryFilter));
}

/**
 * Filters a KitchenBoardData snapshot by food category (`'ALL'` or categoryId)
 * without mutating the underlying live board state.
 */
export function filterKitchenBoardByCategory(
  boardData: KitchenBoardData,
  categoryFilter: string
): KitchenBoardData {
  if (!categoryFilter || categoryFilter === 'ALL') {
    return boardData;
  }

  const newOrders = boardData.newOrders.filter((o) =>
    orderHasFoodCategory(o, categoryFilter)
  );
  const upcomingOrders = boardData.upcomingOrders.filter((o) =>
    orderHasFoodCategory(o, categoryFilter)
  );
  const preparingOrders = boardData.preparingOrders.filter((o) =>
    orderHasFoodCategory(o, categoryFilter)
  );
  const readyOrders = boardData.readyOrders.filter((o) =>
    orderHasFoodCategory(o, categoryFilter)
  );

  return {
    ...boardData,
    newOrders,
    upcomingOrders,
    preparingOrders,
    readyOrders,
    stats: {
      newOrdersCount: newOrders.length,
      upcomingOrdersCount: upcomingOrders.length,
      preparingOrdersCount: preparingOrders.length,
      readyOrdersCount: readyOrders.length,
      totalActiveCount:
        newOrders.length +
        upcomingOrders.length +
        preparingOrders.length +
        readyOrders.length,
    },
  };
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OrderStatus, OrderType } from '@prisma/client';
import {
  filterKitchenBoardByCategory,
  itemMatchesFoodCategory,
  mergeKitchenCategoryOptions,
} from '@/lib/kitchen/category-filter';
import type { KitchenBoardData, KitchenOrderCardData } from '@/lib/kitchen/types';

function makeOrder(
  id: string,
  status: OrderStatus,
  items: KitchenOrderCardData['items']
): KitchenOrderCardData {
  return {
    id,
    orderNumber: `OX-20261216-${id}`,
    branchId: 'br-1',
    branchName: 'Food Square',
    branchCode: 'FS-LPU',
    orderType: OrderType.TAKEAWAY,
    status,
    tableId: null,
    tableNumber: null,
    customerName: 'Rahul',
    deliveryNotes: null,
    notes: null,
    createdAt: '2026-12-16T10:00:00.000Z',
    scheduledFor: null,
    confirmedAt: '2026-12-16T10:00:00.000Z',
    preparingAt: status === OrderStatus.PREPARING ? '2026-12-16T10:01:00.000Z' : null,
    readyAt: null,
    elapsedMinutes: 5,
    prepMinutes: 4,
    targetPrepMinutes: 15,
    readyTimeoutMinutes: 10,
    inventoryConsumed: status !== OrderStatus.CONFIRMED,
    hasMissingRecipe: false,
    items,
  };
}

function makeItem(id: string, name: string, categoryId: string, categoryName: string) {
  return {
    id,
    menuItemId: `menu-${id}`,
    itemName: name,
    categoryId,
    categoryName,
    quantity: 1,
    notes: null,
    preparationTimeMinutes: 12,
    hasRecipe: true,
    prepState: 'PENDING' as const,
    prepCheckedAt: null,
    prepCheckCount: 0,
    unitStates: [
      {
        unitIndex: 1,
        prepState: 'PENDING' as const,
        prepCheckedAt: null,
        checkedByName: null,
      },
    ],
    approvedUnitsCount: 0,
    allUnitsApproved: false,
  };
}

describe('Kitchen KDS food category filter', () => {
  const pizzaOnlyOrder = makeOrder('001', OrderStatus.CONFIRMED, [
    makeItem('i1', 'Margherita Pizza', 'cat-pizza', 'Pizzas'),
  ]);
  const mixedOrder = makeOrder('002', OrderStatus.PREPARING, [
    makeItem('i2', 'Farmhouse Pizza', 'cat-pizza', 'Pizzas'),
    makeItem('i3', 'Classic Veg Burger', 'cat-burger', 'Burgers'),
  ]);
  const burgerOnlyOrder = makeOrder('003', OrderStatus.READY, [
    makeItem('i4', 'Paneer Tikka Burger', 'cat-burger', 'Burgers'),
  ]);

  const board: KitchenBoardData = {
    newOrders: [pizzaOnlyOrder],
    upcomingOrders: [],
    preparingOrders: [mixedOrder],
    readyOrders: [burgerOnlyOrder],
    stats: {
      newOrdersCount: 1,
      upcomingOrdersCount: 0,
      preparingOrdersCount: 1,
      readyOrdersCount: 1,
      totalActiveCount: 3,
    },
    lastSyncedAt: '2026-12-16T10:05:00.000Z',
  };

  it('merges active DB categories and live order categories without duplicates', () => {
    const merged = mergeKitchenCategoryOptions(
      [
        { id: 'cat-pizza', name: 'Pizzas' },
        { id: 'cat-drinks', name: 'Beverages' },
      ],
      board
    );
    assert.deepEqual(
      merged.map((c) => c.name),
      ['Pizzas', 'Beverages', 'Burgers']
    );
  });

  it('filters board columns and individual items accurately by food category', () => {
    const pizzaBoard = filterKitchenBoardByCategory(board, 'cat-pizza');
    assert.equal(pizzaBoard.newOrders.length, 1);
    assert.equal(pizzaBoard.preparingOrders.length, 1);
    assert.equal(pizzaBoard.readyOrders.length, 0);
    assert.equal(pizzaBoard.stats.totalActiveCount, 2);

    const burgerBoard = filterKitchenBoardByCategory(board, 'cat-burger');
    assert.equal(burgerBoard.newOrders.length, 0);
    assert.equal(burgerBoard.preparingOrders.length, 1);
    assert.equal(burgerBoard.readyOrders.length, 1);
    assert.equal(burgerBoard.stats.totalActiveCount, 2);

    assert.equal(
      mixedOrder.items.filter((it) => itemMatchesFoodCategory(it, 'cat-burger')).length,
      1
    );
    assert.equal(filterKitchenBoardByCategory(board, 'ALL').stats.totalActiveCount, 3);
  });
});

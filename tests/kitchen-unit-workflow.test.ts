import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateBulkItemsForManager,
  areAllOrderItemsApprovedGreen,
  buildOrderItemUnitStates,
  expandOrderItemsToUnitsForStaff,
  getOrderUnitApprovalProgress,
} from '@/lib/kitchen/unit-utils';

describe('Kitchen per-unit staff view, manager bulk view, and all-green Ready gating', () => {
  it('tracks individual unit approvals per quantity and triggers all-green only when every unit is ready', () => {
    const burgerItemId = 'item_burger';
    const pizzaItemId = 'item_pizza';

    // Staff approves Burger unit #1 only (Burger qty = 2, Pizza qty = 1)
    const afterBurger1Logs = [
      {
        metadata: { orderItemId: burgerItemId, unitIndex: 1, state: 'READY', checkedBy: 'Staff 201' },
        createdAt: '2026-12-16T09:01:00.000Z',
        performedBy: 'Staff 201',
      },
    ];

    const burgerAfter1 = buildOrderItemUnitStates({
      orderItemId: burgerItemId,
      quantity: 2,
      logsNewestFirst: afterBurger1Logs,
    });
    const pizzaPending = buildOrderItemUnitStates({
      orderItemId: pizzaItemId,
      quantity: 1,
      logsNewestFirst: afterBurger1Logs,
    });

    assert.equal(burgerAfter1.approvedUnitsCount, 1);
    assert.equal(burgerAfter1.allUnitsApproved, false);
    assert.equal(burgerAfter1.aggregatePrepState, 'PENDING');
    assert.equal(pizzaPending.approvedUnitsCount, 0);
    assert.equal(
      areAllOrderItemsApprovedGreen([
        { id: burgerItemId, quantity: 2, unitStates: burgerAfter1.unitStates },
        { id: pizzaItemId, quantity: 1, unitStates: pizzaPending.unitStates },
      ]),
      false
    );

    // Staff approves Burger unit #2 -> Burger bulk item becomes ALL GREEN (2/2), order still waiting on Pizza
    const afterBurger2Logs = [
      {
        metadata: { orderItemId: burgerItemId, unitIndex: 2, state: 'READY', checkedBy: 'Staff 201' },
        createdAt: '2026-12-16T09:02:00.000Z',
        performedBy: 'Staff 201',
      },
      ...afterBurger1Logs,
    ];
    const burgerAfter2 = buildOrderItemUnitStates({
      orderItemId: burgerItemId,
      quantity: 2,
      logsNewestFirst: afterBurger2Logs,
    });
    assert.equal(burgerAfter2.approvedUnitsCount, 2);
    assert.equal(burgerAfter2.allUnitsApproved, true);
    assert.equal(burgerAfter2.aggregatePrepState, 'READY');
    assert.equal(
      areAllOrderItemsApprovedGreen([
        { id: burgerItemId, quantity: 2, unitStates: burgerAfter2.unitStates },
        { id: pizzaItemId, quantity: 1, unitStates: pizzaPending.unitStates },
      ]),
      false
    );

    // Staff approves Pizza -> ALL items green -> ready to serve!
    const allLogs = [
      {
        metadata: { orderItemId: pizzaItemId, unitIndex: 1, state: 'READY', checkedBy: 'Staff 202' },
        createdAt: '2026-12-16T09:03:00.000Z',
        performedBy: 'Staff 202',
      },
      ...afterBurger2Logs,
    ];
    const pizzaAfter = buildOrderItemUnitStates({
      orderItemId: pizzaItemId,
      quantity: 1,
      logsNewestFirst: allLogs,
    });

    const allItems = [
      { id: burgerItemId, quantity: 2, unitStates: burgerAfter2.unitStates },
      { id: pizzaItemId, quantity: 1, unitStates: pizzaAfter.unitStates },
    ];
    assert.equal(areAllOrderItemsApprovedGreen(allItems), true);
    assert.deepEqual(getOrderUnitApprovalProgress(allItems), {
      approvedUnits: 3,
      totalUnits: 3,
      allApproved: true,
    });
  });

  it('expands 2 burgers + 1 pizza separately for staff ("burger by user, burger by user, pizza by user") and aggregates bulk for manager', () => {
    const burgerState = buildOrderItemUnitStates({
      orderItemId: 'i_burger',
      quantity: 2,
      logsNewestFirst: [
        {
          metadata: { orderItemId: 'i_burger', unitIndex: 1, state: 'READY', checkedBy: 'Staff 1' },
          createdAt: '2026-12-16T09:01:00.000Z',
        },
      ],
    });
    const pizzaState = buildOrderItemUnitStates({
      orderItemId: 'i_pizza',
      quantity: 1,
      logsNewestFirst: [
        {
          metadata: { orderItemId: 'i_pizza', unitIndex: 1, state: 'READY', checkedBy: 'Staff 2' },
          createdAt: '2026-12-16T09:02:00.000Z',
        },
      ],
    });

    const orders = [
      {
        id: 'ord_1',
        orderNumber: 'OX-20261216-0001',
        customerName: 'Rahul',
        tableNumber: null,
        items: [
          {
            id: 'i_burger',
            menuItemId: 'm_burger',
            itemName: 'Veg Burger',
            quantity: 2,
            approvedUnitsCount: burgerState.approvedUnitsCount,
            unitStates: burgerState.unitStates,
          },
          {
            id: 'i_pizza',
            menuItemId: 'm_pizza',
            itemName: 'Margherita Pizza',
            quantity: 1,
            approvedUnitsCount: pizzaState.approvedUnitsCount,
            unitStates: pizzaState.unitStates,
          },
        ],
      },
    ];

    const expanded = expandOrderItemsToUnitsForStaff(orders);
    assert.equal(expanded.length, 3);
    assert.equal(expanded[0].item.itemName, 'Veg Burger');
    assert.equal(expanded[0].unitIndex, 1);
    assert.equal(expanded[0].totalUnitsOfItem, 2);
    assert.equal(expanded[0].customerAttribution, 'Rahul');
    assert.equal(expanded[0].unitState.prepState, 'READY');

    assert.equal(expanded[1].item.itemName, 'Veg Burger');
    assert.equal(expanded[1].unitIndex, 2);
    assert.equal(expanded[1].customerAttribution, 'Rahul');
    assert.equal(expanded[1].unitState.prepState, 'PENDING');

    assert.equal(expanded[2].item.itemName, 'Margherita Pizza');
    assert.equal(expanded[2].unitIndex, 1);
    assert.equal(expanded[2].totalUnitsOfItem, 1);
    assert.equal(expanded[2].customerAttribution, 'Rahul');
    assert.equal(expanded[2].unitState.prepState, 'READY');

    // Manager bulk summary shows totals grouped in bulk
    const bulkSummary = aggregateBulkItemsForManager(orders);
    assert.equal(bulkSummary.length, 2);
    const burgerBulk = bulkSummary.find((b) => b.menuItemId === 'm_burger');
    const pizzaBulk = bulkSummary.find((b) => b.menuItemId === 'm_pizza');
    assert.equal(burgerBulk?.totalQuantity, 2);
    assert.equal(burgerBulk?.approvedUnits, 1);
    assert.equal(burgerBulk?.allApproved, false);
    assert.equal(pizzaBulk?.totalQuantity, 1);
    assert.equal(pizzaBulk?.approvedUnits, 1);
    assert.equal(pizzaBulk?.allApproved, true);
  });
});

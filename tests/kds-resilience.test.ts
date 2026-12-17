import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectActiveOrderIds,
  detectMissedOrdersOnReconnect,
  getAllOpenOrdersForKot,
  getKdsBackoffSeconds,
} from '../src/lib/kitchen/kds-resilience';
import type { KitchenBoardData, KitchenOrderCardData } from '../src/lib/kitchen/types';

function makeOrder(id: string, orderNumber: string, createdAtIso: string): KitchenOrderCardData {
  return {
    id,
    orderNumber,
    branchId: 'branch-1',
    branchName: 'Food Square',
    branchCode: 'FS-LPU',
    orderType: 'TAKEAWAY',
    status: 'CONFIRMED',
    customerName: 'Student',
    customerPhone: '9876543210',
    tableNumber: null,
    deliveryAddress: null,
    deliveryNotes: null,
    notes: null,
    scheduledFor: null,
    createdAt: createdAtIso,
    confirmedAt: createdAtIso,
    preparingAt: null,
    readyAt: null,
    inventoryConsumed: false,
    prepMinutes: 15,
    targetPrepMinutes: 15,
    readyTimeoutMinutes: 10,
    pendingCancellationRequest: null,
    items: [],
  };
}

function makeBoard(overrides?: Partial<KitchenBoardData>): KitchenBoardData {
  return {
    upcomingOrders: [],
    newOrders: [],
    preparingOrders: [],
    readyOrders: [],
    stats: {
      upcomingOrdersCount: 0,
      newOrdersCount: 0,
      preparingOrdersCount: 0,
      readyOrdersCount: 0,
      completedTodayCount: 0,
    },
    ...overrides,
  };
}

test('getKdsBackoffSeconds backs off 5s -> 10s -> 20s -> 30s capped', () => {
  assert.equal(getKdsBackoffSeconds(0), 5);
  assert.equal(getKdsBackoffSeconds(1), 10);
  assert.equal(getKdsBackoffSeconds(2), 20);
  assert.equal(getKdsBackoffSeconds(3), 30);
  assert.equal(getKdsBackoffSeconds(6), 30);
});

test('detectMissedOrdersOnReconnect finds orders added during an outage', () => {
  const before = makeBoard({
    newOrders: [makeOrder('o1', 'OX-101', '2026-12-17T06:00:00Z')],
    preparingOrders: [makeOrder('o2', 'OX-102', '2026-12-17T05:55:00Z')],
  });
  const known = collectActiveOrderIds(before);

  const after = makeBoard({
    newOrders: [
      makeOrder('o1', 'OX-101', '2026-12-17T06:00:00Z'),
      makeOrder('o3', 'OX-103', '2026-12-17T06:02:00Z'),
    ],
    preparingOrders: [makeOrder('o2', 'OX-102', '2026-12-17T05:55:00Z')],
    readyOrders: [makeOrder('o4', 'OX-104', '2026-12-17T06:01:00Z')],
  });

  const missed = detectMissedOrdersOnReconnect(known, after);
  assert.deepEqual(
    missed.map((m) => m.id),
    ['o3', 'o4']
  );
});

test('getAllOpenOrdersForKot returns active NEW/PREPARING/READY orders sorted oldest-first', () => {
  const board = makeBoard({
    readyOrders: [makeOrder('o3', 'OX-103', '2026-12-17T06:05:00Z')],
    newOrders: [makeOrder('o2', 'OX-102', '2026-12-17T06:02:00Z')],
    preparingOrders: [makeOrder('o1', 'OX-101', '2026-12-17T05:59:00Z')],
    upcomingOrders: [makeOrder('o0', 'OX-100', '2026-12-17T07:00:00Z')],
  });

  const open = getAllOpenOrdersForKot(board);
  assert.deepEqual(
    open.map((o) => o.orderNumber),
    ['OX-101', 'OX-102', 'OX-103']
  );
});

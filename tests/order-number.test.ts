import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOrderNumberDateKeyIST,
  formatSequentialOrderNumber,
  generateOrderNumber,
  type OrderNumberTxClient,
} from '../src/lib/orders/order-number';

describe('Shared sequential order-number generator (OX-YYYYMMDD-NNNN)', () => {
  it('formats IST dates and padded sequences deterministically', () => {
    // 2026-12-09T20:00:00Z is 2026-12-10 01:30 IST -> 20261210
    assert.equal(
      formatOrderNumberDateKeyIST(new Date('2026-12-09T20:00:00.000Z')),
      '20261210'
    );
    assert.equal(formatSequentialOrderNumber('20261210', 1), 'OX-20261210-0001');
    assert.equal(formatSequentialOrderNumber('20261210', 42), 'OX-20261210-0042');
    assert.equal(formatSequentialOrderNumber('20261210', 10005), 'OX-20261210-10005');
  });

  it('produces strictly unique monotonic sequences under concurrent calls guarded by advisory lock', async () => {
    const insertedOrders: Array<{ orderNumber: string }> = [];
    let lockQueue: Promise<void> = Promise.resolve();
    const fixedNow = new Date('2026-12-09T08:00:00.000Z'); // 2026-12-09 13:30 IST

    const runSerializedAttempt = async (branchId: string) => {
      let releaseLock!: () => void;
      const myTurn = lockQueue;
      lockQueue = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      const tx: OrderNumberTxClient = {
        $executeRaw: (async () => {
          await myTurn;
          return 1;
        }) as unknown as OrderNumberTxClient['$executeRaw'],
        order: {
          findMany: async ({ where }) => {
            await new Promise((r) => setTimeout(r, 2));
            return insertedOrders.filter((o) =>
              o.orderNumber.startsWith(where.orderNumber.startsWith)
            );
          },
        },
      };

      try {
        const orderNumber = await generateOrderNumber(tx, branchId, fixedNow);
        insertedOrders.push({ orderNumber });
        return orderNumber;
      } finally {
        releaseLock();
      }
    };

    const results = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        runSerializedAttempt(idx % 2 === 0 ? 'branch-fs-lpu' : 'branch-law-gate')
      )
    );

    assert.equal(new Set(results).size, 12);
    assert.equal(results[0], 'OX-20261209-0001');
    assert.equal(results[11], 'OX-20261209-0012');
  });
});

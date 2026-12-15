import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  enumerateISTDateStrings,
  formatDateIST,
  formatTimeIST,
  getISTDayBoundsUTC,
  getISTHour,
  shiftISTDateStr,
} from '../src/lib/reports/ist-date-utils';
import {
  PLACED_ORDER_STATUSES,
  REVENUE_ORDER_STATUSES,
  formatDateLocal,
  parseDateRange,
} from '../src/lib/reports/constants';

describe('IST date utilities for Owner/Manager/Staff dashboards & reports', () => {
  it('computes calendar dates and hours strictly in Asia/Kolkata regardless of host timezone', () => {
    // 2026-12-15T19:00:00Z = 2026-12-16 00:30 IST (already next day in India)
    const afterMidnightIST = new Date('2026-12-15T19:00:00.000Z');
    assert.equal(formatDateIST(afterMidnightIST), '2026-12-16');
    assert.equal(getISTHour(afterMidnightIST), 0);

    // 2026-12-15T04:00:00Z = 2026-12-15 09:30 IST (morning campus opening hour)
    const morningIST = new Date('2026-12-15T04:00:00.000Z');
    assert.equal(formatDateIST(morningIST), '2026-12-15');
    assert.equal(getISTHour(morningIST), 9);

    // 2026-12-15T18:29:59.999Z = 2026-12-15 23:59:59.999 IST
    const endOfDayIST = new Date('2026-12-15T18:29:59.999Z');
    assert.equal(formatDateIST(endOfDayIST), '2026-12-15');
    assert.equal(getISTHour(endOfDayIST), 23);

    assert.match(formatTimeIST(morningIST), /09:30/i);
  });

  it('produces exact UTC day bounds for an IST calendar day', () => {
    const bounds = getISTDayBoundsUTC('2026-12-15');
    assert.equal(bounds.startDateTime.toISOString(), '2026-12-14T18:30:00.000Z');
    assert.equal(bounds.endDateTime.toISOString(), '2026-12-15T18:29:59.999Z');
  });

  it('shifts and enumerates IST calendar date strings across month and year boundaries', () => {
    assert.equal(shiftISTDateStr('2026-12-31', 1), '2027-01-01');
    assert.equal(shiftISTDateStr('2026-12-01', -1), '2026-11-30');
    assert.deepEqual(enumerateISTDateStrings('2026-12-30', '2027-01-02'), [
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });
});

describe('Placed order status taxonomy & IST report date parsing', () => {
  it('includes CONFIRMED, PREPARING, READY, COMPLETED, and REFUNDED in PLACED_ORDER_STATUSES', () => {
    const statuses: readonly string[] = PLACED_ORDER_STATUSES;
    assert.ok(statuses.includes('CONFIRMED'));
    assert.ok(statuses.includes('PREPARING'));
    assert.ok(statuses.includes('READY'));
    assert.ok(statuses.includes('COMPLETED'));
    assert.ok(statuses.includes('REFUNDED'));
    assert.equal(statuses.includes('PENDING'), false);
    assert.equal(statuses.includes('CANCELLED'), false);

    // Settled revenue constant remains strictly COMPLETED + REFUNDED
    assert.deepEqual([...REVENUE_ORDER_STATUSES], ['COMPLETED', 'REFUNDED']);
  });

  it('parses report custom ranges using IST bounds and formats dates in IST', () => {
    const { startDateTime, endDateTime } = parseDateRange({
      startDate: '2026-12-15',
      endDate: '2026-12-15',
    });
    assert.equal(startDateTime.toISOString(), '2026-12-14T18:30:00.000Z');
    assert.equal(endDateTime.toISOString(), '2026-12-15T18:29:59.999Z');
    assert.equal(formatDateLocal(new Date('2026-12-15T19:00:00.000Z')), '2026-12-16');
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getNextOpeningIsoIST,
  isBranchCurrentlyOpen,
  roundUpToNext15MinSlotIST,
  validateScheduledForIST,
} from '../src/lib/customer/branch-utils';
import { isScheduledOrderReadyForKitchen } from '../src/lib/kitchen/schedule-utils';

describe('Pure IST timezone & scheduling correctness', () => {
  it('computes getNextOpeningIsoIST consistently across midnight wraparound and closing time', () => {
    // 2026-12-31T20:00:00Z = 2027-01-01 01:30:00 IST (after midnight in India, before Dec 31 close on US clocks!)
    const afterMidnightIST = new Date('2026-12-31T20:00:00.000Z');
    assert.equal(
      getNextOpeningIsoIST('11:00', afterMidnightIST),
      '2027-01-01T05:30:00.000Z' // 2027-01-01 11:00:00 +05:30
    );

    // 2026-12-09T05:29:00Z = 10:59 IST -> opens same IST day at 11:00 IST
    const beforeOpenIST = new Date('2026-12-09T05:29:00.000Z');
    assert.equal(
      getNextOpeningIsoIST('11:00', beforeOpenIST),
      '2026-12-09T05:30:00.000Z'
    );

    // 2026-12-09T17:30:00Z = 23:00 IST (closing time) -> next opening tomorrow 11:00 IST
    const atClosingIST = new Date('2026-12-09T17:30:00.000Z');
    assert.equal(
      getNextOpeningIsoIST('11:00', atClosingIST),
      '2026-12-10T05:30:00.000Z'
    );
  });

  it('checks branch open/close boundaries in IST cleanly', () => {
    // 11:00 IST -> open
    assert.equal(
      isBranchCurrentlyOpen('11:00', '23:00', new Date('2026-12-09T05:30:00.000Z')),
      true
    );
    // 23:00 IST -> closed
    assert.equal(
      isBranchCurrentlyOpen('11:00', '23:00', new Date('2026-12-09T17:30:00.000Z')),
      false
    );
  });

  it('validates scheduledFor: future, <=24h, 15-min IST slot, inside branch hours', () => {
    // 12:05 IST reference
    const now = new Date('2026-12-09T06:35:00.000Z');

    // Valid: 14:15 IST (08:45Z)
    const ok = validateScheduledForIST('2026-12-09T08:45:00.000Z', '11:00', '23:00', now);
    assert.equal(ok.valid, true);

    // Invalid: not in future
    const past = validateScheduledForIST('2026-12-09T06:30:00.000Z', '11:00', '23:00', now);
    assert.equal(past.valid, false);

    // Invalid: off 15-min slot (14:20 IST)
    const offSlot = validateScheduledForIST('2026-12-09T08:50:00.000Z', '11:00', '23:00', now);
    assert.equal(offSlot.valid, false);

    // Invalid: > 24 hours ahead (tomorrow 13:00 IST)
    const tooFar = validateScheduledForIST('2026-12-10T07:30:00.000Z', '11:00', '23:00', now);
    assert.equal(tooFar.valid, false);

    // Invalid: outside operating hours (09:00 IST tomorrow)
    const closedHour = validateScheduledForIST('2026-12-10T03:30:00.000Z', '11:00', '23:00', now);
    assert.equal(closedHour.valid, false);
  });

  it('snaps roundUpToNext15MinSlotIST onto valid 15-min slot boundaries', () => {
    const now = new Date('2026-12-09T06:32:10.000Z'); // 12:02:10 IST
    const snapped = roundUpToNext15MinSlotIST(now, 30); // >= 12:32:10 IST -> 12:45 IST (07:15Z)
    assert.equal(snapped, '2026-12-09T07:15:00.000Z');
  });

  it('promotes scheduled orders to Kitchen New column at scheduledFor - prep - 5 min', () => {
    const slot = new Date('2026-12-09T08:30:00.000Z'); // 14:00 IST
    // prep = 15 + buffer 5 => promote at 13:40 IST (08:10Z)
    assert.equal(
      isScheduledOrderReadyForKitchen(slot, 15, new Date('2026-12-09T08:09:59.000Z')),
      false
    );
    assert.equal(
      isScheduledOrderReadyForKitchen(slot, 15, new Date('2026-12-09T08:10:00.000Z')),
      true
    );
    // ASAP orders are always ready immediately
    assert.equal(isScheduledOrderReadyForKitchen(null, 15, new Date()), true);
  });
});

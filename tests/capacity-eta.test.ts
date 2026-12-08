import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCheckoutSlotsIST,
  calculateSurgeAddedMinutes,
  computeBranchLiveEtaInfo,
  getSlotWindowUTC,
} from '@/lib/customer/capacity-utils';
import { validateScheduledForIST } from '@/lib/customer/branch-utils';

test('calculateSurgeAddedMinutes adds surge increments above half capacity', () => {
  assert.equal(calculateSurgeAddedMinutes(4, 15, 5), 0);
  assert.equal(calculateSurgeAddedMinutes(7, 15, 5), 0);
  // max=15 => halfCap=7; 12 active => floor((12-7)/5)*5 = 5
  assert.equal(calculateSurgeAddedMinutes(12, 15, 5), 5);
  // 17 active => floor((17-7)/5)*5 = 10
  assert.equal(calculateSurgeAddedMinutes(17, 15, 5), 10);
});

test('computeBranchLiveEtaInfo flags full ASAP capacity and returns live ETA', () => {
  const info = computeBranchLiveEtaInfo({
    activeOrderCount: 15,
    estimatedPickupMinutes: 15,
    estimatedDeliveryMinutes: 30,
    maxConcurrentOrders: 15,
    surgeExtraMinutesPerOrders: 5,
    slotLengthMinutes: 15,
  });

  assert.equal(info.asapIsFull, true);
  assert.equal(info.asapRemaining, 0);
  assert.equal(info.surgeAddedMinutes, 5);
  assert.equal(info.livePickupEtaMinutes, 20);
  assert.equal(info.liveDeliveryEtaMinutes, 35);
});

test('buildCheckoutSlotsIST builds Today & Tomorrow IST slots and marks full buckets', () => {
  // 2026-12-09 14:10 IST = 2026-12-09T08:40:00.000Z
  const ref = new Date('2026-12-09T08:40:00.000Z');
  // 14:45 IST today = 2026-12-09T09:15:00.000Z
  const fullBucketIso = '2026-12-09T09:15:00.000Z';

  const slots = buildCheckoutSlotsIST({
    referenceDate: ref,
    openingTime: '11:00',
    closingTime: '23:00',
    slotLengthMinutes: 15,
    maxConcurrentOrders: 3,
    slotCountsByBucketIso: {
      [fullBucketIso]: 3,
    },
  });

  assert.ok(slots.length > 0);
  assert.ok(slots.some((s) => s.dayLabel === 'Today'));
  assert.ok(slots.some((s) => s.dayLabel === 'Tomorrow'));

  const targetFullSlot = slots.find((s) => s.iso === fullBucketIso);
  assert.ok(targetFullSlot);
  assert.equal(targetFullSlot.isFull, true);
  assert.equal(targetFullSlot.remaining, 0);

  for (const s of slots) {
    const check = validateScheduledForIST(s.iso, '11:00', '23:00', ref, 15);
    assert.equal(check.valid, true, `Expected slot ${s.iso} (${s.dayLabel} ${s.timeLabel}) to validate`);
  }
});

test('getSlotWindowUTC aligns consistently on IST boundaries', () => {
  const sample = new Date('2026-12-09T09:15:00.000Z'); // 14:45 IST
  const win = getSlotWindowUTC(sample, 15);
  assert.equal(win.bucketKey, '2026-12-09T09:15:00.000Z');
  assert.equal(win.endUtc.getTime() - win.startUtc.getTime(), 15 * 60_000);
});

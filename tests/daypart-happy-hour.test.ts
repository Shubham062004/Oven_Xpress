import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateItemScheduleAndHappyHour,
  isTimeWindowActive,
  resolveHappyHourVsCouponStacking,
  type HappyHourRuleDef,
  type MenuScheduleRule,
} from '../src/lib/menu/schedule-core';

// Helper: build UTC Date from IST string "YYYY-MM-DDTHH:mm:00+05:30"
function ist(isoNoZone: string): Date {
  return new Date(`${isoNoZone}:00+05:30`);
}

test('isTimeWindowActive handles same-day and midnight-crossing IST windows accurately', () => {
  // Overnight late-night window: Friday (5) & Saturday (6) 22:00 -> 02:00 IST
  const lateNight = {
    daysOfWeek: [5, 6],
    startTime: '22:00',
    endTime: '02:00',
    timezone: 'Asia/Kolkata',
    isActive: true,
  };

  // Friday 23:30 IST (2026-12-18 is Friday) -> active
  assert.equal(isTimeWindowActive(lateNight, ist('2026-12-18T23:30')), true);
  // Saturday 01:15 IST (crossed midnight from Friday's shift) -> active
  assert.equal(isTimeWindowActive(lateNight, ist('2026-12-19T01:15')), true);
  // Saturday 02:00 IST (exact end boundary) -> closed
  assert.equal(isTimeWindowActive(lateNight, ist('2026-12-19T02:00')), false);
  // Friday 14:00 IST -> closed
  assert.equal(isTimeWindowActive(lateNight, ist('2026-12-18T14:00')), false);
  // Monday 01:15 IST (crossed midnight from Sunday=0 which is NOT enabled) -> closed
  assert.equal(isTimeWindowActive(lateNight, ist('2026-12-21T01:15')), false);
});

test('evaluateItemScheduleAndHappyHour blocks out-of-window daypart dishes & applies Happy Hour discount', () => {
  const breakfastSchedule: MenuScheduleRule = {
    id: 'sch-1',
    branchId: 'b1',
    name: 'Campus Breakfast',
    daysOfWeek: [1, 2, 3, 4, 5],
    startTime: '07:30',
    endTime: '11:00',
    timezone: 'Asia/Kolkata',
    categoryIds: ['cat-bf'],
    menuItemIds: [],
    isActive: true,
  };

  const hhRule: HappyHourRuleDef = {
    id: 'hh-1',
    branchId: 'b1',
    name: 'Afternoon Chiller Hour',
    daysOfWeek: [1, 2, 3, 4, 5],
    startTime: '15:00',
    endTime: '17:00',
    timezone: 'Asia/Kolkata',
    discountType: 'PERCENTAGE',
    discountValue: 25,
    categoryIds: ['cat-bev'],
    menuItemIds: [],
    stackWithCoupons: false,
    isActive: true,
  };

  // Morning 09:00 IST: breakfast dish allowed, all-day beverage at full price
  const morningBf = evaluateItemScheduleAndHappyHour({
    item: { id: 'i1', name: 'Egg Bun', categoryId: 'cat-bf', price: 80 },
    schedules: [breakfastSchedule],
    happyHourRules: [hhRule],
    daypartEnabled: true,
    happyHourEnabled: true,
    now: ist('2026-12-18T09:00'),
  });
  assert.equal(morningBf.isAvailableInDaypart, true);
  assert.equal(morningBf.happyHourPrice, 80);

  // Afternoon 15:30 IST: breakfast dish blocked; beverage gets 25% off
  const afternoonBf = evaluateItemScheduleAndHappyHour({
    item: { id: 'i1', name: 'Egg Bun', categoryId: 'cat-bf', price: 80 },
    schedules: [breakfastSchedule],
    happyHourRules: [hhRule],
    daypartEnabled: true,
    happyHourEnabled: true,
    now: ist('2026-12-18T15:30'),
  });
  assert.equal(afternoonBf.isAvailableInDaypart, false);
  assert.ok(afternoonBf.daypartUnavailableReason?.includes('Campus Breakfast'));

  const afternoonBev = evaluateItemScheduleAndHappyHour({
    item: { id: 'i2', name: 'Cold Coffee', categoryId: 'cat-bev', price: 120 },
    schedules: [breakfastSchedule],
    happyHourRules: [hhRule],
    daypartEnabled: true,
    happyHourEnabled: true,
    now: ist('2026-12-18T15:30'),
  });
  assert.equal(afternoonBev.isAvailableInDaypart, true);
  assert.equal(afternoonBev.happyHourDiscountPerUnit, 30);
  assert.equal(afternoonBev.happyHourPrice, 90);
});

test('resolveHappyHourVsCouponStacking prevents double-discounting unless explicitly allowed', () => {
  // Happy Hour saves ₹60, coupon saves ₹40, stack=false -> Happy Hour wins alone
  const hhWins = resolveHappyHourVsCouponStacking({
    happyHourTotalDiscount: 60,
    couponDiscount: 40,
    allowStacking: false,
  });
  assert.equal(hhWins.appliedHappyHourDiscount, 60);
  assert.equal(hhWins.appliedCouponDiscount, 0);

  // Coupon saves ₹80, Happy Hour saves ₹50, stack=false -> Coupon wins alone
  const couponWins = resolveHappyHourVsCouponStacking({
    happyHourTotalDiscount: 50,
    couponDiscount: 80,
    allowStacking: false,
  });
  assert.equal(couponWins.appliedHappyHourDiscount, 0);
  assert.equal(couponWins.appliedCouponDiscount, 80);

  // Stack allowed -> both combine
  const stacked = resolveHappyHourVsCouponStacking({
    happyHourTotalDiscount: 50,
    couponDiscount: 80,
    allowStacking: true,
  });
  assert.equal(stacked.appliedHappyHourDiscount, 50);
  assert.equal(stacked.appliedCouponDiscount, 80);
});

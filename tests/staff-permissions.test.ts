import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OrderStatus } from '@prisma/client';
import {
  PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  STAFF_RESTRICTED_PERMISSIONS,
  filterEffectiveRolePermissions,
} from '@/lib/permissions/definitions';
import { ROLE_ALLOWED_SUBPATHS, getRoleNavItems, mainNavItems } from '@/config/navigation';
import {
  calculateSelfAttendanceMetricsIST,
  combineISTDateAndTime,
  computeLiveAttendanceDurations,
  formatDurationWithSeconds,
  formatWorkedDuration,
  parseISTCalendarDate,
  validateSelfCheckInEligibility,
  validateSelfCheckOutEligibility,
  validateSelfLunchInEligibility,
  validateSelfLunchOutEligibility,
} from '@/lib/attendance/self-utils';
import {
  computeMonthlyAttendanceStats,
  computePersonalKitchenPerformance,
  getIstCurrentAndPrevMonthRanges,
  getYesterdayIST,
} from '@/lib/reports/staff-performance-utils';

describe('Staff navigation, kitchen focus, and self-attendance controls', () => {
  it('removes orders, attendance admin, inventory, expenses, and customers from staff subpaths and sidebar', () => {
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('orders'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('attendance'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('inventory'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('expenses'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('customers'), false);

    const staffNav = getRoleNavItems('STAFF', mainNavItems);
    const navLabels = staffNav.map((item) => item.label);
    assert.equal(navLabels.includes('Orders'), false);
    assert.equal(navLabels.includes('Attendance'), false);
    assert.equal(navLabels.includes('Inventory'), false);
    assert.equal(navLabels.includes('Expenses'), false);
    assert.equal(navLabels.includes('Customers'), false);

    // Core kitchen, dashboard, bug-reports, and profile workflows remain available
    assert.equal(navLabels.includes('Dashboard'), true);
    assert.equal(navLabels.includes('Kitchen'), true);
    assert.equal(navLabels.includes('Bug Reports'), true);
    assert.equal(navLabels.includes('Profile'), true);

    assert.equal(staffNav.find((item) => item.label === 'Kitchen')?.href, '/staff/kitchen');
    assert.equal(staffNav.find((item) => item.label === 'Profile')?.href, '/staff/profile');
  });

  it('strips ORDER_*, inventory, expense, and customer permissions for STAFF while preserving kitchen completion', () => {
    const staffDefaults = new Set<string>(DEFAULT_ROLE_PERMISSIONS.STAFF);
    for (const restricted of STAFF_RESTRICTED_PERMISSIONS) {
      assert.equal(staffDefaults.has(restricted), false);
    }
    assert.equal(staffDefaults.has(PERMISSIONS.KITCHEN_READ), true);
    assert.equal(staffDefaults.has(PERMISSIONS.KITCHEN_START), true);
    assert.equal(staffDefaults.has(PERMISSIONS.KITCHEN_READY), true);
    assert.equal(staffDefaults.has(PERMISSIONS.KITCHEN_COMPLETE), true);

    // Legacy RolePermission DB rows containing ORDER_* or restricted codes are stripped for STAFF,
    // and KITCHEN_COMPLETE is ensured automatically when KITCHEN_START/READY is present.
    const filteredForStaff = filterEffectiveRolePermissions('STAFF', [
      PERMISSIONS.ORDER_READ,
      PERMISSIONS.ORDER_CREATE,
      PERMISSIONS.ORDER_STATUS,
      PERMISSIONS.REPORT_ORDERS_READ,
      PERMISSIONS.KITCHEN_READ,
      PERMISSIONS.KITCHEN_START,
      PERMISSIONS.KITCHEN_READY,
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.EXPENSE_READ,
      PERMISSIONS.CUSTOMER_READ,
    ]);
    assert.deepEqual(filteredForStaff, [
      PERMISSIONS.KITCHEN_READ,
      PERMISSIONS.KITCHEN_START,
      PERMISSIONS.KITCHEN_READY,
      PERMISSIONS.KITCHEN_COMPLETE,
    ]);

    // Read-only kitchen inspection alone does not silently grant KITCHEN_COMPLETE
    assert.deepEqual(
      filterEffectiveRolePermissions('STAFF', [PERMISSIONS.KITCHEN_READ]),
      [PERMISSIONS.KITCHEN_READ]
    );

    // OWNER and MANAGER retain order & admin permissions
    const filteredForManager = filterEffectiveRolePermissions('MANAGER', [
      PERMISSIONS.ORDER_READ,
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.EXPENSE_READ,
      PERMISSIONS.CUSTOMER_READ,
    ]);
    assert.deepEqual(filteredForManager, [
      PERMISSIONS.ORDER_READ,
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.EXPENSE_READ,
      PERMISSIONS.CUSTOMER_READ,
    ]);
  });

  it('computes IST 4-punch attendance (morning, lunch out/in, night out) and live KPI durations', () => {
    const calDate = parseISTCalendarDate('2026-12-16');
    assert.equal(calDate.toISOString(), '2026-12-16T00:00:00.000Z');

    // 09:00 IST is 03:30 UTC
    const shiftStartUtc = combineISTDateAndTime('2026-12-16', '09:00');
    assert.equal(shiftStartUtc.toISOString(), '2026-12-16T03:30:00.000Z');

    const checkIn = combineISTDateAndTime('2026-12-16', '09:20');
    const lunchOut = combineISTDateAndTime('2026-12-16', '13:30');
    const lunchIn = combineISTDateAndTime('2026-12-16', '14:15'); // 45m lunch
    const checkOut = combineISTDateAndTime('2026-12-16', '21:45'); // 12h25m gross - 45m lunch = 11h40m (700m)

    const metrics = calculateSelfAttendanceMetricsIST(
      '2026-12-16',
      checkIn,
      checkOut,
      { startTime: '09:00', endTime: '22:00' },
      lunchOut,
      lunchIn
    );
    assert.equal(metrics.lateMinutes, 20);
    assert.equal(metrics.earlyDepartureMinutes, 15);
    assert.equal(metrics.lunchMinutes, 45);
    assert.equal(metrics.workedMinutes, 700);
    assert.equal(formatWorkedDuration(700), '11h 40m');

    // Live KPI check WHILE on lunch at 13:55 IST (work paused at 4h10m = 15000s, lunch live at 25m = 1500s)
    const duringLunch = computeLiveAttendanceDurations(
      { checkIn, lunchOut, lunchIn: null, checkOut: null },
      combineISTDateAndTime('2026-12-16', '13:55').getTime()
    );
    assert.equal(duringLunch.phase, 'ON_LUNCH');
    assert.equal(duringLunch.lunchSeconds, 25 * 60);
    assert.equal(duringLunch.workedSeconds, 250 * 60);
    assert.equal(formatDurationWithSeconds(duringLunch.workedSeconds), '4h 10m 00s');

    // Completed shift subtracts full 45m lunch cleanly
    const completed = computeLiveAttendanceDurations(
      { checkIn, lunchOut, lunchIn, checkOut },
      combineISTDateAndTime('2026-12-16', '22:00').getTime()
    );
    assert.equal(completed.phase, 'COMPLETED');
    assert.equal(completed.lunchMinutes, 45);
    assert.equal(completed.workedMinutes, 700);

    // 4-step punch eligibility guards
    assert.equal(validateSelfCheckInEligibility(null).allowed, true);
    assert.equal(
      validateSelfCheckInEligibility({ status: 'LEAVE', checkIn: null }).allowed,
      false
    );
    assert.equal(
      validateSelfLunchOutEligibility({ checkIn, lunchOut: null, checkOut: null }).allowed,
      true
    );
    assert.equal(
      validateSelfLunchOutEligibility({ checkIn, lunchOut, checkOut: null }).allowed,
      false
    );
    assert.equal(
      validateSelfLunchInEligibility({ checkIn, lunchOut, lunchIn: null, checkOut: null }).allowed,
      true
    );
    // Night check-out requires closing an open lunch break first
    assert.equal(
      validateSelfCheckOutEligibility({ checkIn, lunchOut, lunchIn: null, checkOut: null }).allowed,
      false
    );
    assert.equal(
      validateSelfCheckOutEligibility({ checkIn, lunchOut, lunchIn, checkOut: null }).allowed,
      true
    );
    // Skipping lunch directly from morning check-in is also permitted
    assert.equal(
      validateSelfCheckOutEligibility({ checkIn, lunchOut: null, lunchIn: null, checkOut: null }).allowed,
      true
    );
  });

  it('computes personal kitchen performance and monthly attendance comparisons across IST month boundaries', () => {
    const janWrap = getIstCurrentAndPrevMonthRanges('2026-01-05');
    assert.equal(janWrap.currentMonthStartStr, '2026-01-01');
    assert.equal(janWrap.prevMonthStartStr, '2025-12-01');
    assert.equal(janWrap.nextMonthStartStr, '2026-02-01');
    assert.equal(getYesterdayIST('2026-01-01'), '2025-12-31');

    const monthStats = computeMonthlyAttendanceStats([
      {
        id: 'a1',
        date: parseISTCalendarDate('2026-12-16'),
        status: 'PRESENT',
        checkIn: combineISTDateAndTime('2026-12-16', '09:00'),
        lunchOut: combineISTDateAndTime('2026-12-16', '13:00'),
        lunchIn: combineISTDateAndTime('2026-12-16', '13:30'),
        checkOut: combineISTDateAndTime('2026-12-16', '17:30'),
        lateMinutes: 0,
        earlyDepartureMinutes: 0,
        note: null,
      },
      {
        id: 'a2',
        date: parseISTCalendarDate('2026-12-15'),
        status: 'PRESENT',
        checkIn: combineISTDateAndTime('2026-12-15', '09:15'),
        lunchOut: null,
        lunchIn: null,
        checkOut: combineISTDateAndTime('2026-12-15', '17:15'),
        lateMinutes: 15,
        earlyDepartureMinutes: 0,
        note: null,
      },
    ]);
    assert.equal(monthStats.presentDays, 2);
    assert.equal(monthStats.onTimeDays, 1);
    assert.equal(monthStats.lateDays, 1);
    assert.equal(monthStats.onTimeRatePercent, 50);
    assert.equal(monthStats.totalLunchMinutes, 30);
    assert.equal(monthStats.totalWorkedMinutes, 960);

    const kdsPerf = computePersonalKitchenPerformance([
      {
        orderId: 'o1',
        toStatus: OrderStatus.PREPARING,
        notes: null,
        createdAt: new Date('2026-12-16T04:00:00Z'),
        order: {
          preparingAt: new Date('2026-12-16T04:00:00Z'),
          readyAt: new Date('2026-12-16T04:12:00Z'),
          targetPrepMinutes: 15,
        },
      },
      {
        orderId: 'o1',
        toStatus: OrderStatus.PREPARING,
        notes: 'KITCHEN_ITEM_CHECK',
        createdAt: new Date('2026-12-16T04:05:00Z'),
        order: {
          preparingAt: new Date('2026-12-16T04:00:00Z'),
          readyAt: new Date('2026-12-16T04:12:00Z'),
          targetPrepMinutes: 15,
        },
      },
      {
        orderId: 'o1',
        toStatus: OrderStatus.READY,
        notes: null,
        createdAt: new Date('2026-12-16T04:12:00Z'),
        order: {
          preparingAt: new Date('2026-12-16T04:00:00Z'),
          readyAt: new Date('2026-12-16T04:12:00Z'),
          targetPrepMinutes: 15,
        },
      },
      {
        orderId: 'o1',
        toStatus: OrderStatus.COMPLETED,
        notes: null,
        createdAt: new Date('2026-12-16T04:14:00Z'),
        order: {
          preparingAt: new Date('2026-12-16T04:00:00Z'),
          readyAt: new Date('2026-12-16T04:12:00Z'),
          targetPrepMinutes: 15,
        },
      },
    ]);
    assert.equal(kdsPerf.ordersHandled, 1);
    assert.equal(kdsPerf.ordersStarted, 1);
    assert.equal(kdsPerf.ordersReadied, 1);
    assert.equal(kdsPerf.ordersPassed, 1);
    assert.equal(kdsPerf.avgPrepMinutes, 12);
    assert.equal(kdsPerf.onTimePrepRatePercent, 100);
  });
});

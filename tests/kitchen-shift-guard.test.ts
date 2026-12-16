import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStaffKitchenAccess,
  KITCHEN_SHIFT_LOCK_CODE,
} from '@/lib/kitchen/shift-guard-utils';

describe('Staff Kitchen shift check-in & lunch break access guard', () => {
  const activeEmployee = { id: 'emp-1', employmentStatus: 'ACTIVE' };
  const t0 = new Date('2026-12-16T04:00:00.000Z'); // 09:30 AM IST
  const t1 = new Date('2026-12-16T07:30:00.000Z'); // 01:00 PM IST
  const t2 = new Date('2026-12-16T08:00:00.000Z'); // 01:30 PM IST
  const t3 = new Date('2026-12-16T14:30:00.000Z'); // 08:00 PM IST

  it('blocks STAFF before Morning Check-In when no attendance row exists or checkIn is null', () => {
    const noRow = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: null,
    });
    assert.equal(noRow.allowed, false);
    assert.equal(noRow.reasonCode, 'NOT_CHECKED_IN');
    assert.equal(noRow.phase, 'NOT_STARTED');

    const unpunched = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'PRESENT',
        checkIn: null,
        lunchOut: null,
        lunchIn: null,
        checkOut: null,
      },
    });
    assert.equal(unpunched.allowed, false);
    assert.equal(unpunched.reasonCode, 'NOT_CHECKED_IN');
  });

  it('allows STAFF after Morning Check-In (WORKING_MORNING)', () => {
    const res = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'PRESENT',
        checkIn: t0,
        lunchOut: null,
        lunchIn: null,
        checkOut: null,
      },
    });
    assert.equal(res.allowed, true);
    assert.equal(res.reasonCode, 'ALLOWED');
    assert.equal(res.phase, 'WORKING_MORNING');
    assert.ok(res.checkInTime);
  });

  it('blocks STAFF completely during Lunch Break (lunchOut set, lunchIn null)', () => {
    const res = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'PRESENT',
        checkIn: t0,
        lunchOut: t1,
        lunchIn: null,
        checkOut: null,
      },
    });
    assert.equal(res.allowed, false);
    assert.equal(res.reasonCode, 'ON_LUNCH_BREAK');
    assert.equal(res.phase, 'ON_LUNCH');
    assert.ok(res.lunchOutTime);
  });

  it('re-allows STAFF after returning from Lunch Break (WORKING_EVENING)', () => {
    const res = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'PRESENT',
        checkIn: t0,
        lunchOut: t1,
        lunchIn: t2,
        checkOut: null,
      },
    });
    assert.equal(res.allowed, true);
    assert.equal(res.reasonCode, 'ALLOWED');
    assert.equal(res.phase, 'WORKING_EVENING');
    assert.ok(res.lunchInTime);
  });

  it('blocks STAFF after Night Check-Out (COMPLETED)', () => {
    const res = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'PRESENT',
        checkIn: t0,
        lunchOut: t1,
        lunchIn: t2,
        checkOut: t3,
      },
    });
    assert.equal(res.allowed, false);
    assert.equal(res.reasonCode, 'SHIFT_COMPLETED');
    assert.equal(res.phase, 'COMPLETED');
  });

  it('blocks STAFF on LEAVE, ABSENT, inactive employment, or unlinked profile', () => {
    const onLeave = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'LEAVE',
        checkIn: null,
        lunchOut: null,
        lunchIn: null,
        checkOut: null,
      },
    });
    assert.equal(onLeave.allowed, false);
    assert.equal(onLeave.reasonCode, 'ON_LEAVE');

    const absent = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: activeEmployee,
      attendance: {
        status: 'ABSENT',
        checkIn: t0,
        lunchOut: null,
        lunchIn: null,
        checkOut: null,
      },
    });
    assert.equal(absent.allowed, false);
    assert.equal(absent.reasonCode, 'NOT_CHECKED_IN');

    const inactive = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: { id: 'emp-1', employmentStatus: 'TERMINATED' },
      attendance: null,
    });
    assert.equal(inactive.allowed, false);
    assert.equal(inactive.reasonCode, 'INACTIVE_EMPLOYEE');

    const unlinked = evaluateStaffKitchenAccess({
      role: 'STAFF',
      employee: null,
      attendance: null,
    });
    assert.equal(unlinked.allowed, false);
    assert.equal(unlinked.reasonCode, 'NO_EMPLOYEE');
  });

  it('keeps MANAGER and OWNER exempt from staff shift clock gating', () => {
    const mgr = evaluateStaffKitchenAccess({
      role: 'MANAGER',
      employee: null,
      attendance: null,
    });
    assert.equal(mgr.allowed, true);
    assert.equal(mgr.reasonCode, 'ROLE_EXEMPT');

    const owner = evaluateStaffKitchenAccess({
      role: 'OWNER',
      employee: null,
      attendance: null,
    });
    assert.equal(owner.allowed, true);
    assert.equal(owner.reasonCode, 'ROLE_EXEMPT');
    assert.equal(KITCHEN_SHIFT_LOCK_CODE, 'SHIFT_CHECKIN_REQUIRED');
  });
});

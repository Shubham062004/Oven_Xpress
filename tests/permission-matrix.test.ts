import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePermissionMatrixDiff,
  getDefaultPermissionsForEditableRole,
  isPermissionBlockedForRole,
  validateRolePermissionMatrixUpdate,
} from '../src/lib/permissions/matrix-core';

test('validateRolePermissionMatrixUpdate locks OWNER and requires >= 1 active OWNER', () => {
  const ownerEdit = validateRolePermissionMatrixUpdate({
    targetRole: 'OWNER',
    currentCodes: ['dashboard.read'],
    nextCodes: ['dashboard.read'],
    activeOwnerCount: 1,
  });
  assert.equal(ownerEdit.valid, false);

  const zeroOwners = validateRolePermissionMatrixUpdate({
    targetRole: 'MANAGER',
    currentCodes: ['dashboard.read'],
    nextCodes: ['dashboard.read'],
    activeOwnerCount: 0,
  });
  assert.equal(zeroOwners.valid, false);
});

test('validateRolePermissionMatrixUpdate forbids sensitive system/financial permissions on STAFF', () => {
  const blockedForStaff = [
    'audit.read',
    'settings.update',
    'users.create',
    'order.read',
    'inventory.adjust',
    'salary.approve',
    'coupon.manage',
    'bug_report.read',
  ];

  for (const perm of blockedForStaff) {
    assert.equal(isPermissionBlockedForRole('STAFF', perm).blocked, true);
    const res = validateRolePermissionMatrixUpdate({
      targetRole: 'STAFF',
      currentCodes: ['kitchen.read'],
      nextCodes: ['kitchen.read', perm],
      activeOwnerCount: 1,
    });
    assert.equal(res.valid, false, `Expected ${perm} to be rejected for STAFF`);
  }

  // Safe operational permissions ARE allowed for STAFF
  const validStaff = validateRolePermissionMatrixUpdate({
    targetRole: 'STAFF',
    currentCodes: ['kitchen.read', 'kitchen.start'],
    nextCodes: ['kitchen.read', 'kitchen.start', 'menu.item.read'],
    activeOwnerCount: 1,
  });
  assert.equal(validStaff.valid, true);
  if (validStaff.valid) {
    assert.deepEqual(validStaff.diff.added, ['menu.item.read']);
    assert.deepEqual(validStaff.diff.removed, []);
  }
});

test('getDefaultPermissionsForEditableRole returns clean allowed sets & diff helper works', () => {
  const staffDefaults = getDefaultPermissionsForEditableRole('STAFF');
  assert.ok(staffDefaults.includes('kitchen.read'));
  assert.ok(staffDefaults.includes('kitchen.complete'));

  const diff = computePermissionMatrixDiff(['a', 'b'], ['b', 'c']);
  assert.deepEqual(diff.added, ['c']);
  assert.deepEqual(diff.removed, ['a']);
});

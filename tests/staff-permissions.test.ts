import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  STAFF_RESTRICTED_PERMISSIONS,
  filterEffectiveRolePermissions,
} from '@/lib/permissions/definitions';
import { ROLE_ALLOWED_SUBPATHS, getRoleNavItems, mainNavItems } from '@/config/navigation';

describe('Staff navigation and route access restrictions (Inventory, Expenses, Customers)', () => {
  it('excludes inventory, expenses, and customers from staff allowed subpaths and nav items', () => {
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('inventory'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('expenses'), false);
    assert.equal(ROLE_ALLOWED_SUBPATHS.staff.includes('customers'), false);

    const navLabels = getRoleNavItems('STAFF', mainNavItems).map((item) => item.label);
    assert.equal(navLabels.includes('Inventory'), false);
    assert.equal(navLabels.includes('Expenses'), false);
    assert.equal(navLabels.includes('Customers'), false);

    // Core staff workflows remain available
    assert.equal(navLabels.includes('Dashboard'), true);
    assert.equal(navLabels.includes('Orders'), true);
    assert.equal(navLabels.includes('Kitchen'), true);
    assert.equal(navLabels.includes('Bug Reports'), true);
  });

  it('excludes inventory, expense, and customer permissions from STAFF defaults and session resolution', () => {
    const staffDefaults = new Set(ROLE_DEFAULT_PERMISSIONS.STAFF);
    for (const restricted of STAFF_RESTRICTED_PERMISSIONS) {
      assert.equal(staffDefaults.has(restricted), false);
    }

    // Even if legacy RolePermission DB rows still contain restricted codes, filterEffectiveRolePermissions strips them for STAFF
    const filteredForStaff = filterEffectiveRolePermissions('STAFF', [
      PERMISSIONS.ORDER_READ,
      PERMISSIONS.KITCHEN_READ,
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.EXPENSE_READ,
      PERMISSIONS.EXPENSE_CREATE,
      PERMISSIONS.CUSTOMER_READ,
      PERMISSIONS.CUSTOMER_CREATE,
    ]);
    assert.deepEqual(filteredForStaff, [
      PERMISSIONS.ORDER_READ,
      PERMISSIONS.KITCHEN_READ,
    ]);

    // OWNER and MANAGER retain their permissions
    const filteredForManager = filterEffectiveRolePermissions('MANAGER', [
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.EXPENSE_READ,
      PERMISSIONS.CUSTOMER_READ,
    ]);
    assert.deepEqual(filteredForManager, [
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.EXPENSE_READ,
      PERMISSIONS.CUSTOMER_READ,
    ]);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  STAFF_RESTRICTED_PERMISSIONS,
  filterEffectiveRolePermissions,
} from '@/lib/permissions/definitions';
import { ROLE_ALLOWED_SUBPATHS, getRoleNavItems, mainNavItems } from '@/config/navigation';
import {
  isStaffRole,
  redactOrderForStaff,
  resolveOrderListQueryForRole,
} from '@/lib/orders/staff-visibility';
import { OrderStatus, OrderType } from '@prisma/client';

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
    assert.equal(navLabels.includes('Profile'), true);

    const staffProfileNav = getRoleNavItems('STAFF', mainNavItems).find(
      (item) => item.label === 'Profile'
    );
    assert.equal(staffProfileNav?.href, '/staff/profile');
  });

  it('locks Staff order list to today completed orders and redacts customer PII & totals', () => {
    const staffQuery = resolveOrderListQueryForRole({
      role: 'STAFF',
      todayIST: '2026-12-16',
      requestedStartDate: '2026-12-01',
      requestedEndDate: '2026-12-16',
      requestedStatus: OrderStatus.CANCELLED,
    });
    assert.equal(staffQuery.startDate, '2026-12-16');
    assert.equal(staffQuery.endDate, '2026-12-16');
    assert.equal(staffQuery.status, OrderStatus.COMPLETED);
    assert.equal(staffQuery.allowCustomerPhoneSearch, false);
    assert.equal(isStaffRole('STAFF'), true);

    const managerQuery = resolveOrderListQueryForRole({
      role: 'MANAGER',
      todayIST: '2026-12-16',
      requestedStartDate: '2026-12-01',
      requestedEndDate: '2026-12-16',
      requestedStatus: 'ALL',
    });
    assert.equal(managerQuery.startDate, '2026-12-01');
    assert.equal(managerQuery.status, 'ALL');
    assert.equal(managerQuery.allowCustomerPhoneSearch, true);

    const redacted = redactOrderForStaff({
      id: 'ord_1',
      orderNumber: 'OX-20261216-0001',
      branchId: 'b1',
      branchName: 'Test Branch 2',
      branchCode: 'TB2',
      orderType: OrderType.TAKEAWAY,
      status: OrderStatus.COMPLETED,
      customerId: 'cust_1',
      customerName: 'Rahul',
      customerPhone: '9876543210',
      tableId: null,
      tableNumber: null,
      itemCount: 3,
      subtotal: 350,
      discountAmount: 0,
      taxAmount: 19,
      deliveryCharge: 0,
      totalAmount: 369,
      notes: 'Call on gate',
      createdBy: 'staff_1',
      createdAt: '2026-12-16T08:00:00.000Z',
      confirmedAt: null,
      preparingAt: null,
      readyAt: null,
      scheduledFor: null,
      targetPrepMinutes: 15,
      readyTimeoutMinutes: 10,
    });
    assert.equal(redacted.customerId, null);
    assert.equal(redacted.customerName, null);
    assert.equal(redacted.customerPhone, null);
    assert.equal(redacted.notes, null);
    assert.equal(redacted.totalAmount, 0);
    assert.equal(redacted.orderNumber, 'OX-20261216-0001');
    assert.equal(redacted.itemCount, 3);
  });

  it('excludes inventory, expense, and customer permissions from STAFF defaults and session resolution', () => {
    const staffDefaults = new Set<string>(DEFAULT_ROLE_PERMISSIONS.STAFF);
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

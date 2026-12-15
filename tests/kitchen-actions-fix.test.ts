import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { StockTransactionType } from '@prisma/client';
import {
  buildIngredientStockMap,
  formatKitchenActionError,
} from '../src/lib/kitchen/action-utils';
import { hasAnyPermission } from '../src/lib/permissions/check';
import { PERMISSIONS, ROLES } from '../src/lib/permissions/definitions';
import type { AuthUser } from '../src/lib/auth/types';

describe('Kitchen batched stock aggregation & safe error formatting', () => {
  it('computes net current stock per ingredient from grouped IN/OUT StockTransactions', () => {
    const map = buildIngredientStockMap([
      { ingredientId: 'ing-cheese', type: StockTransactionType.OPENING, _sum: { quantity: 10 } },
      { ingredientId: 'ing-cheese', type: StockTransactionType.RECEIPT, _sum: { quantity: 5.5 } },
      {
        ingredientId: 'ing-cheese',
        type: StockTransactionType.CONSUMPTION,
        _sum: { quantity: { toNumber: () => 3.25 } },
      },
      { ingredientId: 'ing-cheese', type: StockTransactionType.WASTAGE, _sum: { quantity: '1.125' } },
      { ingredientId: 'ing-dough', type: StockTransactionType.CONSUMPTION, _sum: { quantity: 2 } },
    ]);

    assert.equal(map.get('ing-cheese'), 11.125);
    assert.equal(map.get('ing-dough'), -2);
    assert.equal(map.get('ing-missing'), undefined);
  });

  it('formats transient Prisma timeout/pool errors cleanly without leaking raw SQL', () => {
    assert.equal(
      formatKitchenActionError({ code: 'P2028', message: 'Transaction already closed' }, 'Failed to start'),
      'Failed to start: database transaction timed out. Please try again.'
    );
    assert.equal(
      formatKitchenActionError({ code: 'P2024', message: 'Pool timed out' }, 'Failed to complete'),
      'Failed to complete: database connection is busy. Please try again.'
    );
    assert.equal(
      formatKitchenActionError({ code: 'P2025' }, 'Failed to complete'),
      'Failed to complete: target record was updated concurrently. Refreshing board.'
    );
    assert.equal(
      formatKitchenActionError(new Error('Raw SELECT * FROM secret_table failed'), 'Failed to start'),
      'Failed to start'
    );
  });

  it('uses $executeRaw (never $queryRaw) for void-returning pg_advisory_xact_lock in kitchen actions', () => {
    const kitchenActionsPath = path.resolve(
      process.cwd(),
      'src/lib/kitchen/actions.ts'
    );
    const source = fs.readFileSync(kitchenActionsPath, 'utf8');
    assert.equal(
      /\$queryRaw`[^`]*pg_advisory_xact_lock/.test(source),
      false,
      'pg_advisory_xact_lock returns Postgres void and must use $executeRaw'
    );
    assert.ok(
      source.includes('$executeRaw`SELECT pg_advisory_xact_lock'),
      'Expected $executeRaw advisory lock in kitchen actions'
    );
  });

  it('aligns completeKitchenOrder authorization with KITCHEN_COMPLETE or ORDER_STATUS UI check', () => {
    const staffWithOrderStatus: AuthUser = {
      id: 'staff-1',
      name: 'Staff',
      email: 'staff@ovenxpress.com',
      role: ROLES.STAFF,
      permissions: [PERMISSIONS.KITCHEN_READ, PERMISSIONS.ORDER_STATUS],
      isActive: true,
    };
    const unauthorizedStaff: AuthUser = {
      id: 'staff-2',
      name: 'ReadOnly',
      email: 'ro@ovenxpress.com',
      role: ROLES.STAFF,
      permissions: [PERMISSIONS.KITCHEN_READ],
      isActive: true,
    };

    assert.equal(
      hasAnyPermission(staffWithOrderStatus, [
        PERMISSIONS.KITCHEN_COMPLETE,
        PERMISSIONS.ORDER_STATUS,
      ]),
      true
    );
    assert.equal(
      hasAnyPermission(unauthorizedStaff, [
        PERMISSIONS.KITCHEN_COMPLETE,
        PERMISSIONS.ORDER_STATUS,
      ]),
      false
    );
  });
});

import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  ROLES,
  STAFF_RESTRICTED_PERMISSIONS,
  type PermissionCode,
} from './definitions';

export type EditableMatrixRole = 'MANAGER' | 'STAFF';

export interface PermissionMatrixGroupDef {
  id: string;
  label: string;
  permissions: Array<{
    code: PermissionCode;
    label: string;
  }>;
}

function formatPermissionLabel(code: string): string {
  return code
    .split('.')
    .map((part) => part.replace(/_/g, ' '))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' · ');
}

const GROUP_PREFIXES: Array<{ id: string; label: string; prefixes: string[] }> = [
  { id: 'dashboard', label: 'Dashboard & Reports', prefixes: ['dashboard.', 'report.'] },
  { id: 'menu', label: 'Menu, Recipes & Inventory', prefixes: ['menu.', 'inventory.'] },
  { id: 'kitchen', label: 'Kitchen Display (KDS)', prefixes: ['kitchen.'] },
  { id: 'orders', label: 'Orders & Payments', prefixes: ['order.', 'payment.'] },
  { id: 'purchases', label: 'Purchases & Suppliers', prefixes: ['purchase.', 'supplier.'] },
  { id: 'expenses', label: 'Expenses & Templates', prefixes: ['expense.'] },
  { id: 'workforce', label: 'Employees, Shifts & Attendance', prefixes: ['employee.', 'attendance.', 'shift.'] },
  { id: 'payroll', label: 'Salaries, Bonuses & Increments', prefixes: ['salary.', 'bonus.', 'increment.'] },
  { id: 'customers', label: 'Customers, Reviews & Issues', prefixes: ['customer.', 'review.', 'issue.'] },
  { id: 'admin', label: 'Branches, Users, Settings, Coupons & Audit', prefixes: ['branch.', 'users.', 'settings.', 'audit.', 'bug_report.', 'coupon.', 'notification.'] },
];

export const PERMISSION_GROUPS: PermissionMatrixGroupDef[] = GROUP_PREFIXES.map((grp) => ({
  id: grp.id,
  label: grp.label,
  permissions: (Object.values(PERMISSIONS) as PermissionCode[])
    .filter((code) => grp.prefixes.some((prefix) => code.startsWith(prefix)))
    .map((code) => ({
      code,
      label: formatPermissionLabel(code),
    })),
}));

/**
 * Critical security guardrails: permissions NEVER allowed on STAFF.
 */
export const FORBIDDEN_FOR_STAFF_EXTRA: ReadonlySet<string> = new Set([
  PERMISSIONS.AUDIT_READ,
  PERMISSIONS.AUDIT_EXPORT,
  PERMISSIONS.SETTINGS_READ,
  PERMISSIONS.SETTINGS_UPDATE,
  PERMISSIONS.SETTINGS_RESET,
  PERMISSIONS.USERS_READ,
  PERMISSIONS.USERS_CREATE,
  PERMISSIONS.USERS_UPDATE,
  PERMISSIONS.USERS_DELETE,
  PERMISSIONS.BRANCH_CREATE,
  PERMISSIONS.BRANCH_UPDATE,
  PERMISSIONS.BRANCH_DEACTIVATE,
  PERMISSIONS.COUPON_READ,
  PERMISSIONS.COUPON_MANAGE,
  PERMISSIONS.BUG_REPORT_READ,
  PERMISSIONS.BUG_REPORT_UPDATE,
  PERMISSIONS.SALARY_READ,
  PERMISSIONS.SALARY_CREATE,
  PERMISSIONS.SALARY_UPDATE,
  PERMISSIONS.SALARY_APPROVE,
  PERMISSIONS.BONUS_READ,
  PERMISSIONS.BONUS_CREATE,
  PERMISSIONS.BONUS_UPDATE,
  PERMISSIONS.BONUS_APPROVE,
  PERMISSIONS.INCREMENT_READ,
  PERMISSIONS.INCREMENT_CREATE,
  PERMISSIONS.INCREMENT_APPROVE,
  PERMISSIONS.REPORT_FINANCE_READ,
  PERMISSIONS.REPORT_FINANCE_EXPORT,
  PERMISSIONS.EMPLOYEE_CREATE,
  PERMISSIONS.EMPLOYEE_UPDATE,
  PERMISSIONS.EMPLOYEE_DEACTIVATE,
  PERMISSIONS.PURCHASE_READ,
  PERMISSIONS.PURCHASE_CREATE,
  PERMISSIONS.PURCHASE_UPDATE,
  PERMISSIONS.PURCHASE_RECEIVE,
  PERMISSIONS.PURCHASE_CANCEL,
  PERMISSIONS.SUPPLIER_READ,
  PERMISSIONS.SUPPLIER_CREATE,
  PERMISSIONS.SUPPLIER_UPDATE,
  PERMISSIONS.SUPPLIER_DEACTIVATE,
]);

/**
 * Owner-exclusive permissions blocked from Manager assignment.
 */
export const FORBIDDEN_FOR_MANAGER: ReadonlySet<string> = new Set([
  PERMISSIONS.AUDIT_READ,
  PERMISSIONS.AUDIT_EXPORT,
  PERMISSIONS.USERS_DELETE,
  PERMISSIONS.COUPON_READ,
  PERMISSIONS.COUPON_MANAGE,
  PERMISSIONS.BUG_REPORT_READ,
  PERMISSIONS.BUG_REPORT_UPDATE,
]);

export function isPermissionBlockedForRole(
  roleName: string,
  permissionCode: string
): { blocked: boolean; reason?: string } {
  const upper = roleName.toUpperCase();
  if (upper === ROLES.OWNER) {
    return { blocked: true, reason: 'OWNER role permissions are locked and cannot be edited.' };
  }
  if (upper === ROLES.CUSTOMER) {
    return { blocked: true, reason: 'CUSTOMER role cannot be granted ERP permissions.' };
  }
  if (upper === ROLES.STAFF) {
    if (
      STAFF_RESTRICTED_PERMISSIONS.has(permissionCode) ||
      FORBIDDEN_FOR_STAFF_EXTRA.has(permissionCode) ||
      permissionCode.startsWith('audit.') ||
      permissionCode.startsWith('settings.') ||
      permissionCode.startsWith('users.')
    ) {
      return {
        blocked: true,
        reason: `Security policy forbids assigning "${permissionCode}" to STAFF.`,
      };
    }
  }
  if (upper === ROLES.MANAGER && FORBIDDEN_FOR_MANAGER.has(permissionCode)) {
    return {
      blocked: true,
      reason: `Owner-only permission "${permissionCode}" cannot be assigned to MANAGER.`,
    };
  }
  return { blocked: false };
}

export function computePermissionMatrixDiff(
  previousCodes: readonly string[],
  nextCodes: readonly string[]
): { added: string[]; removed: string[] } {
  const prevSet = new Set(previousCodes);
  const nextSet = new Set(nextCodes);
  const added = Array.from(nextSet).filter((c) => !prevSet.has(c)).sort();
  const removed = Array.from(prevSet).filter((c) => !nextSet.has(c)).sort();
  return { added, removed };
}

export function validateRolePermissionMatrixUpdate(params: {
  targetRole: string;
  currentCodes: readonly string[];
  nextCodes: readonly string[];
  activeOwnerCount: number;
}):
  | {
      valid: true;
      role: EditableMatrixRole;
      normalizedCodes: PermissionCode[];
      diff: { added: string[]; removed: string[] };
    }
  | { valid: false; error: string } {
  const upper = params.targetRole.trim().toUpperCase();
  if (upper !== 'MANAGER' && upper !== 'STAFF') {
    return {
      valid: false,
      error:
        upper === 'OWNER'
          ? 'OWNER permissions are permanently locked to prevent platform lockout.'
          : 'Only MANAGER and STAFF role permissions may be edited.',
    };
  }

  if (params.activeOwnerCount < 1) {
    return {
      valid: false,
      error: 'At least one active OWNER user is required before modifying role permissions.',
    };
  }

  const allValidCodes = new Set<string>(Object.values(PERMISSIONS));
  const deduped = Array.from(new Set(params.nextCodes.map((c) => c.trim()))).filter(Boolean);

  for (const code of deduped) {
    if (!allValidCodes.has(code)) {
      return { valid: false, error: `Unknown permission code: "${code}".` };
    }
    const block = isPermissionBlockedForRole(upper, code);
    if (block.blocked) {
      return { valid: false, error: block.reason || 'Permission disallowed for this role.' };
    }
  }

  const diff = computePermissionMatrixDiff(params.currentCodes, deduped);
  return {
    valid: true,
    role: upper,
    normalizedCodes: deduped as PermissionCode[],
    diff,
  };
}

export function getDefaultPermissionsForEditableRole(role: EditableMatrixRole): PermissionCode[] {
  return [...DEFAULT_ROLE_PERMISSIONS[role]].filter(
    (code) => !isPermissionBlockedForRole(role, code).blocked
  );
}

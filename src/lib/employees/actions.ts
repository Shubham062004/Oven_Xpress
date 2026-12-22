'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import {
  requirePermission,
  requireAuthentication,
  getAuthorizedBranchScope,
  isBranchAuthorized,
} from '@/lib/auth/guards';
import { PERMISSIONS, ROLES } from '@/lib/permissions/definitions';
import { hashPassword } from '@/lib/auth/password';
import {
  createEmployeeSchema,
  updateEmployeeSchema,
  resetEmployeePasswordSchema,
  createLoginAccountSchema,
  assignBranchWorkSchema,
  massHireSchema,
  massFireSchema,
  resolveEmployeeInitialPassword,
  type AssignBranchWorkInput,
  APPROVED_DESIGNATIONS,
} from '@/lib/validations/employee';
import {
  splitEmployeeFullName,
  getMissingEmployeeProfileFields,
} from '@/lib/employees/profile-completeness';
import { syncEmployeeProfileNotification } from '@/lib/notifications/notification-service';
import type { ActionResult } from '@/lib/auth/types';
import type { Prisma, EmploymentStatus, SalaryType } from '@prisma/client';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { checkAccountCreationRateLimit } from '@/lib/security/abuse-protection';
import { logTrafficAnomaly } from '@/lib/security/security-logger';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';
import { ensureEmployeeCategorySchema } from '@/lib/employees/category-schema-ensure';
import {
  buildPhoneMatchVariants,
  normalizeEmailAddress,
  normalizeEmployeeCode,
  normalizeIndianPhone,
} from '@/lib/utils/phone';

class EmployeeIdentityConflictError extends Error {
  fieldErrors: Record<string, string[]>;

  constructor(message: string, fieldErrors: Record<string, string[]>) {
    super(message);
    this.name = 'EmployeeIdentityConflictError';
    this.fieldErrors = fieldErrors;
  }
}

type EmployeeDbReader = Prisma.TransactionClient | typeof prisma;

async function findEmployeeIdentityConflicts(
  db: EmployeeDbReader,
  params: {
    employeeCode?: string | null;
    email?: string | null;
    phone?: string | null;
    excludeEmployeeId?: string;
    excludeUserId?: string | null;
  }
): Promise<{ message: string; fieldErrors: Record<string, string[]> } | null> {
  const fieldErrors: Record<string, string[]> = {};
  const cleanCode = params.employeeCode
    ? normalizeEmployeeCode(params.employeeCode)
    : null;
  const cleanEmail = params.email ? normalizeEmailAddress(params.email) : null;
  const cleanPhone = params.phone
    ? (normalizeIndianPhone(params.phone) ?? params.phone.trim())
    : null;
  const phoneVariants = cleanPhone ? buildPhoneMatchVariants(cleanPhone) : [];

  if (cleanCode) {
    const existingCode = await db.employee.findFirst({
      where: {
        employeeCode: { equals: cleanCode, mode: 'insensitive' },
        ...(params.excludeEmployeeId
          ? { id: { not: params.excludeEmployeeId } }
          : {}),
      },
      select: { id: true, employeeCode: true },
    });
    if (existingCode) {
      fieldErrors.employeeCode = [
        `Employee ID "${cleanCode}" is already assigned to another staff member.`,
      ];
    }
  }

  if (cleanEmail) {
    const [existingEmpEmail, existingUserEmail] = await Promise.all([
      db.employee.findFirst({
        where: {
          email: { equals: cleanEmail, mode: 'insensitive' },
          ...(params.excludeEmployeeId
            ? { id: { not: params.excludeEmployeeId } }
            : {}),
        },
        select: { id: true },
      }),
      db.user.findFirst({
        where: {
          email: { equals: cleanEmail, mode: 'insensitive' },
          ...(params.excludeUserId
            ? { id: { not: params.excludeUserId } }
            : {}),
        },
        select: { id: true },
      }),
    ]);

    if (existingEmpEmail || existingUserEmail) {
      fieldErrors.email = [
        `Email "${cleanEmail}" is already used by another account or staff member.`,
      ];
    }
  }

  if (phoneVariants.length > 0) {
    const [existingEmpPhone, existingUserPhone] = await Promise.all([
      db.employee.findFirst({
        where: {
          phone: { in: phoneVariants },
          ...(params.excludeEmployeeId
            ? { id: { not: params.excludeEmployeeId } }
            : {}),
        },
        select: { id: true },
      }),
      db.user.findFirst({
        where: {
          phone: { in: phoneVariants },
          ...(params.excludeUserId
            ? { id: { not: params.excludeUserId } }
            : {}),
        },
        select: { id: true },
      }),
    ]);

    if (existingEmpPhone || existingUserPhone) {
      fieldErrors.phone = [
        `Phone number "${cleanPhone}" is already registered to another user or staff member.`,
      ];
    }
  }

  const keys = Object.keys(fieldErrors);
  if (keys.length === 0) return null;

  const message =
    fieldErrors.employeeCode?.[0] ||
    fieldErrors.email?.[0] ||
    fieldErrors.phone?.[0] ||
    'Duplicate identity details found.';

  return { message, fieldErrors };
}

// ─── Types ──────────────────────────────────────────────────────────────────

export interface EmployeeItem {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  dateOfBirth: Date | null;
  joiningDate: Date;
  designation: string;
  branchId: string | null;
  employmentStatus: EmploymentStatus;
  salary: number;
  salaryType: SalaryType;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  userId: string | null;
  createdAt: Date;
  updatedAt: Date;
  branch: {
    id: string;
    name: string;
    code: string;
    city: string;
    status: string;
  } | null;
  user: {
    id: string;
    name: string;
    email: string;
    role: {
      name: string;
    };
  } | null;
  categories?: Array<{
    categoryId: string;
    category: {
      id: string;
      name: string;
    };
  }>;
}

export interface MenuCategoryOption {
  id: string;
  name: string;
}

export interface EmployeeFormState extends ActionResult<EmployeeItem> {
  fieldErrors?: Record<string, string[]>;
  createdCredentials?: {
    loginId: string;
    temporaryPassword: string;
  };
}

export interface MassHireResult {
  createdCount: number;
  employees: EmployeeItem[];
  defaultPassword: string;
  rowErrors?: Record<number, string[]>;
}

export interface MassFireResult {
  deactivatedCount: number;
  deletedCount: number;
  skippedCount: number;
  skippedReasons: string[];
}

export interface EmployeeListParams {
  search?: string;
  branchId?: string;
  status?: EmploymentStatus | 'ALL';
  designation?: string;
}

export interface EmployeeStats {
  total: number;
  active: number;
  inactive: number;
  branchCounts: Record<string, number>;
}

export interface BranchOption {
  id: string;
  name: string;
  code: string;
  city: string;
}

export interface UserOption {
  id: string;
  name: string;
  email: string;
  roleName: string;
}

// ─── Read Operations ────────────────────────────────────────────────────────

/**
 * Fetches employees with optional search, branch, status, and designation filters.
 * Enforces server-side branch scope isolation.
 */
export async function getEmployees(
  params?: EmployeeListParams
): Promise<ActionResult<EmployeeItem[]>> {
  try {
    await ensureEmployeeCategorySchema();
    const user = await requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const { search, branchId, status, designation } = params ?? {};

    const where: Record<string, unknown> = {};

    // Branch filter with authorization check
    if (branchId && branchId !== 'ALL') {
      if (!isBranchAuthorized(scope, branchId)) {
        return { success: false, error: 'Unauthorized branch access.' };
      }
      where.branchId = branchId;
    } else if (!scope.isAllBranches) {
      where.branchId = { in: scope.branchIds };
    }

    // Status filter
    if (status && status !== 'ALL') {
      where.employmentStatus = status;
    }

    // Designation filter
    if (designation && designation !== 'ALL') {
      where.designation = designation;
    }

    // Search filter: name, code, phone, or email
    if (search && search.trim().length > 0) {
      const searchTerm = search.trim();
      where.OR = [
        { firstName: { contains: searchTerm, mode: 'insensitive' } },
        { lastName: { contains: searchTerm, mode: 'insensitive' } },
        { employeeCode: { contains: searchTerm, mode: 'insensitive' } },
        { phone: { contains: searchTerm, mode: 'insensitive' } },
        { email: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    const employees = await prisma.employee.findMany({
      where,
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
            status: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: {
              select: {
                name: true,
              },
            },
          },
        },
        categories: {
          select: {
            categoryId: true,
            category: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formatted: EmployeeItem[] = employees.map((emp) => ({
      ...emp,
      salary: Number(emp.salary),
    }));

    return { success: true, data: formatted };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch employees:', error);
    return {
      success: false,
      error: 'Failed to load employees. Please try again.',
    };
  }
}

/**
 * Fetches a single employee by ID with full branch and user relations.
 * Verifies caller has branch scope access for the requested employee.
 */
export async function getEmployeeById(
  id: string
): Promise<ActionResult<EmployeeItem>> {
  try {
    const user = await requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const employee = await prisma.employee.findUnique({
      where: { id },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
            status: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    if (!employee) {
      return { success: false, error: 'Employee not found.' };
    }

    if (employee.branchId) {
      if (!isBranchAuthorized(scope, employee.branchId)) {
        return {
          success: false,
          error: 'Unauthorized to view employee from this branch.',
        };
      }
    } else if (!scope.isAllBranches) {
      return {
        success: false,
        error: 'Unauthorized to view unassigned employee.',
      };
    }

    return {
      success: true,
      data: {
        ...employee,
        salary: Number(employee.salary),
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch employee details:', error);
    return {
      success: false,
      error: 'Failed to load employee details. Please try again.',
    };
  }
}

/**
 * Fetches aggregate employee statistics scoped to user's authorized branches.
 */
export async function getEmployeeStats(): Promise<ActionResult<EmployeeStats>> {
  try {
    const user = await requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const branchFilter = !scope.isAllBranches
      ? { branchId: { in: scope.branchIds } }
      : {};

    const [total, active, inactive, branchGroup] = await Promise.all([
      prisma.employee.count({ where: branchFilter }),
      prisma.employee.count({
        where: { ...branchFilter, employmentStatus: 'ACTIVE' },
      }),
      prisma.employee.count({
        where: { ...branchFilter, employmentStatus: 'INACTIVE' },
      }),
      prisma.employee.groupBy({
        by: ['branchId'],
        where: branchFilter,
        _count: { _all: true },
      }),
    ]);

    const branchCounts: Record<string, number> = {};
    for (const group of branchGroup) {
      if (group.branchId) {
        branchCounts[group.branchId] = group._count._all;
      }
    }

    return {
      success: true,
      data: {
        total,
        active,
        inactive,
        branchCounts,
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to fetch employee statistics:', error);
    return { success: false, error: 'Failed to load employee statistics.' };
  }
}

/**
 * Fetches active branches for dropdown selection in employee forms (scoped to authorized branches).
 */
export async function getActiveBranchesForSelect(): Promise<
  ActionResult<BranchOption[]>
> {
  try {
    const user = await requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const scope = await getAuthorizedBranchScope(user);

    const branches = await prisma.branch.findMany({
      where: {
        ...(!scope.isAllBranches ? { id: { in: scope.branchIds } } : {}),
      },
      select: {
        id: true,
        name: true,
        code: true,
        city: true,
      },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
    });

    return { success: true, data: branches };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load branches for selection:', error);
    return { success: false, error: 'Failed to load branches.' };
  }
}

/**
 * Fetches available User accounts that can be linked to an employee.
 * Returns active users without an employee, plus optionally the user currently linked.
 */
export async function getAvailableUsersForLinking(
  currentEmployeeId?: string
): Promise<ActionResult<UserOption[]>> {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEE_READ);

    // Find users who either have no employee or are already linked to this employee
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          { employee: null },
          ...(currentEmployeeId
            ? [{ employee: { id: currentEmployeeId } }]
            : []),
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: {
          select: {
            name: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return {
      success: true,
      data: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        roleName: u.role.name,
      })),
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load available users:', error);
    return { success: false, error: 'Failed to load available user accounts.' };
  }
}

/**
 * Fetches approved employee designations.
 */
export async function getEmployeeDesignations(): Promise<
  ActionResult<string[]>
> {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEE_READ);

    return {
      success: true,
      data: [...APPROVED_DESIGNATIONS],
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load designations:', error);
    return { success: false, error: 'Failed to load designations.' };
  }
}

// ─── Write Operations ───────────────────────────────────────────────────────

/**
 * Creates a new employee after verifying permission, validation, and business rules.
 */
export async function createEmployee(
  data: Record<string, unknown>
): Promise<EmployeeFormState> {
  try {
    const currentUser = await requirePermission(PERMISSIONS.EMPLOYEE_CREATE);

    // Abuse Protection: Max 10 account creations per 10 minutes per administrator
    const rateLimitCheck = await checkAccountCreationRateLimit(currentUser.id);
    if (!rateLimitCheck.allowed) {
      logTrafficAnomaly({
        type: 'ACCOUNT_CREATION_THROTTLED',
        path: '/employees/actions',
        method: 'POST',
        userId: currentUser.id,
        reason:
          rateLimitCheck.reason || 'Account creation burst limit exceeded',
        details: { retryAfterSeconds: rateLimitCheck.retryAfterSeconds },
      });

      return {
        success: false,
        error: `Account creation rate limit reached. Please wait ${rateLimitCheck.retryAfterSeconds} second(s) before creating another staff account.`,
      };
    }

    // Support streamlined single "name" / "fullName" payload as well as firstName/lastName
    const normalizedPayload: Record<string, unknown> = { ...data };
    if (
      typeof normalizedPayload.name === 'string' &&
      !normalizedPayload.firstName
    ) {
      const split = splitEmployeeFullName(normalizedPayload.name);
      normalizedPayload.firstName = split.firstName;
      normalizedPayload.lastName = split.lastName;
    } else if (
      typeof normalizedPayload.fullName === 'string' &&
      !normalizedPayload.firstName
    ) {
      const split = splitEmployeeFullName(normalizedPayload.fullName);
      normalizedPayload.firstName = split.firstName;
      normalizedPayload.lastName = split.lastName;
    }

    // Validate input
    const parsed = createEmployeeSchema.safeParse(normalizedPayload);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_form';
        if (!fieldErrors[key]) fieldErrors[key] = [];
        fieldErrors[key].push(issue.message);
      }
      return {
        success: false,
        error: 'Please fix the validation errors below.',
        fieldErrors,
      };
    }

    const input = parsed.data;
    const normalizedPhone =
      normalizeIndianPhone(input.phone) ?? input.phone.trim();
    const effectiveLoginEmail = normalizeEmailAddress(
      input.loginEmail || input.email || ''
    );
    const normalizedEmployeeEmail = input.email
      ? normalizeEmailAddress(input.email)
      : '';

    // Check employeeCode, email, and phone uniqueness up-front across BOTH Employee & User tables
    const conflict = await findEmployeeIdentityConflicts(prisma, {
      employeeCode: input.employeeCode,
      email: effectiveLoginEmail || normalizedEmployeeEmail || null,
      phone: normalizedPhone,
      excludeUserId: input.userId || undefined,
    });
    if (conflict) {
      return {
        success: false,
        error: conflict.message,
        fieldErrors: conflict.fieldErrors,
      };
    }

    // Branch authorization check (if branchId is provided, or default to manager's branch)
    const scope = await getAuthorizedBranchScope(currentUser);
    let resolvedBranchId: string | null = null;
    if (input.branchId && input.branchId.trim().length > 0) {
      if (!isBranchAuthorized(scope, input.branchId)) {
        return {
          success: false,
          error:
            'Unauthorized: You do not have access to create employees for this branch.',
          fieldErrors: { branchId: ['Unauthorized branch selection.'] },
        };
      }

      const branch = await prisma.branch.findUnique({
        where: { id: input.branchId },
      });

      if (!branch) {
        return {
          success: false,
          error: 'Selected branch does not exist.',
          fieldErrors: { branchId: ['Invalid branch selected.'] },
        };
      }

      if (input.employmentStatus === 'ACTIVE' && branch.status !== 'ACTIVE') {
        return {
          success: false,
          error: 'Active employees cannot be assigned to an inactive branch.',
          fieldErrors: {
            branchId: [
              'Cannot assign an active employee to an inactive branch.',
            ],
          },
        };
      }

      resolvedBranchId = input.branchId;
    } else if (!scope.isAllBranches && scope.branchIds.length > 0) {
      resolvedBranchId = scope.branchIds[0];
    }

    // Rule 9: Explicit user linking or inline account creation
    let linkedUserId: string | null = null;
    let createdCredentials:
      { loginId: string; temporaryPassword: string } | undefined;

    const shouldCreateLogin =
      !input.userId &&
      input.createLoginAccount !== false &&
      effectiveLoginEmail.length > 0;
    const effectiveLoginPassword =
      (input.loginPassword && input.loginPassword.trim()) ||
      resolveEmployeeInitialPassword();

    if (shouldCreateLogin) {
      // Inline account creation requested (email + default/provided password)
      const normalizedEmail = effectiveLoginEmail;

      // Determine least-privileged role based on designation
      const targetDesignation = input.designation || 'Unassigned';
      const isManager = targetDesignation.toLowerCase().includes('manager');
      const targetRoleName = isManager ? ROLES.MANAGER : ROLES.STAFF;
      const roleRecord = await prisma.role.findUnique({
        where: { name: targetRoleName },
      });

      if (!roleRecord) {
        return {
          success: false,
          error: `System role "${targetRoleName}" not configured. Please contact administrator.`,
        };
      }

      const hashedPassword = await hashPassword(effectiveLoginPassword);

      // Parse dates
      const joiningDate = new Date(input.joiningDate);
      const dateOfBirth = input.dateOfBirth
        ? new Date(input.dateOfBirth)
        : null;

      // Create User and Employee atomically in a transaction guarded against races
      const { newEmployee, newUser } = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('emp-identity-lock'))`;
        const txConflict = await findEmployeeIdentityConflicts(tx, {
          employeeCode: input.employeeCode,
          email: normalizedEmail,
          phone: normalizedPhone,
        });
        if (txConflict) {
          throw new EmployeeIdentityConflictError(
            txConflict.message,
            txConflict.fieldErrors
          );
        }

        const createdUser = await tx.user.create({
          data: {
            name: `${input.firstName} ${input.lastName}`.trim(),
            email: normalizedEmail,
            passwordHash: hashedPassword,
            phone: normalizedPhone,
            roleId: roleRecord.id,
            isActive: input.employmentStatus === 'ACTIVE',
            emailVerified: new Date(),
            mustChangePassword: true,
          },
        });

        const emp = await tx.employee.create({
          data: {
            employeeCode: input.employeeCode,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: normalizedPhone,
            email: normalizedEmail,
            dateOfBirth,
            joiningDate,
            designation: targetDesignation,
            branchId: resolvedBranchId,
            employmentStatus: input.employmentStatus,
            salary: input.salary,
            salaryType: input.salaryType,
            address: input.address || null,
            emergencyContactName: input.emergencyContactName || null,
            emergencyContactPhone: input.emergencyContactPhone || null,
            userId: createdUser.id,
          },
          include: {
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
                city: true,
                status: true,
              },
            },
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: {
                  select: {
                    name: true,
                  },
                },
              },
            },
          },
        });

        return { newEmployee: emp, newUser: createdUser };
      });

      // Audit logs
      await createAuditLog({
        actorUserId: currentUser.id,
        branchId: newEmployee.branchId,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITY_TYPES.USER,
        entityId: newUser.id,
        description: `Created system login account "${newUser.email}" for employee "${newEmployee.firstName} ${newEmployee.lastName}" with role ${targetRoleName}`,
        afterData: { email: newUser.email, role: targetRoleName },
      }).catch((e: unknown) =>
        console.error('Failed to create user audit log:', e)
      );

      await createAuditLog({
        actorUserId: currentUser.id,
        branchId: newEmployee.branchId,
        action: AUDIT_ACTIONS.CREATE,
        entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
        entityId: newEmployee.id,
        description: `Created employee "${newEmployee.firstName} ${newEmployee.lastName}" (${newEmployee.employeeCode}) as ${newEmployee.designation} with linked account`,
        afterData: {
          employeeCode: newEmployee.employeeCode,
          firstName: newEmployee.firstName,
          lastName: newEmployee.lastName,
          designation: newEmployee.designation,
          branchId: newEmployee.branchId,
          employmentStatus: newEmployee.employmentStatus,
          salary: Number(newEmployee.salary),
          salaryType: newEmployee.salaryType,
        },
      }).catch((e: unknown) =>
        console.error('Failed to create employee audit log:', e)
      );

      const missingProfile = getMissingEmployeeProfileFields(newEmployee);
      if (missingProfile.length > 0) {
        await syncEmployeeProfileNotification({
          userId: newUser.id,
          employeeId: newEmployee.id,
          branchId: newEmployee.branchId,
          roleName: targetRoleName,
          missingFields: missingProfile,
        }).catch((e: unknown) =>
          console.error('Failed to send profile reminder notification:', e)
        );
      }

      revalidatePath('/employees');
      revalidatePath('/owner/employees');
      revalidatePath('/branches');
      revalidatePath('/owner/branches');
      revalidatePath('/users');
      revalidatePath('/owner/users');

      return {
        success: true,
        data: {
          ...newEmployee,
          salary: Number(newEmployee.salary),
        },
        createdCredentials: {
          loginId: newUser.email,
          temporaryPassword: effectiveLoginPassword,
        },
      };
    }

    if (input.userId && input.userId.trim().length > 0) {
      const targetUser = await prisma.user.findUnique({
        where: { id: input.userId },
        include: { employee: true },
      });

      if (!targetUser) {
        return {
          success: false,
          error: 'The selected user account does not exist.',
          fieldErrors: { userId: ['Selected user account was not found.'] },
        };
      }

      if (targetUser.employee) {
        return {
          success: false,
          error: 'This user account is already linked to another employee.',
          fieldErrors: {
            userId: ['User account is already linked to another staff member.'],
          },
        };
      }

      linkedUserId = targetUser.id;
    }

    // Parse dates
    const joiningDate = new Date(input.joiningDate);
    const dateOfBirth = input.dateOfBirth ? new Date(input.dateOfBirth) : null;

    // Create employee inside serialized check
    const employee = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('emp-identity-lock'))`;
      const txConflict = await findEmployeeIdentityConflicts(tx, {
        employeeCode: input.employeeCode,
        email: normalizedEmployeeEmail || null,
        phone: normalizedPhone,
        excludeUserId: linkedUserId || undefined,
      });
      if (txConflict) {
        throw new EmployeeIdentityConflictError(
          txConflict.message,
          txConflict.fieldErrors
        );
      }

      return tx.employee.create({
        data: {
          employeeCode: input.employeeCode,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: normalizedPhone,
          email: normalizedEmployeeEmail || null,
          dateOfBirth,
          joiningDate,
          designation: input.designation || 'Unassigned',
          branchId: resolvedBranchId,
          employmentStatus: input.employmentStatus,
          salary: input.salary,
          salaryType: input.salaryType,
          address: input.address || null,
          emergencyContactName: input.emergencyContactName || null,
          emergencyContactPhone: input.emergencyContactPhone || null,
          userId: linkedUserId,
        },
        include: {
          branch: {
            select: {
              id: true,
              name: true,
              code: true,
              city: true,
              status: true,
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      });
    });

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: employee.branchId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: employee.id,
      description: `Created employee "${employee.firstName} ${employee.lastName}" (${employee.employeeCode}) as ${employee.designation}`,
      afterData: {
        employeeCode: employee.employeeCode,
        firstName: employee.firstName,
        lastName: employee.lastName,
        designation: employee.designation,
        branchId: employee.branchId,
        employmentStatus: employee.employmentStatus,
        salary: Number(employee.salary),
        salaryType: employee.salaryType,
      },
    }).catch((e: unknown) =>
      console.error('Failed to create employee audit log:', e)
    );

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');
    revalidatePath('/users');
    revalidatePath('/owner/users');
    return {
      success: true,
      data: {
        ...employee,
        salary: Number(employee.salary),
      },
      createdCredentials,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof EmployeeIdentityConflictError) {
      return {
        success: false,
        error: error.message,
        fieldErrors: error.fieldErrors,
      };
    }
    console.error('Failed to create employee:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred while creating the employee. Please try again.',
    };
  }
}

/**
 * Updates an existing employee. Employee code is immutable.
 */
export async function updateEmployee(
  id: string,
  data: Record<string, unknown>
): Promise<EmployeeFormState> {
  try {
    const currentUser = await requirePermission(PERMISSIONS.EMPLOYEE_UPDATE);

    // Validate input
    const parsed = updateEmployeeSchema.safeParse(data);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_form';
        if (!fieldErrors[key]) fieldErrors[key] = [];
        fieldErrors[key].push(issue.message);
      }
      return {
        success: false,
        error: 'Please fix the validation errors below.',
        fieldErrors,
      };
    }

    // Verify employee exists
    const existing = await prisma.employee.findUnique({
      where: { id },
    });

    if (!existing) {
      return { success: false, error: 'Employee not found.' };
    }

    // Branch authorization check on existing record (if assigned)
    const scope = await getAuthorizedBranchScope(currentUser);
    if (existing.branchId && !isBranchAuthorized(scope, existing.branchId)) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to modify employees in this branch.',
      };
    }

    const input = parsed.data;

    // Rule 3: Branch must exist and if changing branch, verify it
    if (input.branchId && input.branchId !== existing.branchId) {
      if (!isBranchAuthorized(scope, input.branchId)) {
        return {
          success: false,
          error:
            'Unauthorized: You do not have permission to transfer an employee to that branch.',
          fieldErrors: { branchId: ['Unauthorized destination branch.'] },
        };
      }

      const newBranch = await prisma.branch.findUnique({
        where: { id: input.branchId },
      });

      if (!newBranch) {
        return {
          success: false,
          error: 'Selected branch does not exist.',
          fieldErrors: { branchId: ['Invalid branch selected.'] },
        };
      }

      if (
        (input.employmentStatus ?? existing.employmentStatus) === 'ACTIVE' &&
        newBranch.status !== 'ACTIVE'
      ) {
        return {
          success: false,
          error: 'Active employees cannot be assigned to an inactive branch.',
          fieldErrors: {
            branchId: [
              'Cannot assign an active employee to an inactive branch.',
            ],
          },
        };
      }
    }

    // Rule 9: User linking validation
    let resolvedUserId = existing.userId;
    if (input.userId !== undefined) {
      if (input.userId === null || input.userId.trim() === '') {
        resolvedUserId = null;
      } else if (input.userId !== existing.userId) {
        const targetUser = await prisma.user.findUnique({
          where: { id: input.userId },
          include: { employee: true },
        });

        if (!targetUser) {
          return {
            success: false,
            error: 'The selected user account does not exist.',
            fieldErrors: { userId: ['Selected user account was not found.'] },
          };
        }

        if (targetUser.employee && targetUser.employee.id !== id) {
          return {
            success: false,
            error: 'This user account is already linked to another employee.',
            fieldErrors: {
              userId: [
                'User account is already linked to another staff member.',
              ],
            },
          };
        }

        resolvedUserId = targetUser.id;
      }
    }

    // Parse dates if provided
    const joiningDate = input.joiningDate
      ? new Date(input.joiningDate)
      : undefined;
    const dateOfBirth =
      input.dateOfBirth !== undefined
        ? input.dateOfBirth
          ? new Date(input.dateOfBirth)
          : null
        : undefined;

    const normalizedUpdatePhone =
      input.phone !== undefined
        ? (normalizeIndianPhone(input.phone) ?? input.phone.trim())
        : undefined;
    const normalizedUpdateEmail =
      input.email !== undefined
        ? input.email
          ? normalizeEmailAddress(input.email)
          : null
        : undefined;

    // Prevent email or phone collisions with any other Employee or User
    const updateConflict = await findEmployeeIdentityConflicts(prisma, {
      email: normalizedUpdateEmail ?? null,
      phone: normalizedUpdatePhone ?? null,
      excludeEmployeeId: id,
      excludeUserId: resolvedUserId || existing.userId || undefined,
    });
    if (updateConflict) {
      return {
        success: false,
        error: updateConflict.message,
        fieldErrors: updateConflict.fieldErrors,
      };
    }

    // Update employee & sync linked User contact fields atomically
    const employee = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('emp-identity-lock'))`;
      const txConflict = await findEmployeeIdentityConflicts(tx, {
        email: normalizedUpdateEmail ?? null,
        phone: normalizedUpdatePhone ?? null,
        excludeEmployeeId: id,
        excludeUserId: resolvedUserId || existing.userId || undefined,
      });
      if (txConflict) {
        throw new EmployeeIdentityConflictError(
          txConflict.message,
          txConflict.fieldErrors
        );
      }

      const updatedEmp = await tx.employee.update({
        where: { id },
        data: {
          ...(input.firstName !== undefined && { firstName: input.firstName }),
          ...(input.lastName !== undefined && { lastName: input.lastName }),
          ...(normalizedUpdatePhone !== undefined && {
            phone: normalizedUpdatePhone,
          }),
          ...(normalizedUpdateEmail !== undefined && {
            email: normalizedUpdateEmail,
          }),
          ...(dateOfBirth !== undefined && { dateOfBirth }),
          ...(joiningDate !== undefined && { joiningDate }),
          ...(input.designation !== undefined && {
            designation: input.designation,
          }),
          ...(input.branchId !== undefined && { branchId: input.branchId }),
          ...(input.employmentStatus !== undefined && {
            employmentStatus: input.employmentStatus,
          }),
          ...(input.salary !== undefined && { salary: input.salary }),
          ...(input.salaryType !== undefined && {
            salaryType: input.salaryType,
          }),
          ...(input.address !== undefined && {
            address: input.address || null,
          }),
          ...(input.emergencyContactName !== undefined && {
            emergencyContactName: input.emergencyContactName || null,
          }),
          ...(input.emergencyContactPhone !== undefined && {
            emergencyContactPhone: input.emergencyContactPhone || null,
          }),
          userId: resolvedUserId,
        },
        include: {
          branch: {
            select: {
              id: true,
              name: true,
              code: true,
              city: true,
              status: true,
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      });

      if (resolvedUserId) {
        const linkedFullName =
          `${updatedEmp.firstName} ${updatedEmp.lastName}`.trim();
        await tx.user.update({
          where: { id: resolvedUserId },
          data: {
            ...(linkedFullName ? { name: linkedFullName } : {}),
            ...(normalizedUpdatePhone !== undefined
              ? { phone: normalizedUpdatePhone }
              : {}),
            ...(normalizedUpdateEmail ? { email: normalizedUpdateEmail } : {}),
            ...(input.employmentStatus !== undefined
              ? { isActive: input.employmentStatus === 'ACTIVE' }
              : {}),
          },
        });
      }

      return updatedEmp;
    });

    const syncedUpdate = await syncEmployeeLinkedUserAndRole({
      employeeId: employee.id,
      firstName: employee.firstName,
      lastName: employee.lastName,
      email: employee.email,
      phone: employee.phone,
      designation: employee.designation,
      employmentStatus: employee.employmentStatus,
      existingUserId: employee.userId,
      actorUserId: currentUser.id,
      branchId: employee.branchId,
    });

    const targetEmployeeForProfile = syncedUpdate.employee ?? employee;
    if (targetEmployeeForProfile.userId) {
      await syncEmployeeProfileNotification({
        userId: targetEmployeeForProfile.userId,
        employeeId: targetEmployeeForProfile.id,
        branchId: targetEmployeeForProfile.branchId,
        roleName: targetEmployeeForProfile.user?.role.name,
        missingFields: getMissingEmployeeProfileFields(employee),
      }).catch(() => {});
    }

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: employee.branchId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: employee.id,
      description: `Updated employee "${employee.firstName} ${employee.lastName}" (${employee.employeeCode})`,
      beforeData: {
        firstName: existing.firstName,
        lastName: existing.lastName,
        designation: existing.designation,
        branchId: existing.branchId,
        employmentStatus: existing.employmentStatus,
        salary: Number(existing.salary),
        salaryType: existing.salaryType,
        phone: existing.phone,
      },
      afterData: {
        firstName: employee.firstName,
        lastName: employee.lastName,
        designation: employee.designation,
        branchId: employee.branchId,
        employmentStatus: employee.employmentStatus,
        salary: Number(employee.salary),
        salaryType: employee.salaryType,
        phone: employee.phone,
      },
    }).catch((e: unknown) =>
      console.error('Failed to create employee update audit log:', e)
    );

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath(`/employees/${id}`);
    revalidatePath('/branches');
    revalidatePath('/owner/branches');
    revalidatePath('/users');
    revalidatePath('/owner/users');
    return {
      success: true,
      data: {
        ...(syncedUpdate.employee ?? employee),
        salary: Number(employee.salary),
      },
      createdCredentials: syncedUpdate.createdCredentials,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof EmployeeIdentityConflictError) {
      return {
        success: false,
        error: error.message,
        fieldErrors: error.fieldErrors,
      };
    }
    console.error('Failed to update employee:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred while updating the employee. Please try again.',
    };
  }
}

/**
 * Toggles an employee between ACTIVE and INACTIVE status.
 * Preserves all historical records.
 */
export async function toggleEmployeeStatus(
  id: string
): Promise<ActionResult<EmployeeItem>> {
  try {
    const currentUser = await requirePermission(
      PERMISSIONS.EMPLOYEE_DEACTIVATE
    );

    const existing = await prisma.employee.findUnique({
      where: { id },
      include: { branch: true },
    });

    if (!existing) {
      return { success: false, error: 'Employee not found.' };
    }

    const scope = await getAuthorizedBranchScope(currentUser);
    if (existing.branchId) {
      if (!isBranchAuthorized(scope, existing.branchId)) {
        return {
          success: false,
          error:
            'Unauthorized: You do not have permission to change employee status in this branch.',
        };
      }
    } else if (!scope.isAllBranches) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to change unassigned employee status.',
      };
    }

    const newStatus: EmploymentStatus =
      existing.employmentStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';

    // If reactivating, verify branch is active
    if (
      newStatus === 'ACTIVE' &&
      existing.branch &&
      existing.branch.status !== 'ACTIVE'
    ) {
      return {
        success: false,
        error:
          'Cannot activate employee because their assigned branch is currently inactive.',
      };
    }

    const employee = await prisma.employee.update({
      where: { id },
      data: { employmentStatus: newStatus },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            city: true,
            status: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: employee.branchId,
      action:
        newStatus === 'ACTIVE'
          ? AUDIT_ACTIONS.ACTIVATE
          : AUDIT_ACTIONS.DEACTIVATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: employee.id,
      description: `${newStatus === 'ACTIVE' ? 'Activated' : 'Deactivated'} employee "${employee.firstName} ${employee.lastName}" (${employee.employeeCode})`,
      beforeData: { employmentStatus: existing.employmentStatus },
      afterData: { employmentStatus: employee.employmentStatus },
    }).catch((e: unknown) =>
      console.error('Failed to create employee toggle audit log:', e)
    );

    // If deactivating, also deactivate linked user account and revoke active sessions
    if (newStatus === 'INACTIVE' && existing.userId) {
      await ensureSessionHistorySchema();
      await prisma.user.update({
        where: { id: existing.userId },
        data: { isActive: false },
      });
      await prisma.session.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: new Date(), endReason: 'USER_INACTIVE' },
      });
    } else if (newStatus === 'ACTIVE' && existing.userId) {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { isActive: true },
      });
    }

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath(`/employees/${id}`);
    return {
      success: true,
      data: {
        ...employee,
        salary: Number(employee.salary),
      },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to toggle employee status:', error);
    return {
      success: false,
      error: 'Failed to update employee status. Please try again.',
    };
  }
}

/**
 * Safely deletes or deactivates an employee.
 * - If historical operational records exist (attendance, salary, bonuses, etc.),
 *   permanent deletion is prohibited: active employees are safely deactivated
 *   and already-inactive employees are preserved for audit compliance.
 * - If zero historical records exist, clean deletion of the employee and
 *   their linked user account is performed.
 */
export async function deleteEmployee(
  id: string
): Promise<ActionResult<{ deactivated: boolean }>> {
  try {
    const currentUser = await requirePermission(
      PERMISSIONS.EMPLOYEE_DEACTIVATE
    );

    const existing = await prisma.employee.findUnique({
      where: { id },
      include: { branch: true, user: true },
    });

    if (!existing) {
      return { success: false, error: 'Employee not found.' };
    }

    const scope = await getAuthorizedBranchScope(currentUser);
    if (existing.branchId) {
      if (!isBranchAuthorized(scope, existing.branchId)) {
        return {
          success: false,
          error:
            'Unauthorized: You do not have permission to delete or deactivate employees in this branch.',
        };
      }
    } else if (!scope.isAllBranches) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to delete unassigned employees.',
      };
    }

    // Check historical operational records
    const [
      attendanceCount,
      salaryRecordCount,
      salaryStructureCount,
      bonusCount,
      incentiveCount,
      issueCount,
    ] = await Promise.all([
      prisma.attendance.count({ where: { employeeId: id } }),
      prisma.salaryRecord.count({ where: { employeeId: id } }),
      prisma.salaryStructure.count({ where: { employeeId: id } }),
      prisma.bonus.count({ where: { employeeId: id } }),
      prisma.incentive.count({ where: { employeeId: id } }),
      prisma.customerIssue.count({ where: { assignedTo: id } }),
    ]);

    const totalRecords =
      attendanceCount +
      salaryRecordCount +
      salaryStructureCount +
      bonusCount +
      incentiveCount +
      issueCount;

    if (totalRecords > 0) {
      // Historical records must NEVER be deleted.
      if (existing.employmentStatus === 'ACTIVE') {
        // Safe deactivation workflow
        if (existing.userId) {
          await ensureSessionHistorySchema();
        }
        await prisma.$transaction(async (tx) => {
          await tx.employee.update({
            where: { id },
            data: { employmentStatus: 'INACTIVE' },
          });

          if (existing.userId) {
            await tx.user.update({
              where: { id: existing.userId },
              data: { isActive: false },
            });
            await tx.session.updateMany({
              where: { userId: existing.userId, revokedAt: null },
              data: { revokedAt: new Date(), endReason: 'USER_INACTIVE' },
            });
          }
        });

        await createAuditLog({
          actorUserId: currentUser.id,
          branchId: existing.branchId,
          action: AUDIT_ACTIONS.DEACTIVATE,
          entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
          entityId: existing.id,
          description: `Safely deactivated employee "${existing.firstName} ${existing.lastName}" (${existing.employeeCode}) to preserve ${totalRecords} historical records`,
          beforeData: { employmentStatus: 'ACTIVE' },
          afterData: { employmentStatus: 'INACTIVE' },
        }).catch((e) =>
          console.error('Failed to create audit log for safe deactivation:', e)
        );

        revalidatePath('/employees');
        revalidatePath('/owner/employees');
        revalidatePath(`/employees/${id}`);

        return {
          success: true,
          data: { deactivated: true },
          message: `Employee "${existing.firstName} ${existing.lastName}" has ${totalRecords} historical operational records and was safely deactivated instead of deleted to preserve compliance records.`,
        };
      } else {
        // Already inactive and has operational history
        return {
          success: false,
          error: `Cannot permanently delete employee "${existing.firstName} ${existing.lastName}" because historical records (${totalRecords} attendance, salary, or payroll records) must be preserved for auditing. This employee is already deactivated.`,
        };
      }
    }

    // Zero historical records: Clean delete permitted
    await prisma.$transaction(async (tx) => {
      await tx.employee.delete({
        where: { id },
      });

      if (existing.userId) {
        await tx.session.deleteMany({ where: { userId: existing.userId } });
        await tx.user.delete({ where: { id: existing.userId } });
      }
    });

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: existing.branchId,
      action: AUDIT_ACTIONS.DELETE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: existing.id,
      description: `Deleted employee "${existing.firstName} ${existing.lastName}" (${existing.employeeCode}) who had no operational history`,
    }).catch((e) =>
      console.error('Failed to create audit log for employee deletion:', e)
    );

    revalidatePath('/employees');
    revalidatePath('/owner/employees');

    return {
      success: true,
      data: { deactivated: false },
      message: `Employee "${existing.firstName} ${existing.lastName}" has been permanently removed.`,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to delete employee:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred while deleting the employee. Please try again.',
    };
  }
}

/**
 * Mass hires up to 100 employees in one batch using only the 6 core hiring fields:
 * name, email, phone, employeeCode, joiningDate, and salary.
 * Automatically creates linked staff login accounts with the default initial password
 * and sends a non-blocking notification to each new hire to finish their Edit Profile fields.
 */
export async function massHireEmployees(
  rawRows: unknown
): Promise<ActionResult<MassHireResult>> {
  const effectiveDefaultPassword = resolveEmployeeInitialPassword();

  try {
    const currentUser = await requirePermission(PERMISSIONS.EMPLOYEE_CREATE);
    const scope = await getAuthorizedBranchScope(currentUser);

    if (!scope.isAllBranches && scope.branchIds.length === 0) {
      return {
        success: false,
        error:
          'Unauthorized: No active branch scope assigned to your manager account.',
      };
    }

    const rateLimitCheck = await checkAccountCreationRateLimit(currentUser.id);
    if (!rateLimitCheck.allowed) {
      logTrafficAnomaly({
        type: 'ACCOUNT_CREATION_THROTTLED',
        path: '/employees/mass-hire',
        method: 'POST',
        userId: currentUser.id,
        reason: rateLimitCheck.reason || 'Bulk hire rate limit exceeded',
        details: { retryAfterSeconds: rateLimitCheck.retryAfterSeconds },
      });
      return {
        success: false,
        error: `Account creation rate limit reached. Please wait ${rateLimitCheck.retryAfterSeconds} second(s) before submitting another batch.`,
      };
    }

    const parsed = massHireSchema.safeParse(rawRows);
    const rowErrors: Record<number, string[]> = {};

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const idx = typeof issue.path[0] === 'number' ? issue.path[0] : 0;
        const field = issue.path[1] ? `${String(issue.path[1])}: ` : '';
        if (!rowErrors[idx]) rowErrors[idx] = [];
        rowErrors[idx].push(`${field}${issue.message}`);
      }
      return {
        success: false,
        error:
          'Some employee rows contain validation errors. Please review and fix them.',
        data: {
          createdCount: 0,
          employees: [],
          defaultPassword: effectiveDefaultPassword,
          rowErrors,
        },
      };
    }

    const rows = parsed.data.map((r) => ({
      ...r,
      email: normalizeEmailAddress(r.email),
      phone: normalizeIndianPhone(r.phone) ?? r.phone.trim(),
      employeeCode: normalizeEmployeeCode(r.employeeCode),
    }));

    // Check in-batch duplicates for Employee ID, Email, AND Phone
    const seenCodes = new Map<string, number>();
    const seenEmails = new Map<string, number>();
    const seenPhones = new Map<string, number>();
    rows.forEach((row, index) => {
      if (seenCodes.has(row.employeeCode)) {
        if (!rowErrors[index]) rowErrors[index] = [];
        rowErrors[index].push(
          `Duplicate Employee ID "${row.employeeCode}" in this batch (row ${(seenCodes.get(row.employeeCode) ?? 0) + 1}).`
        );
      } else {
        seenCodes.set(row.employeeCode, index);
      }

      if (seenEmails.has(row.email)) {
        if (!rowErrors[index]) rowErrors[index] = [];
        rowErrors[index].push(
          `Duplicate email "${row.email}" in this batch (row ${(seenEmails.get(row.email) ?? 0) + 1}).`
        );
      } else {
        seenEmails.set(row.email, index);
      }

      if (seenPhones.has(row.phone)) {
        if (!rowErrors[index]) rowErrors[index] = [];
        rowErrors[index].push(
          `Duplicate phone "${row.phone}" in this batch (row ${(seenPhones.get(row.phone) ?? 0) + 1}).`
        );
      } else {
        seenPhones.set(row.phone, index);
      }
    });

    const allEmailCandidates = rows.map((r) => r.email);
    const allPhoneVariants = Array.from(
      new Set(rows.flatMap((r) => buildPhoneMatchVariants(r.phone)))
    );

    // Check database collisions across BOTH Employee & User in parallel
    const [
      existingCodes,
      existingEmpEmails,
      existingUserEmails,
      existingEmpPhones,
      existingUserPhones,
      staffRole,
    ] = await Promise.all([
      prisma.employee.findMany({
        where: { employeeCode: { in: rows.map((r) => r.employeeCode) } },
        select: { employeeCode: true },
      }),
      prisma.employee.findMany({
        where: { email: { in: allEmailCandidates, mode: 'insensitive' } },
        select: { email: true },
      }),
      prisma.user.findMany({
        where: { email: { in: allEmailCandidates, mode: 'insensitive' } },
        select: { email: true },
      }),
      prisma.employee.findMany({
        where: { phone: { in: allPhoneVariants } },
        select: { phone: true },
      }),
      prisma.user.findMany({
        where: { phone: { in: allPhoneVariants } },
        select: { phone: true },
      }),
      prisma.role.findUnique({
        where: { name: ROLES.STAFF },
        select: { id: true, name: true },
      }),
    ]);

    if (!staffRole) {
      return {
        success: false,
        error:
          'System role "STAFF" is not configured. Please contact administrator.',
      };
    }

    const dbCodeSet = new Set(
      existingCodes.map((e) => e.employeeCode.toUpperCase())
    );
    const dbEmailSet = new Set([
      ...existingEmpEmails
        .map((e) => (e.email || '').toLowerCase())
        .filter(Boolean),
      ...existingUserEmails.map((u) => u.email.toLowerCase()),
    ]);
    const dbPhoneSet = new Set([
      ...existingEmpPhones.map(
        (e) => normalizeIndianPhone(e.phone) ?? e.phone.trim()
      ),
      ...existingUserPhones
        .map((u) => normalizeIndianPhone(u.phone) ?? (u.phone || '').trim())
        .filter(Boolean),
    ]);

    rows.forEach((row, index) => {
      if (dbCodeSet.has(row.employeeCode)) {
        if (!rowErrors[index]) rowErrors[index] = [];
        rowErrors[index].push(
          `Employee ID "${row.employeeCode}" already exists in the system.`
        );
      }
      if (dbEmailSet.has(row.email)) {
        if (!rowErrors[index]) rowErrors[index] = [];
        rowErrors[index].push(
          `Email "${row.email}" is already used by another staff member or user.`
        );
      }
      if (dbPhoneSet.has(row.phone)) {
        if (!rowErrors[index]) rowErrors[index] = [];
        rowErrors[index].push(
          `Phone "${row.phone}" is already registered to another user or staff member.`
        );
      }
    });

    if (Object.keys(rowErrors).length > 0) {
      return {
        success: false,
        error:
          'Please resolve duplicate or conflicting employee rows before submitting.',
        data: {
          createdCount: 0,
          employees: [],
          defaultPassword: effectiveDefaultPassword,
          rowErrors,
        },
      };
    }

    const defaultBranchId =
      !scope.isAllBranches && scope.branchIds.length > 0
        ? scope.branchIds[0]
        : null;
    const hashedPassword = await hashPassword(effectiveDefaultPassword);
    const verifiedAt = new Date();

    const createdEmployees = await prisma.$transaction(async (tx) => {
      const createdList: EmployeeItem[] = [];

      for (const row of rows) {
        const { firstName, lastName } = splitEmployeeFullName(row.name);
        const joiningDate = new Date(row.joiningDate);

        const createdUser = await tx.user.create({
          data: {
            name: row.name,
            email: row.email,
            passwordHash: hashedPassword,
            phone: row.phone,
            roleId: staffRole.id,
            isActive: true,
            emailVerified: verifiedAt,
            mustChangePassword: true,
          },
        });

        const emp = await tx.employee.create({
          data: {
            employeeCode: row.employeeCode,
            firstName,
            lastName,
            phone: row.phone,
            email: row.email,
            joiningDate,
            designation: 'Unassigned',
            branchId: defaultBranchId,
            employmentStatus: 'ACTIVE',
            salary: row.salary,
            salaryType: 'MONTHLY',
            userId: createdUser.id,
          },
          include: {
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
                city: true,
                status: true,
              },
            },
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: { select: { name: true } },
              },
            },
          },
        });

        createdList.push({
          ...emp,
          salary: Number(emp.salary),
        });
      }

      return createdList;
    });

    // Fire non-blocking profile completion notifications & batch audit log
    await Promise.all(
      createdEmployees.map((emp) => {
        if (!emp.userId) return Promise.resolve();
        const missing = getMissingEmployeeProfileFields(emp);
        if (missing.length === 0) return Promise.resolve();
        return syncEmployeeProfileNotification({
          userId: emp.userId,
          employeeId: emp.id,
          branchId: emp.branchId,
          roleName: ROLES.STAFF,
          missingFields: missing,
        }).catch(() => {});
      })
    );

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: defaultBranchId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: createdEmployees[0]?.id ?? 'bulk-hire',
      description: `Mass hired ${createdEmployees.length} employee(s): ${createdEmployees
        .slice(0, 10)
        .map((e) => e.employeeCode)
        .join(', ')}${createdEmployees.length > 10 ? '...' : ''}`,
      afterData: {
        count: createdEmployees.length,
        employeeCodes: createdEmployees.map((e) => e.employeeCode),
      },
    }).catch((e) => console.error('Failed to log mass hire audit:', e));

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');
    revalidatePath('/users');
    revalidatePath('/owner/users');

    return {
      success: true,
      data: {
        createdCount: createdEmployees.length,
        employees: createdEmployees,
        defaultPassword: effectiveDefaultPassword,
      },
      message: `Successfully hired ${createdEmployees.length} employee(s) with default login password.`,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to mass hire employees:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred during mass hiring. No employees were partially created.',
    };
  }
}

/**
 * Mass fires (deactivates or permanently removes when zero history exists) multiple selected employees.
 * Preserves historical payroll/attendance audit compliance and strictly blocks firing self or OWNER accounts.
 */
export async function massFireEmployees(
  rawInput: unknown
): Promise<ActionResult<MassFireResult>> {
  try {
    const currentUser = await requirePermission(
      PERMISSIONS.EMPLOYEE_DEACTIVATE
    );
    const scope = await getAuthorizedBranchScope(currentUser);

    const parsed = massFireSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? 'Invalid mass fire request.',
      };
    }

    const { employeeIds, mode, reason } = parsed.data;
    const uniqueIds = Array.from(new Set(employeeIds));

    const targets = await prisma.employee.findMany({
      where: { id: { in: uniqueIds } },
      include: {
        user: {
          include: {
            role: { select: { name: true } },
          },
        },
      },
    });

    if (targets.length === 0) {
      return {
        success: false,
        error: 'None of the selected employees were found.',
      };
    }

    const skippedReasons: string[] = [];
    const authorizedTargets: typeof targets = [];

    for (const emp of targets) {
      if (emp.userId === currentUser.id) {
        skippedReasons.push(
          `${emp.firstName} ${emp.lastName} (${emp.employeeCode}): cannot fire your own logged-in account.`
        );
        continue;
      }
      if (emp.user?.role.name === ROLES.OWNER) {
        skippedReasons.push(
          `${emp.firstName} ${emp.lastName} (${emp.employeeCode}): owner accounts cannot be fired.`
        );
        continue;
      }
      if (emp.branchId) {
        if (!isBranchAuthorized(scope, emp.branchId)) {
          skippedReasons.push(
            `${emp.firstName} ${emp.lastName} (${emp.employeeCode}): outside your authorized branch scope.`
          );
          continue;
        }
      } else if (!scope.isAllBranches) {
        skippedReasons.push(
          `${emp.firstName} ${emp.lastName} (${emp.employeeCode}): unassigned employees require Owner access.`
        );
        continue;
      }
      authorizedTargets.push(emp);
    }

    if (authorizedTargets.length === 0) {
      return {
        success: false,
        error: skippedReasons[0] || 'No eligible employees selected.',
      };
    }

    await ensureSessionHistorySchema();

    const deletableIds: string[] = [];
    const deletableUserIds: string[] = [];
    const deactivateIds: string[] = [];
    const deactivateUserIds: string[] = [];

    if (mode === 'DEACTIVATE') {
      for (const emp of authorizedTargets) {
        if (emp.employmentStatus === 'INACTIVE') {
          skippedReasons.push(
            `${emp.firstName} ${emp.lastName} (${emp.employeeCode}): already inactive.`
          );
          continue;
        }
        deactivateIds.push(emp.id);
        if (emp.userId) deactivateUserIds.push(emp.userId);
      }
    } else {
      // mode === 'REMOVE': delete cleanly if zero operational history, otherwise safely deactivate
      const authIds = authorizedTargets.map((e) => e.id);
      const [att, salRec, salStruct, bon, inc, iss] = await Promise.all([
        prisma.attendance.groupBy({
          by: ['employeeId'],
          where: { employeeId: { in: authIds } },
          _count: { _all: true },
        }),
        prisma.salaryRecord.groupBy({
          by: ['employeeId'],
          where: { employeeId: { in: authIds } },
          _count: { _all: true },
        }),
        prisma.salaryStructure.groupBy({
          by: ['employeeId'],
          where: { employeeId: { in: authIds } },
          _count: { _all: true },
        }),
        prisma.bonus.groupBy({
          by: ['employeeId'],
          where: { employeeId: { in: authIds } },
          _count: { _all: true },
        }),
        prisma.incentive.groupBy({
          by: ['employeeId'],
          where: { employeeId: { in: authIds } },
          _count: { _all: true },
        }),
        prisma.customerIssue.groupBy({
          by: ['assignedTo'],
          where: { assignedTo: { in: authIds } },
          _count: { _all: true },
        }),
      ]);

      const historySet = new Set<string>();
      for (const g of [...att, ...salRec, ...salStruct, ...bon, ...inc]) {
        if (g._count._all > 0) historySet.add(g.employeeId);
      }
      for (const g of iss) {
        if (g.assignedTo && g._count._all > 0) historySet.add(g.assignedTo);
      }

      for (const emp of authorizedTargets) {
        if (historySet.has(emp.id)) {
          if (emp.employmentStatus === 'INACTIVE') {
            skippedReasons.push(
              `${emp.firstName} ${emp.lastName} (${emp.employeeCode}): already inactive with compliance history.`
            );
            continue;
          }
          deactivateIds.push(emp.id);
          if (emp.userId) deactivateUserIds.push(emp.userId);
        } else {
          deletableIds.push(emp.id);
          if (emp.userId) deletableUserIds.push(emp.userId);
        }
      }
    }

    if (deletableIds.length === 0 && deactivateIds.length === 0) {
      return {
        success: false,
        error:
          skippedReasons[0] || 'No active or removable employees to process.',
      };
    }

    const now = new Date();
    const allAffectedIds = [...deletableIds, ...deactivateIds];

    await prisma.$transaction(async (tx) => {
      // Dismiss any open profile completion alerts
      await tx.notification.updateMany({
        where: {
          entityType: 'EMPLOYEE_PROFILE',
          entityId: { in: allAffectedIds },
          isDismissed: false,
        },
        data: { isDismissed: true, dismissedAt: now },
      });

      if (deactivateIds.length > 0) {
        await tx.employee.updateMany({
          where: { id: { in: deactivateIds } },
          data: { employmentStatus: 'INACTIVE' },
        });
        if (deactivateUserIds.length > 0) {
          await tx.user.updateMany({
            where: { id: { in: deactivateUserIds } },
            data: { isActive: false },
          });
          await tx.session.updateMany({
            where: { userId: { in: deactivateUserIds }, revokedAt: null },
            data: { revokedAt: now, endReason: 'USER_INACTIVE' },
          });
        }
      }

      if (deletableIds.length > 0) {
        await tx.employee.deleteMany({
          where: { id: { in: deletableIds } },
        });
        if (deletableUserIds.length > 0) {
          await tx.session.deleteMany({
            where: { userId: { in: deletableUserIds } },
          });
          await tx.user.deleteMany({
            where: { id: { in: deletableUserIds } },
          });
        }
      }
    });

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: null,
      action:
        deletableIds.length > 0
          ? AUDIT_ACTIONS.DELETE
          : AUDIT_ACTIONS.DEACTIVATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: allAffectedIds[0] ?? 'mass-fire',
      description: `Mass fire (${mode}): deactivated ${deactivateIds.length}, permanently deleted ${deletableIds.length} employee(s)${
        reason ? ` — Reason: ${reason}` : ''
      }`,
      metadata: {
        mode,
        reason: reason || null,
        deactivatedIds: deactivateIds,
        deletedIds: deletableIds,
        skippedReasons,
      },
    }).catch((e) => console.error('Failed to log mass fire audit:', e));

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');
    revalidatePath('/users');
    revalidatePath('/owner/users');

    const parts: string[] = [];
    if (deactivateIds.length > 0)
      parts.push(`${deactivateIds.length} deactivated`);
    if (deletableIds.length > 0)
      parts.push(`${deletableIds.length} permanently deleted`);
    if (skippedReasons.length > 0)
      parts.push(`${skippedReasons.length} skipped`);

    return {
      success: true,
      data: {
        deactivatedCount: deactivateIds.length,
        deletedCount: deletableIds.length,
        skippedCount: skippedReasons.length,
        skippedReasons,
      },
      message: `Mass fire completed: ${parts.join(', ')}.`,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to mass fire employees:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred during mass firing. Please try again.',
    };
  }
}

/**
 * Resets the password for an employee's linked system user account.
 * Requires Owner authority. Hashes password with bcrypt,
 * invalidates existing sessions, and writes audit record.
 */
export async function resetEmployeePassword(
  employeeId: string,
  newPassword: string,
  confirmPassword?: string
): Promise<ActionResult> {
  try {
    const currentUser = await requireAuthentication();

    if (currentUser.role !== 'OWNER') {
      return {
        success: false,
        error:
          'Unauthorized: Only restaurant owners can reset employee login credentials.',
      };
    }

    const parsed = resetEmployeePasswordSchema.safeParse({
      employeeId,
      newPassword,
      confirmPassword: confirmPassword || newPassword,
    });

    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? 'Invalid password format.',
      };
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { user: true },
    });

    if (!employee || !employee.userId || !employee.user) {
      return {
        success: false,
        error: 'Employee does not have a linked system user account.',
      };
    }

    const scope = await getAuthorizedBranchScope(currentUser);
    if (employee.branchId) {
      if (!isBranchAuthorized(scope, employee.branchId)) {
        return {
          success: false,
          error:
            'Unauthorized: You do not have permission to modify employees in this branch.',
        };
      }
    } else if (!scope.isAllBranches) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to modify unassigned employees.',
      };
    }

    const hashedPassword = await hashPassword(parsed.data.newPassword);

    await ensureSessionHistorySchema();
    await prisma.$transaction([
      prisma.user.update({
        where: { id: employee.userId! },
        data: {
          passwordHash: hashedPassword,
          passwordChangedAt: new Date(),
          mustChangePassword: true,
        },
      }),
      // Invalidate all existing sessions (preserving session history)
      prisma.session.updateMany({
        where: { userId: employee.userId!, revokedAt: null },
        data: { revokedAt: new Date(), endReason: 'PASSWORD_RESET' },
      }),
    ]);

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: employee.branchId,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: employee.userId,
      description: `Reset password for employee user account "${employee.user.email}" (${employee.firstName} ${employee.lastName}) and invalidated active sessions`,
      metadata: { employeeId: employee.id, userEmail: employee.user.email },
    }).catch((e) => console.error('Failed to log password reset audit:', e));

    return {
      success: true,
      message:
        'Password reset successfully. Active sessions have been invalidated.',
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to reset employee password:', error);
    return {
      success: false,
      error: 'Failed to reset employee password. Please try again.',
    };
  }
}

/**
 * Creates a system login account for an existing employee who does not have one yet.
 * Assigns least-privileged role (MANAGER if designation contains Manager, otherwise STAFF).
 */
export async function createLoginAccountForExistingEmployee(
  employeeId: string,
  loginEmail: string,
  temporaryPassword: string,
  confirmPassword?: string
): Promise<ActionResult<{ loginId: string; temporaryPassword: string }>> {
  try {
    const currentUser = await requireAuthentication();

    if (currentUser.role !== 'OWNER') {
      return {
        success: false,
        error:
          'Unauthorized: Only restaurant owners can create employee login credentials.',
      };
    }

    const parsed = createLoginAccountSchema.safeParse({
      employeeId,
      email: loginEmail,
      password: temporaryPassword,
      confirmPassword: confirmPassword || temporaryPassword,
    });

    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? 'Invalid credentials input.',
      };
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { user: true },
    });

    if (!employee) {
      return { success: false, error: 'Employee not found.' };
    }

    if (employee.userId) {
      return {
        success: false,
        error: 'This employee already has a linked system user account.',
      };
    }

    const scope = await getAuthorizedBranchScope(currentUser);
    if (employee.branchId) {
      if (!isBranchAuthorized(scope, employee.branchId)) {
        return {
          success: false,
          error:
            'Unauthorized: You do not have permission to modify employees in this branch.',
        };
      }
    } else if (!scope.isAllBranches) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to modify unassigned employees.',
      };
    }

    const cleanLoginEmail = normalizeEmailAddress(parsed.data.email);
    const empNormalizedPhone =
      normalizeIndianPhone(employee.phone) ?? employee.phone.trim();

    const loginConflict = await findEmployeeIdentityConflicts(prisma, {
      email: cleanLoginEmail,
      phone: empNormalizedPhone,
      excludeEmployeeId: employee.id,
    });

    if (loginConflict) {
      return {
        success: false,
        error: loginConflict.message,
      };
    }

    // Determine role: least-privileged
    const isManager = employee.designation.toLowerCase().includes('manager');
    const targetRoleName = isManager ? ROLES.MANAGER : ROLES.STAFF;
    const roleRecord = await prisma.role.findUnique({
      where: { name: targetRoleName },
    });

    if (!roleRecord) {
      return {
        success: false,
        error: `System role "${targetRoleName}" not configured.`,
      };
    }

    const hashedPassword = await hashPassword(parsed.data.password);

    const user = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          name: `${employee.firstName} ${employee.lastName}`.trim(),
          email: cleanLoginEmail,
          passwordHash: hashedPassword,
          phone: empNormalizedPhone,
          roleId: roleRecord.id,
          isActive: employee.employmentStatus === 'ACTIVE',
          emailVerified: new Date(),
          mustChangePassword: true,
        },
      });

      await tx.employee.update({
        where: { id: employee.id },
        data: {
          userId: newUser.id,
          ...(!employee.email ? { email: cleanLoginEmail } : {}),
        },
      });

      return newUser;
    });

    await createAuditLog({
      actorUserId: currentUser.id,
      branchId: employee.branchId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: user.id,
      description: `Created login account "${user.email}" for employee "${employee.firstName} ${employee.lastName}" with role ${targetRoleName}`,
      afterData: { email: user.email, role: targetRoleName },
    }).catch((e) => console.error('Failed to log user creation audit:', e));

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath(`/employees/${employeeId}`);

    return {
      success: true,
      data: {
        loginId: user.email,
        temporaryPassword: parsed.data.password,
      },
      message: `System login account created successfully for ${employee.firstName} ${employee.lastName}.`,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to create login account for employee:', error);
    return {
      success: false,
      error: 'An unexpected error occurred while creating the login account.',
    };
  }
}

/**
 * Checks whether a given email / login ID is available for account creation.
 */
export async function checkLoginIdAvailability(
  email: string
): Promise<ActionResult<{ available: boolean }>> {
  try {
    await requireAuthentication();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Invalid email address.' };
    }

    const existing = await prisma.user.findUnique({
      where: { email: cleanEmail },
      select: { id: true },
    });

    return {
      success: true,
      data: { available: !existing },
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to check login ID availability:', error);
    return {
      success: false,
      error: 'Failed to verify login ID availability.',
    };
  }
}

/**
 * Assigns or reassigns an employee's restaurant branch and job designation/work.
 */
export async function assignBranchAndWork(
  data: AssignBranchWorkInput
): Promise<EmployeeFormState> {
  try {
    const user = await requirePermission(PERMISSIONS.EMPLOYEE_UPDATE);
    const scope = await getAuthorizedBranchScope(user);

    const parsed = assignBranchWorkSchema.safeParse(data);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid assignment data.',
      };
    }

    const { employeeId, branchId, designation, categoryIds } = parsed.data;

    // Branch authorization check
    if (!isBranchAuthorized(scope, branchId)) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to assign employees to this branch.',
      };
    }

    const existingEmployee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { branch: true },
    });

    if (!existingEmployee) {
      return { success: false, error: 'Employee not found.' };
    }

    if (
      existingEmployee.branchId &&
      !isBranchAuthorized(scope, existingEmployee.branchId)
    ) {
      return {
        success: false,
        error:
          'Unauthorized: You do not have permission to reassign this employee.',
      };
    }

    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) {
      return { success: false, error: 'Selected branch does not exist.' };
    }

    await ensureEmployeeCategorySchema();

    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employeeId },
        data: {
          branchId,
          designation,
        },
        include: {
          branch: {
            select: {
              id: true,
              name: true,
              code: true,
              city: true,
              status: true,
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: { select: { name: true } },
            },
          },
        },
      });

      if (categoryIds !== undefined) {
        const validCategories =
          categoryIds.length > 0
            ? await tx.menuCategory.findMany({
                where: { id: { in: categoryIds } },
                select: { id: true },
              })
            : [];
        const uniqueIds = Array.from(new Set(validCategories.map((c) => c.id)));
        await tx.employeeCategory.deleteMany({ where: { employeeId } });
        if (uniqueIds.length > 0) {
          await tx.employeeCategory.createMany({
            data: uniqueIds.map((categoryId) => ({ employeeId, categoryId })),
            skipDuplicates: true,
          });
        }
      }

      return emp;
    });

    const synced = await syncEmployeeLinkedUserAndRole({
      employeeId: updated.id,
      firstName: updated.firstName,
      lastName: updated.lastName,
      email: updated.email,
      phone: updated.phone,
      designation,
      employmentStatus: updated.employmentStatus,
      existingUserId: updated.userId,
      actorUserId: user.id,
      branchId,
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: employeeId,
      description: `Assigned branch "${updated.branch?.name}" and designation "${designation}" to employee ${updated.firstName} ${updated.lastName} (${updated.employeeCode})`,
      afterData: { branchId, designation },
    }).catch((e: unknown) => console.error('Failed to create audit log:', e));

    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');
    revalidatePath('/users');
    revalidatePath('/owner/users');

    return {
      success: true,
      data: {
        ...(synced.employee ?? updated),
        salary: Number(updated.salary),
      },
      createdCredentials: synced.createdCredentials,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to assign branch and work:', error);
    return {
      success: false,
      error: 'Failed to assign branch and work. Please try again.',
    };
  }
}

/**
 * Fetches active menu categories (Pizza, Burger, etc.) for staff category assignment.
 */
export async function getMenuCategoriesForStaff(): Promise<
  ActionResult<MenuCategoryOption[]>
> {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const categories = await prisma.menuCategory.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return { success: true, data: categories };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to load menu categories:', error);
    return { success: false, error: 'Failed to load menu categories.' };
  }
}

/**
 * Replaces the menu categories assigned to a staff member.
 * Enforces EMPLOYEE_UPDATE permission and branch authorization for Managers.
 */
export async function assignEmployeeCategories(
  employeeId: string,
  categoryIds: string[]
): Promise<ActionResult<{ employeeId: string; categoryIds: string[] }>> {
  try {
    const user = await requirePermission(PERMISSIONS.EMPLOYEE_UPDATE);
    const scope = await getAuthorizedBranchScope(user);

    if (!employeeId) {
      return { success: false, error: 'Employee ID is required.' };
    }

    await ensureEmployeeCategorySchema();

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        branchId: true,
      },
    });

    if (!employee) {
      return { success: false, error: 'Employee not found.' };
    }

    if (
      !scope.isAllBranches &&
      (!employee.branchId || !isBranchAuthorized(scope, employee.branchId))
    ) {
      return {
        success: false,
        error:
          'Unauthorized: You can only assign categories for employees in your branch.',
      };
    }

    const cleanIds = Array.from(
      new Set(categoryIds.map((id) => id.trim()).filter(Boolean))
    );

    const validCategories =
      cleanIds.length > 0
        ? await prisma.menuCategory.findMany({
            where: { id: { in: cleanIds } },
            select: { id: true, name: true },
          })
        : [];
    const validIds = validCategories.map((c) => c.id);

    await prisma.$transaction(async (tx) => {
      await tx.employeeCategory.deleteMany({ where: { employeeId } });
      if (validIds.length > 0) {
        await tx.employeeCategory.createMany({
          data: validIds.map((categoryId) => ({ employeeId, categoryId })),
          skipDuplicates: true,
        });
      }
    });

    await createAuditLog({
      actorUserId: user.id,
      branchId: employee.branchId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
      entityId: employeeId,
      description: `Updated kitchen categories for ${employee.firstName} ${employee.lastName} (${employee.employeeCode}): ${
        validCategories.map((c) => c.name).join(', ') || 'None'
      }`,
      afterData: { categoryIds: validIds },
    }).catch((e: unknown) => console.error('Failed to create audit log:', e));

    revalidatePath('/employees');
    revalidatePath('/manager/employees');
    revalidatePath('/owner/employees');

    return { success: true, data: { employeeId, categoryIds: validIds } };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error('Failed to assign employee categories:', error);
    return {
      success: false,
      error: 'Failed to save categories. Please try again.',
    };
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function syncEmployeeLinkedUserAndRole(params: {
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string;
  designation: string;
  employmentStatus: EmploymentStatus;
  existingUserId: string | null;
  actorUserId: string;
  branchId: string | null;
}): Promise<{
  employee?: EmployeeItem | null;
  createdCredentials?: { loginId: string; temporaryPassword: string };
}> {
  const isManager = params.designation.toLowerCase().includes('manager');
  const targetRoleName = isManager ? ROLES.MANAGER : ROLES.STAFF;

  const targetRole = await prisma.role.findUnique({
    where: { name: targetRoleName },
    select: { id: true, name: true },
  });
  if (!targetRole) return {};

  const includeEmployee = {
    branch: {
      select: { id: true, name: true, code: true, city: true, status: true },
    },
    user: {
      select: {
        id: true,
        name: true,
        email: true,
        role: { select: { name: true } },
      },
    },
  };

  if (params.existingUserId) {
    const linkedUser = await prisma.user.findUnique({
      where: { id: params.existingUserId },
      include: { role: { select: { name: true } } },
    });
    if (
      linkedUser &&
      linkedUser.role.name !== ROLES.OWNER &&
      linkedUser.role.name !== ROLES.CUSTOMER &&
      linkedUser.roleId !== targetRole.id
    ) {
      await prisma.user.update({
        where: { id: linkedUser.id },
        data: { roleId: targetRole.id },
      });
      await createAuditLog({
        actorUserId: params.actorUserId,
        branchId: params.branchId,
        action: AUDIT_ACTIONS.USER_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.USER,
        entityId: linkedUser.id,
        description: `Synced user role for "${linkedUser.email}" to ${targetRole.name} (designation: ${params.designation})`,
      }).catch(() => {});

      const refreshed = await prisma.employee.findUnique({
        where: { id: params.employeeId },
        include: includeEmployee,
      });
      return {
        employee: refreshed
          ? { ...refreshed, salary: Number(refreshed.salary) }
          : undefined,
      };
    }
    return {};
  }

  // No linked User yet — automatically create one when employee has an email address
  const cleanEmail = params.email?.trim().toLowerCase();
  if (!cleanEmail) return {};

  const existingByEmail = await prisma.user.findUnique({
    where: { email: cleanEmail },
    include: { employee: true, role: { select: { name: true } } },
  });

  if (existingByEmail) {
    if (
      !existingByEmail.employee &&
      existingByEmail.role.name !== ROLES.OWNER &&
      existingByEmail.role.name !== ROLES.CUSTOMER
    ) {
      await prisma.user.update({
        where: { id: existingByEmail.id },
        data: {
          roleId: targetRole.id,
          isActive: params.employmentStatus === 'ACTIVE',
        },
      });
      const linkedEmp = await prisma.employee.update({
        where: { id: params.employeeId },
        data: { userId: existingByEmail.id },
        include: includeEmployee,
      });
      return {
        employee: { ...linkedEmp, salary: Number(linkedEmp.salary) },
      };
    }
    return {};
  }

  const tempPassword = resolveEmployeeInitialPassword();
  const passwordHash = await hashPassword(tempPassword);

  const createdUser = await prisma.user.create({
    data: {
      name: `${params.firstName} ${params.lastName}`.trim(),
      email: cleanEmail,
      passwordHash,
      phone: params.phone,
      roleId: targetRole.id,
      isActive: params.employmentStatus === 'ACTIVE',
      emailVerified: new Date(),
      mustChangePassword: true,
    },
  });

  const linkedEmp = await prisma.employee.update({
    where: { id: params.employeeId },
    data: { userId: createdUser.id },
    include: includeEmployee,
  });

  await createAuditLog({
    actorUserId: params.actorUserId,
    branchId: params.branchId,
    action: AUDIT_ACTIONS.USER_CREATE,
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: createdUser.id,
    description: `Auto-created login account "${createdUser.email}" (${targetRole.name}) for employee ${params.firstName} ${params.lastName}`,
  }).catch(() => {});

  return {
    employee: { ...linkedEmp, salary: Number(linkedEmp.salary) },
    createdCredentials: {
      loginId: createdUser.email,
      temporaryPassword: tempPassword,
    },
  };
}

function isRedirectError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as Record<string, unknown>).digest === 'string' &&
    ((error as Record<string, string>).digest.startsWith('NEXT_REDIRECT') ||
      (error as Record<string, string>).digest === 'DYNAMIC_SERVER_USAGE')
  );
}

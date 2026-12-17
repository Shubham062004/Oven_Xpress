'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import {
  requirePermission,
  getAuthorizedBranchScope,
  isBranchAuthorized,
} from '@/lib/auth/guards';
import { PERMISSIONS, ROLES, isOperationalRole } from '@/lib/permissions/definitions';
import { hashPassword } from '@/lib/auth/password';
import { resolveEmployeeInitialPassword } from '@/lib/validations/employee';
import { resolveResetToDefaultPasswordForRole } from '@/lib/auth/default-password';
import { ensureLoginSecuritySchema } from '@/lib/auth/security-schema-ensure';
import {
  getSecurityEventsForUser,
  type LoginSecurityEventItem,
} from '@/lib/auth/login-security';
import { createNotification } from '@/lib/notifications/notification-service';
import {
  getUserActiveSessions,
  getUserPastSessionsWithTimeline,
  type SanitizedSessionInfo,
  type PastSessionWithTimeline,
} from '@/lib/auth/session';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import type { ActionResult } from '@/lib/auth/types';
import {
  PRIMARY_OWNER_EMAIL,
  isDemoOrNonPrimarySeedUser,
} from './cleanup-rules';
import { resetUserMfaByOwnerService } from '@/lib/auth/mfa-service';

export async function toggleUserBlockAction(
  targetUserId: string
): Promise<ActionResult<{ isActive: boolean; message: string }>> {
  try {
    const actor = await requirePermission(PERMISSIONS.USERS_UPDATE);
    const scope = await getAuthorizedBranchScope(actor);

    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        role: { select: { name: true } },
        employee: { select: { id: true, branchId: true } },
      },
    });

    if (!target) {
      return { success: false, error: 'User not found.' };
    }

    if (target.id === actor.id) {
      return { success: false, error: 'You cannot block or unblock your own account.' };
    }

    if (target.email.toLowerCase() === PRIMARY_OWNER_EMAIL) {
      return {
        success: false,
        error: `Primary owner account (${PRIMARY_OWNER_EMAIL}) cannot be blocked.`,
      };
    }

    if (!scope.isAllBranches) {
      if (!target.employee?.branchId || !isBranchAuthorized(scope, target.employee.branchId)) {
        return {
          success: false,
          error: 'Unauthorized: You can only manage staff assigned to your authorized branch.',
        };
      }
    }

    const nextActive = !target.isActive;

    if (!nextActive) {
      await ensureSessionHistorySchema();
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: { isActive: nextActive },
      });

      if (!nextActive) {
        await tx.session.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date(), endReason: 'USER_INACTIVE' },
        });
      }

      if (target.employee) {
        await tx.employee.update({
          where: { id: target.employee.id },
          data: { employmentStatus: nextActive ? 'ACTIVE' : 'INACTIVE' },
        });
      }
    });

    await createAuditLog({
      actorUserId: actor.id,
      branchId: target.employee?.branchId ?? null,
      action: nextActive ? AUDIT_ACTIONS.USER_UPDATE : AUDIT_ACTIONS.USER_DEACTIVATE,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: target.id,
      description: `${nextActive ? 'Unblocked' : 'Blocked'} user account "${target.name}" (${target.email})`,
      beforeData: { isActive: target.isActive },
      afterData: { isActive: nextActive },
    }).catch(() => {});

    revalidatePath('/users');
    revalidatePath('/owner/users');
    revalidatePath(`/users/${target.id}`);
    revalidatePath(`/owner/users/${target.id}`);
    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');

    return {
      success: true,
      data: {
        isActive: nextActive,
        message: nextActive
          ? `${target.name} has been unblocked and can now log in.`
          : `${target.name} has been blocked and active sessions were revoked.`,
      },
    };
  } catch (error) {
    console.error('Failed to toggle user block status:', error);
    return {
      success: false,
      error: 'Unable to update user status. Please try again.',
    };
  }
}

export async function deleteSystemUserAction(
  targetUserId: string
): Promise<ActionResult<{ message: string }>> {
  try {
    const actor = await requirePermission(PERMISSIONS.USERS_DELETE);

    if (actor.role !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Only the Owner can permanently delete system user accounts.',
      };
    }

    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        role: { select: { name: true } },
        employee: { select: { id: true, branchId: true } },
        customer: { select: { id: true } },
      },
    });

    if (!target) {
      return { success: false, error: 'User account not found.' };
    }

    if (target.id === actor.id) {
      return { success: false, error: 'You cannot delete your own active session account.' };
    }

    if (target.email.toLowerCase() === PRIMARY_OWNER_EMAIL) {
      return {
        success: false,
        error: `Primary owner account (${PRIMARY_OWNER_EMAIL}) is protected and cannot be deleted.`,
      };
    }

    await prisma.$transaction(async (tx) => {
      if (target.employee) {
        const [attCount, salCount, structCount, bonusCount, incCount, issueCount] =
          await Promise.all([
            tx.attendance.count({ where: { employeeId: target.employee.id } }),
            tx.salaryRecord.count({ where: { employeeId: target.employee.id } }),
            tx.salaryStructure.count({ where: { employeeId: target.employee.id } }),
            tx.bonus.count({ where: { employeeId: target.employee.id } }),
            tx.incentive.count({ where: { employeeId: target.employee.id } }),
            tx.customerIssue.count({ where: { assignedTo: target.employee.id } }),
          ]);

        if (attCount + salCount + structCount + bonusCount + incCount + issueCount === 0) {
          await tx.employee.delete({ where: { id: target.employee.id } });
        } else {
          await tx.employee.update({
            where: { id: target.employee.id },
            data: { userId: null, employmentStatus: 'INACTIVE' },
          });
        }
      }

      if (target.customer) {
        await tx.customer.update({
          where: { id: target.customer.id },
          data: { userId: null },
        });
      }

      await tx.user.delete({ where: { id: target.id } });
    });

    await createAuditLog({
      actorUserId: actor.id,
      action: AUDIT_ACTIONS.DELETE,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: target.id,
      description: `Deleted user account "${target.name}" (${target.email}, role: ${target.role.name})`,
    }).catch(() => {});

    revalidatePath('/users');
    revalidatePath('/owner/users');
    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');

    return {
      success: true,
      data: { message: `Deleted user account "${target.name}" (${target.email}).` },
    };
  } catch (error) {
    console.error('Failed to delete system user:', error);
    return {
      success: false,
      error: 'Unable to delete user account. Please check dependencies and try again.',
    };
  }
}

export async function cleanupDemoSeededUsersAction(): Promise<
  ActionResult<{ deletedCount: number; deletedEmails: string[]; message: string }>
> {
  try {
    const actor = await requirePermission(PERMISSIONS.USERS_DELETE);

    if (actor.role !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Only the Owner can clean up demo/seeded user accounts.',
      };
    }

    const candidates = await prisma.user.findMany({
      include: {
        role: { select: { name: true } },
        employee: { select: { id: true } },
      },
    });

    const toDelete = candidates.filter(
      (u) =>
        u.id !== actor.id &&
        isDemoOrNonPrimarySeedUser({ email: u.email, roleName: u.role.name })
    );

    if (toDelete.length === 0) {
      return {
        success: true,
        data: {
          deletedCount: 0,
          deletedEmails: [],
          message: 'No seeded/demo non-customer accounts found to remove.',
        },
      };
    }

    const deletedEmails: string[] = [];

    for (const target of toDelete) {
      await prisma.$transaction(async (tx) => {
        if (target.employee) {
          const [attCount, salCount, structCount, bonusCount, incCount, issueCount] =
            await Promise.all([
              tx.attendance.count({ where: { employeeId: target.employee.id } }),
              tx.salaryRecord.count({ where: { employeeId: target.employee.id } }),
              tx.salaryStructure.count({ where: { employeeId: target.employee.id } }),
              tx.bonus.count({ where: { employeeId: target.employee.id } }),
              tx.incentive.count({ where: { employeeId: target.employee.id } }),
              tx.customerIssue.count({ where: { assignedTo: target.employee.id } }),
            ]);

          if (attCount + salCount + structCount + bonusCount + incCount + issueCount === 0) {
            await tx.employee.delete({ where: { id: target.employee.id } });
          } else {
            await tx.employee.update({
              where: { id: target.employee.id },
              data: { userId: null, employmentStatus: 'INACTIVE' },
            });
          }
        }

        await tx.user.delete({ where: { id: target.id } });
      });

      deletedEmails.push(target.email);
    }

    await createAuditLog({
      actorUserId: actor.id,
      action: AUDIT_ACTIONS.DELETE,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: actor.id,
      description: `Cleaned up ${deletedEmails.length} seeded/demo system user account(s), preserving customers and ${PRIMARY_OWNER_EMAIL}`,
      metadata: { deletedEmails },
    }).catch(() => {});

    revalidatePath('/users');
    revalidatePath('/owner/users');
    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/branches');
    revalidatePath('/owner/branches');

    return {
      success: true,
      data: {
        deletedCount: deletedEmails.length,
        deletedEmails,
        message: `Removed ${deletedEmails.length} non-genuine/seeded user account(s). Customers and ${PRIMARY_OWNER_EMAIL} were preserved.`,
      },
    };
  } catch (error) {
    console.error('Failed to clean up seeded users:', error);
    return {
      success: false,
      error: 'Failed to clean up demo accounts. Please try again.',
    };
  }
}

export async function syncUnlinkedEmployeesAction(): Promise<
  ActionResult<{
    createdCount: number;
    linkedCount: number;
    accounts: Array<{ name: string; email: string; role: string; temporaryPassword: string }>;
  }>
> {
  try {
    const actor = await requirePermission(PERMISSIONS.USERS_CREATE);
    if (actor.role !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Only the Owner can batch-sync employee login accounts.',
      };
    }

    const unlinkedEmployees = await prisma.employee.findMany({
      where: {
        userId: null,
        email: { not: null },
      },
      orderBy: { createdAt: 'asc' },
    });

    const [managerRole, staffRole] = await Promise.all([
      prisma.role.findUnique({ where: { name: ROLES.MANAGER }, select: { id: true, name: true } }),
      prisma.role.findUnique({ where: { name: ROLES.STAFF }, select: { id: true, name: true } }),
    ]);

    if (!managerRole || !staffRole) {
      return {
        success: false,
        error: 'Required MANAGER or STAFF roles are not configured.',
      };
    }

    const managerDefaultPwd = resolveEmployeeInitialPassword(ROLES.MANAGER);
    const staffDefaultPwd = resolveEmployeeInitialPassword(ROLES.STAFF);
    const [managerPasswordHash, staffPasswordHash] = await Promise.all([
      hashPassword(managerDefaultPwd),
      hashPassword(staffDefaultPwd),
    ]);

    let createdCount = 0;
    let linkedCount = 0;
    const accounts: Array<{
      name: string;
      email: string;
      role: string;
      temporaryPassword: string;
    }> = [];

    for (const emp of unlinkedEmployees) {
      const cleanEmail = emp.email?.trim().toLowerCase();
      if (!cleanEmail) continue;

      const isManager = emp.designation.toLowerCase().includes('manager');
      const targetRole = isManager ? managerRole : staffRole;
      const defaultPwd = isManager ? managerDefaultPwd : staffDefaultPwd;
      const passwordHash = isManager ? managerPasswordHash : staffPasswordHash;

      const existingUser = await prisma.user.findUnique({
        where: { email: cleanEmail },
        include: { employee: true, role: { select: { name: true } } },
      });

      if (existingUser) {
        if (
          !existingUser.employee &&
          existingUser.role.name !== ROLES.OWNER &&
          existingUser.role.name !== ROLES.CUSTOMER
        ) {
          await prisma.user.update({
            where: { id: existingUser.id },
            data: {
              roleId: targetRole.id,
              isActive: emp.employmentStatus === 'ACTIVE',
            },
          });
          await prisma.employee.update({
            where: { id: emp.id },
            data: { userId: existingUser.id },
          });
          linkedCount++;
        }
        continue;
      }

      const fullName = `${emp.firstName} ${emp.lastName}`.trim();
      const createdUser = await prisma.user.create({
        data: {
          name: fullName,
          email: cleanEmail,
          passwordHash,
          phone: emp.phone,
          roleId: targetRole.id,
          isActive: emp.employmentStatus === 'ACTIVE',
          emailVerified: new Date(),
          mustChangePassword: true,
        },
      });

      await prisma.employee.update({
        where: { id: emp.id },
        data: { userId: createdUser.id },
      });

      createdCount++;
      accounts.push({
        name: fullName,
        email: cleanEmail,
        role: targetRole.name,
        temporaryPassword: defaultPwd,
      });
    }

    if (createdCount > 0 || linkedCount > 0) {
      await createAuditLog({
        actorUserId: actor.id,
        action: AUDIT_ACTIONS.USER_CREATE,
        entityType: AUDIT_ENTITY_TYPES.USER,
        entityId: actor.id,
        description: `Synced employee accounts: ${createdCount} created, ${linkedCount} linked`,
      }).catch(() => {});

      revalidatePath('/users');
      revalidatePath('/owner/users');
      revalidatePath('/employees');
      revalidatePath('/owner/employees');
      revalidatePath('/branches');
      revalidatePath('/owner/branches');
    }

    return {
      success: true,
      data: { createdCount, linkedCount, accounts },
    };
  } catch (error) {
    console.error('Failed to sync employee accounts:', error);
    return {
      success: false,
      error: 'Failed to create login accounts for employees.',
    };
  }
}

export interface AdminUserDetail {
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    role: string;
    isActive: boolean;
    mustChangePassword: boolean;
    totpEnabled: boolean;
    emailVerified: Date | null;
    passwordChangedAt: Date | null;
    failedLoginAttempts: number;
    loginLockedUntil: Date | null;
    suspiciousFlaggedAt: Date | null;
    addresses: unknown;
    createdAt: Date;
    updatedAt: Date;
  };
  customerProfile: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    notes: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  wishlist: Array<{
    id: string;
    menuItemId: string;
    itemName: string;
    categoryName: string;
    price: number;
    isAvailable: boolean;
    addedAt: Date;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    branchName: string;
    branchCode: string;
    orderType: string;
    status: string;
    paymentMethod: string | null;
    paymentStatus: string | null;
    subtotal: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    couponCode: string | null;
    itemsCount: number;
    itemsSummary: string;
    createdAt: Date;
    confirmedAt: Date | null;
    preparingAt: Date | null;
    readyAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
  }>;
  couponUsages: Array<{
    id: string;
    couponCode: string;
    couponTitle: string;
    discountType: string;
    discountAmount: number;
    orderNumber: string | null;
    instruction: string | null;
    usedAt: Date;
  }>;
  reviews: Array<{
    id: string;
    branchName: string;
    itemName: string | null;
    rating: number;
    comment: string | null;
    status: string;
    createdAt: Date;
  }>;
  bugReports: Array<{
    id: string;
    reportNumber: string;
    title: string;
    category: string;
    status: string;
    createdAt: Date;
  }>;
  employeeProfile: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    phone: string;
    email: string | null;
    designation: string;
    employmentStatus: string;
    joiningDate: Date;
    salary: number;
    salaryType: string;
    branch: {
      id: string;
      name: string;
      code: string;
      city: string;
    } | null;
    attendances: Array<{
      id: string;
      date: Date;
      status: string;
      checkIn: Date | null;
      checkOut: Date | null;
      shiftName: string | null;
    }>;
  } | null;
  activeSessions: SanitizedSessionInfo[];
  pastSessions: PastSessionWithTimeline[];
  securityEvents: LoginSecurityEventItem[];
  activityTimeline: Array<{
    id: string;
    action: string;
    entityType: string;
    description: string;
    ipAddress: string | null;
    createdAt: Date;
  }>;
}

export async function getUserFullDetailAction(
  targetUserId: string
): Promise<{
  success: boolean;
  restricted?: boolean;
  error?: string;
  data?: AdminUserDetail;
}> {
  try {
    await ensureSessionHistorySchema();
    await ensureLoginSecuritySchema();
    const actor = await requirePermission(PERMISSIONS.USERS_READ);
    const scope = await getAuthorizedBranchScope(actor);

    const userRecord = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        role: { select: { name: true } },
        employee: {
          include: {
            branch: { select: { id: true, name: true, code: true, city: true } },
            attendances: {
              orderBy: { date: 'desc' },
              take: 25,
              include: { shift: { select: { name: true } } },
            },
          },
        },
        customer: true,
        wishlist: {
          orderBy: { createdAt: 'desc' },
          include: {
            menuItem: {
              include: { category: { select: { name: true } } },
            },
          },
        },
        bugReports: {
          orderBy: { createdAt: 'desc' },
          take: 25,
        },
      },
    });

    if (!userRecord) {
      return { success: false, error: 'User not found.' };
    }

    // Never expose detailed inspection for OWNER accounts
    if (userRecord.role.name === ROLES.OWNER) {
      return {
        success: false,
        restricted: true,
        error: 'Detailed inspection is disabled for Owner accounts.',
      };
    }

    if (!scope.isAllBranches) {
      if (
        !userRecord.employee?.branchId ||
        !isBranchAuthorized(scope, userRecord.employee.branchId)
      ) {
        return {
          success: false,
          error: 'Unauthorized: You can only inspect users belonging to your branch.',
        };
      }
    }

    const orderConditions = [
      { createdBy: userRecord.id },
      ...(userRecord.customer ? [{ customerId: userRecord.customer.id }] : []),
    ];

    const couponConditions = [
      { userId: userRecord.id },
      ...(userRecord.customer ? [{ customerId: userRecord.customer.id }] : []),
    ];

    const [orders, couponUsages, reviews, activeSessions, pastSessions, auditLogs, securityEvents] =
      await Promise.all([
        prisma.order.findMany({
          where: { OR: orderConditions },
          orderBy: { createdAt: 'desc' },
          take: 60,
          include: {
            branch: { select: { name: true, code: true } },
            items: { select: { itemName: true, quantity: true } },
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { method: true, status: true },
            },
          },
        }),
        prisma.couponUsage.findMany({
          where: { OR: couponConditions },
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            coupon: { select: { title: true, discountType: true } },
          },
        }),
        userRecord.customer
          ? prisma.review.findMany({
              where: { customerId: userRecord.customer.id },
              orderBy: { createdAt: 'desc' },
              take: 30,
              include: {
                branch: { select: { name: true } },
                menuItem: { select: { name: true } },
              },
            })
          : Promise.resolve([]),
        getUserActiveSessions(userRecord.id),
        getUserPastSessionsWithTimeline(userRecord.id),
        prisma.auditLog.findMany({
          where: { actorUserId: userRecord.id },
          orderBy: { createdAt: 'desc' },
          take: 80,
          select: {
            id: true,
            action: true,
            entityType: true,
            description: true,
            ipAddress: true,
            createdAt: true,
          },
        }),
        getSecurityEventsForUser(userRecord.id, 30),
      ]);

    return {
      success: true,
      data: {
        user: {
          id: userRecord.id,
          name: userRecord.name,
          email: userRecord.email,
          phone: userRecord.phone ?? userRecord.customer?.phone ?? userRecord.employee?.phone ?? null,
          avatarUrl: userRecord.avatarUrl,
          role: userRecord.role.name,
          isActive: userRecord.isActive,
          mustChangePassword: userRecord.mustChangePassword,
          totpEnabled: Boolean(userRecord.totpEnabled),
          emailVerified: userRecord.emailVerified,
          passwordChangedAt: userRecord.passwordChangedAt,
          failedLoginAttempts: userRecord.failedLoginAttempts ?? 0,
          loginLockedUntil: userRecord.loginLockedUntil ?? null,
          suspiciousFlaggedAt: userRecord.suspiciousFlaggedAt ?? null,
          addresses: userRecord.addresses,
          createdAt: userRecord.createdAt,
          updatedAt: userRecord.updatedAt,
        },
        customerProfile: userRecord.customer
          ? {
              id: userRecord.customer.id,
              name: userRecord.customer.name,
              phone: userRecord.customer.phone,
              email: userRecord.customer.email,
              address: userRecord.customer.address,
              notes: userRecord.customer.notes,
              status: userRecord.customer.status,
              createdAt: userRecord.customer.createdAt,
              updatedAt: userRecord.customer.updatedAt,
            }
          : null,
        wishlist: userRecord.wishlist.map((w) => ({
          id: w.id,
          menuItemId: w.menuItemId,
          itemName: w.menuItem.name,
          categoryName: w.menuItem.category.name,
          price: Math.round(Number(w.menuItem.price)),
          isAvailable: w.menuItem.isAvailable,
          addedAt: w.createdAt,
        })),
        orders: orders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          branchName: o.branch.name,
          branchCode: o.branch.code,
          orderType: o.orderType,
          status: o.status,
          paymentMethod: o.payments[0]?.method ?? null,
          paymentStatus: o.payments[0]?.status ?? null,
          subtotal: Number(o.subtotal),
          discountAmount: Number(o.discountAmount),
          taxAmount: Number(o.taxAmount),
          totalAmount: Number(o.totalAmount),
          couponCode: o.couponCode,
          itemsCount: o.items.reduce((acc, it) => acc + it.quantity, 0),
          itemsSummary: o.items.map((it) => `${it.quantity}× ${it.itemName}`).join(', '),
          createdAt: o.createdAt,
          confirmedAt: o.confirmedAt,
          preparingAt: o.preparingAt,
          readyAt: o.readyAt,
          completedAt: o.completedAt,
          cancelledAt: o.cancelledAt,
        })),
        couponUsages: couponUsages.map((cu) => ({
          id: cu.id,
          couponCode: cu.couponCode,
          couponTitle: cu.coupon.title,
          discountType: cu.coupon.discountType,
          discountAmount: Number(cu.discountAmount),
          orderNumber: cu.orderNumber,
          instruction: cu.instruction,
          usedAt: cu.createdAt,
        })),
        reviews: reviews.map((r) => ({
          id: r.id,
          branchName: r.branch.name,
          itemName: r.menuItem?.name ?? null,
          rating: r.rating,
          comment: r.comment,
          status: r.status,
          createdAt: r.createdAt,
        })),
        bugReports: userRecord.bugReports.map((br) => ({
          id: br.id,
          reportNumber: br.reportNumber,
          title: br.title,
          category: br.category,
          status: br.status,
          createdAt: br.createdAt,
        })),
        employeeProfile: userRecord.employee
          ? {
              id: userRecord.employee.id,
              employeeCode: userRecord.employee.employeeCode,
              firstName: userRecord.employee.firstName,
              lastName: userRecord.employee.lastName,
              phone: userRecord.employee.phone,
              email: userRecord.employee.email,
              designation: userRecord.employee.designation,
              employmentStatus: userRecord.employee.employmentStatus,
              joiningDate: userRecord.employee.joiningDate,
              salary: Number(userRecord.employee.salary),
              salaryType: userRecord.employee.salaryType,
              branch: userRecord.employee.branch,
              attendances: userRecord.employee.attendances.map((a) => ({
                id: a.id,
                date: a.date,
                status: a.status,
                checkIn: a.checkIn,
                checkOut: a.checkOut,
                shiftName: a.shift?.name ?? null,
              })),
            }
          : null,
        activeSessions,
        pastSessions,
        securityEvents,
        activityTimeline: auditLogs,
      },
    };
  } catch (error) {
    console.error('Failed to fetch detailed user info:', error);
    return { success: false, error: 'Failed to load user details.' };
  }
}

export async function resetUserToDefaultPasswordAction(
  targetUserId: string
): Promise<
  ActionResult<{
    userId: string;
    name: string;
    email: string;
    role: string;
    temporaryPassword: string;
    usedDefaultEnv: boolean;
    envVarName: string | null;
    message: string;
  }>
> {
  try {
    await ensureLoginSecuritySchema();
    const actor = await requirePermission(PERMISSIONS.USERS_UPDATE);

    if (actor.role.toUpperCase() !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Only the Owner can reset user passwords to default credentials.',
      };
    }

    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        role: { select: { name: true } },
        employee: { select: { id: true, branchId: true } },
      },
    });

    if (!target) {
      return { success: false, error: 'User account not found.' };
    }

    if (target.id === actor.id) {
      return {
        success: false,
        error: 'Use Profile → Password & Security to change your own password.',
      };
    }

    if (target.email.trim().toLowerCase() === PRIMARY_OWNER_EMAIL) {
      return {
        success: false,
        error: `Primary owner account (${PRIMARY_OWNER_EMAIL}) is protected.`,
      };
    }

    const resolved = resolveResetToDefaultPasswordForRole(target.role.name);
    const passwordHash = await hashPassword(resolved.password);
    const now = new Date();
    const roleUpper = target.role.name.toUpperCase();
    const shouldForceChange = isOperationalRole(roleUpper);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          passwordHash,
          passwordChangedAt: now,
          mustChangePassword: shouldForceChange,
          failedLoginAttempts: 0,
          loginLockedUntil: null,
        },
      });

      await tx.session.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, endReason: 'PASSWORD_RESET' },
      });

      await tx.loginSecurityEvent.create({
        data: {
          userId: target.id,
          userEmail: target.email,
          userRole: roleUpper,
          eventType: 'PASSWORD_RESET_TO_DEFAULT',
          severity: 'INFO',
          attemptCount: target.failedLoginAttempts ?? 0,
          resetToDefault: true,
          isFlagged: false,
          isAcknowledged: true,
          acknowledgedAt: now,
          portal: 'owner-admin',
          message: `Password reset to ${
            resolved.source === 'ROLE_DEFAULT_ENV'
              ? `default (${resolved.envVarName})`
              : 'temporary password'
          } by Owner (${actor.email}).`,
        },
      });
    });

    await createAuditLog({
      actorUserId: actor.id,
      branchId: target.employee?.branchId ?? null,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: target.id,
      description: `Owner reset password for ${target.name} (${target.email}, role: ${roleUpper}) to ${
        resolved.source === 'ROLE_DEFAULT_ENV'
          ? `role default (${resolved.envVarName})`
          : 'temporary password'
      } and revoked active sessions.`,
      metadata: {
        targetRole: roleUpper,
        source: resolved.source,
        envVarName: resolved.envVarName,
        mustChangePassword: shouldForceChange,
      },
    }).catch(() => {});

    await createNotification({
      recipientUserId: target.id,
      branchId: target.employee?.branchId ?? null,
      type: 'SECURITY_ALERT',
      severity: 'WARNING',
      title: 'Your Password Was Reset by Owner',
      message:
        'An Owner reset your account password to a temporary/default credential and cleared any login lockout. Please sign in and update your password immediately.',
      entityType: 'USER',
      entityId: target.id,
      actionUrl: roleUpper === ROLES.CUSTOMER ? '/account/profile' : `/${roleUpper.toLowerCase()}/profile/password`,
      dedupeKey: `admin-pwd-reset:${target.id}:${now.getTime()}`,
    }).catch(() => {});

    revalidatePath('/users');
    revalidatePath('/owner/users');
    revalidatePath(`/users/${target.id}`);
    revalidatePath(`/owner/users/${target.id}`);

    return {
      success: true,
      data: {
        userId: target.id,
        name: target.name,
        email: target.email,
        role: roleUpper,
        temporaryPassword: resolved.password,
        usedDefaultEnv: resolved.source === 'ROLE_DEFAULT_ENV',
        envVarName: resolved.envVarName,
        message:
          resolved.source === 'ROLE_DEFAULT_ENV'
            ? `Reset ${target.name}'s password to the ${roleUpper} default password (${resolved.envVarName}). Active sessions were revoked.`
            : `Reset ${target.name}'s password to a generated temporary password (${roleUpper} default env var not configured). Active sessions were revoked.`,
      },
    };
  } catch (error) {
    console.error('Failed to reset user password to default:', error);
    return {
      success: false,
      error: 'Unable to reset user password right now. Please try again.',
    };
  }
}

export async function unlockUserLoginAction(
  targetUserId: string
): Promise<ActionResult<{ message: string }>> {
  try {
    await ensureLoginSecuritySchema();
    const actor = await requirePermission(PERMISSIONS.USERS_UPDATE);

    if (actor.role.toUpperCase() !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Only the Owner can unlock locked login accounts.',
      };
    }

    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: { employee: { select: { branchId: true } } },
    });

    if (!target) {
      return { success: false, error: 'User account not found.' };
    }

    await prisma.user.update({
      where: { id: target.id },
      data: {
        failedLoginAttempts: 0,
        loginLockedUntil: null,
      },
    });

    await createAuditLog({
      actorUserId: actor.id,
      branchId: target.employee?.branchId ?? null,
      action: AUDIT_ACTIONS.USER_UPDATE,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: target.id,
      description: `Owner unlocked login lockout for "${target.name}" (${target.email})`,
    }).catch(() => {});

    revalidatePath('/users');
    revalidatePath('/owner/users');
    revalidatePath(`/users/${target.id}`);
    revalidatePath(`/owner/users/${target.id}`);

    return {
      success: true,
      data: { message: `Unlocked login for ${target.name}.` },
    };
  } catch (error) {
    console.error('Failed to unlock user login:', error);
    return { success: false, error: 'Unable to unlock login right now.' };
  }
}

export async function resetUserMfaAction(
  targetUserId: string
): Promise<ActionResult> {
  try {
    const actor = await requirePermission(PERMISSIONS.USERS_UPDATE);
    if (actor.role.toUpperCase() !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Forbidden: Only the Owner can reset another user account’s 2FA.',
      };
    }

    const res = await resetUserMfaByOwnerService({
      ownerUserId: actor.id,
      targetUserId,
    });
    if (!res.success) {
      return { success: false, error: res.error };
    }

    revalidatePath('/users');
    revalidatePath(`/users/${targetUserId}`);
    return { success: true };
  } catch (error) {
    console.error('Failed to reset user MFA:', error);
    return { success: false, error: 'Unable to reset user 2FA right now.' };
  }
}

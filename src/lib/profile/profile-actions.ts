'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { requireAuthentication } from '@/lib/auth/guards';
import {
  getSession,
  destroyOtherUserSessions,
  getUserActiveSessions,
  getUserPastSessionsWithTimeline,
  type PastSessionWithTimeline,
} from '@/lib/auth/session';
import { verifyPassword, hashPassword } from '@/lib/auth/password';
import {
  changePasswordSchema,
  updateProfileSchema,
  type ChangePasswordInput,
  type UpdateProfileInput,
} from '@/lib/validations/auth';
import { createAuditLog, getClientContext } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import type { ActionResult } from '@/lib/auth/types';
import { getUserPreferences, getSetting } from '@/lib/settings/settings-service';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';
import { ensureLoginSecuritySchema } from '@/lib/auth/security-schema-ensure';
import {
  acknowledgeAllSecurityEventsService,
  acknowledgeSecurityEventService,
  getAllSecurityEventsForOwner,
  getSecurityEventsForUser,
  type LoginSecurityEventItem,
} from '@/lib/auth/login-security';
import { getMissingEmployeeProfileFields } from '@/lib/employees/profile-completeness';
import {
  resolveNotificationsForEntity,
  syncEmployeeProfileNotification,
} from '@/lib/notifications/notification-service';
import {
  buildPhoneMatchVariants,
  normalizeIndianPhone,
} from '@/lib/utils/phone';

export interface ProfileDetails {
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    role: string;
    roleDescription: string | null;
    isActive: boolean;
    emailVerified: Date | null;
    createdAt: Date;
    updatedAt: Date;
    passwordChangedAt: Date | null;
    mustChangePassword: boolean;
    totpEnabled: boolean;
    totpEnrolledAt: Date | null;
    totpBackupCodesRemaining: number;
    mfaRequiredForUser: boolean;
    failedLoginAttempts: number;
    loginLockedUntil: Date | null;
    suspiciousFlaggedAt: Date | null;
  };
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    phone: string;
    designation: string;
    joiningDate: Date;
    employmentStatus: string;
    dateOfBirth: Date | null;
    address: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    missingFields: string[];
    branch: {
      id: string;
      name: string;
      code: string;
      city: string;
      address: string;
    } | null;
  } | null;
  activeSessions: {
    id: string;
    isCurrent: boolean;
    createdAt: Date;
    expiresAt: Date;
    ipAddress: string | null;
    userAgent: string | null;
  }[];
  pastSessions: PastSessionWithTimeline[];
  securityEvents: LoginSecurityEventItem[];
  systemSecurityEvents: LoginSecurityEventItem[];
  preferences: {
    theme: string;
    tableDensity: string;
    defaultDateRange: string;
    preferredBranchId: string | null;
  };
}

/**
 * Retrieves authoritative profile data for the currently authenticated user.
 */
export async function getProfileData(): Promise<ProfileDetails> {
  const authUser = await requireAuthentication();
  await ensureSessionHistorySchema();
  await ensureLoginSecuritySchema();
  const session = await getSession();

  const userRecord = await prisma.user.findUnique({
    where: { id: authUser.id },
    include: {
      role: true,
      employee: {
        include: {
          branch: true,
        },
      },
    },
  });

  if (!userRecord) {
    throw new Error('User not found.');
  }

  const roleUpper = userRecord.role.name.toUpperCase();
  const [
    activeSessions,
    pastSessions,
    preferences,
    mfaRequiredSetting,
    securityEvents,
    systemSecurityEvents,
  ] = await Promise.all([
    getUserActiveSessions(authUser.id, session?.sessionToken),
    getUserPastSessionsWithTimeline(authUser.id),
    getUserPreferences(authUser.id),
    getSetting<boolean>('MFA_REQUIRED_FOR_STAFF'),
    getSecurityEventsForUser(authUser.id, 30),
    roleUpper === 'OWNER' ? getAllSecurityEventsForOwner(50) : Promise.resolve([]),
  ]);
  const backupHashes = Array.isArray(userRecord.totpBackupHashes)
    ? (userRecord.totpBackupHashes as unknown[])
    : [];
  const mfaRequiredForUser =
    Boolean(mfaRequiredSetting) && (roleUpper === 'OWNER' || roleUpper === 'MANAGER');

  return {
    user: {
      id: userRecord.id,
      name: userRecord.name,
      email: userRecord.email,
      phone: userRecord.phone ?? userRecord.employee?.phone ?? null,
      avatarUrl: userRecord.avatarUrl ?? null,
      role: userRecord.role.name,
      roleDescription: userRecord.role.description,
      isActive: userRecord.isActive,
      emailVerified: userRecord.emailVerified,
      createdAt: userRecord.createdAt,
      updatedAt: userRecord.updatedAt,
      passwordChangedAt: userRecord.passwordChangedAt,
      mustChangePassword: userRecord.mustChangePassword,
      totpEnabled: Boolean(userRecord.totpEnabled),
      totpEnrolledAt: userRecord.totpEnrolledAt ?? null,
      totpBackupCodesRemaining: backupHashes.length,
      mfaRequiredForUser,
      failedLoginAttempts: userRecord.failedLoginAttempts ?? 0,
      loginLockedUntil: userRecord.loginLockedUntil ?? null,
      suspiciousFlaggedAt: userRecord.suspiciousFlaggedAt ?? null,
    },
    employee: userRecord.employee
      ? {
          id: userRecord.employee.id,
          employeeCode: userRecord.employee.employeeCode,
          firstName: userRecord.employee.firstName,
          lastName: userRecord.employee.lastName,
          phone: userRecord.employee.phone,
          designation: userRecord.employee.designation,
          joiningDate: userRecord.employee.joiningDate,
          employmentStatus: userRecord.employee.employmentStatus,
          dateOfBirth: userRecord.employee.dateOfBirth,
          address: userRecord.employee.address,
          emergencyContactName: userRecord.employee.emergencyContactName,
          emergencyContactPhone: userRecord.employee.emergencyContactPhone,
          missingFields: getMissingEmployeeProfileFields(userRecord.employee),
          branch: userRecord.employee.branch
            ? {
                id: userRecord.employee.branch.id,
                name: userRecord.employee.branch.name,
                code: userRecord.employee.branch.code,
                city: userRecord.employee.branch.city,
                address: userRecord.employee.branch.address,
              }
            : null,
        }
      : null,
    activeSessions,
    pastSessions,
    securityEvents,
    systemSecurityEvents,
    preferences,
  };
}

/**
 * Server Action: Update self profile fields.
 * Restricted strictly to non-administrative fields: firstName, lastName, phone, avatarUrl.
 * Never allows changing role, permissions, branch, salary, employeeCode, or status.
 */
export async function updateProfileAction(input: UpdateProfileInput): Promise<
  ActionResult<{
    name: string;
    phone: string | null;
    avatarUrl: string | null;
    dateOfBirth?: Date | null;
    address?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    missingFields?: string[];
  }>
> {
  const authUser = await requireAuthentication();
  const clientCtx = await getClientContext();

  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || 'Invalid profile information.',
    };
  }

  const {
    firstName,
    lastName,
    phone,
    avatarUrl,
    dateOfBirth,
    address,
    emergencyContactName,
    emergencyContactPhone,
  } = parsed.data;
  const newFullName = `${firstName.trim()} ${(lastName || '').trim()}`.trim();

  try {
    const existingUser = await prisma.user.findUnique({
      where: { id: authUser.id },
      include: { employee: true, role: { select: { name: true } } },
    });

    if (!existingUser) {
      return { success: false, error: 'User record not found.' };
    }

    const cleanPhone = phone
      ? (normalizeIndianPhone(phone) ?? phone.trim()) || null
      : null;
    const cleanEmergencyPhone =
      emergencyContactPhone !== undefined
        ? emergencyContactPhone
          ? (normalizeIndianPhone(emergencyContactPhone) ??
              emergencyContactPhone.trim()) ||
            null
          : null
        : undefined;
    const cleanAvatar = avatarUrl?.trim() || null;

    if (cleanPhone) {
      const phoneVariants = buildPhoneMatchVariants(cleanPhone);
      const [otherUserWithPhone, otherEmployeeWithPhone] = await Promise.all([
        prisma.user.findFirst({
          where: {
            id: { not: authUser.id },
            phone: { in: phoneVariants },
          },
          select: { id: true },
        }),
        prisma.employee.findFirst({
          where: {
            ...(existingUser.employee
              ? { id: { not: existingUser.employee.id } }
              : {}),
            phone: { in: phoneVariants },
          },
          select: { id: true },
        }),
      ]);

      if (otherUserWithPhone || otherEmployeeWithPhone) {
        return {
          success: false,
          error:
            'This phone number is already registered to another user or staff member.',
        };
      }
    }

    // Only modify employee self-service personal fields when explicitly supplied
    const employeePersonalUpdate: Record<string, unknown> = {
      firstName: firstName.trim(),
      lastName: (lastName || '').trim(),
      ...(cleanPhone ? { phone: cleanPhone } : {}),
    };

    if (dateOfBirth !== undefined) {
      employeePersonalUpdate.dateOfBirth =
        dateOfBirth && dateOfBirth.trim().length > 0
          ? new Date(dateOfBirth)
          : null;
    }
    if (address !== undefined) {
      employeePersonalUpdate.address = address?.trim() || null;
    }
    if (emergencyContactName !== undefined) {
      employeePersonalUpdate.emergencyContactName =
        emergencyContactName?.trim() || null;
    }
    if (cleanEmergencyPhone !== undefined) {
      employeePersonalUpdate.emergencyContactPhone = cleanEmergencyPhone;
    }

    // Execute atomic transaction for User and linked Employee
    const { updatedUser, updatedEmployee } = await prisma.$transaction(
      async (tx) => {
        const u = await tx.user.update({
          where: { id: authUser.id },
          data: {
            name: newFullName,
            phone: cleanPhone,
            avatarUrl: cleanAvatar,
          },
        });

        let emp = existingUser.employee;
        if (existingUser.employee) {
          emp = await tx.employee.update({
            where: { id: existingUser.employee.id },
            data: employeePersonalUpdate,
          });
        }

        await createAuditLog(
          {
            actorUserId: authUser.id,
            branchId: existingUser.employee?.branchId ?? null,
            action: AUDIT_ACTIONS.PROFILE_UPDATED,
            entityType: AUDIT_ENTITY_TYPES.USER,
            entityId: authUser.id,
            description: `User ${authUser.name} updated their personal profile details`,
            beforeData: {
              name: existingUser.name,
              phone: existingUser.phone,
              avatarUrl: existingUser.avatarUrl,
              dateOfBirth: existingUser.employee?.dateOfBirth ?? null,
              address: existingUser.employee?.address ?? null,
              emergencyContactName:
                existingUser.employee?.emergencyContactName ?? null,
              emergencyContactPhone:
                existingUser.employee?.emergencyContactPhone ?? null,
            },
            afterData: {
              name: newFullName,
              phone: cleanPhone,
              avatarUrl: cleanAvatar,
              dateOfBirth: emp?.dateOfBirth ?? null,
              address: emp?.address ?? null,
              emergencyContactName: emp?.emergencyContactName ?? null,
              emergencyContactPhone: emp?.emergencyContactPhone ?? null,
            },
            ipAddress: clientCtx.ipAddress ?? undefined,
            userAgent: clientCtx.userAgent ?? undefined,
          },
          tx
        );

        return { updatedUser: u, updatedEmployee: emp };
      }
    );

    const missingFields = updatedEmployee
      ? getMissingEmployeeProfileFields(updatedEmployee)
      : [];

    if (updatedEmployee) {
      if (missingFields.length === 0) {
        await resolveNotificationsForEntity(
          'EMPLOYEE_PROFILE',
          updatedEmployee.id
        ).catch(() => {});
      } else {
        await syncEmployeeProfileNotification({
          userId: authUser.id,
          employeeId: updatedEmployee.id,
          branchId: updatedEmployee.branchId,
          roleName: existingUser.role.name,
          missingFields,
        }).catch(() => {});
      }
    }

    revalidatePath('/profile');
    revalidatePath('/staff/profile');
    revalidatePath('/manager/profile');
    revalidatePath('/owner/profile');
    revalidatePath('/notifications');
    revalidatePath('/employees');
    revalidatePath('/owner/employees');
    revalidatePath('/', 'layout');

    return {
      success: true,
      data: {
        name: updatedUser.name,
        phone: updatedUser.phone,
        avatarUrl: updatedUser.avatarUrl,
        dateOfBirth: updatedEmployee?.dateOfBirth ?? null,
        address: updatedEmployee?.address ?? null,
        emergencyContactName: updatedEmployee?.emergencyContactName ?? null,
        emergencyContactPhone: updatedEmployee?.emergencyContactPhone ?? null,
        missingFields,
      },
    };
  } catch (error) {
    console.error('Failed to update profile:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred while updating your profile. Please try again.',
    };
  }
}

/**
 * Server Action: Change Password.
 * Verifies current password, checks complexity, hashes with bcrypt 12 rounds,
 * revokes all OTHER active sessions, and writes an audit log.
 */
export async function changePasswordAction(
  input: ChangePasswordInput
): Promise<ActionResult> {
  const authUser = await requireAuthentication();
  const clientCtx = await getClientContext();
  const session = await getSession();

  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || 'Invalid password parameters.',
    };
  }

  const { currentPassword, newPassword } = parsed.data;

  try {
    const userRecord = await prisma.user.findUnique({
      where: { id: authUser.id },
      include: { employee: true },
    });

    if (!userRecord) {
      return { success: false, error: 'User record not found.' };
    }

    // 1. Verify current password
    const isCurrentValid = await verifyPassword(
      currentPassword,
      userRecord.passwordHash
    );
    if (!isCurrentValid) {
      return {
        success: false,
        error: 'Current password is incorrect.',
      };
    }

    // 2. Hash new password
    const newHash = await hashPassword(newPassword);

    // 3. Update password in database and clear forced password-change flag
    await prisma.user.update({
      where: { id: authUser.id },
      data: {
        passwordHash: newHash,
        passwordChangedAt: new Date(),
        mustChangePassword: false,
      },
    });

    // 4. Revoke other active sessions for defense-in-depth, keeping current session alive
    let revokedCount = 0;
    if (session?.sessionToken) {
      revokedCount = await destroyOtherUserSessions(
        authUser.id,
        session.sessionToken
      );
    }

    // 5. Audit Log (Never log passwords or hashes)
    await createAuditLog({
      actorUserId: authUser.id,
      branchId: userRecord.employee?.branchId ?? null,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      entityType: AUDIT_ENTITY_TYPES.USER,
      entityId: authUser.id,
      description: `User ${authUser.name} changed their password. ${revokedCount} other active session(s) revoked.`,
      metadata: {
        revokedOtherSessions: revokedCount,
      },
      ipAddress: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
    });

    revalidatePath('/profile');
    revalidatePath('/profile/password');

    return {
      success: true,
    };
  } catch (error) {
    console.error('Failed to change password:', error);
    return {
      success: false,
      error:
        'An unexpected error occurred while changing your password. Please try again.',
    };
  }
}

/**
 * Server Action: Invalidate all other active sessions for current user.
 */
export async function revokeOtherSessionsAction(): Promise<
  ActionResult<{ revokedCount: number }>
> {
  const authUser = await requireAuthentication();
  const clientCtx = await getClientContext();
  const session = await getSession();

  if (!session?.sessionToken) {
    return { success: false, error: 'Active session not found.' };
  }

  try {
    const revokedCount = await destroyOtherUserSessions(
      authUser.id,
      session.sessionToken
    );

    await createAuditLog({
      actorUserId: authUser.id,
      action: AUDIT_ACTIONS.OTHER_SESSIONS_REVOKED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: authUser.id,
      description: `User ${authUser.name} revoked ${revokedCount} other active session(s).`,
      metadata: { revokedCount },
      ipAddress: clientCtx.ipAddress ?? undefined,
      userAgent: clientCtx.userAgent ?? undefined,
    });

    revalidatePath('/profile');

    return {
      success: true,
      data: { revokedCount },
    };
  } catch (error) {
    console.error('Failed to revoke sessions:', error);
    return {
      success: false,
      error: 'Failed to revoke other sessions. Please try again.',
    };
  }
}

export async function acknowledgeSecurityEventAction(
  eventId: string
): Promise<ActionResult> {
  const authUser = await requireAuthentication();
  try {
    const ok = await acknowledgeSecurityEventService({
      eventId,
      actorUserId: authUser.id,
      isOwner: authUser.role.toUpperCase() === 'OWNER',
    });
    revalidatePath('/profile');
    revalidatePath('/owner/profile');
    revalidatePath('/manager/profile');
    revalidatePath('/staff/profile');
    return { success: ok };
  } catch (error) {
    console.error('Failed to acknowledge security event:', error);
    return { success: false, error: 'Failed to acknowledge security alert.' };
  }
}

export async function acknowledgeAllSecurityEventsAction(): Promise<
  ActionResult<{ count: number }>
> {
  const authUser = await requireAuthentication();
  try {
    const isOwner = authUser.role.toUpperCase() === 'OWNER';
    const count = await acknowledgeAllSecurityEventsService({
      actorUserId: authUser.id,
      onlyOwn: !isOwner,
    });
    revalidatePath('/profile');
    revalidatePath('/owner/profile');
    revalidatePath('/manager/profile');
    revalidatePath('/staff/profile');
    return { success: true, data: { count } };
  } catch (error) {
    console.error('Failed to acknowledge security alerts:', error);
    return { success: false, error: 'Failed to acknowledge security alerts.' };
  }
}

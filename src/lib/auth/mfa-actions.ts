'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { requireAuthentication } from '@/lib/auth/guards';
import { createAuditLog, getClientContext } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { createSession } from '@/lib/auth/session';
import { sanitizeRedirectUrl } from '@/lib/security/url-validation';
import {
  getRoleHomePath,
  isOperationalRole,
  ROLES,
} from '@/lib/permissions/definitions';
import { logAuthAttempt } from '@/lib/security/security-logger';
import {
  beginTotpSetupForUser,
  confirmTotpEnrollmentForUser,
  disableOwnTotpForUser,
  validateAndConsumeLoginMfaCode,
} from './mfa-service';
import type { LoginFormState } from './actions';

export async function beginMfaEnrollmentAction() {
  const user = await requireAuthentication();
  return beginTotpSetupForUser(user.id);
}

export async function confirmMfaEnrollmentAction(code: string) {
  const user = await requireAuthentication();
  const ctx = await getClientContext();
  const res = await confirmTotpEnrollmentForUser({
    userId: user.id,
    code,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });
  if (res.success) {
    revalidatePath('/profile');
    revalidatePath('/owner/profile');
    revalidatePath('/manager/profile');
    revalidatePath('/staff/profile');
  }
  return res;
}

export async function disableOwnMfaAction(input: {
  currentPassword: string;
  code: string;
}) {
  const user = await requireAuthentication();
  const ctx = await getClientContext();
  const res = await disableOwnTotpForUser({
    userId: user.id,
    currentPassword: input.currentPassword,
    code: input.code,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });
  if (res.success) {
    revalidatePath('/profile');
    revalidatePath('/owner/profile');
    revalidatePath('/manager/profile');
    revalidatePath('/staff/profile');
  }
  return res;
}

export async function verifyLoginMfaAction(
  _prevState: LoginFormState | null,
  formData: FormData
): Promise<LoginFormState> {
  const code = String(formData.get('code') || '').trim();
  const clientCtx = await getClientContext();

  const res = await validateAndConsumeLoginMfaCode({
    code,
    ipAddress: clientCtx.ipAddress,
    userAgent: clientCtx.userAgent,
  });

  if (!res.success || !res.userId) {
    return {
      success: false,
      mfaRequired: true,
      error: res.error || 'Invalid 2FA verification code.',
    };
  }

  await createSession(res.userId, {
    ipAddress: clientCtx.ipAddress ?? undefined,
    userAgent: clientCtx.userAgent ?? undefined,
  });

  const employee = await prisma.employee.findUnique({
    where: { userId: res.userId },
    select: { branchId: true },
  });

  logAuthAttempt({
    event: 'AUTH_LOGIN_SUCCESS',
    success: true,
    email: res.email || 'unknown',
    userId: res.userId,
    clientIp: clientCtx.ipAddress ?? undefined,
    userAgent: clientCtx.userAgent ?? undefined,
    details: { mfaVerified: true, usedBackupCode: Boolean(res.usedBackupCode) },
  });

  await createAuditLog({
    actorUserId: res.userId,
    branchId: employee?.branchId ?? null,
    action: AUDIT_ACTIONS.AUTH_LOGIN,
    entityType: AUDIT_ENTITY_TYPES.SESSION,
    entityId: res.userId,
    description: `User ${res.name} verified 2FA${res.usedBackupCode ? ' (backup code)' : ''} and signed in`,
    metadata: {
      roleId: res.roleId,
      mfaVerified: true,
      usedBackupCode: Boolean(res.usedBackupCode),
    },
  }).catch(() => {});

  const roleUpper = (res.roleName || 'STAFF').toUpperCase();
  const defaultRolePath = getRoleHomePath(roleUpper);

  if (res.mustChangePassword && isOperationalRole(roleUpper)) {
    return {
      success: true,
      redirectTo: `${defaultRolePath}/profile/password?force=1`,
    };
  }

  const sanitized = res.callbackUrl
    ? sanitizeRedirectUrl(res.callbackUrl, defaultRolePath)
    : defaultRolePath;
  const targetUrl =
    roleUpper === ROLES.CUSTOMER
      ? sanitized !== '/dashboard' && sanitized !== '/'
        ? sanitized
        : defaultRolePath
      : !res.callbackUrl ||
          sanitized === '/' ||
          sanitized === '/dashboard' ||
          sanitized === '/account'
        ? defaultRolePath
        : sanitized;

  return {
    success: true,
    redirectTo: targetUrl,
  };
}

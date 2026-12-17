import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { hashPassword } from '@/lib/auth/password';
import { resolveConfiguredRoleDefaultPassword } from '@/lib/auth/default-password';
import { ensureLoginSecuritySchema } from '@/lib/auth/security-schema-ensure';
import {
  evaluateFailedLoginPolicy,
  LOGIN_LOCKOUT_DURATION_MS,
  type FailedLoginPolicyDecision,
} from '@/lib/auth/login-security-core';
import type { ExtractedSystemDetails } from '@/lib/auth/system-details';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { createNotification } from '@/lib/notifications/notification-service';
import { sendSecurityAlertEmail } from '@/lib/mail/mailer';
import { getRoleHomePath, ROLES } from '@/lib/permissions/definitions';
import { logAuthAttempt } from '@/lib/security/security-logger';

export interface LoginSecurityEventItem {
  id: string;
  userId: string;
  userName?: string;
  userEmail: string;
  userRole: string;
  eventType: string;
  severity: string;
  attemptCount: number;
  lockedUntil: string | null;
  resetToDefault: boolean;
  isFlagged: boolean;
  isAcknowledged: boolean;
  acknowledgedAt: string | null;
  portal: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string | null;
  browser: string | null;
  os: string | null;
  geoLocation: string | null;
  systemDetails: Record<string, unknown> | null;
  message: string;
  createdAt: string;
}

function getAppBaseUrl(): string {
  return (
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');
}

function isRealEmailAddress(email: string | null | undefined): email is string {
  if (!email) return false;
  const trimmed = email.trim().toLowerCase();
  return trimmed.includes('@') && !trimmed.endsWith('.local');
}

async function createSecurityNotificationSafe(input: {
  recipientUserId: string;
  branchId?: string | null;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  actionUrl: string;
  dedupeKey: string;
}): Promise<void> {
  try {
    await createNotification({
      recipientUserId: input.recipientUserId,
      branchId: input.branchId ?? null,
      type: 'SECURITY_ALERT',
      severity: input.severity,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId,
      actionUrl: input.actionUrl,
      dedupeKey: input.dedupeKey,
    });
  } catch (err) {
    console.warn('[login-security] Falling back to OPERATIONAL_EXCEPTION notification:', err);
    await createNotification({
      recipientUserId: input.recipientUserId,
      branchId: input.branchId ?? null,
      type: 'OPERATIONAL_EXCEPTION',
      severity: input.severity,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId,
      actionUrl: input.actionUrl,
      dedupeKey: `${input.dedupeKey}:fallback`,
    }).catch(() => {});
  }
}

export async function handleFailedPasswordAttempt(params: {
  user: {
    id: string;
    name: string;
    email: string;
    role: { name: string };
    failedLoginAttempts: number;
    loginLockedUntil: Date | null;
  };
  systemDetails: ExtractedSystemDetails;
  portal: string;
  branchId?: string | null;
}): Promise<{
  decision: FailedLoginPolicyDecision;
  loginErrorMessage: string;
  flaggedEvent: boolean;
  resetApplied: boolean;
  lockedUntilIso?: string;
  lockRemainingSeconds?: number;
  flaggedDetails?: {
    attemptCount: number;
    ipAddress: string;
    deviceLabel: string;
    geoLocation: string;
    timestampIst: string;
    resetApplied: boolean;
  };
}> {
  await ensureLoginSecuritySchema();

  const now = new Date();
  const { user, systemDetails } = params;
  const roleUpper = (user.role?.name || 'CUSTOMER').trim().toUpperCase();
  const decision = evaluateFailedLoginPolicy({
    roleName: roleUpper,
    currentFailedAttempts: user.failedLoginAttempts,
    now,
  });

  let resetApplied = false;
  let effectiveLockedUntil: Date | null = decision.lockedUntil;

  if (decision.resetOwnerPasswordToDefault) {
    const ownerDefault = resolveConfiguredRoleDefaultPassword('OWNER');
    if (ownerDefault) {
      const hashedDefault = await hashPassword(ownerDefault.password);
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            passwordHash: hashedDefault,
            passwordChangedAt: now,
            mustChangePassword: true,
            failedLoginAttempts: 0,
            loginLockedUntil: null,
            lastFailedLoginAt: now,
            suspiciousFlaggedAt: now,
          },
        });
        await tx.session.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now, endReason: 'SECURITY_AUTO_RESET' },
        });
      });
      resetApplied = true;
      effectiveLockedUntil = null;
    } else {
      effectiveLockedUntil = new Date(now.getTime() + LOGIN_LOCKOUT_DURATION_MS);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: decision.nextAttempts,
          loginLockedUntil: effectiveLockedUntil,
          lastFailedLoginAt: now,
          suspiciousFlaggedAt: now,
        },
      });
    }
  } else {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: decision.nextAttempts,
        loginLockedUntil: decision.lockedUntil,
        lastFailedLoginAt: now,
        ...(decision.isFlagged ? { suspiciousFlaggedAt: now } : {}),
      },
    });
  }

  logAuthAttempt({
    event: decision.shouldLock || decision.resetOwnerPasswordToDefault ? 'AUTH_LOGIN_THROTTLED' : 'AUTH_LOGIN_FAILURE',
    success: false,
    email: user.email,
    userId: user.id,
    clientIp: systemDetails.ipAddress,
    userAgent: systemDetails.userAgent,
    reason:
      decision.action === 'RESET_OWNER_DEFAULT'
        ? 'OWNER_10_FAILED_ATTEMPTS_FLAGGED_RESET'
        : decision.action === 'LOCK'
          ? `LOGIN_LOCKED_${decision.nextAttempts}_ATTEMPTS`
          : 'INVALID_CREDENTIALS',
    details: {
      attemptCount: decision.nextAttempts,
      role: roleUpper,
      portal: params.portal,
      geoLocation: systemDetails.geoLocation,
      deviceLabel: systemDetails.deviceLabel,
      resetApplied,
    },
  });

  if (!decision.notifyUser && !decision.notifyOwners) {
    await createAuditLog({
      actorUserId: user.id,
      branchId: params.branchId ?? null,
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      entityType: AUDIT_ENTITY_TYPES.SESSION,
      entityId: user.id,
      description: `Failed login attempt #${decision.nextAttempts} for ${user.email}`,
      ipAddress: systemDetails.ipAddress,
      userAgent: systemDetails.userAgent,
      metadata: {
        email: user.email,
        role: roleUpper,
        attemptCount: decision.nextAttempts,
        systemDetails,
      },
    }).catch((e) => console.error('Failed to create audit log for invalid password:', e));

    return {
      decision,
      loginErrorMessage: 'Invalid email or password.',
      flaggedEvent: false,
      resetApplied: false,
    };
  }

  const actionTakenText =
    decision.action === 'RESET_OWNER_DEFAULT'
      ? resetApplied
        ? 'Owner password reset to configured default (SEED_OWNER_PASSWORD); active sessions revoked & event flagged'
        : '10th failed attempt flagged; Owner login locked 5m (SEED_OWNER_PASSWORD not configured)'
      : `Login locked for ${decision.lockDurationMinutes} minutes`;

  const eventMessage =
    decision.action === 'RESET_OWNER_DEFAULT'
      ? `Flagged security event: ${decision.nextAttempts} unsuccessful login attempts on Owner account (${user.email}) from ${systemDetails.ipAddress} (${systemDetails.deviceLabel}, ${systemDetails.geoLocation}). ${
          resetApplied
            ? 'Password was automatically reset to the configured default password.'
            : 'Auto-reset skipped because SEED_OWNER_PASSWORD is not configured.'
        }`
      : `Suspicious login activity: ${decision.nextAttempts} failed password attempt(s) on ${user.name} (${user.email}, ${roleUpper}) from ${systemDetails.ipAddress} (${systemDetails.deviceLabel}, ${systemDetails.geoLocation}). Login locked for ${decision.lockDurationMinutes} minutes.`;

  const createdEvent = await prisma.loginSecurityEvent.create({
    data: {
      userId: user.id,
      userEmail: user.email,
      userRole: roleUpper,
      eventType: decision.eventType!,
      severity: decision.severity,
      attemptCount: decision.nextAttempts,
      lockedUntil: effectiveLockedUntil,
      resetToDefault: resetApplied,
      isFlagged: decision.isFlagged,
      portal: params.portal,
      ipAddress: systemDetails.ipAddress,
      userAgent: systemDetails.userAgent,
      deviceLabel: systemDetails.deviceLabel,
      browser: systemDetails.browser,
      os: systemDetails.os,
      geoLocation: systemDetails.geoLocation,
      systemDetails: systemDetails as unknown as Prisma.InputJsonValue,
      message: eventMessage,
    },
  });

  await createAuditLog({
    actorUserId: user.id,
    branchId: params.branchId ?? null,
    action:
      decision.action === 'RESET_OWNER_DEFAULT'
        ? AUDIT_ACTIONS.AUTH_OWNER_DEFAULT_RESET_FLAGGED
        : AUDIT_ACTIONS.AUTH_LOGIN_LOCKED,
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: user.id,
    description: eventMessage,
    ipAddress: systemDetails.ipAddress,
    userAgent: systemDetails.userAgent,
    metadata: {
      securityEventId: createdEvent.id,
      eventType: decision.eventType,
      attemptCount: decision.nextAttempts,
      lockedUntil: effectiveLockedUntil?.toISOString() ?? null,
      resetToDefault: resetApplied,
      flagged: decision.isFlagged,
      systemDetails,
    },
  }).catch((e) => console.error('Failed to log security lockout audit:', e));

  const baseUrl = getAppBaseUrl();
  const userProfilePath =
    roleUpper === ROLES.CUSTOMER
      ? '/account/profile#security-activity'
      : `${getRoleHomePath(roleUpper)}/profile?tab=security`;

  if (decision.notifyUser) {
    const userTitle =
      decision.action === 'RESET_OWNER_DEFAULT'
        ? 'Flagged Event: Owner Password Reset to Default'
        : `Suspicious Activity: Login Locked (${decision.lockDurationMinutes}m)`;

    await createSecurityNotificationSafe({
      recipientUserId: user.id,
      branchId: params.branchId ?? null,
      severity: decision.severity,
      title: userTitle,
      message: `${decision.nextAttempts} failed login attempts detected from ${systemDetails.ipAddress} (${systemDetails.deviceLabel}, ${systemDetails.geoLocation}) at ${systemDetails.capturedAtIst}. ${actionTakenText}.`,
      entityType: 'LOGIN_SECURITY_EVENT',
      entityId: createdEvent.id,
      actionUrl: userProfilePath,
      dedupeKey: `security-event:${createdEvent.id}:user:${user.id}`,
    });

    if (isRealEmailAddress(user.email)) {
      sendSecurityAlertEmail({
        to: user.email,
        recipientName: user.name,
        subject: `[Oven Xpress Security] ${userTitle}`,
        headline: userTitle,
        summary: eventMessage,
        targetName: user.name,
        targetEmail: user.email,
        targetRole: roleUpper,
        attemptCount: decision.nextAttempts,
        actionTaken: actionTakenText,
        systemDetails,
        actionUrl: `${baseUrl}${userProfilePath}`,
      }).catch((err) => console.error('[login-security] User security email failed:', err));
    }
  }

  if (decision.notifyOwners) {
    const owners = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { name: ROLES.OWNER },
      },
      select: { id: true, name: true, email: true },
    });

    const ownerActionUrl =
      roleUpper === ROLES.OWNER
        ? '/owner/profile?tab=security'
        : `/owner/users/${user.id}`;

    const ownerTitle =
      decision.action === 'RESET_OWNER_DEFAULT'
        ? 'CRITICAL: Flagged Owner Reset (10 Failed Logins)'
        : roleUpper === ROLES.OWNER
          ? `Owner Login Locked (${decision.nextAttempts}/10 Attempts)`
          : `Suspicious Login Lockout: ${user.name} (${roleUpper})`;

    for (const owner of owners) {
      if (owner.id === user.id && decision.notifyUser) {
        continue; // Owner already notified directly above with full details
      }
      await createSecurityNotificationSafe({
        recipientUserId: owner.id,
        branchId: params.branchId ?? null,
        severity: decision.severity,
        title: ownerTitle,
        message: `${user.name} (${user.email}, ${roleUpper}) triggered ${decision.nextAttempts} failed attempts from ${systemDetails.ipAddress} (${systemDetails.deviceLabel}, ${systemDetails.geoLocation}). ${actionTakenText}.`,
        entityType: 'LOGIN_SECURITY_EVENT',
        entityId: createdEvent.id,
        actionUrl: ownerActionUrl,
        dedupeKey: `security-event:${createdEvent.id}:owner:${owner.id}`,
      });
    }

    const otherOwnerEmails = owners
      .filter((o) => isRealEmailAddress(o.email) && o.email.toLowerCase() !== user.email.toLowerCase())
      .map((o) => o.email);

    if (otherOwnerEmails.length > 0) {
      sendSecurityAlertEmail({
        to: otherOwnerEmails,
        recipientName: 'Owner',
        subject: `[Oven Xpress Owner Alert] ${ownerTitle}`,
        headline: ownerTitle,
        summary: eventMessage,
        targetName: user.name,
        targetEmail: user.email,
        targetRole: roleUpper,
        attemptCount: decision.nextAttempts,
        actionTaken: actionTakenText,
        systemDetails,
        actionUrl: `${baseUrl}${ownerActionUrl}`,
      }).catch((err) => console.error('[login-security] Owner security email failed:', err));
    }
  }

  if (decision.action === 'RESET_OWNER_DEFAULT') {
    const loginErrorMessage = resetApplied
      ? 'Flagged this event. After 10 unsuccessful login attempts, this Owner account password has been reset to the default password. Full system details have been sent to the Owner and logged in History & Active Security.'
      : 'Flagged this event. 10 unsuccessful login attempts were detected on this Owner account. Full system details have been sent to the Owner and logged in History & Active Security (auto-reset requires SEED_OWNER_PASSWORD).';

    return {
      decision,
      loginErrorMessage,
      flaggedEvent: true,
      resetApplied,
      ...(effectiveLockedUntil
        ? {
            lockedUntilIso: effectiveLockedUntil.toISOString(),
            lockRemainingSeconds: Math.ceil(
              (effectiveLockedUntil.getTime() - now.getTime()) / 1000
            ),
          }
        : {}),
      flaggedDetails: {
        attemptCount: decision.nextAttempts,
        ipAddress: systemDetails.ipAddress,
        deviceLabel: systemDetails.deviceLabel,
        geoLocation: systemDetails.geoLocation,
        timestampIst: systemDetails.capturedAtIst,
        resetApplied,
      },
    };
  }

  const lockMsg =
    roleUpper === ROLES.OWNER
      ? `Too many unsuccessful login attempts (${decision.nextAttempts}/10). Owner login is locked for ${decision.lockDurationMinutes} minutes. This event has been flagged and logged with system details.`
      : `Too many failed login attempts (${decision.nextAttempts}). Login is locked for ${decision.lockDurationMinutes} minutes. A security notification has been sent and this suspicious activity is visible on your profile and reported to the Owner.`;

  return {
    decision,
    loginErrorMessage: lockMsg,
    flaggedEvent: false,
    resetApplied: false,
    lockedUntilIso: effectiveLockedUntil?.toISOString(),
    lockRemainingSeconds: effectiveLockedUntil
      ? Math.max(1, Math.ceil((effectiveLockedUntil.getTime() - now.getTime()) / 1000))
      : undefined,
  };
}

export async function clearLoginFailuresOnSuccess(userId: string): Promise<void> {
  await ensureLoginSecuritySchema();
  await prisma.user
    .update({
      where: { id: userId },
      data: {
        failedLoginAttempts: 0,
        loginLockedUntil: null,
      },
    })
    .catch((err) => console.error('[login-security] Failed clearing lockout counters:', err));
}

function mapSecurityEvent(
  row: {
    id: string;
    userId: string;
    userEmail: string;
    userRole: string;
    eventType: string;
    severity: string;
    attemptCount: number;
    lockedUntil: Date | null;
    resetToDefault: boolean;
    isFlagged: boolean;
    isAcknowledged: boolean;
    acknowledgedAt: Date | null;
    portal: string | null;
    ipAddress: string | null;
    userAgent: string | null;
    deviceLabel: string | null;
    browser: string | null;
    os: string | null;
    geoLocation: string | null;
    systemDetails: Prisma.JsonValue;
    message: string;
    createdAt: Date;
    user?: { name: string } | null;
  }
): LoginSecurityEventItem {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.user?.name,
    userEmail: row.userEmail,
    userRole: row.userRole,
    eventType: row.eventType,
    severity: row.severity,
    attemptCount: row.attemptCount,
    lockedUntil: row.lockedUntil ? row.lockedUntil.toISOString() : null,
    resetToDefault: row.resetToDefault,
    isFlagged: row.isFlagged,
    isAcknowledged: row.isAcknowledged,
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    portal: row.portal,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    deviceLabel: row.deviceLabel,
    browser: row.browser,
    os: row.os,
    geoLocation: row.geoLocation,
    systemDetails:
      row.systemDetails && typeof row.systemDetails === 'object' && !Array.isArray(row.systemDetails)
        ? (row.systemDetails as Record<string, unknown>)
        : null,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getSecurityEventsForUser(
  userId: string,
  limit = 25
): Promise<LoginSecurityEventItem[]> {
  await ensureLoginSecuritySchema();
  const rows = await prisma.loginSecurityEvent.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { user: { select: { name: true } } },
  });
  return rows.map(mapSecurityEvent);
}

export async function getAllSecurityEventsForOwner(
  limit = 40
): Promise<LoginSecurityEventItem[]> {
  await ensureLoginSecuritySchema();
  const rows = await prisma.loginSecurityEvent.findMany({
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { user: { select: { name: true } } },
  });
  return rows.map(mapSecurityEvent);
}

export async function acknowledgeSecurityEventService(params: {
  eventId: string;
  actorUserId: string;
  isOwner: boolean;
}): Promise<boolean> {
  await ensureLoginSecuritySchema();
  const where = params.isOwner
    ? { id: params.eventId }
    : { id: params.eventId, userId: params.actorUserId };

  const res = await prisma.loginSecurityEvent.updateMany({
    where: { ...where, isAcknowledged: false },
    data: { isAcknowledged: true, acknowledgedAt: new Date() },
  });

  return res.count > 0;
}

export async function acknowledgeAllSecurityEventsService(params: {
  actorUserId: string;
  onlyOwn?: boolean;
}): Promise<number> {
  await ensureLoginSecuritySchema();
  const res = await prisma.loginSecurityEvent.updateMany({
    where: {
      ...(params.onlyOwn === false ? {} : { userId: params.actorUserId }),
      isAcknowledged: false,
    },
    data: { isAcknowledged: true, acknowledgedAt: new Date() },
  });
  return res.count;
}

import 'server-only';
import crypto from 'crypto';
import { cookies } from 'next/headers';

import { prisma } from '@/lib/db/prisma';
import type { AuthUser, SessionData, SessionValidationResult } from '@/lib/auth/types';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { logAuthAttempt } from '@/lib/security/security-logger';
import { signRoleCookieValue } from '@/lib/auth/role-cookie';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';
import { isMissingSessionColumnError } from '@/lib/auth/session-error-utils';
import { getMissingEmployeeProfileFields } from '@/lib/employees/profile-completeness';
import { filterEffectiveRolePermissions } from '@/lib/permissions/definitions';

export const SESSION_COOKIE_NAME = 'ox_session';
export const ROLE_COOKIE_NAME = 'ox_user_role';
export const STAFF_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours (43,200 seconds) for staff and branch managers
export const EXECUTIVE_SESSION_TTL_SECONDS = 30 * 60; // 30 minutes for executive (owner) sessions
export const CUSTOMER_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days for customer users
export const SESSION_TTL_SECONDS = STAFF_SESSION_TTL_SECONDS; // Default session TTL fallback

/**
 * Returns session TTL in seconds based on role.
 * Operational roles (Staff, Branch Manager) get 12 hours.
 * Customers get 7 days.
 * Executive role (Owner) gets 30 minutes.
 */
export function getSessionTtlSeconds(roleName?: string | null): number {
  const normalized = (roleName || '').toLowerCase().trim().replace(/[\s_-]+/g, '');
  if (normalized === 'customer') {
    return CUSTOMER_SESSION_TTL_SECONDS;
  }
  if (
    normalized === 'staff' ||
    normalized === 'manager' ||
    normalized === 'branchmanager'
  ) {
    return STAFF_SESSION_TTL_SECONDS;
  }
  if (normalized === 'owner') {
    return EXECUTIVE_SESSION_TTL_SECONDS;
  }
  return STAFF_SESSION_TTL_SECONDS;
}

/**
 * Creates a new session in the database and writes the secure HTTP-only cookies.
 * Staff and Branch Managers receive a 12-hour session for full shifts.
 * Executive user (Owner) gets a 30-minute session.
 * Customer users get a 7-day session for comfortable browsing/ordering.
 */
export async function createSession(
  userId: string,
  metadata?: { ipAddress?: string; userAgent?: string }
): Promise<string> {
  const sessionToken = crypto.randomBytes(32).toString('hex');

  // Query role name to determine session TTL and for edge middleware routing
  const userRecord = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { name: true } } },
  });
  const roleName = (userRecord?.role?.name || 'STAFF').toLowerCase();
  const ttlSeconds = getSessionTtlSeconds(roleName);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  // Ensure optional history columns exist before interacting with Session rows
  await ensureSessionHistorySchema();

  // Store in database (with automatic schema-repair retry + legacy SQL fallback)
  try {
    await prisma.session.create({
      data: {
        sessionToken,
        userId,
        expiresAt,
        ipAddress: metadata?.ipAddress,
        userAgent: metadata?.userAgent,
      },
    });
  } catch (createErr) {
    if (!isMissingSessionColumnError(createErr)) {
      throw createErr;
    }

    const repaired = await ensureSessionHistorySchema(true);
    if (repaired) {
      await prisma.session.create({
        data: {
          sessionToken,
          userId,
          expiresAt,
          ipAddress: metadata?.ipAddress,
          userAgent: metadata?.userAgent,
        },
      });
    } else {
      await prisma.$executeRaw`
        INSERT INTO "Session" ("id", "sessionToken", "userId", "expiresAt", "ipAddress", "userAgent", "createdAt")
        VALUES (${crypto.randomUUID()}, ${sessionToken}, ${userId}, ${expiresAt}, ${metadata?.ipAddress ?? null}, ${metadata?.userAgent ?? null}, NOW())
      `;
    }
  }

  // Opportunistic cleanup of expired sessions
  cleanupExpiredSessions().catch(() => {});

  // Set HTTP-only cookies
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: ttlSeconds,
    expires: expiresAt,
  });

  const signedRoleValue = await signRoleCookieValue(roleName);

  cookieStore.set(ROLE_COOKIE_NAME, signedRoleValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: ttlSeconds,
    expires: expiresAt,
  });

  return sessionToken;
}

/**
 * Centrally validates the current session from the HTTP-only cookie.
 * Enforces strict server-side 10-minute expiration, user active status,
 * revokes expired sessions in DB, and emits security audit events.
 */
export async function validateSession(): Promise<SessionValidationResult> {
  try {
    let cookieStore;
    try {
      cookieStore = await cookies();
    } catch {
      return { status: 'UNAUTHENTICATED', session: null, user: null };
    }

    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

    if (!sessionToken) {
      return { status: 'UNAUTHENTICATED', session: null, user: null };
    }

    await ensureSessionHistorySchema();

    const loadSessionRecord = () =>
      prisma.session.findUnique({
        where: { sessionToken },
        include: {
          user: {
            include: {
              role: {
                include: {
                  permissions: {
                    include: {
                      permission: true,
                    },
                  },
                },
              },
              employee: {
                include: {
                  branch: true,
                },
              },
            },
          },
        },
      });

    let sessionRecord: Awaited<ReturnType<typeof loadSessionRecord>> | {
      id: string;
      sessionToken: string;
      userId: string;
      expiresAt: Date;
      ipAddress: string | null;
      userAgent: string | null;
      revokedAt: Date | null;
      endReason: string | null;
      createdAt: Date;
      user: NonNullable<Awaited<ReturnType<typeof loadSessionRecord>>>['user'];
    } | null;

    try {
      sessionRecord = await loadSessionRecord();
    } catch (lookupErr) {
      if (!isMissingSessionColumnError(lookupErr)) {
        throw lookupErr;
      }

      const repaired = await ensureSessionHistorySchema(true);
      if (repaired) {
        sessionRecord = await loadSessionRecord();
      } else {
        const legacyRows = await prisma.$queryRaw<
          Array<{
            id: string;
            sessionToken: string;
            userId: string;
            expiresAt: Date;
            ipAddress: string | null;
            userAgent: string | null;
            createdAt: Date;
          }>
        >`
          SELECT "id", "sessionToken", "userId", "expiresAt", "ipAddress", "userAgent", "createdAt"
          FROM "Session"
          WHERE "sessionToken" = ${sessionToken}
          LIMIT 1
        `;
        const legacy = legacyRows[0];
        if (!legacy) {
          sessionRecord = null;
        } else {
          const userWithDetails = await prisma.user.findUnique({
            where: { id: legacy.userId },
            include: {
              role: {
                include: {
                  permissions: {
                    include: {
                      permission: true,
                    },
                  },
                },
              },
              employee: {
                include: {
                  branch: true,
                },
              },
            },
          });
          sessionRecord = userWithDetails
            ? { ...legacy, revokedAt: null, endReason: null, user: userWithDetails }
            : null;
        }
      }
    }

    if (!sessionRecord || sessionRecord.revokedAt) {
      // Stale or revoked cookie, delete it
      cookieStore.delete(SESSION_COOKIE_NAME);
      return {
        status: 'EXPIRED',
        session: null,
        user: null,
        code: 'AUTH_SESSION_EXPIRED',
        error: 'Your session has expired. Please log in again.',
      };
    }

    // Check expiration (Enforced by server based on role TTL)
    const now = new Date();
    if (sessionRecord.expiresAt <= now) {
      await prisma.session.updateMany({
        where: { sessionToken, revokedAt: null },
        data: { revokedAt: now, endReason: 'EXPIRED' },
      });
      cookieStore.delete(SESSION_COOKIE_NAME);

      try {
        await createAuditLog({
          actorUserId: sessionRecord.userId,
          branchId: sessionRecord.user.employee?.branchId ?? null,
          action: AUDIT_ACTIONS.AUTH_SESSION_EXPIRED,
          entityType: AUDIT_ENTITY_TYPES.SESSION,
          entityId: sessionRecord.userId,
          description: `User session expired for ${sessionRecord.user.name} (${sessionRecord.user.email})`,
        });
      } catch (auditErr) {
        console.error('Failed to log session expiration audit:', auditErr);
      }

      logAuthAttempt({
        event: 'AUTH_SESSION_EXPIRED',
        success: false,
        userId: sessionRecord.userId,
      });

      return {
        status: 'EXPIRED',
        session: null,
        user: null,
        code: 'AUTH_SESSION_EXPIRED',
        error: 'Your session has expired. Please log in again.',
      };
    }

    // Check active status
    if (!sessionRecord.user.isActive) {
      await prisma.session.updateMany({
        where: { sessionToken, revokedAt: null },
        data: { revokedAt: now, endReason: 'USER_INACTIVE' },
      });
      cookieStore.delete(SESSION_COOKIE_NAME);
      return {
        status: 'USER_INACTIVE',
        session: null,
        user: null,
        code: 'AUTH_USER_INACTIVE',
        error: 'Your account is currently inactive.',
      };
    }

    // Flatten permissions (strip modules explicitly restricted from STAFF)
    const rawPermissions = sessionRecord.user.role.permissions.map(
      (rp: { permission: { code: string } }) => rp.permission.code
    );
    const permissions = filterEffectiveRolePermissions(
      sessionRecord.user.role.name,
      rawPermissions
    );

    const employee = sessionRecord.user.employee;

    const user: AuthUser = {
      id: sessionRecord.user.id,
      name: sessionRecord.user.name,
      email: sessionRecord.user.email,
      phone: sessionRecord.user.phone ?? employee?.phone ?? null,
      avatarUrl: sessionRecord.user.avatarUrl ?? null,
      role: sessionRecord.user.role.name,
      permissions,
      isActive: sessionRecord.user.isActive,
      mustChangePassword: sessionRecord.user.mustChangePassword,
      totpEnabled: Boolean(sessionRecord.user.totpEnabled),
      totpEnrolledAt: sessionRecord.user.totpEnrolledAt ?? null,
      emailVerified: sessionRecord.user.emailVerified,
      branchName: employee?.branch?.name ?? null,
      branchId: employee?.branchId ?? null,
      designation: employee?.designation ?? null,
      employeeCode: employee?.employeeCode ?? null,
      employeeId: employee?.id ?? null,
      missingProfileFields: getMissingEmployeeProfileFields(employee),
    };

    const session: SessionData = {
      sessionToken: sessionRecord.sessionToken,
      user,
      expiresAt: sessionRecord.expiresAt,
    };

    const remainingSeconds = Math.max(
      0,
      Math.floor((sessionRecord.expiresAt.getTime() - now.getTime()) / 1000)
    );

    try {
      const expectedSignedRole = await signRoleCookieValue(user.role);
      const currentRoleCookie = cookieStore.get(ROLE_COOKIE_NAME)?.value;
      if (currentRoleCookie !== expectedSignedRole) {
        cookieStore.set(ROLE_COOKIE_NAME, expectedSignedRole, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: remainingSeconds,
        });
      }
    } catch {
      // Cookies immutable in some Server Component contexts
    }

    return {
      status: 'VALID',
      session,
      user,
      expiresAt: sessionRecord.expiresAt,
      remainingSeconds,
    };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'digest' in error &&
      (error as { digest?: string }).digest === 'DYNAMIC_SERVER_USAGE'
    ) {
      throw error;
    }
    console.error('Failed to validate session:', error);
    return { status: 'UNAUTHENTICATED', session: null, user: null };
  }
}

/**
 * Retrieves and validates the current session from the HTTP-only cookie.
 * Backwards compatible helper delegating to authoritative validateSession().
 */
export async function getSession(): Promise<SessionData | null> {
  const result = await validateSession();
  return result.session;
}

/**
 * Marks newly expired sessions as closed and only purges very old (> 90d) history rows.
 */
export async function cleanupExpiredSessions(): Promise<number> {
  try {
    await ensureSessionHistorySchema();
    const now = new Date();
    await prisma.session.updateMany({
      where: {
        revokedAt: null,
        expiresAt: { lt: now },
      },
      data: {
        revokedAt: now,
        endReason: 'EXPIRED',
      },
    });

    const retentionCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const result = await prisma.session.deleteMany({
      where: {
        createdAt: { lt: retentionCutoff },
      },
    });
    return result.count;
  } catch (error) {
    console.error('Failed to cleanup expired sessions:', error);
    return 0;
  }
}

/**
 * Ends the current session cleanly in DB (preserving history) and clears client cookies.
 */
export async function destroySession(reason: string = 'LOGOUT'): Promise<void> {
  try {
    let sessionToken: string | undefined;
    try {
      const cookieStore = await cookies();
      sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
      if (sessionToken) {
        cookieStore.delete(SESSION_COOKIE_NAME);
        cookieStore.delete(ROLE_COOKIE_NAME);
      }
    } catch {
      // Cookies are unavailable when invoked outside request context (e.g. CLI, scripts, tasks)
    }

    if (sessionToken) {
      await ensureSessionHistorySchema();
      await prisma.session.updateMany({
        where: { sessionToken, revokedAt: null },
        data: { revokedAt: new Date(), endReason: reason },
      });
    }
  } catch (error) {
    console.error('Failed to destroy session:', error);
  }
}

/**
 * Revokes all active sessions for a specific user (preserving session history).
 */
export async function destroyAllUserSessions(
  userId: string,
  reason: string = 'REVOKED'
): Promise<void> {
  try {
    await ensureSessionHistorySchema();
    await prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date(), endReason: reason },
    });

    try {
      const cookieStore = await cookies();
      cookieStore.delete(SESSION_COOKIE_NAME);
      cookieStore.delete(ROLE_COOKIE_NAME);
    } catch {
      // Cookies are unavailable outside request context
    }
  } catch (error) {
    console.error(`Failed to destroy all sessions for user ${userId}:`, error);
  }
}

/**
 * Revokes all other active sessions for a specific user, preserving current session & history.
 */
export async function destroyOtherUserSessions(
  userId: string,
  currentSessionToken: string,
  reason: string = 'REVOKED'
): Promise<number> {
  try {
    await ensureSessionHistorySchema();
    const result = await prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        sessionToken: { not: currentSessionToken },
      },
      data: {
        revokedAt: new Date(),
        endReason: reason,
      },
    });
    return result.count;
  } catch (error) {
    console.error(`Failed to destroy other sessions for user ${userId}:`, error);
    return 0;
  }
}

export interface SanitizedSessionInfo {
  id: string;
  isCurrent: boolean;
  createdAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface SessionTimelineEvent {
  id: string;
  action: string;
  entityType: string;
  description: string;
  createdAt: Date;
}

export interface PastSessionWithTimeline {
  id: string;
  createdAt: Date;
  endedAt: Date;
  endReason: string;
  ipAddress: string | null;
  userAgent: string | null;
  events: SessionTimelineEvent[];
}

/**
 * Retrieves all active sessions for a user safely without exposing tokens or secrets.
 */
export async function getUserActiveSessions(
  userId: string,
  currentSessionToken?: string
): Promise<SanitizedSessionInfo[]> {
  try {
    await ensureSessionHistorySchema();
    const sessions = await prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        sessionToken: true,
        createdAt: true,
        expiresAt: true,
        ipAddress: true,
        userAgent: true,
      },
    });

    return sessions.map((record) => ({
      id: record.id,
      isCurrent: record.sessionToken === currentSessionToken,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      ipAddress: record.ipAddress ?? null,
      userAgent: record.userAgent ?? null,
    }));
  } catch (error) {
    console.error(`Failed to get active sessions for user ${userId}:`, error);
    return [];
  }
}

/**
 * Retrieves ended/expired sessions for a user along with the chronological timeline
 * of audit actions performed during each session.
 */
export async function getUserPastSessionsWithTimeline(
  userId: string,
  limit: number = 15
): Promise<PastSessionWithTimeline[]> {
  try {
    await ensureSessionHistorySchema();
    const now = new Date();
    const [pastSessions, auditLogs, orderAudits] = await Promise.all([
      prisma.session.findMany({
        where: {
          userId,
          OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }],
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          revokedAt: true,
          endReason: true,
          ipAddress: true,
          userAgent: true,
        },
      }),
      prisma.auditLog.findMany({
        where: { actorUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 150,
        select: {
          id: true,
          action: true,
          entityType: true,
          description: true,
          createdAt: true,
        },
      }),
      prisma.orderAuditLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 80,
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          notes: true,
          createdAt: true,
          order: { select: { orderNumber: true } },
        },
      }),
    ]);

    const combinedEvents: SessionTimelineEvent[] = [
      ...auditLogs.map((a) => ({
        id: `audit-${a.id}`,
        action: a.action,
        entityType: a.entityType,
        description: a.description,
        createdAt: a.createdAt,
      })),
      ...orderAudits.map((oa) => ({
        id: `order-${oa.id}`,
        action: `ORDER_${oa.toStatus}`,
        entityType: 'ORDER',
        description: `Order #${oa.order.orderNumber}: ${oa.fromStatus} → ${oa.toStatus}${oa.notes ? ` (${oa.notes})` : ''}`,
        createdAt: oa.createdAt,
      })),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    const assignedEventIds = new Set<string>();

    const results: PastSessionWithTimeline[] = pastSessions.map((s) => {
      const endedAt = s.revokedAt ?? s.expiresAt;
      const startMs = s.createdAt.getTime() - 3000;
      const endMs = endedAt.getTime() + 3000;

      const sessionEvents = combinedEvents.filter((ev) => {
        const t = ev.createdAt.getTime();
        if (t >= startMs && t <= endMs) {
          assignedEventIds.add(ev.id);
          return true;
        }
        return false;
      });

      return {
        id: s.id,
        createdAt: s.createdAt,
        endedAt,
        endReason: s.endReason || (s.expiresAt <= now ? 'EXPIRED' : 'ENDED'),
        ipAddress: s.ipAddress ?? null,
        userAgent: s.userAgent ?? null,
        events: sessionEvents,
      };
    });

    // Include recent historical actions that occurred prior to session retention tracking
    const activeSessions = await prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      select: { createdAt: true },
    });

    const unattachedHistory = combinedEvents.filter((ev) => {
      if (assignedEventIds.has(ev.id)) return false;
      const t = ev.createdAt.getTime();
      const insideActive = activeSessions.some((as) => t >= as.createdAt.getTime() - 3000);
      return !insideActive;
    });

    if (unattachedHistory.length > 0) {
      results.push({
        id: 'historical-activity',
        createdAt: unattachedHistory[0].createdAt,
        endedAt: unattachedHistory[unattachedHistory.length - 1].createdAt,
        endReason: 'HISTORICAL',
        ipAddress: null,
        userAgent: 'Previous Browser Session (Before Session Retention)',
        events: unattachedHistory.slice(-25),
      });
    }

    return results;
  } catch (error) {
    console.error(`Failed to get past sessions with timeline for user ${userId}:`, error);
    return [];
  }
}


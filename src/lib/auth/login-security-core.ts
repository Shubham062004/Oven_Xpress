export const LOGIN_LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes
export const OWNER_LOCK_THRESHOLDS = new Set([3, 5, 9]);
export const OWNER_RESET_THRESHOLD = 10;
export const STANDARD_USER_LOCK_THRESHOLD = 3;

export type FailedLoginPolicyAction = 'INCREMENT' | 'LOCK' | 'RESET_OWNER_DEFAULT';

export type FailedLoginSecurityEventType =
  | 'FAILED_ATTEMPT_LOCKED'
  | 'OWNER_LOCKED_3'
  | 'OWNER_LOCKED_5'
  | 'OWNER_LOCKED_9'
  | 'OWNER_DEFAULT_RESET_FLAGGED';

export interface FailedLoginPolicyDecision {
  action: FailedLoginPolicyAction;
  nextAttempts: number;
  shouldLock: boolean;
  lockedUntil: Date | null;
  lockDurationMinutes: number;
  eventType: FailedLoginSecurityEventType | null;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  isFlagged: boolean;
  notifyUser: boolean;
  notifyOwners: boolean;
  resetOwnerPasswordToDefault: boolean;
}

/**
 * Pure policy engine for failed password login attempts:
 *
 * - OWNER:
 *   - Locks for 5 minutes after attempts 3, 5, and 9 (with alert + flagged suspicious activity).
 *   - On the 10th failed attempt: resets password to SEED_OWNER_PASSWORD, flags the event,
 *     and sends all system details to the Owner and history/active window.
 *
 * - ALL OTHER USERS (CUSTOMER, STAFF, MANAGER):
 *   - Locks for 5 minutes after 3 failed attempts (and every 3 failed attempts thereafter: 3, 6, 9...),
 *     sends notification to the user, shows suspicious activity on their profile, and notifies the Owner.
 */
export function evaluateFailedLoginPolicy(params: {
  roleName: string;
  currentFailedAttempts: number;
  now?: Date;
}): FailedLoginPolicyDecision {
  const now = params.now ?? new Date();
  const roleUpper = (params.roleName || 'CUSTOMER').trim().toUpperCase();
  const current = Math.max(0, Number(params.currentFailedAttempts) || 0);
  const nextAttempts = current + 1;

  if (roleUpper === 'OWNER') {
    if (nextAttempts >= OWNER_RESET_THRESHOLD) {
      return {
        action: 'RESET_OWNER_DEFAULT',
        nextAttempts: OWNER_RESET_THRESHOLD,
        shouldLock: false,
        lockedUntil: null,
        lockDurationMinutes: 0,
        eventType: 'OWNER_DEFAULT_RESET_FLAGGED',
        severity: 'CRITICAL',
        isFlagged: true,
        notifyUser: true,
        notifyOwners: true,
        resetOwnerPasswordToDefault: true,
      };
    }

    if (OWNER_LOCK_THRESHOLDS.has(nextAttempts)) {
      const eventType: FailedLoginSecurityEventType =
        nextAttempts === 3
          ? 'OWNER_LOCKED_3'
          : nextAttempts === 5
            ? 'OWNER_LOCKED_5'
            : 'OWNER_LOCKED_9';
      return {
        action: 'LOCK',
        nextAttempts,
        shouldLock: true,
        lockedUntil: new Date(now.getTime() + LOGIN_LOCKOUT_DURATION_MS),
        lockDurationMinutes: 5,
        eventType,
        severity: nextAttempts >= 9 ? 'CRITICAL' : 'WARNING',
        isFlagged: true,
        notifyUser: true,
        notifyOwners: true,
        resetOwnerPasswordToDefault: false,
      };
    }

    return {
      action: 'INCREMENT',
      nextAttempts,
      shouldLock: false,
      lockedUntil: null,
      lockDurationMinutes: 0,
      eventType: null,
      severity: 'INFO',
      isFlagged: false,
      notifyUser: false,
      notifyOwners: false,
      resetOwnerPasswordToDefault: false,
    };
  }

  // Non-Owner users: lock for 5 minutes every 3 failed attempts (3, 6, 9, ...)
  if (
    nextAttempts >= STANDARD_USER_LOCK_THRESHOLD &&
    nextAttempts % STANDARD_USER_LOCK_THRESHOLD === 0
  ) {
    return {
      action: 'LOCK',
      nextAttempts,
      shouldLock: true,
      lockedUntil: new Date(now.getTime() + LOGIN_LOCKOUT_DURATION_MS),
      lockDurationMinutes: 5,
      eventType: 'FAILED_ATTEMPT_LOCKED',
      severity: 'WARNING',
      isFlagged: true,
      notifyUser: true,
      notifyOwners: true,
      resetOwnerPasswordToDefault: false,
    };
  }

  return {
    action: 'INCREMENT',
    nextAttempts,
    shouldLock: false,
    lockedUntil: null,
    lockDurationMinutes: 0,
    eventType: null,
    severity: 'INFO',
    isFlagged: false,
    notifyUser: false,
    notifyOwners: false,
    resetOwnerPasswordToDefault: false,
  };
}

export function getRemainingLockSeconds(
  loginLockedUntil: Date | string | null | undefined,
  now: Date = new Date()
): number {
  if (!loginLockedUntil) return 0;
  const until =
    typeof loginLockedUntil === 'string'
      ? new Date(loginLockedUntil)
      : loginLockedUntil;
  if (Number.isNaN(until.getTime())) return 0;
  const diffMs = until.getTime() - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

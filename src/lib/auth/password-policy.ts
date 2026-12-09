import { getRoleHomePath, isOperationalRole } from '@/lib/permissions/definitions';

/**
 * Computes whether an operational user (OWNER, MANAGER, STAFF) with mustChangePassword=true
 * must be redirected to their portal's Change Password page before accessing dashboard/kitchen routes.
 * Returns null if no redirect is needed (including when already on /profile/password).
 */
export function getForcedPasswordChangeRedirectPath(
  user: { role: string; mustChangePassword?: boolean | null },
  currentPath: string
): string | null {
  if (!user.mustChangePassword) {
    return null;
  }

  if (!isOperationalRole(user.role)) {
    return null;
  }

  const normalized = currentPath.trim().toLowerCase().split('?')[0];
  if (
    normalized === '/profile' ||
    normalized.endsWith('/profile') ||
    normalized === '/profile/password' ||
    normalized.endsWith('/profile/password')
  ) {
    return null;
  }

  const roleHome = getRoleHomePath(user.role);
  return `${roleHome}/profile/password?force=1`;
}

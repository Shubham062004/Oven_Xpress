import { ROLES } from '@/lib/permissions/definitions';

export const PRIMARY_OWNER_EMAIL = 'owner@ovenxpress.com';

const DEMO_TEST_SYSTEM_EMAILS = new Set([
  'manager@ovenxpress.com',
  'staff@ovenxpress.com',
  'inactive@ovenxpress.com',
]);

/**
 * Identifies seeded / demo accounts that should be cleaned up without touching
 * genuine CUSTOMER accounts, genuine Staff/Manager accounts created by the Owner,
 * or the primary Owner account (`owner@ovenxpress.com`).
 */
export function isDemoOrNonPrimarySeedUser(user: {
  email: string;
  roleName: string;
}): boolean {
  const email = user.email.trim().toLowerCase();
  const role = user.roleName.toUpperCase();
  if (role === ROLES.CUSTOMER) return false;
  if (email === PRIMARY_OWNER_EMAIL) return false;
  if (role === ROLES.OWNER) return true;
  if (email.endsWith('@ovenxpress.local')) return true;
  if (DEMO_TEST_SYSTEM_EMAILS.has(email)) return true;
  return false;
}

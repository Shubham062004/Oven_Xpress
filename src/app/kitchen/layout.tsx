import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth/guards';
import { ROLES } from '@/lib/permissions/definitions';
import {
  getForcedMfaEnrollRedirectPath,
  getForcedPasswordChangeRedirectPath,
} from '@/lib/auth/password-policy';
import { getSetting } from '@/lib/settings/settings-service';
import { validateSession } from '@/lib/auth/session';
import { AuthProvider } from '@/providers/auth-provider';
import { SessionTimeoutWatcher } from '@/components/auth/session-timeout-watcher';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Kitchen Display System (KDS)',
  description: 'Real-time kitchen order preparation and display system.',
};

export default async function KitchenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Server guard: Operational staff/manager/owner session is required
  const user = await requireRole([ROLES.STAFF, ROLES.MANAGER, ROLES.OWNER], '/kitchen');
  const forcePasswordRedirect = getForcedPasswordChangeRedirectPath(user, '/kitchen');
  if (forcePasswordRedirect) {
    redirect(forcePasswordRedirect);
  }
  const mfaRequiredForStaff = Boolean(await getSetting<boolean>('MFA_REQUIRED_FOR_STAFF'));
  const forceMfaRedirect = getForcedMfaEnrollRedirectPath(
    user,
    '/kitchen',
    mfaRequiredForStaff
  );
  if (forceMfaRedirect) {
    redirect(forceMfaRedirect);
  }
  const sessionResult = await validateSession();

  return (
    <AuthProvider user={user} expiresAt={sessionResult.expiresAt?.getTime()}>
      <div className="min-h-screen bg-background text-foreground antialiased selection:bg-primary selection:text-primary-foreground">
        {children}
        <SessionTimeoutWatcher />
      </div>
    </AuthProvider>
  );
}

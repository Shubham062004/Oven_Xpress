import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { validateSession } from '@/lib/auth/session';
import { isOperationalRole } from '@/lib/permissions/definitions';
import {
  getForcedMfaEnrollRedirectPath,
  getForcedPasswordChangeRedirectPath,
} from '@/lib/auth/password-policy';
import { getSetting } from '@/lib/settings/settings-service';
import { getPendingBranchRequestsCount } from '@/lib/requests/actions';
import { SidebarProvider } from '@/providers/sidebar-provider';
import { AuthProvider } from '@/providers/auth-provider';
import { AppShell } from '@/components/layout/app-shell';
import { SessionTimeoutWatcher } from '@/components/auth/session-timeout-watcher';
import { SentryRoleContext } from '@/components/monitoring/sentry-role-context';

// Enforce dynamic server rendering for all authenticated dashboard pages
// Prevents serving stale/cached authenticated states
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Single session validation — avoids the double DB round trip that
  // calling requireAuthentication() + validateSession() separately caused.
  const sessionResult = await validateSession();

  if (!sessionResult.user) {
    const params = new URLSearchParams();
    if (sessionResult.status === 'EXPIRED') {
      params.set('reason', 'session-expired');
    } else if (sessionResult.status === 'USER_INACTIVE') {
      params.set('error', 'account-inactive');
    }
    const qs = params.toString();
    redirect(qs ? `/staff/login?${qs}` : '/staff/login');
  }

  const user = sessionResult.user;
  if (!isOperationalRole(user.role)) {
    redirect('/unauthorized');
  }

  const reqHeaders = await headers();
  const currentPath = reqHeaders.get('x-ox-pathname') || '';
  const forcePasswordRedirect = getForcedPasswordChangeRedirectPath(user, currentPath);
  if (forcePasswordRedirect) {
    redirect(forcePasswordRedirect);
  }

  const mfaRequiredForStaff = Boolean(await getSetting<boolean>('MFA_REQUIRED_FOR_STAFF'));
  const forceMfaRedirect = getForcedMfaEnrollRedirectPath(
    user,
    currentPath,
    mfaRequiredForStaff
  );
  if (forceMfaRedirect) {
    redirect(forceMfaRedirect);
  }

  const pendingRequestsCount =
    user.role.toUpperCase() === 'OWNER'
      ? await getPendingBranchRequestsCount()
      : 0;

  return (
    <AuthProvider user={user} expiresAt={sessionResult.expiresAt?.getTime()}>
      <SidebarProvider>
        <SentryRoleContext role={user.role} branchId={user.branchId} />
        <AppShell user={user} pendingRequestsCount={pendingRequestsCount}>
          {children}
        </AppShell>
        <SessionTimeoutWatcher />
      </SidebarProvider>
    </AuthProvider>
  );
}

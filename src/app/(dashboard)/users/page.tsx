import { requirePermission, getAuthorizedBranchScope } from '@/lib/auth/guards';
import { PERMISSIONS, ROLES } from '@/lib/permissions/definitions';
import { prisma } from '@/lib/db/prisma';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Shield } from 'lucide-react';
import { UserListClient, type UserItem } from '@/components/users/user-list-client';
import { isDemoOrNonPrimarySeedUser } from '@/lib/users/cleanup-rules';
import { ensureLoginSecuritySchema } from '@/lib/auth/security-schema-ensure';

export const metadata = {
  title: 'Staff & Users',
  description: 'Manage users, customer accounts, staff logins, and role-based permissions',
};

export default async function UsersPage() {
  const currentUser = await requirePermission(PERMISSIONS.USERS_READ);
  const scope = await getAuthorizedBranchScope(currentUser);

  let users: UserItem[] = [];
  let unlinkedEmployeesCount = 0;

  try {
    await ensureLoginSecuritySchema();
    const where = !scope.isAllBranches
      ? { employee: { branchId: { in: scope.branchIds } } }
      : {};

    const [rawUsers, unlinkedCount] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          isActive: true,
          mustChangePassword: true,
          failedLoginAttempts: true,
          loginLockedUntil: true,
          suspiciousFlaggedAt: true,
          createdAt: true,
          role: {
            select: { name: true },
          },
          employee: {
            select: {
              id: true,
              employeeCode: true,
              designation: true,
              branch: { select: { id: true, name: true, code: true } },
            },
          },
          customer: {
            select: { id: true, phone: true },
          },
          _count: {
            select: {
              loginSecurityEvents: {
                where: { isAcknowledged: false, isFlagged: true },
              },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      currentUser.role === ROLES.OWNER
        ? prisma.employee.count({
            where: {
              userId: null,
              email: { not: null },
            },
          })
        : Promise.resolve(0),
    ]);

    users = rawUsers.map(({ _count, ...rest }) => ({
      ...rest,
      unresolvedAlertsCount: _count.loginSecurityEvents,
    }));
    unlinkedEmployeesCount = unlinkedCount;
  } catch (err) {
    console.error('Failed to load users from database:', err);
  }

  const demoSeededUsersCount =
    currentUser.role === ROLES.OWNER
      ? users.filter(
          (u) =>
            u.id !== currentUser.id &&
            isDemoOrNonPrimarySeedUser({ email: u.email, roleName: u.role?.name || '' })
        ).length
      : 0;

  const basePath = currentUser.role === ROLES.OWNER ? '/owner/users' : '/users';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff & User Management"
        description="View, inspect, block, delete, or clean up user accounts and staff logins"
      />

      <Card className="border-border/80">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg">Application Accounts</CardTitle>
              <CardDescription>
                Click any Customer, Staff, or Manager name to inspect full activity, orders, wishlist, coupons, and sessions.
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Shield className="size-4 text-primary" />
              <span>Viewing as {currentUser.role}</span>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <UserListClient
            users={users}
            currentUserId={currentUser.id}
            currentUserRole={currentUser.role}
            basePath={basePath}
            unlinkedEmployeesCount={unlinkedEmployeesCount}
            demoSeededUsersCount={demoSeededUsersCount}
          />
        </CardContent>
      </Card>
    </div>
  );
}

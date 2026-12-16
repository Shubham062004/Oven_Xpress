import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { getBugReportOwnerDisplayName } from '@/lib/bug-reports/service';
import { isOperationalRole } from '@/lib/permissions/definitions';
import { StaffBugReportForm } from '@/components/dashboard/staff-bug-report-form';

export const metadata: Metadata = {
  title: 'Submit Issue Report',
  description: 'Report a technical bug or submit a personal issue directly to the Owner.',
};

export default async function NewDashboardBugReportPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/staff/login');
  }

  if (!isOperationalRole(user.role)) {
    redirect('/unauthorized');
  }

  const [dbUser, ownerName] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        name: true,
        role: { select: { name: true } },
        employee: {
          select: {
            designation: true,
            branch: {
              select: {
                name: true,
                code: true,
              },
            },
          },
        },
      },
    }),
    getBugReportOwnerDisplayName(),
  ]);

  const rolePrefix = user.role.toLowerCase();

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto">
      <StaffBugReportForm
        rolePrefix={rolePrefix}
        ownerName={ownerName}
        reporterContext={{
          name: dbUser?.name || user.name,
          role: dbUser?.role?.name || user.role,
          branchName: dbUser?.employee?.branch?.name ?? null,
          branchCode: dbUser?.employee?.branch?.code ?? null,
          designation: dbUser?.employee?.designation ?? null,
        }}
      />
    </div>
  );
}

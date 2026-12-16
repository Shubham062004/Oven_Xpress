import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/guards';
import { ROLES, isOperationalRole } from '@/lib/permissions/definitions';
import { getBugReports } from '@/lib/bug-reports/service';
import { ensureBugReportPersonalCategorySchema } from '@/lib/bug-reports/schema-ensure';
import { OwnerBugReportsClient } from '@/components/dashboard/owner-bug-reports-client';
import {
  BugReportCategory,
  BugReportStatus,
  bugReportFilterSchema,
} from '@/lib/validations/bug-reports';

export const metadata: Metadata = {
  title: 'Bug Reports',
  description: 'Technical issue tracking and system error alerts for Oven Xpress.',
};

interface BugReportsPageProps {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export default async function BugReportsPage({
  searchParams,
}: BugReportsPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/staff/login?callbackUrl=/bug-reports');
  }
  if (!isOperationalRole(user.role)) {
    redirect('/unauthorized');
  }

  const isOwner = user.role === ROLES.OWNER;
  const resolvedParams = await searchParams;
  const parsedPage = Number.parseInt(resolvedParams.page || '1', 10);
  const safePage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const validStatuses = new Set<string>(['ALL', ...Object.values(BugReportStatus)]);
  const validCategories = new Set<string>(['ALL', ...Object.values(BugReportCategory)]);
  const status: BugReportStatus | 'ALL' =
    resolvedParams.status && validStatuses.has(resolvedParams.status)
      ? (resolvedParams.status as BugReportStatus | 'ALL')
      : 'ALL';
  const category: BugReportCategory | 'ALL' =
    resolvedParams.category && validCategories.has(resolvedParams.category)
      ? (resolvedParams.category as BugReportCategory | 'ALL')
      : 'ALL';
  const search = resolvedParams.search?.trim() || undefined;

  const validatedFilter = bugReportFilterSchema.safeParse({
    userId: isOwner ? undefined : user.id,
    status,
    category,
    search,
    page: safePage,
    limit: 15,
  });
  const filterToUse = validatedFilter.success
    ? validatedFilter.data
    : {
        userId: isOwner ? undefined : user.id,
        status: 'ALL' as const,
        category: 'ALL' as const,
        search: undefined,
        page: 1,
        limit: 15,
      };

  // If user is not an OWNER, strictly scope queries to their own submissions
  await ensureBugReportPersonalCategorySchema();
  const data = await getBugReports(filterToUse);

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto space-y-6">
      <OwnerBugReportsClient
        initialData={data}
        isOwner={isOwner}
        rolePrefix={user.role.toLowerCase()}
        initialFilters={{
          status: filterToUse.status,
          category: filterToUse.category,
          search: filterToUse.search ?? '',
        }}
      />
    </div>
  );
}

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireAuthentication } from '@/lib/auth/guards';
import { hasAnyPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { getMarginAndCohortReport } from '@/lib/reports/margin-cohort-service';
import { MarginsCohortClient } from '@/components/reports/margins-cohort-client';
import type { DateRangePreset } from '@/lib/reports/types';
import type { CohortGranularity, MarginSortOption } from '@/lib/reports/margin-cohort-core';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Profit Margin & Cohort Retention',
  description:
    'Analyze recipe BOM gross profit margins per dish/category, flag low-margin bestsellers, and measure customer cohort retention.',
};

interface MarginsPageProps {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export default async function MarginsAndCohortsReportPage({
  searchParams,
}: MarginsPageProps) {
  const user = await requireAuthentication('/reports/margins');

  if (
    !hasAnyPermission(user, [
      PERMISSIONS.REPORT_FINANCE_READ,
      PERMISSIONS.REPORT_SALES_READ,
      PERMISSIONS.MENU_RECIPE_READ,
    ])
  ) {
    redirect('/unauthorized');
  }

  const resolved = await searchParams;
  const page = resolved.page ? Math.max(1, parseInt(resolved.page, 10) || 1) : 1;
  const preset =
    (resolved.preset as DateRangePreset | '30d' | '90d') ||
    (!resolved.startDate && !resolved.endDate ? '30d' : 'custom');
  const sortBy = (resolved.sortBy as MarginSortOption) || 'profit_desc';
  const granularity = (resolved.granularity as CohortGranularity) === 'month' ? 'month' : 'week';
  const orderType = resolved.orderType || 'ALL';

  const report = await getMarginAndCohortReport(user, {
    branchId: resolved.branchId,
    preset,
    startDate: resolved.startDate,
    endDate: resolved.endDate,
    orderType,
    sortBy,
    granularity,
    page,
    limit: 20,
  });

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <MarginsCohortClient
        dishes={report.dishes}
        allDishesForExport={report.allDishesForExport}
        categories={report.categories}
        lowMarginBestsellers={report.lowMarginBestsellers}
        cohorts={report.cohorts}
        branches={report.branches}
        selectedBranchId={report.selectedBranchId}
        isBranchRestricted={report.isBranchRestricted}
        selectedPreset={preset}
        startDate={resolved.startDate}
        endDate={resolved.endDate}
        orderType={orderType}
        sortBy={sortBy}
        granularity={granularity}
        pagination={report.pagination}
        costPolicyNote={report.costPolicyNote}
      />
    </div>
  );
}

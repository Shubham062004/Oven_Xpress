import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth/guards';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import {
  getCustomers,
  getReviews,
  getCustomerIssues,
  getFeedbackDashboardData,
} from '@/lib/customers/actions';
import { getBranches } from '@/lib/branches/actions';
import { prisma } from '@/lib/db/prisma';
import { CustomerListClient } from '@/components/customers/customer-list-client';
import {
  ManagerCustomersClient,
  type ManagerCustomersTab,
} from '@/components/customers/manager-customers-client';
import type {
  CustomerStatus,
  FeedbackDashboardData,
  PaginationMeta,
} from '@/lib/customers/types';

export const metadata: Metadata = {
  title: 'Customers',
  description: 'Manage customers, order histories, total spend, and contact records across branches.',
};

interface CustomersPageProps {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

const emptyPagination = (page = 1, pageSize = 20): PaginationMeta => ({
  page,
  pageSize,
  total: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPrevPage: false,
});

export default async function CustomersPage({ searchParams }: CustomersPageProps) {
  const user = await requirePermission(PERMISSIONS.CUSTOMER_READ);
  const resolvedParams = await searchParams;

  const isRestrictedBranchUser = user.role === 'MANAGER' || user.role === 'STAFF';
  let userBranchId: string | null = null;

  if (isRestrictedBranchUser) {
    const employee = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: { branchId: true },
    });
    userBranchId = employee?.branchId ?? null;
  }

  const branchId = userBranchId || resolvedParams.branchId;
  const effectiveBranchId = branchId === 'all' ? undefined : branchId || undefined;

  // Unified Manager view: Customers | Reviews | Issues in one page
  if (user.role === 'MANAGER') {
    const tabParam = resolvedParams.tab;
    const initialTab: ManagerCustomersTab =
      tabParam === 'reviews' || tabParam === 'issues' ? tabParam : 'directory';

    const [
      customersRes,
      reviewsRes,
      issuesRes,
      feedbackRes,
      branchesRes,
    ] = await Promise.all([
      getCustomers({ branchId: effectiveBranchId, page: 1, pageSize: 20 }),
      getReviews({ branchId: effectiveBranchId, page: 1, pageSize: 20 }),
      getCustomerIssues({
        branchId: effectiveBranchId,
        status: 'OPEN',
        page: 1,
        pageSize: 20,
      }),
      getFeedbackDashboardData({ branchId: effectiveBranchId }),
      getBranches({ status: 'ACTIVE' }),
    ]);

    const customersData = customersRes.success ? customersRes.data : null;
    const reviewsData = reviewsRes.success ? reviewsRes.data : null;
    const issuesData = issuesRes.success ? issuesRes.data : null;

    const feedbackData: FeedbackDashboardData =
      feedbackRes.success && feedbackRes.data
        ? feedbackRes.data
        : {
            totalReviews: 0,
            averageRating: 0,
            pendingReviews: 0,
            openIssues: 0,
            resolvedIssues: 0,
            ratingDistribution: [1, 2, 3, 4, 5].map((star) => ({
              star,
              count: 0,
              percentage: 0,
            })),
            recentReviews: [],
            activeIssues: [],
          };

    const branches =
      branchesRes.success && branchesRes.data
        ? branchesRes.data.map((b) => ({ id: b.id, name: b.name, city: b.city }))
        : [];

    return (
      <ManagerCustomersClient
        initialTab={initialTab}
        branchId={effectiveBranchId || ''}
        branches={branches}
        initialTotalCustomers={customersData?.pagination.total ?? 0}
        initialCustomers={customersData?.items ?? []}
        initialCustomersPagination={customersData?.pagination ?? emptyPagination(1, 20)}
        initialReviews={reviewsData?.items ?? []}
        initialReviewsPagination={reviewsData?.pagination ?? emptyPagination(1, 20)}
        initialIssues={issuesData?.items ?? []}
        initialIssuesPagination={issuesData?.pagination ?? emptyPagination(1, 20)}
        initialFeedbackData={feedbackData}
      />
    );
  }

  // Owner / Admin view: unchanged
  const status = resolvedParams.status as CustomerStatus | undefined;
  const search = resolvedParams.search;
  const page = resolvedParams.page ? parseInt(resolvedParams.page, 10) : 1;
  const pageSize = resolvedParams.pageSize ? parseInt(resolvedParams.pageSize, 10) : 20;

  const [customersRes, branchesRes] = await Promise.all([
    getCustomers({
      branchId: effectiveBranchId,
      status,
      search,
      page: isNaN(page) ? 1 : page,
      pageSize: isNaN(pageSize) ? 20 : pageSize,
    }),
    getBranches({ status: 'ACTIVE' }),
  ]);

  const customers =
    customersRes.success && customersRes.data ? customersRes.data.items : [];
  const pagination: PaginationMeta =
    customersRes.success && customersRes.data
      ? customersRes.data.pagination
      : emptyPagination(isNaN(page) ? 1 : page, isNaN(pageSize) ? 20 : pageSize);

  const branches =
    branchesRes.success && branchesRes.data
      ? branchesRes.data.map((b) => ({ id: b.id, name: b.name, city: b.city }))
      : [];

  return (
    <CustomerListClient
      initialCustomers={customers}
      initialPagination={pagination}
      branches={branches}
      currentBranchId={branchId || ''}
      currentStatus={status}
      currentSearch={search || ''}
    />
  );
}

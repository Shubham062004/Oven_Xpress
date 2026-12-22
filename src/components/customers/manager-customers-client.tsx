'use client';

import { useState, useTransition, useCallback } from 'react';
import Link from 'next/link';
import {
  Users,
  Star,
  Clock,
  AlertCircle,
  Search,
  RotateCcw,
  Plus,
  Eye,
  Edit2,
  EyeOff,
  CheckCircle2,
  UserCheck,
  UserX,
  ShieldAlert,
  Receipt,
  MessageSquare,
} from 'lucide-react';
import { toast } from 'sonner';

import type {
  CustomerListItem,
  CustomerStatus,
  ReviewItem,
  ReviewStatus,
  CustomerIssueItem,
  IssueStatus,
  FeedbackDashboardData,
  PaginationMeta,
} from '@/lib/customers/types';
import {
  getCustomers,
  getReviews,
  getCustomerIssues,
  getFeedbackDashboardData,
  moderateReview,
  toggleCustomerStatus,
} from '@/lib/customers/actions';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { useAuth } from '@/providers/auth-provider';
import { hasPermission } from '@/lib/permissions/check';

import { PageHeader } from '@/components/ui/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CustomerDialog } from '@/components/customers/customer-dialog';
import { IssueDialog } from '@/components/customers/issue-dialog';
import { IssueActionDialog } from '@/components/customers/issue-action-dialog';

export type ManagerCustomersTab = 'directory' | 'reviews' | 'issues';

interface ManagerCustomersClientProps {
  initialTab: ManagerCustomersTab;
  branchId: string;
  branches: Array<{ id: string; name: string; city: string }>;
  initialTotalCustomers: number;
  initialCustomers: CustomerListItem[];
  initialCustomersPagination: PaginationMeta;
  initialReviews: ReviewItem[];
  initialReviewsPagination: PaginationMeta;
  initialIssues: CustomerIssueItem[];
  initialIssuesPagination: PaginationMeta;
  initialFeedbackData: FeedbackDashboardData;
}

function formatDateShort(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Never';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCurrency(val: number): string {
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

export function ManagerCustomersClient({
  initialTab,
  branchId,
  branches,
  initialTotalCustomers,
  initialCustomers,
  initialCustomersPagination,
  initialReviews,
  initialReviewsPagination,
  initialIssues,
  initialIssuesPagination,
  initialFeedbackData,
}: ManagerCustomersClientProps) {
  const authUser = useAuth();
  const [isPending, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<ManagerCustomersTab>(initialTab);

  // Full-branch KPIs
  const [totalCustomers, setTotalCustomers] = useState(initialTotalCustomers);
  const [feedbackData, setFeedbackData] =
    useState<FeedbackDashboardData>(initialFeedbackData);

  // Directory tab state
  const [customers, setCustomers] = useState<CustomerListItem[]>(initialCustomers);
  const [customersPagination, setCustomersPagination] =
    useState<PaginationMeta>(initialCustomersPagination);
  const [custSearch, setCustSearch] = useState('');
  const [custStatus, setCustStatus] = useState<string>('ALL');
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerListItem | null>(
    null
  );
  const [statusToggleTarget, setStatusToggleTarget] =
    useState<CustomerListItem | null>(null);

  // Reviews tab state
  const [reviews, setReviews] = useState<ReviewItem[]>(initialReviews);
  const [reviewsPagination, setReviewsPagination] = useState<PaginationMeta>(
    initialReviewsPagination
  );
  const [revSearch, setRevSearch] = useState('');
  const [revStatus, setRevStatus] = useState<string>('ALL');
  const [revRating, setRevRating] = useState<string>('ALL');

  // Issues tab state
  const [issues, setIssues] = useState<CustomerIssueItem[]>(initialIssues);
  const [issuesPagination, setIssuesPagination] = useState<PaginationMeta>(
    initialIssuesPagination
  );
  const [issueStatusFilter, setIssueStatusFilter] = useState<string>('OPEN');
  const [isIssueDialogOpen, setIsIssueDialogOpen] = useState(false);
  const [activeIssueAction, setActiveIssueAction] = useState<{
    issue: CustomerIssueItem;
    mode: 'STATUS' | 'ASSIGN' | 'RESOLVE';
  } | null>(null);

  // Permissions
  const canCreateCustomer = hasPermission(authUser, PERMISSIONS.CUSTOMER_CREATE);
  const canUpdateCustomer = hasPermission(authUser, PERMISSIONS.CUSTOMER_UPDATE);
  const canDeactivateCustomer = hasPermission(
    authUser,
    PERMISSIONS.CUSTOMER_DEACTIVATE
  );
  const canModerate = hasPermission(authUser, PERMISSIONS.REVIEW_MODERATE);
  const canLogIssue = hasPermission(authUser, PERMISSIONS.ISSUE_CREATE);
  const canResolveIssue = hasPermission(authUser, PERMISSIONS.ISSUE_RESOLVE);
  const canAssignIssue = hasPermission(authUser, PERMISSIONS.ISSUE_ASSIGN);

  const effectiveBranchId = branchId || undefined;

  const handleTabChange = (next: string) => {
    const tab: ManagerCustomersTab =
      next === 'reviews' || next === 'issues' ? next : 'directory';
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const refreshKpis = useCallback(async () => {
    const [fbRes, countRes] = await Promise.all([
      getFeedbackDashboardData({ branchId: effectiveBranchId }),
      getCustomers({ branchId: effectiveBranchId, page: 1, pageSize: 1 }),
    ]);
    if (fbRes.success && fbRes.data) setFeedbackData(fbRes.data);
    if (countRes.success && countRes.data) {
      setTotalCustomers(countRes.data.pagination.total);
    }
  }, [effectiveBranchId]);

  // ── Directory fetch ──
  const loadCustomers = useCallback(
    (opts?: { page?: number; pageSize?: number; search?: string; status?: string }) => {
      const page = opts?.page ?? 1;
      const pageSize = opts?.pageSize ?? customersPagination.pageSize;
      const search = opts?.search ?? custSearch;
      const status = opts?.status ?? custStatus;
      startTransition(async () => {
        const res = await getCustomers({
          branchId: effectiveBranchId,
          search: search.trim() || undefined,
          status:
            status && status !== 'ALL' ? (status as CustomerStatus) : undefined,
          page,
          pageSize,
        });
        if (res.success) {
          setCustomers(res.data.items);
          setCustomersPagination(res.data.pagination);
        } else {
          toast.error(res.error || 'Failed to load customers.');
        }
      });
    },
    [effectiveBranchId, customersPagination.pageSize, custSearch, custStatus]
  );

  const handleToggleCustomerStatus = () => {
    if (!statusToggleTarget) return;
    const target = statusToggleTarget;
    startTransition(async () => {
      const res = await toggleCustomerStatus(target.id);
      setStatusToggleTarget(null);
      if (res.success) {
        toast.success(`Customer status updated.`);
        loadCustomers({ page: customersPagination.page });
        refreshKpis();
      } else {
        toast.error(res.error || 'Failed to update customer status.');
      }
    });
  };

  // ── Reviews fetch & moderate ──
  const loadReviews = useCallback(
    (opts?: {
      page?: number;
      pageSize?: number;
      search?: string;
      status?: string;
      rating?: string;
    }) => {
      const page = opts?.page ?? 1;
      const pageSize = opts?.pageSize ?? reviewsPagination.pageSize;
      const search = opts?.search ?? revSearch;
      const status = opts?.status ?? revStatus;
      const rating = opts?.rating ?? revRating;
      startTransition(async () => {
        const res = await getReviews({
          branchId: effectiveBranchId,
          search: search.trim() || undefined,
          status:
            status && status !== 'ALL' ? (status as ReviewStatus) : undefined,
          rating: rating && rating !== 'ALL' ? Number(rating) : undefined,
          page,
          pageSize,
        });
        if (res.success) {
          setReviews(res.data.items);
          setReviewsPagination(res.data.pagination);
        } else {
          toast.error(res.error || 'Failed to load reviews.');
        }
      });
    },
    [effectiveBranchId, reviewsPagination.pageSize, revSearch, revStatus, revRating]
  );

  const handleModerate = (
    reviewId: string,
    status: 'PUBLISHED' | 'HIDDEN' | 'RESOLVED'
  ) => {
    startTransition(async () => {
      const res = await moderateReview({ reviewId, status, notes: null });
      if (res.success) {
        toast.success(`Review marked as ${status.toLowerCase()}.`);
        loadReviews({ page: reviewsPagination.page });
        refreshKpis();
      } else {
        toast.error(res.error || 'Failed to moderate review.');
      }
    });
  };

  // ── Issues fetch ──
  const loadIssues = useCallback(
    (opts?: { page?: number; pageSize?: number; status?: string }) => {
      const page = opts?.page ?? 1;
      const pageSize = opts?.pageSize ?? issuesPagination.pageSize;
      const status = opts?.status ?? issueStatusFilter;
      startTransition(async () => {
        const res = await getCustomerIssues({
          branchId: effectiveBranchId,
          status:
            status && status !== 'ALL' ? (status as IssueStatus) : undefined,
          page,
          pageSize,
        });
        if (res.success) {
          setIssues(res.data.items);
          setIssuesPagination(res.data.pagination);
        } else {
          toast.error(res.error || 'Failed to load issues.');
        }
      });
    },
    [effectiveBranchId, issuesPagination.pageSize, issueStatusFilter]
  );

  const hasReviews = feedbackData.totalReviews > 0;
  const ratingDisplay = hasReviews ? feedbackData.averageRating.toFixed(1) : '—';

  const sortedDistribution = [...feedbackData.ratingDistribution].sort(
    (a, b) => b.star - a.star
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Customer directory, reviews & moderation, and operational issues."
      >
        <div className="flex items-center gap-2">
          {activeTab === 'directory' && canCreateCustomer && (
            <Button size="sm" onClick={() => setIsAddCustomerOpen(true)} className="gap-1.5">
              <Plus className="size-4" />
              Add Customer
            </Button>
          )}
          {activeTab === 'issues' && canLogIssue && (
            <Button size="sm" onClick={() => setIsIssueDialogOpen(true)} className="gap-1.5">
              <Plus className="size-4" />
              Log Incident
            </Button>
          )}
        </div>
      </PageHeader>

      {/* Single KPI Row (full branch data, same across all tabs) */}
      <div className="grid gap-3 sm:gap-4 grid-cols-2 lg:grid-cols-4">
        <Card size="sm">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
              Total Customers
              <Users className="size-3.5 text-primary" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{totalCustomers}</p>
            <p className="text-[11px] text-muted-foreground">Branch directory</p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
              Average Rating
              <Star className="size-3.5 text-amber-500" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold flex items-center gap-1.5">
              {hasReviews && <Star className="size-5 fill-amber-400 text-amber-400" />}
              {ratingDisplay}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {feedbackData.totalReviews}{' '}
              {feedbackData.totalReviews === 1 ? 'review' : 'reviews'}
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
              Pending Reviews
              <Clock className="size-3.5 text-sky-500" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-sky-600 dark:text-sky-400">
              {feedbackData.pendingReviews}
            </p>
            <p className="text-[11px] text-muted-foreground">Awaiting moderation</p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground flex items-center justify-between">
              Open Issues
              <AlertCircle className="size-3.5 text-rose-500" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-rose-600 dark:text-rose-400">
              {feedbackData.openIssues}
            </p>
            <p className="text-[11px] text-muted-foreground">Need attention</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        <TabsList>
          <TabsTrigger value="directory" className="gap-1.5">
            <Users className="size-3.5" />
            Directory
          </TabsTrigger>
          <TabsTrigger value="reviews" className="gap-1.5">
            <Star className="size-3.5" />
            Reviews
          </TabsTrigger>
          <TabsTrigger value="issues" className="gap-1.5">
            <MessageSquare className="size-3.5" />
            Issues
          </TabsTrigger>
        </TabsList>

        {/* ── TAB 1: DIRECTORY ── */}
        <TabsContent value="directory" className="space-y-4">
          <Card className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search by name, phone, or email..."
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadCustomers({ page: 1 });
                  }}
                  className="pl-9 h-9 text-xs"
                  disabled={isPending}
                />
              </div>
              <Select
                value={custStatus}
                onValueChange={(v) => {
                  const next = v || 'ALL';
                  setCustStatus(next);
                  loadCustomers({ status: next, page: 1 });
                }}
              >
                <SelectTrigger className="w-36 h-9 text-xs">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="INACTIVE">Inactive</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => loadCustomers({ page: 1 })}
                disabled={isPending}
              >
                Filter
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCustSearch('');
                  setCustStatus('ALL');
                  loadCustomers({ search: '', status: 'ALL', page: 1 });
                }}
                disabled={isPending}
                className="gap-1"
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            </div>
          </Card>

          <Card flush className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3 text-right">Total Orders</th>
                    <th className="px-4 py-3 text-right">Total Spend</th>
                    <th className="px-4 py-3">Last Order</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {customers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-sm text-muted-foreground"
                      >
                        No customers found.
                      </td>
                    </tr>
                  ) : (
                    customers.map((c) => (
                      <tr key={c.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3 font-medium text-foreground whitespace-nowrap">
                          {c.name}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="leading-tight">
                            <p className="font-mono text-foreground">
                              {c.phone || c.maskedPhone || '—'}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {c.email || c.maskedEmail || '—'}
                            </p>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium whitespace-nowrap">
                          {c.totalOrders}
                        </td>
                        <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                          {formatCurrency(c.totalSpend)}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                          {formatDateShort(c.lastOrderDate)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge
                            className={
                              c.status === 'ACTIVE'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px]'
                                : 'bg-muted text-muted-foreground border text-[10px]'
                            }
                          >
                            {c.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Link
                              href={`/manager/customers/${c.id}`}
                              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                            >
                              <Eye className="size-3.5 mr-1" />
                              View
                            </Link>
                            {canUpdateCustomer && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingCustomer(c)}
                              >
                                <Edit2 className="size-3.5 mr-1" />
                                Edit
                              </Button>
                            )}
                            {canDeactivateCustomer && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                title={c.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                                onClick={() => setStatusToggleTarget(c)}
                              >
                                {c.status === 'ACTIVE' ? (
                                  <UserX className="size-3.5 text-muted-foreground" />
                                ) : (
                                  <UserCheck className="size-3.5 text-emerald-600" />
                                )}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t px-4 py-2">
              <DataTablePagination
                currentPage={customersPagination.page}
                totalPages={customersPagination.totalPages}
                pageSize={customersPagination.pageSize}
                totalItems={customersPagination.total}
                onPageChange={(p) => loadCustomers({ page: p })}
                onPageSizeChange={(ps) => loadCustomers({ page: 1, pageSize: ps })}
                itemLabel="customers"
              />
            </div>
          </Card>
        </TabsContent>

        {/* ── TAB 2: REVIEWS ── */}
        <TabsContent value="reviews" className="space-y-4">
          {/* Compact Rating Distribution */}
          <Card className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">Rating Distribution</h3>
              <span className="text-xs text-muted-foreground">
                {feedbackData.totalReviews} Total
              </span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-5">
              {sortedDistribution.map((row) => (
                <div
                  key={row.star}
                  className="flex flex-col gap-1 rounded-md border bg-muted/20 px-2.5 py-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-0.5 font-medium">
                      {row.star}
                      <Star className="size-3 fill-amber-400 text-amber-400" />
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {row.count} ({row.percentage}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all"
                      style={{ width: `${row.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Filters */}
          <Card className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search reviews by customer, order #, or comment..."
                  value={revSearch}
                  onChange={(e) => setRevSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadReviews({ page: 1 });
                  }}
                  className="pl-9 h-9 text-xs"
                  disabled={isPending}
                />
              </div>
              <Select
                value={revStatus}
                onValueChange={(v) => {
                  const next = v || 'ALL';
                  setRevStatus(next);
                  loadReviews({ status: next, page: 1 });
                }}
              >
                <SelectTrigger className="w-36 h-9 text-xs">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="PENDING">Pending</SelectItem>
                  <SelectItem value="PUBLISHED">Published</SelectItem>
                  <SelectItem value="HIDDEN">Hidden</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={revRating}
                onValueChange={(v) => {
                  const next = v || 'ALL';
                  setRevRating(next);
                  loadReviews({ rating: next, page: 1 });
                }}
              >
                <SelectTrigger className="w-32 h-9 text-xs">
                  <SelectValue placeholder="All Ratings" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Ratings</SelectItem>
                  {[5, 4, 3, 2, 1].map((s) => (
                    <SelectItem key={s} value={String(s)}>
                      {s} Star{s === 1 ? '' : 's'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => loadReviews({ page: 1 })}
                disabled={isPending}
              >
                Filter
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setRevSearch('');
                  setRevStatus('ALL');
                  setRevRating('ALL');
                  loadReviews({ search: '', status: 'ALL', rating: 'ALL', page: 1 });
                }}
                disabled={isPending}
                className="gap-1"
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            </div>
          </Card>

          <Card flush className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Rating</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Review &amp; Comment</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Moderation</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {reviews.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-12 text-center text-muted-foreground"
                      >
                        <Star className="size-6 mx-auto mb-2 opacity-30" />
                        <p className="text-sm font-medium text-foreground">
                          No reviews found
                        </p>
                        <p className="text-xs">
                          Reviews will appear here when submitted by customers.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    reviews.map((r) => (
                      <tr key={r.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-500">
                            <Star className="size-3.5 fill-amber-400 text-amber-400" />
                            {r.rating}.0
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium whitespace-nowrap">
                          {r.customerName || 'Guest'}
                        </td>
                        <td className="px-4 py-3 font-mono whitespace-nowrap">
                          {r.orderNumber ? (
                            <span className="inline-flex items-center gap-1">
                              <Receipt className="size-3 text-muted-foreground" />
                              {r.orderNumber}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          {r.title && (
                            <p className="font-medium text-foreground truncate">
                              {r.title}
                            </p>
                          )}
                          <p className="text-muted-foreground line-clamp-2">
                            {r.comment || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge
                            className={
                              r.status === 'PUBLISHED'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px]'
                                : r.status === 'HIDDEN'
                                ? 'bg-muted text-muted-foreground border text-[10px]'
                                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 text-[10px]'
                            }
                          >
                            {r.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                          {formatDateShort(r.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {canModerate ? (
                            <div className="inline-flex items-center gap-1">
                              {r.status !== 'PUBLISHED' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  disabled={isPending}
                                  onClick={() => handleModerate(r.id, 'PUBLISHED')}
                                >
                                  <CheckCircle2 className="size-3 text-emerald-600" />
                                  Publish
                                </Button>
                              )}
                              {r.status !== 'HIDDEN' && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  disabled={isPending}
                                  onClick={() => handleModerate(r.id, 'HIDDEN')}
                                >
                                  <EyeOff className="size-3" />
                                  Hide
                                </Button>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t px-4 py-2">
              <DataTablePagination
                currentPage={reviewsPagination.page}
                totalPages={reviewsPagination.totalPages}
                pageSize={reviewsPagination.pageSize}
                totalItems={reviewsPagination.total}
                onPageChange={(p) => loadReviews({ page: p })}
                onPageSizeChange={(ps) => loadReviews({ page: 1, pageSize: ps })}
                itemLabel="reviews"
              />
            </div>
          </Card>
        </TabsContent>

        {/* ── TAB 3: ISSUES ── */}
        <TabsContent value="issues" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Select
                value={issueStatusFilter}
                onValueChange={(v) => {
                  const next = v || 'OPEN';
                  setIssueStatusFilter(next);
                  loadIssues({ status: next, page: 1 });
                }}
              >
                <SelectTrigger className="w-40 h-9 text-xs">
                  <SelectValue placeholder="Filter status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">Open</SelectItem>
                  <SelectItem value="RESOLVED">Resolved</SelectItem>
                  <SelectItem value="ALL">All Issues</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Card flush className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Issue #</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Customer / Order</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Assigned Staff</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {issues.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-12 text-center text-muted-foreground"
                      >
                        <CheckCircle2 className="size-6 mx-auto mb-2 text-emerald-500/60" />
                        <p className="text-sm font-medium text-foreground">
                          All clear! No {issueStatusFilter === 'ALL' ? '' : issueStatusFilter.toLowerCase() + ' '}customer issues.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    issues.map((issue) => (
                      <tr key={issue.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3 font-mono font-semibold whitespace-nowrap">
                          {issue.issueNumber}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {issue.type.replaceAll('_', ' ')}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge
                            className={
                              issue.priority === 'HIGH' || issue.priority === 'URGENT'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[10px]'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px]'
                            }
                          >
                            {issue.priority}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="leading-tight">
                            <p className="font-medium text-foreground">
                              {issue.customerName || 'Walk-in'}
                            </p>
                            {issue.orderNumber && (
                              <p className="text-[11px] font-mono text-muted-foreground">
                                {issue.orderNumber}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="line-clamp-2 text-muted-foreground">
                            {issue.description}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {issue.assignedStaffName || '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge
                            className={
                              issue.status === 'RESOLVED' || issue.status === 'CLOSED'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px]'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[10px]'
                            }
                          >
                            {issue.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canAssignIssue && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-[11px]"
                                onClick={() =>
                                  setActiveIssueAction({ issue, mode: 'ASSIGN' })
                                }
                              >
                                Assign
                              </Button>
                            )}
                            {canResolveIssue &&
                              issue.status !== 'RESOLVED' &&
                              issue.status !== 'CLOSED' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  onClick={() =>
                                    setActiveIssueAction({ issue, mode: 'RESOLVE' })
                                  }
                                >
                                  <ShieldAlert className="size-3 text-emerald-600" />
                                  Resolve
                                </Button>
                              )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t px-4 py-2">
              <DataTablePagination
                currentPage={issuesPagination.page}
                totalPages={issuesPagination.totalPages}
                pageSize={issuesPagination.pageSize}
                totalItems={issuesPagination.total}
                onPageChange={(p) => loadIssues({ page: p })}
                onPageSizeChange={(ps) => loadIssues({ page: 1, pageSize: ps })}
                itemLabel="issues"
              />
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <CustomerDialog
        open={isAddCustomerOpen || !!editingCustomer}
        onOpenChange={(open) => {
          if (!open) {
            setIsAddCustomerOpen(false);
            setEditingCustomer(null);
          }
        }}
        customer={editingCustomer}
        onSuccess={() => {
          setIsAddCustomerOpen(false);
          setEditingCustomer(null);
          loadCustomers({ page: customersPagination.page });
          refreshKpis();
        }}
      />

      <IssueDialog
        open={isIssueDialogOpen}
        onOpenChange={setIsIssueDialogOpen}
        branchId={branchId}
        branches={branches.map((b) => ({ id: b.id, name: b.name }))}
        onSuccess={() => {
          setIsIssueDialogOpen(false);
          loadIssues({ page: 1 });
          refreshKpis();
        }}
      />

      <IssueActionDialog
        open={!!activeIssueAction}
        onOpenChange={(open) => !open && setActiveIssueAction(null)}
        issue={activeIssueAction?.issue ?? null}
        mode={activeIssueAction?.mode ?? 'RESOLVE'}
        onSuccess={() => {
          setActiveIssueAction(null);
          loadIssues({ page: issuesPagination.page });
          refreshKpis();
        }}
      />

      <ConfirmDialog
        open={!!statusToggleTarget}
        onOpenChange={(open) => !open && setStatusToggleTarget(null)}
        title={
          statusToggleTarget?.status === 'ACTIVE'
            ? 'Deactivate Customer?'
            : 'Activate Customer?'
        }
        description={`Are you sure you want to change the status for ${statusToggleTarget?.name}?`}
        confirmLabel={
          statusToggleTarget?.status === 'ACTIVE' ? 'Deactivate' : 'Activate'
        }
        onConfirm={handleToggleCustomerStatus}
      />
    </div>
  );
}

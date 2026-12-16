'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getRolePrefix } from '@/config/navigation';
import {
  Gift,
  TrendingUp,
  Banknote,
  Plus,
  Search,
  RotateCcw,
  Check,
  X,
  Ban,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { BonusStatus } from '@prisma/client';
import type { BonusItem, PaginationMeta } from '@/lib/salary/types';
import {
  BONUS_STATUS_META,
  BONUS_TYPE_LABELS,
  formatINR,
  formatDateShort,
} from '@/lib/salary/constants';
import { approveBonus, rejectBonus, cancelBonus } from '@/lib/salary/actions';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { useAuth } from '@/providers/auth-provider';
import { hasPermission } from '@/lib/permissions/check';

import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { BonusCreateDialog } from '@/components/salary/bonus-create-dialog';
import { DataTablePagination } from '@/components/ui/data-table-pagination';

interface BonusListClientProps {
  initialBonuses: BonusItem[];
  initialPagination: PaginationMeta;
  branches: Array<{ id: string; name: string; city: string }>;
  currentBranchId?: string;
  currentStatus?: BonusStatus;
  currentSearch?: string;
}

export function BonusListClient({
  initialBonuses,
  initialPagination,
  branches,
  currentBranchId = '',
  currentStatus,
  currentSearch = '',
}: BonusListClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const authUser = useAuth();
  const rolePrefix = getRolePrefix(pathname, authUser?.role);
  const [isPending, startTransition] = useTransition();

  const [search, setSearch] = useState(currentSearch);
  const [branchFilter, setBranchFilter] = useState(currentBranchId);
  const [statusFilter, setStatusFilter] = useState<string>(currentStatus || '');

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [rejectBonusId, setRejectBonusId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const canCreateBonus = hasPermission(authUser, PERMISSIONS.BONUS_CREATE);
  const canApproveBonus = hasPermission(authUser, PERMISSIONS.BONUS_APPROVE);
  const canCancelBonus = hasPermission(authUser, PERMISSIONS.BONUS_CANCEL);

  const applyFilters = (newBranch?: string, newStatus?: string, newSearch?: string) => {
    const params = new URLSearchParams();
    const b = newBranch !== undefined ? newBranch : branchFilter;
    const s = newStatus !== undefined ? newStatus : statusFilter;
    const q = newSearch !== undefined ? newSearch : search;

    if (b) params.set('branchId', b);
    if (s) params.set('status', s);
    if (q.trim()) params.set('search', q.trim());
    if (initialPagination.pageSize !== 20) {
      params.set('pageSize', initialPagination.pageSize.toString());
    }

    startTransition(() => {
      router.push(`${rolePrefix}/salary/bonuses?${params.toString()}`);
    });
  };

  const resetFilters = () => {
    setSearch('');
    setBranchFilter('');
    setStatusFilter('');
    startTransition(() => {
      router.push(`${rolePrefix}/salary/bonuses`);
    });
  };

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams();
    if (branchFilter) params.set('branchId', branchFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (search.trim()) params.set('search', search.trim());
    params.set('page', newPage.toString());
    if (initialPagination.pageSize !== 20) {
      params.set('pageSize', initialPagination.pageSize.toString());
    }

    startTransition(() => {
      router.push(`${rolePrefix}/salary/bonuses?${params.toString()}`);
    });
  };

  const handlePageSizeChange = (newPageSize: number) => {
    const params = new URLSearchParams();
    if (branchFilter) params.set('branchId', branchFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (search.trim()) params.set('search', search.trim());
    params.set('page', '1');
    params.set('pageSize', newPageSize.toString());

    startTransition(() => {
      router.push(`${rolePrefix}/salary/bonuses?${params.toString()}`);
    });
  };

  const handleApprove = (bonusId: string) => {
    startTransition(async () => {
      const res = await approveBonus({ bonusId });
      if (res.success) {
        toast.success('Bonus approved successfully');
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to approve bonus');
      }
    });
  };

  const handleRejectSubmit = () => {
    if (!rejectBonusId) return;
    if (!rejectReason.trim()) {
      toast.error('A rejection reason is required');
      return;
    }

    startTransition(async () => {
      const res = await rejectBonus({
        bonusId: rejectBonusId,
        reason: rejectReason.trim(),
      });
      if (res.success) {
        toast.success('Bonus marked as rejected');
        setRejectBonusId(null);
        setRejectReason('');
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to reject bonus');
      }
    });
  };

  const handleCancel = (bonusId: string) => {
    startTransition(async () => {
      const res = await cancelBonus({ bonusId });
      if (res.success) {
        toast.success('Bonus cancelled');
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to cancel bonus');
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title="Bonuses & Incentives Management"
        description="Award, verify, and approve performance bonuses and sales target incentives."
      >
        {canCreateBonus && (
          <Button
            size="sm"
            onClick={() => setIsCreateDialogOpen(true)}
            className="gap-1.5"
          >
            <Plus className="size-4" />
            Award Bonus
          </Button>
        )}
      </PageHeader>

      {/* Navigation Sub-Links */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        <Link
          href={`${rolePrefix}/salary`}
          className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Banknote className="size-3.5" />
          Salary Records
        </Link>
        <Link
          href={`${rolePrefix}/salary/increments`}
          className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <TrendingUp className="size-3.5" />
          Increments & Revisions
        </Link>
        <Link
          href={`${rolePrefix}/salary/bonuses`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm"
        >
          <Gift className="size-3.5" />
          Bonuses & Incentives
        </Link>
      </div>

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by employee name or code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyFilters(branchFilter, statusFilter, search);
                }}
                className="pl-9"
              />
            </div>

            {/* Branch Filter */}
            {branches.length > 1 && (
              <Select
                value={branchFilter || '__all__'}
                onValueChange={(v) => {
                  const next = !v || v === '__all__' ? '' : v;
                  setBranchFilter(next);
                  applyFilters(next, statusFilter, search);
                }}
              >
                <SelectTrigger className="w-full sm:w-48 h-9 text-xs">
                  <SelectValue placeholder="All Branches">
                    {branchFilter
                      ? (() => {
                          const b = branches.find((br) => br.id === branchFilter);
                          return b ? `${b.name} (${b.city})` : 'All Branches';
                        })()
                      : 'All Branches'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All Branches</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.city})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {/* Status Filter */}
            <Select
              value={statusFilter || '__all__'}
              onValueChange={(v) => {
                const next = !v || v === '__all__' ? '' : v;
                setStatusFilter(next);
                applyFilters(branchFilter, next, search);
              }}
            >
              <SelectTrigger className="w-full sm:w-44 h-9 text-xs">
                <SelectValue placeholder="All Statuses">
                  {statusFilter
                    ? BONUS_STATUS_META[statusFilter as BonusStatus]?.label || statusFilter
                    : 'All Statuses'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Statuses</SelectItem>
                {Object.entries(BONUS_STATUS_META).map(([val, meta]) => (
                  <SelectItem key={val} value={val}>
                    {meta.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => applyFilters(branchFilter, statusFilter, search)}
              disabled={isPending}
            >
              Filter
            </Button>
            {(branchFilter || statusFilter || search) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="text-muted-foreground gap-1"
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Bonuses Table / Mobile Cards */}
      <Card flush className="overflow-hidden">
        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Award Date</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {initialBonuses.length > 0 ? (
                initialBonuses.map((bonus) => {
                  const statusMeta =
                    BONUS_STATUS_META[bonus.status] ||
                    BONUS_STATUS_META.DRAFT;

                  return (
                    <tr key={bonus.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">
                          {bonus.employee.firstName} {bonus.employee.lastName}
                        </div>
                        <div className="text-xs text-muted-foreground font-mono">
                          {bonus.employee.employeeCode} • {bonus.employee.designation}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {bonus.branch.name}
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <Badge variant="outline" className="font-normal">
                          {BONUS_TYPE_LABELS[bonus.type] || bonus.type}
                        </Badge>
                      </td>

                      <td className="px-4 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                        +{formatINR(bonus.amount)}
                      </td>

                      <td className="px-4 py-3 text-xs">
                        {formatDateShort(bonus.bonusDate)}
                      </td>

                      <td className="px-4 py-3 text-xs text-muted-foreground max-w-[220px]">
                        <div className="truncate">{bonus.reason}</div>
                        {bonus.rejectionReason && (
                          <div className="text-[11px] text-rose-600 dark:text-rose-400 italic truncate mt-0.5">
                            Rejection note: {bonus.rejectionReason}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-center">
                        <Badge
                          variant="outline"
                          className={`text-xs ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </Badge>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {bonus.status === BonusStatus.PENDING_APPROVAL && canApproveBonus && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleApprove(bonus.id)}
                                disabled={isPending}
                                className="h-8 w-8 p-0 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-500/10"
                                title="Approve Bonus"
                              >
                                <Check className="size-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setRejectBonusId(bonus.id);
                                  setRejectReason('');
                                }}
                                disabled={isPending}
                                className="h-8 w-8 p-0 text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-500/10"
                                title="Reject Bonus"
                              >
                                <X className="size-4" />
                              </Button>
                            </>
                          )}

                          {(bonus.status === BonusStatus.DRAFT ||
                            bonus.status === BonusStatus.PENDING_APPROVAL) &&
                            canCancelBonus && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleCancel(bonus.id)}
                                disabled={isPending}
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                title="Cancel Bonus"
                              >
                                <Ban className="size-3.5" />
                              </Button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <Gift className="mx-auto size-8 text-muted-foreground/40 mb-2" />
                    <p className="text-base font-semibold">No bonus awards recorded</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {branchFilter || statusFilter || search
                        ? 'Try changing your search filters.'
                        : 'Award your first employee bonus or incentive using the button above.'}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Card List View */}
        <div className="md:hidden divide-y divide-border/60">
          {initialBonuses.length > 0 ? (
            initialBonuses.map((bonus) => {
              const statusMeta =
                BONUS_STATUS_META[bonus.status] ||
                BONUS_STATUS_META.DRAFT;

              return (
                <div key={bonus.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-foreground">
                        {bonus.employee.firstName} {bonus.employee.lastName}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {bonus.employee.employeeCode} • {bonus.employee.designation}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {bonus.branch.name}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400">
                        +{formatINR(bonus.amount)}
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-xs mt-1 ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </Badge>
                    </div>
                  </div>

                  <div className="text-xs bg-muted/30 p-2.5 rounded-md border border-border/40 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Category:</span>
                      <Badge variant="outline" className="text-[11px] font-normal">
                        {BONUS_TYPE_LABELS[bonus.type] || bonus.type}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Award Date:</span>
                      <span className="font-medium">{formatDateShort(bonus.bonusDate)}</span>
                    </div>
                    <div className="pt-1 text-muted-foreground">
                      <span className="font-medium text-foreground">Reason: </span>
                      {bonus.reason}
                    </div>
                    {bonus.rejectionReason && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 italic pt-0.5">
                        Rejection: {bonus.rejectionReason}
                      </div>
                    )}
                  </div>

                  {((bonus.status === BonusStatus.PENDING_APPROVAL && canApproveBonus) ||
                    ((bonus.status === BonusStatus.DRAFT || bonus.status === BonusStatus.PENDING_APPROVAL) && canCancelBonus)) && (
                    <div className="flex items-center justify-end gap-2 pt-1 border-t">
                      {bonus.status === BonusStatus.PENDING_APPROVAL && canApproveBonus && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleApprove(bonus.id)}
                            disabled={isPending}
                            className="min-h-9 px-3 text-xs text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-500/10 border-emerald-500/30 gap-1"
                          >
                            <Check className="size-3.5" />
                            Approve
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setRejectBonusId(bonus.id);
                              setRejectReason('');
                            }}
                            disabled={isPending}
                            className="min-h-9 px-3 text-xs text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-500/10 border-rose-500/30 gap-1"
                          >
                            <X className="size-3.5" />
                            Reject
                          </Button>
                        </>
                      )}
                      {(bonus.status === BonusStatus.DRAFT ||
                        bonus.status === BonusStatus.PENDING_APPROVAL) &&
                        canCancelBonus && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCancel(bonus.id)}
                            disabled={isPending}
                            className="min-h-9 px-3 text-xs text-muted-foreground gap-1"
                          >
                            <Ban className="size-3.5" />
                            Cancel
                          </Button>
                        )}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center text-muted-foreground p-4">
              <Gift className="mx-auto size-8 text-muted-foreground/40 mb-2" />
              <p className="text-base font-semibold">No bonus awards recorded</p>
              <p className="text-xs text-muted-foreground mt-1">
                {branchFilter || statusFilter || search
                  ? 'Try changing your search filters.'
                  : 'Award your first employee bonus or incentive using the button above.'}
              </p>
            </div>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="border-t p-4">
          <DataTablePagination
            currentPage={initialPagination.page}
            totalPages={initialPagination.totalPages}
            totalItems={initialPagination.totalItems}
            pageSize={initialPagination.pageSize}
            onPageChange={handlePageChange}
            onPageSizeChange={handlePageSizeChange}
            isLoading={isPending}
          />
        </div>
      </Card>

      {/* Create Dialog */}
      <BonusCreateDialog
        open={isCreateDialogOpen}
        onOpenChange={setIsCreateDialogOpen}
        branchId={branchFilter || undefined}
        onSuccess={() => router.refresh()}
      />

      {/* Reject Modal with Mandatory Reason */}
      <Dialog open={!!rejectBonusId} onOpenChange={(o) => !o && setRejectBonusId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <AlertCircle className="size-5 text-rose-600" />
              Reject Bonus Award
            </DialogTitle>
            <DialogDescription>
              A clear rejection reason is mandatory to reject this award. The award will remain historical in the ledger.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="reject-bonus-reason" className="text-xs font-semibold">
                Reason for Rejection
              </Label>
              <Textarea
                id="reject-bonus-reason"
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Specify reason for bonus denial (e.g. Ineligible under current policy, duplicate entry)..."
                required
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRejectBonusId(null)}
              disabled={isPending}
            >
              Back
            </Button>
            <Button
              variant="destructive"
              onClick={handleRejectSubmit}
              disabled={isPending || !rejectReason.trim()}
            >
              {isPending ? 'Rejecting...' : 'Confirm Rejection'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

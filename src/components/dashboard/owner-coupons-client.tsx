'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Gift,
  IndianRupee,
  Loader2,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Search,
  ShieldCheck,
  Store,
  Tag,
  Ticket,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import {
  CouponFormModal,
  type CouponBranchOption,
  type CouponTargetUserOption,
} from '@/components/dashboard/coupon-form-modal';
import { cn, formatCurrency } from '@/lib/utils';
import type {
  CouponDiscountType,
  CouponUserFilter,
  CouponWithStats,
} from '@/lib/coupons/coupon-types';
import {
  deleteCouponAction,
  toggleCouponStatusAction,
} from '@/lib/coupons/coupon-actions';
import type { RecoveryCouponPrefill } from '@/lib/coupons/recovery-utils';

interface OwnerCouponsClientProps {
  initialCoupons: CouponWithStats[];
  branches: CouponBranchOption[];
  targetableUsers: CouponTargetUserOption[];
  initialRecoveryPrefill?: RecoveryCouponPrefill | null;
}

type StatusFilter = 'ALL' | 'ACTIVE' | 'PAUSED' | 'NEEDS_SETUP';
type TypeFilter = 'ALL' | CouponDiscountType;
type SortOption = 'NEWEST' | 'MOST_USED' | 'HIGHEST_SAVINGS' | 'CODE_ASC';

const TYPE_FILTER_LABELS: Record<TypeFilter, string> = {
  ALL: 'All Types',
  FIXED_AMOUNT: 'Flat ₹ (Items)',
  BILL_FIXED: 'Full Bill ₹',
  PERCENTAGE: '% Off',
  FREE_ITEM: 'Free Item',
};

const SORT_LABELS: Record<SortOption, string> = {
  NEWEST: 'Newest First',
  MOST_USED: 'Most Redeemed',
  HIGHEST_SAVINGS: 'Highest Savings',
  CODE_ASC: 'Code (A–Z)',
};

const AUDIENCE_SHORT_LABELS: Record<CouponUserFilter, string> = {
  ALL_USERS: 'All Customers',
  FIRST_ORDER_ONLY: '1st Order Only',
  JOINED_LAST_10_DAYS: 'Joined ≤ 10d',
  JOINED_LAST_30_DAYS: 'Joined ≤ 30d',
  VERIFIED_CAMPUS_EMAIL: 'Campus Email',
  SPECIFIC_USERS: 'Targeted Users',
};

function isLegacyZeroCoupon(coupon: CouponWithStats): boolean {
  return coupon.discountType !== 'FREE_ITEM' && coupon.discountValue <= 0;
}

function getScheduleState(coupon: CouponWithStats): {
  label: string;
  tone: 'muted' | 'amber' | 'red';
} {
  const now = Date.now();
  if (coupon.endDate) {
    const endMs = new Date(coupon.endDate).getTime();
    if (Number.isFinite(endMs) && endMs < now) {
      return {
        label: `Expired ${new Date(coupon.endDate).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
        })}`,
        tone: 'red',
      };
    }
  }
  if (coupon.startDate) {
    const startMs = new Date(coupon.startDate).getTime();
    if (Number.isFinite(startMs) && startMs > now) {
      return {
        label: `Starts ${new Date(coupon.startDate).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
        })}`,
        tone: 'amber',
      };
    }
  }
  if (coupon.endDate) {
    return {
      label: `Ends ${new Date(coupon.endDate).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}`,
      tone: 'muted',
    };
  }
  return { label: 'No expiry', tone: 'muted' };
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function OwnerCouponsClient({
  initialCoupons,
  branches,
  targetableUsers,
  initialRecoveryPrefill = null,
}: OwnerCouponsClientProps) {
  const router = useRouter();
  const [coupons, setCoupons] = useState<CouponWithStats[]>(initialCoupons);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('NEWEST');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);

  // Create / Edit Modal
  const [formModalOpen, setFormModalOpen] = useState<boolean>(
    Boolean(initialRecoveryPrefill)
  );
  const [editingCoupon, setEditingCoupon] = useState<CouponWithStats | null>(null);
  const [recoveryContext, setRecoveryContext] =
    useState<RecoveryCouponPrefill | null>(initialRecoveryPrefill);
  const [issuedRecoveryBanner, setIssuedRecoveryBanner] = useState<{
    code: string;
    customerName: string;
    orderNumber: string;
  } | null>(null);

  // Redemptions & Delete Modals
  const [usageModalCoupon, setUsageModalCoupon] =
    useState<CouponWithStats | null>(null);
  const [usageTab, setUsageTab] = useState<'SUMMARY' | 'HISTORY'>('SUMMARY');
  const [deleteTarget, setDeleteTarget] = useState<CouponWithStats | null>(null);

  // Mutation transitions
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [isMutating, startMutation] = useTransition();

  const branchNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) {
      map.set(b.id, b.name);
    }
    return map;
  }, [branches]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalRedemptions = 0;
    let totalSavings = 0;
    let needsSetupCount = 0;
    const uniqueUsers = new Set<string>();

    for (const c of coupons) {
      if (c.isActive) activeCount += 1;
      if (isLegacyZeroCoupon(c)) needsSetupCount += 1;
      totalRedemptions += c.totalUsages;
      totalSavings += c.totalDiscountGiven;
      for (const u of c.userUsageSummary) {
        uniqueUsers.add(u.identifier);
      }
    }

    return {
      activeCount,
      pausedCount: coupons.length - activeCount,
      totalCoupons: coupons.length,
      totalRedemptions,
      uniqueCustomers: uniqueUsers.size,
      totalSavings,
      needsSetupCount,
    };
  }, [coupons]);

  const filteredCoupons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = coupons.filter((c) => {
      if (statusFilter === 'ACTIVE' && !c.isActive) return false;
      if (statusFilter === 'PAUSED' && c.isActive) return false;
      if (statusFilter === 'NEEDS_SETUP' && !isLegacyZeroCoupon(c)) return false;
      if (typeFilter !== 'ALL' && c.discountType !== typeFilter) return false;

      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.description?.toLowerCase().includes(q) ?? false) ||
        (c.freeItemName?.toLowerCase().includes(q) ?? false)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'MOST_USED') return b.totalUsages - a.totalUsages;
      if (sortBy === 'HIGHEST_SAVINGS') {
        return b.totalDiscountGiven - a.totalDiscountGiven;
      }
      if (sortBy === 'CODE_ASC') return a.code.localeCompare(b.code);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return sorted;
  }, [coupons, searchQuery, statusFilter, typeFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredCoupons.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedCoupons = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredCoupons.slice(start, start + pageSize);
  }, [filteredCoupons, safePage, pageSize]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'ALL' ||
    typeFilter !== 'ALL' ||
    sortBy !== 'NEWEST';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setTypeFilter('ALL');
    setSortBy('NEWEST');
    setCurrentPage(1);
  };

  const openQuickAdd = () => {
    setEditingCoupon(null);
    setRecoveryContext(null);
    setFormModalOpen(true);
  };

  const openEditModal = (coupon: CouponWithStats) => {
    setRecoveryContext(null);
    setEditingCoupon(coupon);
    setFormModalOpen(true);
  };

  const handleSavedCoupon = (
    saved: CouponWithStats,
    mode: 'create' | 'edit'
  ) => {
    if (mode === 'create') {
      setCoupons((prev) => [saved, ...prev]);
      setCurrentPage(1);
      if (recoveryContext) {
        setIssuedRecoveryBanner({
          code: saved.code,
          customerName: recoveryContext.customerName,
          orderNumber: recoveryContext.orderNumber,
        });
        setRecoveryContext(null);
      }
    } else {
      setCoupons((prev) => prev.map((c) => (c.id === saved.id ? saved : c)));
      if (usageModalCoupon?.id === saved.id) {
        setUsageModalCoupon(saved);
      }
    }
    router.refresh();
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code);
    toast.success(`Copied ${code}`);
  };

  const handleToggleActive = (coupon: CouponWithStats) => {
    const nextActive = !coupon.isActive;
    setTogglingId(coupon.id);
    startMutation(async () => {
      const res = await toggleCouponStatusAction(coupon.id, nextActive);
      setTogglingId(null);
      if (!res.success) {
        toast.error(res.error || 'Could not update coupon status.');
        return;
      }
      setCoupons((prev) =>
        prev.map((c) =>
          c.id === coupon.id ? { ...c, isActive: nextActive } : c
        )
      );
      toast.success(
        nextActive ? `${coupon.code} activated` : `${coupon.code} paused`
      );
      router.refresh();
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    startMutation(async () => {
      const res = await deleteCouponAction(target.id);
      if (!res.success) {
        toast.error(res.error || 'Failed to delete coupon.');
        return;
      }
      setCoupons((prev) => prev.filter((c) => c.id !== target.id));
      if (usageModalCoupon?.id === target.id) {
        setUsageModalCoupon(null);
      }
      setDeleteTarget(null);
      toast.success(`Deleted coupon ${target.code}`);
      router.refresh();
    });
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              Coupons &amp; Promotions
            </h1>
            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 gap-1 text-[11px] font-semibold">
              <ShieldCheck className="h-3 w-3" />
              <span>Owner Only</span>
            </Badge>
          </div>
        </div>

        <Button
          onClick={openQuickAdd}
          size="lg"
          className="h-10 px-4 text-xs sm:text-sm font-bold gap-2 rounded-xl shadow-sm self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Quick Add Coupon</span>
        </Button>
      </div>

      {/* Recovery Coupon Issued Banner */}
      {issuedRecoveryBanner && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-foreground">
                Recovery coupon{' '}
                <span className="font-mono text-emerald-400">
                  {issuedRecoveryBanner.code}
                </span>{' '}
                created for {issuedRecoveryBanner.customerName}
              </p>
              <p className="text-muted-foreground">
                Linked to cancelled order {issuedRecoveryBanner.orderNumber}.
                The customer can apply it directly in checkout.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleCopyCode(issuedRecoveryBanner.code)}
              className="h-8 text-xs gap-1.5"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Code</span>
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => setIssuedRecoveryBanner(null)}
              aria-label="Dismiss recovery confirmation"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Actionable Legacy ₹0 Setup Alert */}
      {stats.needsSetupCount > 0 && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span className="text-foreground font-medium">
              <strong className="font-bold text-amber-400">
                {stats.needsSetupCount} coupon
                {stats.needsSetupCount > 1 ? 's' : ''}
              </strong>{' '}
              currently have a ₹0 discount value. Click{' '}
              <strong className="font-semibold">Edit</strong> on them to set a
              real discount or remove them.
            </span>
          </div>
          <Button
            size="sm"
            variant={statusFilter === 'NEEDS_SETUP' ? 'default' : 'outline'}
            onClick={() => {
              setStatusFilter((prev) =>
                prev === 'NEEDS_SETUP' ? 'ALL' : 'NEEDS_SETUP'
              );
              setCurrentPage(1);
            }}
            className="h-8 text-xs font-semibold shrink-0"
          >
            {statusFilter === 'NEEDS_SETUP'
              ? 'Showing Needs Setup'
              : `View ${stats.needsSetupCount} Needs Setup`}
          </Button>
        </div>
      )}

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Active Coupons</span>
            <Tag className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-foreground">
            {stats.activeCount}
            <span className="text-sm font-semibold text-muted-foreground">
              {' '}
              / {stats.totalCoupons}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {stats.pausedCount} paused right now
          </p>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Total Redemptions</span>
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-foreground">
            {stats.totalRedemptions}
          </div>
          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
            Completed discount applications
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Unique Customers</span>
            <Users className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-foreground">
            {stats.uniqueCustomers}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Distinct accounts reached
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Savings Disbursed</span>
            <IndianRupee className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-foreground">
            {formatCurrency(stats.totalSavings)}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Total discount &amp; freebies value
          </p>
        </div>
      </div>

      {/* Filter & Sort Toolbar */}
      <div className="rounded-2xl border border-border/70 bg-card/80 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-0 lg:max-w-sm">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search code, offer title, or item..."
            className="h-9 pl-9 pr-8 bg-background/80 text-xs sm:text-sm"
            aria-label="Search coupons"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCurrentPage(1);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Status Pills + Selects */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-xl bg-muted/50 border border-border/60">
            {(
              [
                { id: 'ALL' as const, label: `All (${stats.totalCoupons})` },
                { id: 'ACTIVE' as const, label: `Active (${stats.activeCount})` },
                { id: 'PAUSED' as const, label: `Paused (${stats.pausedCount})` },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id);
                  setCurrentPage(1);
                }}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
                  statusFilter === tab.id
                    ? 'bg-background text-foreground shadow-xs border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Select
            value={typeFilter}
            onValueChange={(val) => {
              if (val) {
                setTypeFilter(val as TypeFilter);
                setCurrentPage(1);
              }
            }}
          >
            <SelectTrigger
              aria-label="Filter by discount type"
              className="h-9 min-w-32 text-xs bg-background/80"
            >
              <SelectValue>
                {(val) => TYPE_FILTER_LABELS[val as TypeFilter] ?? 'All Types'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              {(
                ['ALL', 'FIXED_AMOUNT', 'BILL_FIXED', 'PERCENTAGE', 'FREE_ITEM'] as TypeFilter[]
              ).map(
                (t) => (
                  <SelectItem key={t} value={t} label={TYPE_FILTER_LABELS[t]}>
                    {TYPE_FILTER_LABELS[t]}
                  </SelectItem>
                )
              )}
            </SelectContent>
          </Select>

          <Select
            value={sortBy}
            onValueChange={(val) => {
              if (val) {
                setSortBy(val as SortOption);
                setCurrentPage(1);
              }
            }}
          >
            <SelectTrigger
              aria-label="Sort coupons"
              className="h-9 min-w-36 text-xs bg-background/80"
            >
              <SelectValue>
                {(val) => SORT_LABELS[val as SortOption] ?? 'Newest First'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              {(
                ['NEWEST', 'MOST_USED', 'HIGHEST_SAVINGS', 'CODE_ASC'] as SortOption[]
              ).map((s) => (
                <SelectItem key={s} value={s} label={SORT_LABELS[s]}>
                  {SORT_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </Button>
          )}
        </div>
      </div>

      {/* Coupons Grid or Empty State */}
      {coupons.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/80 bg-card/50 p-10 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Ticket className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-foreground">
              No coupons created yet
            </h2>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Launch your first welcome discount, campus percentage offer, or
              complimentary dessert deal in seconds.
            </p>
          </div>
          <Button onClick={openQuickAdd} className="gap-1.5 text-xs font-bold">
            <Plus className="h-4 w-4" />
            <span>Create First Coupon</span>
          </Button>
        </div>
      ) : filteredCoupons.length === 0 ? (
        <div className="rounded-2xl border border-border/70 bg-card/50 p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-foreground">
            No coupons match your current filters
          </p>
          <p className="text-xs text-muted-foreground">
            Try clearing your search query or switching back to All coupons.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={resetFilters}
            className="gap-1.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Filters</span>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {paginatedCoupons.map((coupon) => {
              const needsSetup = isLegacyZeroCoupon(coupon);
              const schedule = getScheduleState(coupon);
              const isToggling = togglingId === coupon.id && isMutating;

              const branchText = coupon.allBranches
                ? 'All Branches'
                : coupon.branchIds.length === 0
                  ? 'No branch selected'
                  : coupon.branchIds
                      .map((id) => branchNameMap.get(id) ?? 'Branch')
                      .join(', ');

              const perUserText = coupon.maxUsesPerUser
                ? `${coupon.maxUsesPerUser} use${coupon.maxUsesPerUser > 1 ? 's' : ''} / customer`
                : 'Unlimited uses';

              return (
                <article
                  key={coupon.id}
                  className={cn(
                    'flex flex-col justify-between rounded-2xl border bg-card p-4 transition-colors',
                    needsSetup
                      ? 'border-amber-500/45 bg-amber-500/[0.03]'
                      : coupon.isActive
                        ? 'border-border/75 hover:border-border'
                        : 'border-border/50 opacity-85'
                  )}
                >
                  {/* Top & Middle Content */}
                  <div className="space-y-3.5">
                    {/* Code & Status Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <button
                          type="button"
                          onClick={() => handleCopyCode(coupon.code)}
                          title="Copy coupon code"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/15 border border-primary/30 text-primary font-mono text-xs font-extrabold tracking-wider hover:bg-primary/20 transition-colors cursor-pointer"
                        >
                          <span>{coupon.code}</span>
                          <Copy className="h-3 w-3 opacity-80" />
                        </button>

                        {coupon.userFilter !== 'ALL_USERS' && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-semibold py-0.5 border-primary/30 bg-primary/10 text-primary"
                          >
                            {coupon.userFilter === 'SPECIFIC_USERS'
                              ? `Targeted (${coupon.targetedUserIds.length})`
                              : AUDIENCE_SHORT_LABELS[coupon.userFilter]}
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {needsSetup && (
                          <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-[10px] font-semibold">
                            Needs Value
                          </Badge>
                        )}
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border',
                            coupon.isActive
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : 'bg-muted text-muted-foreground border-border/60'
                          )}
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              coupon.isActive
                                ? 'bg-emerald-500'
                                : 'bg-muted-foreground'
                            )}
                          />
                          {coupon.isActive ? 'Active' : 'Paused'}
                        </span>
                      </div>
                    </div>

                    {/* Hero Value + Title */}
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 flex-wrap">
                        {coupon.discountType === 'FREE_ITEM' ? (
                          <div className="inline-flex items-center gap-1.5 text-primary font-extrabold text-base">
                            <Gift className="h-4 w-4 shrink-0" />
                            <span>
                              FREE {coupon.freeItemName || 'Complimentary Item'}
                            </span>
                            {coupon.discountValue > 0 && (
                              <span className="text-xs font-medium text-muted-foreground">
                                (worth {formatCurrency(coupon.discountValue)})
                              </span>
                            )}
                          </div>
                        ) : needsSetup ? (
                          <span className="text-base font-extrabold text-amber-700 dark:text-amber-400">
                            {coupon.discountType === 'PERCENTAGE'
                              ? '0% OFF (Incomplete)'
                              : '₹0 OFF (Needs Setup)'}
                          </span>
                        ) : (
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tracking-tight">
                              {coupon.discountType === 'FIXED_AMOUNT' ||
                              coupon.discountType === 'BILL_FIXED'
                                ? `Flat ${formatCurrency(coupon.discountValue)} OFF`
                                : `${coupon.discountValue}% OFF`}
                            </span>
                            {coupon.discountType === 'BILL_FIXED' && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold py-0 border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                              >
                                Full Bill
                              </Badge>
                            )}
                            {coupon.discountType === 'PERCENTAGE' &&
                              coupon.maxDiscountAmount && (
                                <span className="text-[11px] font-semibold text-muted-foreground">
                                  Up to {formatCurrency(coupon.maxDiscountAmount)}
                                </span>
                              )}
                          </div>
                        )}

                        <span className="text-xs font-semibold text-muted-foreground">
                          {coupon.minOrderAmount > 0
                            ? `Min ${formatCurrency(coupon.minOrderAmount)}`
                            : 'No min order'}
                        </span>
                      </div>

                      <h3 className="text-sm font-bold text-foreground leading-snug">
                        {coupon.title}
                      </h3>
                      {coupon.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {coupon.description}
                        </p>
                      )}
                    </div>

                    {/* Scope Metadata */}
                    <div className="space-y-1.5 text-xs text-muted-foreground pt-1">
                      <div className="flex items-center gap-2 truncate">
                        <Store className="h-3.5 w-3.5 shrink-0 text-muted-foreground/80" />
                        <span className="truncate">{branchText}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground/80" />
                          <span>{perUserText}</span>
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-[11px] font-medium',
                            schedule.tone === 'red' && 'text-destructive',
                            schedule.tone === 'amber' && 'text-amber-400'
                          )}
                        >
                          <CalendarClock className="h-3 w-3 shrink-0" />
                          <span>{schedule.label}</span>
                        </span>
                      </div>
                    </div>

                    {/* Redemption Summary Strip */}
                    <div className="rounded-xl bg-muted/40 border border-border/50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                          Redemptions
                        </span>
                        <span className="font-bold text-foreground">
                          {coupon.totalUsages}
                          {coupon.totalMaxUses ? ` / ${coupon.totalMaxUses}` : ''}{' '}
                          <span className="font-normal text-muted-foreground">
                            ({coupon.uniqueUsersCount} users)
                          </span>
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                          Total Saved
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(coupon.totalDiscountGiven)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="pt-3 mt-3.5 border-t border-border/60 flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setUsageTab('SUMMARY');
                        setUsageModalCoupon(coupon);
                      }}
                      className="flex-1 h-8 text-xs font-semibold gap-1.5"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Used By ({coupon.totalUsages})</span>
                    </Button>

                    <Button
                      type="button"
                      variant={needsSetup ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => openEditModal(coupon)}
                      aria-label={`Edit ${coupon.code}`}
                      className={cn(
                        'h-8 px-2.5 text-xs font-semibold gap-1',
                        needsSetup &&
                          'bg-amber-500 hover:bg-amber-600 text-zinc-950 font-bold'
                      )}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      disabled={isToggling}
                      onClick={() => handleToggleActive(coupon)}
                      aria-label={
                        coupon.isActive
                          ? `Pause ${coupon.code}`
                          : `Activate ${coupon.code}`
                      }
                      title={coupon.isActive ? 'Pause coupon' : 'Activate coupon'}
                      className={cn(
                        'h-8 w-8 shrink-0',
                        coupon.isActive
                          ? 'text-emerald-700 dark:text-emerald-400 hover:text-amber-700 dark:hover:text-amber-400'
                          : 'text-muted-foreground hover:text-emerald-700 dark:hover:text-emerald-400'
                      )}
                    >
                      {isToggling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Power className="h-3.5 w-3.5" />
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={() => setDeleteTarget(coupon)}
                      aria-label={`Delete ${coupon.code}`}
                      title="Delete coupon"
                      className="h-8 w-8 shrink-0 text-destructive/80 hover:text-destructive hover:border-destructive/40 hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>

          <DataTablePagination
            currentPage={safePage}
            totalPages={totalPages}
            pageSize={pageSize}
            totalItems={filteredCoupons.length}
            onPageChange={setCurrentPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setCurrentPage(1);
            }}
            pageSizeOptions={[6, 9, 18, 36]}
            itemLabel="coupons"
            className="rounded-2xl border border-border/60 bg-card/70"
          />
        </div>
      )}

      {/* Create / Edit Coupon Modal */}
      <CouponFormModal
        open={formModalOpen}
        onOpenChange={setFormModalOpen}
        editingCoupon={editingCoupon}
        recoveryContext={recoveryContext}
        branches={branches}
        targetableUsers={targetableUsers}
        onSaved={handleSavedCoupon}
      />

      {/* Who Used This Coupon Modal */}
      <Dialog
        open={Boolean(usageModalCoupon)}
        onOpenChange={(open) => {
          if (!open) setUsageModalCoupon(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col gap-0 p-0 overflow-hidden bg-popover border-border/80">
          {usageModalCoupon && (
            <>
              <DialogHeader className="px-5 pt-4 pb-3.5 pr-12 border-b border-border/60 shrink-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="px-2.5 py-1 rounded-lg bg-primary/15 border border-primary/30 font-mono text-xs font-extrabold text-primary">
                    {usageModalCoupon.code}
                  </span>
                  <DialogTitle className="text-base font-bold">
                    {usageModalCoupon.title}
                  </DialogTitle>
                </div>
                <DialogDescription className="text-xs mt-1">
                  Redeemed {usageModalCoupon.totalUsages} time
                  {usageModalCoupon.totalUsages === 1 ? '' : 's'} by{' '}
                  {usageModalCoupon.uniqueUsersCount} customer
                  {usageModalCoupon.uniqueUsersCount === 1 ? '' : 's'} • Total
                  saved:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(usageModalCoupon.totalDiscountGiven)}
                  </strong>
                </DialogDescription>
              </DialogHeader>

              <div className="px-5 pt-3 border-b border-border/50 flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setUsageTab('SUMMARY')}
                  className={cn(
                    'px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer',
                    usageTab === 'SUMMARY'
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  By Customer ({usageModalCoupon.userUsageSummary.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUsageTab('HISTORY')}
                  className={cn(
                    'px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer',
                    usageTab === 'HISTORY'
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  Order Log ({usageModalCoupon.usages.length})
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4">
                {usageModalCoupon.usages.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-8">
                    No customer has redeemed {usageModalCoupon.code} yet.
                  </p>
                ) : usageTab === 'SUMMARY' ? (
                  <div className="space-y-2">
                    {usageModalCoupon.userUsageSummary.map((entry) => (
                      <div
                        key={entry.identifier}
                        className="rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">
                            {entry.identifier}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Last used {formatDateTime(entry.lastUsed)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-foreground">
                            {entry.count} order{entry.count > 1 ? 's' : ''}
                          </p>
                          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            Saved {formatCurrency(entry.totalSaved)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {usageModalCoupon.usages.map((u) => (
                      <div
                        key={u.id}
                        className="rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-foreground">
                              {u.customerName || u.customerPhone || u.customerEmail || 'Guest'}
                            </span>
                            {u.orderNumber && (
                              <Badge
                                variant="outline"
                                className="font-mono text-[10px] py-0"
                              >
                                {u.orderNumber}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {formatDateTime(u.createdAt)}
                          </p>
                          {u.instruction && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300 italic">
                              Note: {u.instruction}
                            </p>
                          )}
                        </div>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          −{formatCurrency(u.discountAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <DialogFooter className="mx-0 mb-0 px-5 py-3 border-t border-border/60 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setUsageModalCoupon(null)}
                  className="text-xs font-semibold"
                >
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* In-App Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !isMutating) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md bg-popover border-border/80">
          {deleteTarget && (
            <>
              <DialogHeader className="pr-8">
                <DialogTitle className="flex items-center gap-2 text-base font-bold text-destructive">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  <span>Delete Coupon {deleteTarget.code}?</span>
                </DialogTitle>
                <DialogDescription className="text-xs leading-relaxed pt-1">
                  This permanently removes{' '}
                  <strong className="text-foreground">
                    {deleteTarget.title}
                  </strong>{' '}
                  so it can no longer be redeemed in checkout.
                  {deleteTarget.totalUsages > 0 && (
                    <>
                      {' '}
                      It was previously used {deleteTarget.totalUsages} time
                      {deleteTarget.totalUsages > 1 ? 's' : ''}. Past order
                      invoices keep their historical discount totals, though
                      redemption breakdown logs for this code will be removed.
                    </>
                  )}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="mt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isMutating}
                  onClick={() => setDeleteTarget(null)}
                  className="text-xs font-semibold"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isMutating}
                  onClick={handleConfirmDelete}
                  className="text-xs font-bold gap-1.5"
                >
                  {isMutating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete Coupon</span>
                    </>
                  )}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

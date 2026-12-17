'use client';

import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Gift,
  IndianRupee,
  Loader2,
  Percent,
  Receipt,
  Search,
  Sparkles,
  Store,
  Ticket,
  Users,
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
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn, formatCurrency } from '@/lib/utils';
import type {
  CouponDiscountType,
  CouponUserFilter,
  CouponWithStats,
  CreateCouponInput,
} from '@/lib/coupons/coupon-types';
import {
  createCouponAction,
  updateCouponAction,
} from '@/lib/coupons/coupon-actions';
import { validateAndNormalizeCouponInput } from '@/lib/coupons/coupon-validation';
import type { RecoveryCouponPrefill } from '@/lib/coupons/recovery-utils';

export interface CouponBranchOption {
  id: string;
  name: string;
  city: string;
}

export interface CouponTargetUserOption {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  joinedAt: string;
  orderCount: number;
}

interface CouponFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingCoupon: CouponWithStats | null;
  recoveryContext: RecoveryCouponPrefill | null;
  branches: CouponBranchOption[];
  targetableUsers: CouponTargetUserOption[];
  onSaved: (coupon: CouponWithStats, mode: 'create' | 'edit') => void;
}

const USER_FILTER_OPTIONS: Array<{
  value: CouponUserFilter;
  label: string;
  hint: string;
}> = [
  { value: 'ALL_USERS', label: 'All Customers', hint: 'Open to everyone' },
  { value: 'FIRST_ORDER_ONLY', label: 'First-Time Orders Only', hint: '0 completed orders yet' },
  { value: 'JOINED_LAST_10_DAYS', label: 'New Signups (Last 10 Days)', hint: 'Joined in last 10 days' },
  { value: 'JOINED_LAST_30_DAYS', label: 'Recent Signups (Last 30 Days)', hint: 'Joined in last 30 days' },
  { value: 'VERIFIED_CAMPUS_EMAIL', label: 'Verified Campus Emails Only', hint: 'Requires verified @lpu.in / campus email' },
  { value: 'SPECIFIC_USERS', label: 'Selected Customers Only', hint: 'Pick exact accounts' },
];

const USER_FILTER_LABEL_MAP: Record<CouponUserFilter, string> = {
  ALL_USERS: 'All Customers',
  FIRST_ORDER_ONLY: 'First-Time Orders Only',
  JOINED_LAST_10_DAYS: 'New Signups (Last 10 Days)',
  JOINED_LAST_30_DAYS: 'Recent Signups (Last 30 Days)',
  VERIFIED_CAMPUS_EMAIL: 'Verified Campus Emails Only',
  SPECIFIC_USERS: 'Selected Customers Only',
};

interface QuickTemplate {
  id: string;
  chipLabel: string;
  code: string;
  title: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscountAmount: string;
  freeItemName: string;
  userFilter: CouponUserFilter;
  perUserMode: '1' | '2' | 'unlimited' | 'custom';
}

const QUICK_TEMPLATES: QuickTemplate[] = [
  {
    id: 'first50',
    chipLabel: '₹50 Off 1st Order',
    code: 'FIRST50',
    title: 'Flat ₹50 Off on 1st Order',
    description: 'Welcome offer valid on your very first Oven Xpress order above ₹199.',
    discountType: 'FIXED_AMOUNT',
    discountValue: '50',
    minOrderAmount: '199',
    maxDiscountAmount: '',
    freeItemName: '',
    userFilter: 'FIRST_ORDER_ONLY',
    perUserMode: '1',
  },
  {
    id: 'campus20',
    chipLabel: '20% Campus Deal',
    code: 'CAMPUS20',
    title: '20% Off Student Treat (Up to ₹100)',
    description: 'Enjoy 20% off orders above ₹249 with maximum discount ₹100.',
    discountType: 'PERCENTAGE',
    discountValue: '20',
    minOrderAmount: '249',
    maxDiscountAmount: '100',
    freeItemName: '',
    userFilter: 'ALL_USERS',
    perUserMode: '2',
  },
  {
    id: 'feast100',
    chipLabel: 'Flat ₹100 Feast',
    code: 'FEAST100',
    title: 'Flat ₹100 Off Group Order',
    description: 'Great for hostel pizza nights on orders of ₹499 or more.',
    discountType: 'FIXED_AMOUNT',
    discountValue: '100',
    minOrderAmount: '499',
    maxDiscountAmount: '',
    freeItemName: '',
    userFilter: 'ALL_USERS',
    perUserMode: '1',
  },
  {
    id: 'freecake',
    chipLabel: 'Free Lava Cake',
    code: 'FREECAKE',
    title: 'Free Choco Lava Cake on ₹599+',
    description: 'Complimentary Choco Lava Cake added when cart reaches ₹599.',
    discountType: 'FREE_ITEM',
    discountValue: '119',
    minOrderAmount: '599',
    maxDiscountAmount: '',
    freeItemName: 'Choco Lava Cake',
    userFilter: 'ALL_USERS',
    perUserMode: '1',
  },
];

function derivePerUserMode(maxUsesPerUser: number | null | undefined): {
  mode: '1' | '2' | 'unlimited' | 'custom';
  customValue: string;
} {
  if (maxUsesPerUser === null || maxUsesPerUser === undefined) {
    return { mode: 'unlimited', customValue: '3' };
  }
  if (maxUsesPerUser === 1) return { mode: '1', customValue: '1' };
  if (maxUsesPerUser === 2) return { mode: '2', customValue: '2' };
  return { mode: 'custom', customValue: String(maxUsesPerUser) };
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

interface InnerProps {
  onOpenChange: (open: boolean) => void;
  editingCoupon: CouponWithStats | null;
  recoveryContext: RecoveryCouponPrefill | null;
  branches: CouponBranchOption[];
  targetableUsers: CouponTargetUserOption[];
  onSaved: (coupon: CouponWithStats, mode: 'create' | 'edit') => void;
}

function CouponFormContent({
  onOpenChange,
  editingCoupon,
  recoveryContext,
  branches,
  targetableUsers,
  onSaved,
}: InnerProps) {
  const isEditMode = Boolean(editingCoupon);
  const initialPerUser = editingCoupon
    ? derivePerUserMode(editingCoupon.maxUsesPerUser)
    : recoveryContext
      ? { mode: '1' as const, customValue: '1' }
      : { mode: '1' as const, customValue: '1' };

  const [code, setCode] = useState<string>(() => {
    if (editingCoupon) return editingCoupon.code;
    if (recoveryContext) return recoveryContext.suggestedCode;
    return '';
  });
  const [title, setTitle] = useState<string>(() => {
    if (editingCoupon) return editingCoupon.title;
    if (recoveryContext) {
      return `Apologies — ₹100 Recovery Offer (${recoveryContext.orderNumber})`;
    }
    return '';
  });
  const [description, setDescription] = useState<string>(() => {
    if (editingCoupon) return editingCoupon.description ?? '';
    if (recoveryContext) {
      return `Issued to ${recoveryContext.customerName} for cancelled order ${recoveryContext.orderNumber}.`;
    }
    return '';
  });
  const [discountType, setDiscountType] = useState<CouponDiscountType>(() => {
    if (editingCoupon) return editingCoupon.discountType;
    return 'FIXED_AMOUNT';
  });
  const [discountValue, setDiscountValue] = useState<string>(() => {
    if (editingCoupon) {
      return editingCoupon.discountValue > 0 ? String(editingCoupon.discountValue) : '';
    }
    if (recoveryContext) return '100';
    return '50';
  });
  const [minOrderAmount, setMinOrderAmount] = useState<string>(() => {
    if (editingCoupon) return String(editingCoupon.minOrderAmount);
    if (recoveryContext) return '0';
    return '199';
  });
  const [maxDiscountAmount, setMaxDiscountAmount] = useState<string>(() => {
    if (editingCoupon?.maxDiscountAmount) return String(editingCoupon.maxDiscountAmount);
    return '';
  });
  const [freeItemName, setFreeItemName] = useState<string>(() => {
    if (editingCoupon?.freeItemName) return editingCoupon.freeItemName;
    return '';
  });
  const [requiresInstruction, setRequiresInstruction] = useState<boolean>(() => {
    return Boolean(editingCoupon?.requiresInstruction);
  });
  const [instructionPrompt, setInstructionPrompt] = useState<string>(() => {
    return editingCoupon?.instructionPrompt ?? '';
  });
  const [userFilter, setUserFilter] = useState<CouponUserFilter>(() => {
    if (editingCoupon) return editingCoupon.userFilter;
    if (recoveryContext?.customerUserId) return 'SPECIFIC_USERS';
    return 'ALL_USERS';
  });
  const [targetedUserIds, setTargetedUserIds] = useState<string[]>(() => {
    if (editingCoupon) return editingCoupon.targetedUserIds;
    if (recoveryContext?.customerUserId) return [recoveryContext.customerUserId];
    return [];
  });
  const [userSearchQuery, setUserSearchQuery] = useState('');

  const [perUserMode, setPerUserMode] = useState<'1' | '2' | 'unlimited' | 'custom'>(
    initialPerUser.mode
  );
  const [customPerUserLimit, setCustomPerUserLimit] = useState<string>(
    initialPerUser.customValue
  );

  const [allBranches, setAllBranches] = useState<boolean>(() => {
    if (editingCoupon) return editingCoupon.allBranches;
    if (recoveryContext?.branchId) return false;
    return true;
  });
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>(() => {
    if (editingCoupon) return editingCoupon.branchIds;
    if (recoveryContext?.branchId) return [recoveryContext.branchId];
    return [];
  });
  const [totalMaxUses, setTotalMaxUses] = useState<string>(() => {
    if (editingCoupon?.totalMaxUses) return String(editingCoupon.totalMaxUses);
    if (recoveryContext) return '1';
    return '';
  });
  const [startDate, setStartDate] = useState<string>(() =>
    toDateInputValue(editingCoupon?.startDate)
  );
  const [endDate, setEndDate] = useState<string>(() =>
    toDateInputValue(editingCoupon?.endDate)
  );
  const [isActive, setIsActive] = useState<boolean>(() => {
    if (editingCoupon) return editingCoupon.isActive;
    return true;
  });

  const hasAdvancedConfig = Boolean(
    editingCoupon &&
      (!editingCoupon.allBranches ||
        editingCoupon.totalMaxUses ||
        editingCoupon.startDate ||
        editingCoupon.endDate ||
        editingCoupon.description ||
        !editingCoupon.isActive)
  );
  const [showMoreOptions, setShowMoreOptions] = useState<boolean>(
    hasAdvancedConfig || Boolean(recoveryContext)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const filteredTargetUsers = useMemo(() => {
    const q = userSearchQuery.trim().toLowerCase();
    if (!q) return targetableUsers;
    return targetableUsers.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone && u.phone.toLowerCase().includes(q))
    );
  }, [targetableUsers, userSearchQuery]);

  const resolvedMaxUsesPerUser: number | undefined = useMemo(() => {
    if (perUserMode === 'unlimited') return undefined;
    if (perUserMode === '1') return 1;
    if (perUserMode === '2') return 2;
    const parsed = Math.floor(Number(customPerUserLimit));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }, [perUserMode, customPerUserLimit]);

  // Live preview computed labels
  const previewDiscountText = useMemo(() => {
    const numVal = Number(discountValue || 0);
    if (discountType === 'FIXED_AMOUNT') {
      return numVal > 0 ? `Flat ${formatCurrency(numVal)} OFF` : 'Set Flat ₹ Discount';
    }
    if (discountType === 'BILL_FIXED') {
      return numVal > 0 ? `${formatCurrency(numVal)} OFF Full Bill` : 'Set Full-Bill ₹ Discount';
    }
    if (discountType === 'PERCENTAGE') {
      const base = numVal > 0 ? `${numVal}% OFF` : 'Set % Discount';
      const cap = Number(maxDiscountAmount || 0);
      return cap > 0 ? `${base} (Up to ${formatCurrency(cap)})` : base;
    }
    return freeItemName.trim() ? `FREE ${freeItemName.trim()}` : 'Free Complimentary Item';
  }, [discountType, discountValue, maxDiscountAmount, freeItemName]);

  const applyTemplate = (tpl: QuickTemplate) => {
    setCode(tpl.code);
    setTitle(tpl.title);
    setDescription(tpl.description);
    setDiscountType(tpl.discountType);
    setDiscountValue(tpl.discountValue);
    setMinOrderAmount(tpl.minOrderAmount);
    setMaxDiscountAmount(tpl.maxDiscountAmount);
    setFreeItemName(tpl.freeItemName);
    setUserFilter(tpl.userFilter);
    setPerUserMode(tpl.perUserMode);
    setFormError(null);
  };

  const toggleBranch = (branchId: string) => {
    setSelectedBranchIds((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId]
    );
  };

  const toggleTargetUser = (userId: string) => {
    setTargetedUserIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (perUserMode === 'custom') {
      const parsedCustom = Math.floor(Number(customPerUserLimit));
      if (!Number.isFinite(parsedCustom) || parsedCustom < 1) {
        setFormError('Enter a custom per-customer limit of at least 1.');
        return;
      }
    }

    const payload: CreateCouponInput = {
      code,
      title,
      description: description.trim() || undefined,
      discountType,
      discountValue: Number(discountValue || 0),
      minOrderAmount: Number(minOrderAmount || 0),
      maxDiscountAmount:
        discountType === 'PERCENTAGE' && maxDiscountAmount.trim()
          ? Number(maxDiscountAmount)
          : undefined,
      freeItemName: discountType === 'FREE_ITEM' ? freeItemName : undefined,
      requiresInstruction:
        discountType === 'FREE_ITEM' ? requiresInstruction : false,
      instructionPrompt:
        discountType === 'FREE_ITEM' && requiresInstruction
          ? instructionPrompt
          : undefined,
      allBranches,
      branchIds: allBranches ? [] : selectedBranchIds,
      userFilter,
      targetedUserIds: userFilter === 'SPECIFIC_USERS' ? targetedUserIds : [],
      maxUsesPerUser: resolvedMaxUsesPerUser,
      totalMaxUses: totalMaxUses.trim() ? Number(totalMaxUses) : undefined,
      isActive,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      recoveryOrderNumber:
        !isEditMode && recoveryContext ? recoveryContext.orderNumber : undefined,
    };

    const checked = validateAndNormalizeCouponInput(payload);
    if (!checked.ok) {
      setFormError(checked.error);
      return;
    }

    startTransition(async () => {
      if (isEditMode && editingCoupon) {
        const res = await updateCouponAction({
          ...payload,
          id: editingCoupon.id,
        });
        if (!res.success || !res.coupon) {
          setFormError(res.error || 'Could not save coupon changes.');
          return;
        }
        toast.success(`Coupon ${res.coupon.code} updated`);
        onSaved(res.coupon, 'edit');
        onOpenChange(false);
        return;
      }

      const res = await createCouponAction(payload);
      if (!res.success || !res.coupon) {
        setFormError(res.error || 'Could not create coupon.');
        return;
      }
      toast.success(
        recoveryContext
          ? `Recovery coupon ${res.coupon.code} sent to ${recoveryContext.customerName}`
          : `Coupon ${res.coupon.code} is now ready!`
      );
      onSaved(res.coupon, 'create');
      onOpenChange(false);
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
      {/* Sticky Header */}
      <DialogHeader className="px-5 pt-4 pb-3.5 pr-12 border-b border-border/60 shrink-0 bg-card/70">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/20">
            <Ticket className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <DialogTitle className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2 flex-wrap">
              <span>
                {isEditMode
                  ? `Edit Coupon • ${editingCoupon?.code}`
                  : recoveryContext
                    ? 'Issue Recovery Coupon'
                    : 'Quick Add Discount Coupon'}
              </span>
              {isEditMode &&
                editingCoupon &&
                editingCoupon.discountType !== 'FREE_ITEM' &&
                editingCoupon.discountValue <= 0 && (
                  <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-[10px]">
                    Needs Value
                  </Badge>
                )}
            </DialogTitle>
            <DialogDescription className="text-xs mt-0.5">
              {isEditMode
                ? 'Update discount rules without losing redemption analytics.'
                : 'Choose a discount type, set a short code, and publish in seconds.'}
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {/* Recovery Context Alert */}
        {!isEditMode && recoveryContext && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-700 dark:text-amber-400">
                Customer Recovery • Order {recoveryContext.orderNumber}
              </span>
              <span className="font-semibold text-foreground">
                {recoveryContext.customerName}
              </span>
            </div>
            <p className="text-muted-foreground line-clamp-2">
              Reason: {recoveryContext.reason}
            </p>
          </div>
        )}

        {/* Quick Templates (Create mode only) */}
        {!isEditMode && !recoveryContext && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>1-Click Templates</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEMPLATES.map((tpl) => {
                const isSelected = code.trim().toUpperCase() === tpl.code;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className={cn(
                      'px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer',
                      isSelected
                        ? 'bg-primary/15 text-primary border-primary/40 shadow-xs'
                        : 'bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground hover:border-border'
                    )}
                  >
                    {tpl.chipLabel}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Live Ticket Preview Card */}
        <div className="rounded-xl border border-dashed border-primary/35 bg-gradient-to-br from-primary/10 via-background to-background px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary/15 border border-primary/30 font-mono text-xs font-extrabold text-primary tracking-wider uppercase">
                {code.trim().toUpperCase() || 'YOURCODE'}
              </span>
              <span className="text-[11px] font-medium text-muted-foreground">
                {Number(minOrderAmount || 0) > 0
                  ? `Min order ${formatCurrency(Number(minOrderAmount))}`
                  : 'No min order'}
              </span>
              <span className="text-[11px] font-medium text-muted-foreground">
                • {USER_FILTER_LABEL_MAP[userFilter]}
              </span>
            </div>
            <p className="text-sm font-bold text-foreground truncate">
              {title.trim() || previewDiscountText}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 text-xs font-extrabold whitespace-nowrap">
              {previewDiscountText}
            </span>
          </div>
        </div>

        {/* Step 1: Discount Type Segmented Selector */}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Discount Type
          </Label>
          <div
            role="radiogroup"
            aria-label="Discount type"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-muted/50 border border-border/60"
          >
            {(
              [
                {
                  value: 'FIXED_AMOUNT' as const,
                  label: 'Flat ₹ Items',
                  icon: IndianRupee,
                },
                {
                  value: 'BILL_FIXED' as const,
                  label: 'Full Bill ₹',
                  icon: Receipt,
                },
                {
                  value: 'PERCENTAGE' as const,
                  label: '% Percentage',
                  icon: Percent,
                },
                {
                  value: 'FREE_ITEM' as const,
                  label: 'Free Item',
                  icon: Gift,
                },
              ]
            ).map((opt) => {
              const Icon = opt.icon;
              const active = discountType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setDiscountType(opt.value);
                    if (
                      opt.value === 'PERCENTAGE' &&
                      Number(discountValue) > 100
                    ) {
                      setDiscountValue('15');
                    }
                    setFormError(null);
                  }}
                  className={cn(
                    'flex items-center justify-center gap-1.5 h-9 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer',
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/50'
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
          {discountType === 'BILL_FIXED' && (
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
              Applies to the complete bill — items, GST, packaging &amp; delivery charges.
            </p>
          )}
        </div>

        {/* Step 2: Code + Offer Headline */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5 space-y-1.5">
            <Label htmlFor="coupon-code" className="text-xs font-semibold">
              Coupon Code <span className="text-destructive">*</span>
            </Label>
            <Input
              id="coupon-code"
              value={code}
              onChange={(e) =>
                setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
              }
              placeholder="e.g. OVEN50"
              maxLength={24}
              required
              className="h-10 font-mono font-bold uppercase tracking-wider bg-background/80"
            />
          </div>
          <div className="sm:col-span-7 space-y-1.5">
            <Label htmlFor="coupon-title" className="text-xs font-semibold">
              Offer Headline <span className="text-destructive">*</span>
            </Label>
            <Input
              id="coupon-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Flat ₹50 Off on Campus Orders"
              maxLength={120}
              required
              className="h-10 bg-background/80"
            />
          </div>
        </div>

        {/* Step 3: Value & Minimum Order */}
        {(discountType === 'FIXED_AMOUNT' || discountType === 'BILL_FIXED') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="coupon-flat-val" className="text-xs font-semibold">
                {discountType === 'BILL_FIXED'
                  ? 'Full Bill Discount (₹)'
                  : 'Discount Amount (₹)'}{' '}
                <span className="text-destructive">*</span>
              </Label>
              <Input
                id="coupon-flat-val"
                type="number"
                min={1}
                step={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder="50"
                required
                className="h-10 bg-background/80 font-semibold"
              />
              <div className="flex items-center gap-1.5 pt-0.5">
                {[15, 30, 50, 100].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDiscountValue(String(amt))}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer',
                      Number(discountValue) === amt
                        ? 'bg-primary/15 text-primary border-primary/40'
                        : 'bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground'
                    )}
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-min-order" className="text-xs font-semibold">
                Min Order Subtotal (₹)
              </Label>
              <Input
                id="coupon-min-order"
                type="number"
                min={0}
                step={1}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                placeholder="199"
                className="h-10 bg-background/80"
              />
              <div className="flex items-center gap-1.5 pt-0.5">
                {[0, 149, 199, 399].map((minAmt) => (
                  <button
                    key={minAmt}
                    type="button"
                    onClick={() => setMinOrderAmount(String(minAmt))}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer',
                      Number(minOrderAmount || 0) === minAmt
                        ? 'bg-primary/15 text-primary border-primary/40'
                        : 'bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground'
                    )}
                  >
                    {minAmt === 0 ? 'None' : `₹${minAmt}`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {discountType === 'PERCENTAGE' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="coupon-pct-val" className="text-xs font-semibold">
                Percentage (%) <span className="text-destructive">*</span>
              </Label>
              <Input
                id="coupon-pct-val"
                type="number"
                min={1}
                max={100}
                step={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder="20"
                required
                className="h-10 bg-background/80 font-semibold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-pct-cap" className="text-xs font-semibold">
                Max Cap (₹)
              </Label>
              <Input
                id="coupon-pct-cap"
                type="number"
                min={1}
                step={1}
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="e.g. 120 (optional)"
                className="h-10 bg-background/80"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-min-order-pct" className="text-xs font-semibold">
                Min Subtotal (₹)
              </Label>
              <Input
                id="coupon-min-order-pct"
                type="number"
                min={0}
                step={1}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                placeholder="199"
                className="h-10 bg-background/80"
              />
            </div>
          </div>
        )}

        {discountType === 'FREE_ITEM' && (
          <div className="space-y-3 rounded-xl border border-purple-500/25 bg-purple-500/5 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6 space-y-1.5">
                <Label htmlFor="coupon-free-item" className="text-xs font-semibold">
                  Free Item Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="coupon-free-item"
                  value={freeItemName}
                  onChange={(e) => setFreeItemName(e.target.value)}
                  placeholder="e.g. Choco Lava Cake"
                  required
                  className="h-10 bg-background/90"
                />
              </div>
              <div className="sm:col-span-3 space-y-1.5">
                <Label htmlFor="coupon-free-worth" className="text-xs font-semibold">
                  Worth (₹)
                </Label>
                <Input
                  id="coupon-free-worth"
                  type="number"
                  min={0}
                  step={1}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder="119"
                  className="h-10 bg-background/90"
                />
              </div>
              <div className="sm:col-span-3 space-y-1.5">
                <Label htmlFor="coupon-free-min" className="text-xs font-semibold">
                  Min Order (₹)
                </Label>
                <Input
                  id="coupon-free-min"
                  type="number"
                  min={0}
                  step={1}
                  value={minOrderAmount}
                  onChange={(e) => setMinOrderAmount(e.target.value)}
                  placeholder="599"
                  className="h-10 bg-background/90"
                />
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={requiresInstruction}
                  onChange={(e) => setRequiresInstruction(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                <span>Ask customer for a note when claiming (e.g. cake message)</span>
              </label>
              {requiresInstruction && (
                <Input
                  value={instructionPrompt}
                  onChange={(e) => setInstructionPrompt(e.target.value)}
                  placeholder="e.g. Name / Message to write on cake"
                  className="h-9 text-xs bg-background/90"
                />
              )}
            </div>
          </div>
        )}

        {/* Step 4: Audience & Usage Limit */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Who Can Use This</span>
            </Label>
            <Select
              value={userFilter}
              onValueChange={(val) => {
                if (val) setUserFilter(val as CouponUserFilter);
              }}
            >
              <SelectTrigger className="w-full h-10 bg-background/80">
                <SelectValue placeholder="Select audience">
                  {(val) =>
                    USER_FILTER_LABEL_MAP[val as CouponUserFilter] ??
                    'All Customers'
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {USER_FILTER_OPTIONS.map((opt) => (
                  <SelectItem
                    key={opt.value}
                    value={opt.value}
                    label={opt.label}
                  >
                    <div className="flex flex-col">
                      <span className="font-medium">{opt.label}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {opt.hint}
                      </span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Limit Per Customer</Label>
            <div className="grid grid-cols-4 gap-1 p-1 h-10 rounded-lg bg-muted/50 border border-border/60">
              {(
                [
                  { value: '1' as const, label: '1 Use' },
                  { value: '2' as const, label: '2 Uses' },
                  { value: 'unlimited' as const, label: '∞' },
                  { value: 'custom' as const, label: 'Custom' },
                ]
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPerUserMode(opt.value)}
                  className={cn(
                    'rounded-md text-xs font-semibold transition-colors cursor-pointer',
                    perUserMode === opt.value
                      ? 'bg-background text-foreground shadow-xs border border-border/70'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {perUserMode === 'custom' && (
              <Input
                type="number"
                min={1}
                value={customPerUserLimit}
                onChange={(e) => setCustomPerUserLimit(e.target.value)}
                placeholder="Max uses per user"
                className="h-9 text-xs bg-background/80 mt-1.5"
              />
            )}
          </div>
        </div>

        {/* Campus Email Cohort Notice when VERIFIED_CAMPUS_EMAIL is selected */}
        {userFilter === 'VERIFIED_CAMPUS_EMAIL' && (
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-muted-foreground space-y-1">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>Verified Campus Email Gate</span>
            </p>
            <p>
              Only signed-in customers whose verified email domain matches your configured{' '}
              <code className="font-mono text-foreground">CAMPUS_EMAIL_ALLOWLIST</code>{' '}
              (default <code className="font-mono text-foreground">lpu.in,lpu.co.in</code> in Settings) can redeem this coupon.
            </p>
          </div>
        )}

        {/* Specific User Selector when SPECIFIC_USERS is selected */}
        {userFilter === 'SPECIFIC_USERS' && (
          <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                Select Customers ({targetedUserIds.length} chosen)
              </span>
              <div className="relative w-48">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={userSearchQuery}
                  onChange={(e) => setUserSearchQuery(e.target.value)}
                  placeholder="Search name / phone..."
                  className="h-8 pl-8 text-xs bg-background"
                />
              </div>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
              {filteredTargetUsers.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3 text-center">
                  No matching customers found.
                </p>
              ) : (
                filteredTargetUsers.map((u) => {
                  const checked = targetedUserIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleTargetUser(u.id)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs border transition-colors cursor-pointer',
                        checked
                          ? 'bg-primary/10 border-primary/40 text-foreground'
                          : 'bg-background/60 border-border/50 text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">
                          {u.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {u.phone || u.email} • {u.orderCount} orders
                        </p>
                      </div>
                      <span
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                          checked
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'border-border'
                        )}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Collapsible More Options (Schedule, Branches, Cap, Description, Active Toggle) */}
        <div className="rounded-xl border border-border/60 bg-muted/20 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowMoreOptions((prev) => !prev)}
            className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Store className="h-3.5 w-3.5" />
              <span>Schedule, Branches, Cap &amp; Description</span>
              {!allBranches && (
                <Badge variant="outline" className="text-[10px] py-0">
                  {selectedBranchIds.length} branch
                </Badge>
              )}
              {(startDate || endDate) && (
                <Badge variant="outline" className="text-[10px] py-0">
                  Scheduled
                </Badge>
              )}
            </span>
            {showMoreOptions ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showMoreOptions && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-border/50 space-y-3">
              {/* Branches */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Branch Availability</Label>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allBranches}
                      onChange={(e) => setAllBranches(e.target.checked)}
                      className="h-4 w-4 rounded accent-primary"
                    />
                    <span>Valid at All Branches</span>
                  </label>
                </div>
                {!allBranches && (
                  <div className="flex flex-wrap gap-1.5">
                    {branches.map((b) => {
                      const picked = selectedBranchIds.includes(b.id);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => toggleBranch(b.id)}
                          className={cn(
                            'px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                            picked
                              ? 'bg-primary/15 border-primary/40 text-primary font-semibold'
                              : 'bg-background border-border/60 text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {b.name} ({b.city})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dates & Total Cap */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="coupon-start-date" className="text-[11px] font-semibold">
                    Start Date (Optional)
                  </Label>
                  <Input
                    id="coupon-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-9 text-xs bg-background"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="coupon-end-date" className="text-[11px] font-semibold">
                    Expiry Date (Optional)
                  </Label>
                  <Input
                    id="coupon-end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-9 text-xs bg-background"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="coupon-total-cap" className="text-[11px] font-semibold">
                    Total Uses Cap
                  </Label>
                  <Input
                    id="coupon-total-cap"
                    type="number"
                    min={1}
                    value={totalMaxUses}
                    onChange={(e) => setTotalMaxUses(e.target.value)}
                    placeholder="Unlimited"
                    className="h-9 text-xs bg-background"
                  />
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <Label htmlFor="coupon-desc" className="text-[11px] font-semibold">
                  Customer Terms / Note (Optional)
                </Label>
                <Input
                  id="coupon-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Shown in cart & offers list (e.g. Valid between 1 PM and 4 PM)"
                  maxLength={300}
                  className="h-9 text-xs bg-background"
                />
              </div>

              {/* Active Toggle */}
              <label className="flex items-center justify-between rounded-lg border border-border/60 bg-background/70 px-3 py-2 cursor-pointer select-none">
                <span className="text-xs font-semibold text-foreground">
                  Coupon Active &amp; Redeemable
                </span>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
              </label>
            </div>
          )}
        </div>

        {/* Validation Error Box */}
        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}
      </div>

      {/* Fixed Sticky Footer */}
      <DialogFooter className="mx-0 mb-0 rounded-b-xl px-5 py-3.5 border-t border-border/60 bg-card/90 shrink-0 flex-row items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={isPending}
          className="h-9 px-4 text-xs font-semibold"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={isPending}
          className="h-9 px-5 text-xs font-bold gap-1.5"
        >
          {isPending ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{isEditMode ? 'Saving...' : 'Creating...'}</span>
            </>
          ) : (
            <span>{isEditMode ? 'Save Changes' : 'Create Coupon'}</span>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CouponFormModal({
  open,
  onOpenChange,
  editingCoupon,
  recoveryContext,
  branches,
  targetableUsers,
  onSaved,
}: CouponFormModalProps) {
  const formInstanceKey = editingCoupon
    ? `edit-${editingCoupon.id}`
    : recoveryContext
      ? `recovery-${recoveryContext.orderNumber}`
      : 'create-new';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] flex flex-col gap-0 p-0 overflow-hidden bg-popover border-border/80">
        {open && (
          <CouponFormContent
            key={formInstanceKey}
            onOpenChange={onOpenChange}
            editingCoupon={editingCoupon}
            recoveryContext={recoveryContext}
            branches={branches}
            targetableUsers={targetableUsers}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

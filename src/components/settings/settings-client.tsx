'use client';

import React, { useState, useTransition, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getRolePrefix } from '@/config/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Building2,
  Globe,
  Store,
  ShoppingBag,
  Boxes,
  Bell,
  CreditCard,
  Receipt,
  Clock,
  Palette,
  Search,
  History,
  Save,
  RotateCcw,
  Check,
  AlertTriangle,
  Sliders,
  Sparkles,
  Lock,
  User as UserIcon,
  Database,
  Download,
} from 'lucide-react';
import {
  SETTING_CATEGORIES,
  type SettingCategory,
} from '@/lib/settings/setting-definitions';
import type { ResolvedSettingItem } from '@/lib/settings/settings-service';
import {
  updateSettingAction,
  resetSettingAction,
  updateUserPreferencesAction,
} from '@/lib/settings/actions';
import { updateBranchCapacitySettings } from '@/lib/branches/actions';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface SettingsClientProps {
  initialSettings: ResolvedSettingItem[];
  authorizedBranches: {
    id: string;
    name: string;
    maxConcurrentOrders?: number;
    surgeExtraMinutesPerOrders?: number;
    slotLengthMinutes?: number;
  }[];
  isAllBranches: boolean;
  userRole: string;
  userPermissions: string[];
  initialBranchId: string | null;
  userPreferences: {
    theme: string;
    tableDensity: string;
    defaultDateRange: string;
    preferredBranchId: string | null;
  };
}

const CATEGORY_ICONS: Record<SettingCategory, React.ReactNode> = {
  BUSINESS: <Building2 className="size-4" />,
  BRANCH: <Store className="size-4" />,
  ORDERS: <ShoppingBag className="size-4" />,
  INVENTORY: <Boxes className="size-4" />,
  NOTIFICATIONS: <Bell className="size-4" />,
  PAYMENTS: <CreditCard className="size-4" />,
  EXPENSES: <Receipt className="size-4" />,
  ATTENDANCE: <Clock className="size-4" />,
  FEATURES: <Sparkles className="size-4" />,
};

export function SettingsClient({
  initialSettings,
  authorizedBranches,
  isAllBranches,
  userRole,
  userPermissions,
  initialBranchId,
  userPreferences: initialPrefs,
}: SettingsClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const rolePrefix = getRolePrefix(pathname, userRole);
  const [isPending, startTransition] = useTransition();

  const [activeCategory, setActiveCategory] = useState<SettingCategory | 'PREFERENCES' | 'BACKUPS'>('BUSINESS');
  const [downloadingBackup, setDownloadingBackup] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(initialBranchId);
  const [searchQuery, setSearchQuery] = useState('');

  // Local form state for settings
  const [formValues, setFormValues] = useState<Record<string, unknown>>(() => {
    const map: Record<string, unknown> = {};
    for (const s of initialSettings) {
      map[s.key] = s.effectiveValue;
    }
    return map;
  });

  // Local user preferences state
  const [userPrefs, setUserPrefs] = useState(initialPrefs);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);

  // Branch rush-hour capacity state (Manager & Owner per branch)
  const selectedBranchMeta = authorizedBranches.find((b) => b.id === selectedBranchId);
  const [capacityBranchId, setCapacityBranchId] = useState<string | null>(selectedBranchId);
  const [maxConcurrentOrders, setMaxConcurrentOrders] = useState<number>(
    selectedBranchMeta?.maxConcurrentOrders ?? 15
  );
  const [surgeExtraMinutesPerOrders, setSurgeExtraMinutesPerOrders] = useState<number>(
    selectedBranchMeta?.surgeExtraMinutesPerOrders ?? 5
  );
  const [slotLengthMinutes, setSlotLengthMinutes] = useState<number>(
    selectedBranchMeta?.slotLengthMinutes ?? 15
  );
  const [isSavingCapacity, setIsSavingCapacity] = useState(false);

  if (selectedBranchId !== capacityBranchId) {
    setCapacityBranchId(selectedBranchId);
    setMaxConcurrentOrders(selectedBranchMeta?.maxConcurrentOrders ?? 15);
    setSurgeExtraMinutesPerOrders(selectedBranchMeta?.surgeExtraMinutesPerOrders ?? 5);
    setSlotLengthMinutes(selectedBranchMeta?.slotLengthMinutes ?? 15);
  }

  // Reset confirmation dialog state
  const [resetTarget, setResetTarget] = useState<ResolvedSettingItem | null>(null);

  // Check if current user has update permission
  const canUpdate = userPermissions.includes('settings.update') || userRole === 'OWNER';

  // Handle branch change: navigates and reloads settings for that branch
  const handleBranchChange = (branchId: string | 'GLOBAL') => {
    const newBranchId = branchId === 'GLOBAL' ? null : branchId;
    setSelectedBranchId(newBranchId);
    startTransition(() => {
      const query = newBranchId ? `?branchId=${newBranchId}` : '';
      router.push(`${rolePrefix}/settings${query}`);
    });
  };

  // Filter settings based on active category and search query
  const filteredSettings = useMemo(() => {
    if (activeCategory === 'PREFERENCES' || activeCategory === 'BACKUPS') return [];

    return initialSettings.filter((s) => {
      const matchCat = s.category === activeCategory;
      if (!matchCat) return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.key.toLowerCase().includes(q)
      );
    });
  }, [initialSettings, activeCategory, searchQuery]);

  // Handle single setting save
  const handleSaveSetting = async (setting: ResolvedSettingItem) => {
    const value = formValues[setting.key];
    const targetScope = selectedBranchId && setting.allowedScopes.includes('BRANCH') ? 'BRANCH' : 'GLOBAL';

    startTransition(async () => {
      try {
        const res = await updateSettingAction({
          key: setting.key,
          value,
          scope: targetScope,
          branchId: targetScope === 'BRANCH' ? selectedBranchId : null,
        });

        if (res.success) {
          toast.success(`Updated "${setting.name}" successfully`);
          router.refresh();
        } else {
          toast.error(res.error || `Failed to update ${setting.name}`);
        }
      } catch {
        toast.error('An unexpected error occurred while saving setting.');
      }
    });
  };

  // Handle reset confirmation
  const handleConfirmReset = async () => {
    if (!resetTarget) return;

    const setting = resetTarget;
    const targetScope = selectedBranchId && setting.isOverridden ? 'BRANCH' : 'GLOBAL';

    startTransition(async () => {
      try {
        const res = await resetSettingAction({
          key: setting.key,
          scope: targetScope,
          branchId: targetScope === 'BRANCH' ? selectedBranchId : null,
        });

        if (res.success) {
          toast.success(`Reset "${setting.name}" to default`);
          setResetTarget(null);
          router.refresh();
        } else {
          toast.error(res.error || `Failed to reset ${setting.name}`);
        }
      } catch {
        toast.error('An unexpected error occurred while resetting setting.');
      }
    });
  };

  // Save personal preferences
  const handleSavePreferences = async () => {
    setIsSavingPrefs(true);
    try {
      const res = await updateUserPreferencesAction({
        theme: userPrefs.theme as 'light' | 'dark' | 'system',
        tableDensity: userPrefs.tableDensity as 'compact' | 'comfortable',
        defaultDateRange: userPrefs.defaultDateRange as 'today' | 'yesterday' | '7d' | '30d' | '90d',
        preferredBranchId: userPrefs.preferredBranchId,
      });

      if (res.success) {
        toast.success('UI preferences saved successfully');
      } else {
        toast.error(res.error || 'Failed to update preferences');
      }
    } catch {
      toast.error('An error occurred while saving preferences.');
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleSaveCapacity = async () => {
    if (!selectedBranchId) return;
    setIsSavingCapacity(true);
    try {
      const res = await updateBranchCapacitySettings({
        branchId: selectedBranchId,
        maxConcurrentOrders,
        surgeExtraMinutesPerOrders,
        slotLengthMinutes,
      });
      if (res.success) {
        toast.success('Branch rush capacity & slot settings saved.');
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to update branch capacity settings.');
      }
    } catch {
      toast.error('Unexpected error while saving branch capacity settings.');
    } finally {
      setIsSavingCapacity(false);
    }
  };

  const currentBranchName = authorizedBranches.find((b) => b.id === selectedBranchId)?.name;

  return (
    <div className="space-y-6">
      {/* Top Header & Context Control */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Sliders className="size-6 text-primary" />
            Settings & System Configuration
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure centralized business rules, operational thresholds, and branch behaviors.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Branch Scope Selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Scope:</span>
            <Select
              value={selectedBranchId || 'GLOBAL'}
              onValueChange={(v) => v && handleBranchChange(v)}
              disabled={isPending}
            >
              <SelectTrigger aria-label="Configuration Scope" className="w-56 h-9 text-sm font-medium">
                <SelectValue>
                  {selectedBranchId
                    ? `Branch: ${authorizedBranches.find((b) => b.id === selectedBranchId)?.name || 'Branch'}`
                    : 'Global System Settings'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {isAllBranches && (
                  <SelectItem value="GLOBAL">
                    <Globe className="size-3.5 text-primary" />
                    <span>Global System Settings</span>
                  </SelectItem>
                )}
                {authorizedBranches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    <Building2 className="size-3.5 text-muted-foreground" />
                    <span>Branch: {b.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Audit Trail Shortcut */}
          <Link
            href={`${rolePrefix}/audit-logs?entityType=SYSTEM_SETTING`}
            className={buttonVariants({ variant: 'outline', size: 'sm', className: 'gap-1.5 h-9' })}
          >
            <History className="size-3.5" />
            <span>Audit Trail</span>
          </Link>
        </div>
      </div>

      {/* Scope Info Banner */}
      <div className="rounded-lg border border-border/80 bg-muted/40 p-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Badge variant={selectedBranchId ? 'secondary' : 'default'} className="uppercase font-semibold text-xs">
            {selectedBranchId ? 'Branch Scope' : 'Global Scope'}
          </Badge>
          <span className="text-sm font-medium text-foreground">
            {selectedBranchId
              ? `Configuring overrides for "${currentBranchName}". Unset values seamlessly inherit global defaults.`
              : 'Configuring central organization-wide settings applicable across all branches.'}
          </span>
        </div>
        {selectedBranchId && (
          <span className="text-xs text-muted-foreground hidden md:inline">
            Hierarchical 3-tier resolution active
          </span>
        )}
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Category Navigation Sidebar */}
        <div className="md:col-span-4 lg:col-span-3 space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-3 py-2">
            Configuration Areas
          </div>
          {SETTING_CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat.id;
            const count = initialSettings.filter((s) => s.category === cat.id).length;
            const overrideCount = initialSettings.filter(
              (s) => s.category === cat.id && s.isOverridden
            ).length;

            return (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors text-left ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-foreground hover:bg-accent hover:text-accent-foreground'
                }`}
              >
                <div className="flex items-center gap-2.5 truncate">
                  {CATEGORY_ICONS[cat.id]}
                  <span className="truncate">{cat.label}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {overrideCount > 0 && selectedBranchId && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${isActive ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/15 text-primary'}`}>
                      {overrideCount}
                    </span>
                  )}
                  <span className={`text-xs ${isActive ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                    {count}
                  </span>
                </div>
              </button>
            );
          })}

          <div className="pt-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-3 py-2">
              User Personalization
            </div>
            <button
              onClick={() => setActiveCategory('PREFERENCES')}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors text-left ${
                activeCategory === 'PREFERENCES'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-foreground hover:bg-accent hover:text-accent-foreground'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Palette className="size-4" />
                <span>My Preferences</span>
              </div>
              <Sparkles className="size-3.5 opacity-70" />
            </button>
            {userRole === 'OWNER' && (
              <button
                onClick={() => setActiveCategory('BACKUPS')}
                className={`mt-1 w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors text-left ${
                  activeCategory === 'BACKUPS'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-foreground hover:bg-accent hover:text-accent-foreground'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Database className="size-4" />
                  <span>Offline Backups</span>
                </div>
                <Download className="size-3.5 opacity-70" />
              </button>
            )}
          </div>

          <div className="pt-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-3 py-2">
              User Account
            </div>
            <Link
              href={`${rolePrefix}/profile`}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors text-left text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <div className="flex items-center gap-2.5">
                <UserIcon className="size-4" />
                <span>My Profile & Account</span>
              </div>
            </Link>
            <Link
              href={`${rolePrefix}/profile/password`}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors text-left text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <div className="flex items-center gap-2.5">
                <Lock className="size-4" />
                <span>Change Password</span>
              </div>
            </Link>
          </div>
        </div>

        {/* Content Pane */}
        <div className="md:col-span-8 lg:col-span-9 space-y-4">
          {activeCategory === 'BACKUPS' && userRole === 'OWNER' ? (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Database className="size-5 text-primary" />
                  <CardTitle>Critical Offline Data Backups (Streaming CSV)</CardTitle>
                </div>
                <CardDescription>
                  Download cursor-streamed offline backups{selectedBranchId ? ` scoped to ${currentBranchName}` : ' across all branches'}. All downloads are formula-sanitized and audit-logged.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { key: 'orders', label: 'Orders & Totals', desc: 'Order numbers, customer summary, GST, discounts, charges, and timestamps.' },
                    { key: 'invoices', label: 'GST Tax Invoices', desc: 'B2C/B2B financial year invoice ledger with CGST/SGST/IGST splits.' },
                    { key: 'employees', label: 'Employees Roster', desc: 'Employee codes, salaries, branch assignments, and linked account status.' },
                    { key: 'inventory_ledger', label: 'Inventory Stock Ledger', desc: 'All immutable stock purchases, KDS deductions, wastage, and adjustments.' },
                  ].map((item) => {
                    const params = new URLSearchParams({ dataset: item.key });
                    if (selectedBranchId) params.set('branchId', selectedBranchId);
                    const url = `/api/owner/backup/export?${params.toString()}`;
                    return (
                      <div
                        key={item.key}
                        className="rounded-lg border border-border/80 bg-card/50 p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="font-semibold text-sm text-foreground">{item.label}</div>
                          <p className="text-xs text-muted-foreground mt-1">{item.desc}</p>
                        </div>
                        <a
                          href={url}
                          onClick={() => {
                            setDownloadingBackup(item.key);
                            toast.success(`Streaming ${item.label} CSV download...`);
                            setTimeout(() => setDownloadingBackup(null), 1500);
                          }}
                          className={buttonVariants({ variant: 'outline', size: 'sm' }) + ' w-fit gap-1.5'}
                        >
                          <Download className="size-3.5" />
                          <span>{downloadingBackup === item.key ? 'Streaming...' : 'Download CSV'}</span>
                        </a>
                      </div>
                    );
                  })}
                </div>
                <div className="rounded-md border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground">CLI &amp; Neon PITR Restore Drill</p>
                  <p>
                    For automated scheduled offline archives or scratch-branch PITR restoration steps, run{' '}
                    <code className="font-mono text-foreground">pnpm exec tsx scripts/export-critical-data.ts</code>{' '}
                    and follow <code className="font-mono text-foreground">docs/SETUP.md#7-backup--disaster-recovery</code>.
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : activeCategory === 'PREFERENCES' ? (
            /* User Preferences Section */
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Palette className="size-5 text-primary" />
                  <CardTitle>Personal UI Preferences</CardTitle>
                </div>
                <CardDescription>
                  Configure your personal interface options, display density, and default date ranges. These settings apply only to your user account.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Theme Preference */}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-foreground">Color Theme</label>
                  <p className="text-xs text-muted-foreground">Select how the interface appears on your device.</p>
                  <div className="grid grid-cols-3 gap-3 pt-1 max-w-md">
                    {(['system', 'light', 'dark'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setUserPrefs((prev) => ({ ...prev, theme: mode }))}
                        className={`px-3 py-2 rounded-md border text-sm font-medium capitalize transition-all ${
                          userPrefs.theme === mode
                            ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20'
                            : 'border-border bg-background hover:bg-muted text-muted-foreground'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Table Density */}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-foreground">Table Row Density</label>
                  <p className="text-xs text-muted-foreground">Control row padding across data grids and report tables.</p>
                  <div className="grid grid-cols-2 gap-3 pt-1 max-w-xs">
                    {(['comfortable', 'compact'] as const).map((density) => (
                      <button
                        key={density}
                        type="button"
                        onClick={() => setUserPrefs((prev) => ({ ...prev, tableDensity: density }))}
                        className={`px-3 py-2 rounded-md border text-sm font-medium capitalize transition-all ${
                          userPrefs.tableDensity === density
                            ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20'
                            : 'border-border bg-background hover:bg-muted text-muted-foreground'
                        }`}
                      >
                        {density}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Default Date Range */}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-foreground">Default Dashboard Date Range</label>
                  <p className="text-xs text-muted-foreground">Pre-selected timeframe for analytical metrics and reports.</p>
                  <Select
                    value={userPrefs.defaultDateRange}
                    onValueChange={(v) =>
                      v && setUserPrefs((prev) => ({ ...prev, defaultDateRange: v }))
                    }
                  >
                    <SelectTrigger aria-label="Default Date Range" className="w-full max-w-xs h-9 text-sm font-medium">
                      <SelectValue>
                        {
                          {
                            today: 'Today',
                            yesterday: 'Yesterday',
                            '7d': 'Last 7 Days',
                            '30d': 'Last 30 Days',
                            '90d': 'Last 90 Days',
                          }[userPrefs.defaultDateRange] || userPrefs.defaultDateRange
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="yesterday">Yesterday</SelectItem>
                      <SelectItem value="7d">Last 7 Days</SelectItem>
                      <SelectItem value="30d">Last 30 Days</SelectItem>
                      <SelectItem value="90d">Last 90 Days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Preferred Branch */}
                {authorizedBranches.length > 1 && (
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">Preferred Default Branch</label>
                    <p className="text-xs text-muted-foreground">Pre-selects this branch when visiting branch-aware screens.</p>
                    <Select
                      value={userPrefs.preferredBranchId || '__none__'}
                      onValueChange={(v) =>
                        setUserPrefs((prev) => ({
                          ...prev,
                          preferredBranchId: !v || v === '__none__' ? null : v,
                        }))
                      }
                    >
                      <SelectTrigger aria-label="Preferred Default Branch" className="w-full max-w-sm h-9 text-sm font-medium">
                        <SelectValue>
                          {userPrefs.preferredBranchId
                            ? authorizedBranches.find((b) => b.id === userPrefs.preferredBranchId)?.name ||
                              'No preference (All branches)'
                            : 'No preference (All branches)'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">No preference (All branches)</SelectItem>
                        {authorizedBranches.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="pt-2">
                  <Button
                    onClick={handleSavePreferences}
                    disabled={isSavingPrefs}
                    className="gap-2"
                  >
                    <Save className="size-4" />
                    <span>{isSavingPrefs ? 'Saving Preferences...' : 'Save Preferences'}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            /* System & Operational Settings Category */
            <div className="space-y-4">
              {selectedBranchId && (activeCategory === 'BUSINESS' || activeCategory === 'BRANCH' || activeCategory === 'ORDERS') && (
                <Card className="border-primary/25 bg-primary/[0.02]">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base flex items-center gap-2">
                          <Clock className="size-4 text-primary" />
                          <span>Kitchen Rush Capacity &amp; Slot Throttling ({currentBranchName})</span>
                        </CardTitle>
                        <CardDescription className="text-xs mt-1">
                          Cap concurrent active orders, add automatic surge prep time under heavy queue load, and set checkout slot granularity.
                        </CardDescription>
                      </div>
                      <Badge variant="outline" className="text-[11px]">
                        Live ETA &amp; Slots
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="cap-max-concurrent" className="text-xs font-medium text-foreground">
                          Max Concurrent Orders
                        </label>
                        <Input
                          id="cap-max-concurrent"
                          type="number"
                          min={1}
                          max={200}
                          disabled={!canUpdate || isSavingCapacity}
                          value={maxConcurrentOrders}
                          onChange={(e) => setMaxConcurrentOrders(Math.max(1, parseInt(e.target.value, 10) || 15))}
                          className="h-9 text-sm font-mono"
                        />
                        <p className="text-[11px] text-muted-foreground">Per ASAP queue or time slot</p>
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="cap-surge-extra" className="text-xs font-medium text-foreground">
                          Rush Surge (+min / 5 orders)
                        </label>
                        <Input
                          id="cap-surge-extra"
                          type="number"
                          min={0}
                          max={60}
                          disabled={!canUpdate || isSavingCapacity}
                          value={surgeExtraMinutesPerOrders}
                          onChange={(e) => setSurgeExtraMinutesPerOrders(Math.max(0, parseInt(e.target.value, 10) || 0))}
                          className="h-9 text-sm font-mono"
                        />
                        <p className="text-[11px] text-muted-foreground">Added past 50% capacity</p>
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="cap-slot-len" className="text-xs font-medium text-foreground">
                          Slot Length (minutes)
                        </label>
                        <Select
                          disabled={!canUpdate || isSavingCapacity}
                          value={String(slotLengthMinutes)}
                          onValueChange={(v) => v && setSlotLengthMinutes(parseInt(v, 10) || 15)}
                        >
                          <SelectTrigger id="cap-slot-len" className="h-9 w-full text-sm font-medium">
                            <SelectValue>{slotLengthMinutes} minutes</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {[10, 15, 20, 30, 60].map((m) => (
                              <SelectItem key={m} value={String(m)}>
                                {m} minutes
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-muted-foreground">Pre-order slot window</p>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        disabled={!canUpdate || isSavingCapacity}
                        onClick={handleSaveCapacity}
                        className="gap-1.5 h-8 text-xs"
                      >
                        <Save className="size-3.5" />
                        <span>{isSavingCapacity ? 'Saving...' : 'Save Capacity Settings'}</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Category Search & Filter */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                  <Input
                    type="text"
                    placeholder={`Filter ${activeCategory.toLowerCase()} settings...`}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-9 text-sm"
                  />
                </div>
                <div className="text-xs text-muted-foreground shrink-0 self-center">
                  Showing {filteredSettings.length} setting{filteredSettings.length === 1 ? '' : 's'}
                </div>
              </div>

              {/* Setting List Cards */}
              <div className="space-y-3">
                {filteredSettings.length === 0 ? (
                  <Card className="border-dashed py-8 text-center">
                    <div className="text-sm text-muted-foreground">
                      No settings match your search criteria in this category.
                    </div>
                  </Card>
                ) : (
                  filteredSettings.map((setting) => {
                    const isDirty = formValues[setting.key] !== setting.effectiveValue;
                    const canEditThisSetting =
                      canUpdate &&
                      (selectedBranchId ? setting.allowedScopes.includes('BRANCH') : setting.allowedScopes.includes('GLOBAL'));

                    return (
                      <Card
                        key={setting.key}
                        className={`transition-all ${
                          isDirty ? 'border-primary/50 shadow-xs ring-1 ring-primary/20' : 'border-border/80'
                        }`}
                      >
                        <CardHeader className="pb-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground text-sm">
                                  {setting.name}
                                </span>
                                <code className="text-[11px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
                                  {setting.key}
                                </code>
                              </div>
                              <CardDescription className="text-xs">
                                {setting.description}
                              </CardDescription>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {setting.scope === 'BRANCH' ? (
                                <Badge variant="secondary" className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 font-medium text-xs">
                                  Branch Override
                                </Badge>
                              ) : setting.scope === 'GLOBAL' ? (
                                <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-medium text-xs">
                                  Global Config
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-muted-foreground font-medium text-xs">
                                  Application Default
                                </Badge>
                              )}
                            </div>
                          </div>
                        </CardHeader>

                        <CardContent className="space-y-3 pt-0">
                          {/* Input field based on dataType */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                            <div className="flex-1 max-w-lg">
                              {setting.dataType === 'BOOLEAN' ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={!canEditThisSetting || isPending}
                                    onClick={() =>
                                      setFormValues((prev) => ({
                                        ...prev,
                                        [setting.key]: !prev[setting.key],
                                      }))
                                    }
                                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden disabled:opacity-50 ${
                                      formValues[setting.key] ? 'bg-primary' : 'bg-muted'
                                    }`}
                                  >
                                    <span
                                      className={`pointer-events-none inline-block size-5 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                                        formValues[setting.key] ? 'translate-x-5' : 'translate-x-0'
                                      }`}
                                    />
                                  </button>
                                  <span className="text-sm font-medium text-foreground">
                                    {formValues[setting.key] ? 'Enabled' : 'Disabled'}
                                  </span>
                                </div>
                              ) : setting.options ? (
                                <Select
                                  value={String(formValues[setting.key] ?? '')}
                                  disabled={!canEditThisSetting || isPending}
                                  onValueChange={(val) =>
                                    val !== null &&
                                    setFormValues((prev) => ({
                                      ...prev,
                                      [setting.key]: val,
                                    }))
                                  }
                                >
                                  <SelectTrigger aria-label={setting.name} className="h-9 w-full text-sm">
                                    <SelectValue>
                                      {setting.options.find(
                                        (opt) => opt.value === String(formValues[setting.key] ?? '')
                                      )?.label || String(formValues[setting.key] ?? '')}
                                    </SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {setting.options.map((opt) => (
                                      <SelectItem key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              ) : setting.dataType === 'NUMBER' ? (
                                <div className="flex items-center gap-2">
                                  <Input
                                    type="number"
                                    value={String(formValues[setting.key] ?? '')}
                                    disabled={!canEditThisSetting || isPending}
                                    min={setting.min}
                                    max={setting.max}
                                    onChange={(e) =>
                                      setFormValues((prev) => ({
                                        ...prev,
                                        [setting.key]: Number(e.target.value),
                                      }))
                                    }
                                    className="h-9 w-36 font-mono text-sm"
                                  />
                                  {setting.min !== undefined && setting.max !== undefined && (
                                    <span className="text-xs text-muted-foreground">
                                      (Min: {setting.min}, Max: {setting.max})
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <Input
                                  type="text"
                                  value={String(formValues[setting.key] ?? '')}
                                  disabled={!canEditThisSetting || isPending}
                                  onChange={(e) =>
                                    setFormValues((prev) => ({
                                      ...prev,
                                      [setting.key]: e.target.value,
                                    }))
                                  }
                                  className="h-9 font-medium text-sm"
                                />
                              )}
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              {/* Reset Button */}
                              {(setting.isOverridden || (setting.scope === 'GLOBAL' && setting.globalValue !== null)) && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={!canEditThisSetting || isPending}
                                  onClick={() => setResetTarget(setting)}
                                  className="gap-1 h-8 text-xs text-muted-foreground hover:text-destructive"
                                >
                                  <RotateCcw className="size-3" />
                                  <span>{setting.isOverridden ? 'Remove Override' : 'Reset'}</span>
                                </Button>
                              )}

                              {/* Save Changes Button */}
                              <Button
                                size="sm"
                                disabled={!isDirty || !canEditThisSetting || isPending}
                                onClick={() => handleSaveSetting(setting)}
                                className="gap-1.5 h-8 text-xs"
                              >
                                <Check className="size-3.5" />
                                <span>Save</span>
                              </Button>
                            </div>
                          </div>

                          {/* Dirty notification indicator */}
                          {isDirty && (
                            <div className="text-[11px] text-primary font-medium flex items-center gap-1 pt-1">
                              <span className="inline-block size-1.5 rounded-full bg-primary animate-pulse" />
                              Unsaved modifications. Click Save to persist.
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Reset Confirmation Dialog */}
      <Dialog open={!!resetTarget} onOpenChange={(open) => !open && setResetTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" />
              <DialogTitle>Reset Setting Configuration</DialogTitle>
            </div>
            <DialogDescription className="pt-2 text-sm">
              Are you sure you want to reset{' '}
              <strong className="text-foreground">{resetTarget?.name}</strong>?
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-md border border-border/80 bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
            {resetTarget?.isOverridden ? (
              <p>
                This will delete the branch override for{' '}
                <span className="font-semibold text-foreground">{currentBranchName}</span>. The value will immediately fall back to the global setting or system default.
              </p>
            ) : (
              <p>
                This will clear the database entry and restore the application default value:{' '}
                <code className="font-mono text-foreground font-semibold">
                  {String(resetTarget?.defaultValue)}
                </code>.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setResetTarget(null)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleConfirmReset}
              disabled={isPending}
            >
              {isPending ? 'Resetting...' : 'Confirm Reset'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

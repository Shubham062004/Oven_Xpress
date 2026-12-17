'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Clock, Flame, Trash2, Plus, Eye, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { CategoryItem, MenuItemListItem } from '@/lib/menu/types';
import {
  formatTime24ToShortIst,
  type HappyHourRuleDef,
  type MenuScheduleRule,
} from '@/lib/menu/schedule-core';
import {
  deleteHappyHourRuleAction,
  deleteMenuScheduleAction,
  getBranchSchedulesManagementAction,
  saveHappyHourRuleAction,
  saveMenuScheduleAction,
  simulateBranchMenuAtTimeAction,
} from '@/lib/menu/schedule-actions';
import { formatCurrency } from '@/lib/utils/currency';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

interface SchedulesHappyHourTabProps {
  branches: Array<{ id: string; name: string; code: string }>;
  categories: CategoryItem[];
  items: MenuItemListItem[];
  canUpdate: boolean;
}

export function SchedulesHappyHourTab({
  branches,
  categories,
  items,
  canUpdate,
}: SchedulesHappyHourTabProps) {
  const [branchId, setBranchId] = useState<string>(branches[0]?.id || '');
  const [loading, setLoading] = useState<boolean>(false);
  const [daypartEnabled, setDaypartEnabled] = useState<boolean>(false);
  const [happyHourEnabled, setHappyHourEnabled] = useState<boolean>(false);
  const [schedules, setSchedules] = useState<MenuScheduleRule[]>([]);
  const [rules, setRules] = useState<HappyHourRuleDef[]>([]);

  // New Day-part Schedule state
  const [schName, setSchName] = useState('');
  const [schDays, setSchDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [schStart, setSchStart] = useState('07:30');
  const [schEnd, setSchEnd] = useState('11:00');
  const [schCategories, setSchCategories] = useState<string[]>([]);
  const [schItems, setSchItems] = useState<string[]>([]);

  // New Happy Hour Rule state
  const [hhName, setHhName] = useState('');
  const [hhDays, setHhDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [hhStart, setHhStart] = useState('15:00');
  const [hhEnd, setHhEnd] = useState('17:00');
  const [hhType, setHhType] = useState<'PERCENTAGE' | 'FLAT'>('PERCENTAGE');
  const [hhValue, setHhValue] = useState('20');
  const [hhCategories, setHhCategories] = useState<string[]>([]);
  const [hhStack, setHhStack] = useState(false);

  // Simulator state
  const [simDateTime, setSimDateTime] = useState<string>('');
  const [simRows, setSimRows] = useState<
    Array<{
      id: string;
      name: string;
      categoryName: string;
      basePrice: number;
      effectivePrice: number;
      isAvailableInDaypart: boolean;
      daypartLabel: string | null;
      happyHourBadge: string | null;
    }>
  >([]);
  const [simLoading, setSimLoading] = useState(false);

  const loadConfig = useCallback(async (targetBranchId: string) => {
    if (!targetBranchId) return;
    setLoading(true);
    try {
      const res = await getBranchSchedulesManagementAction(targetBranchId);
      if (res.success && res.data) {
        setDaypartEnabled(res.data.daypartMenusEnabled);
        setHappyHourEnabled(res.data.happyHourEnabled);
        setSchedules(res.data.schedules);
        setRules(res.data.happyHourRules);
      } else {
        toast.error(res.error || 'Failed to load schedules');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!branchId) return;
    let active = true;
    const timer = setTimeout(() => {
      if (active) void loadConfig(branchId);
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [branchId, loadConfig]);

  const toggleArr = <T,>(arr: T[], val: T, setArr: (next: T[]) => void) => {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    const res = await saveMenuScheduleAction({
      branchId,
      name: schName,
      daysOfWeek: schDays,
      startTime: schStart,
      endTime: schEnd,
      timezone: 'Asia/Kolkata',
      categoryIds: schCategories,
      menuItemIds: schItems,
      isActive: true,
    });
    if (res.success) {
      toast.success('Day-part schedule saved.');
      setSchName('');
      setSchCategories([]);
      setSchItems([]);
      await loadConfig(branchId);
    } else {
      toast.error(res.error || 'Could not save schedule');
    }
  };

  const handleSaveHappyHour = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    const res = await saveHappyHourRuleAction({
      branchId,
      name: hhName,
      daysOfWeek: hhDays,
      startTime: hhStart,
      endTime: hhEnd,
      timezone: 'Asia/Kolkata',
      discountType: hhType,
      discountValue: Number.parseInt(hhValue, 10) || 10,
      categoryIds: hhCategories,
      menuItemIds: [],
      stackWithCoupons: hhStack,
      isActive: true,
    });
    if (res.success) {
      toast.success('Happy Hour rule saved.');
      setHhName('');
      setHhCategories([]);
      await loadConfig(branchId);
    } else {
      toast.error(res.error || 'Could not save Happy Hour rule');
    }
  };

  const handleRunSimulator = async (useNow: boolean) => {
    if (!branchId) return;
    setSimLoading(true);
    try {
      let previewIso: string | undefined = undefined;
      if (!useNow && simDateTime) {
        // Parse YYYY-MM-DDTHH:mm explicitly in +05:30 IST
        previewIso = `${simDateTime}:00+05:30`;
      }
      const res = await simulateBranchMenuAtTimeAction({ branchId, previewIso });
      if (res.success && res.data) {
        setSimRows(res.data);
      } else {
        toast.error(res.error || 'Preview failed');
      }
    } finally {
      setSimLoading(false);
    }
  };

  if (branches.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-xs text-muted-foreground">
          No active branches available to configure schedules.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Branch + Flag Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          {branches.length > 1 && (
            <Select value={branchId} onValueChange={(v) => v && setBranchId(v)}>
              <SelectTrigger className="w-[210px] h-9 text-xs">
                <SelectValue placeholder="Select Branch" />
              </SelectTrigger>
              <SelectContent>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={daypartEnabled ? 'default' : 'outline'}>
              DAYPART_MENUS_ENABLED: {daypartEnabled ? 'ON' : 'OFF (Enable in Settings)'}
            </Badge>
            <Badge variant={happyHourEnabled ? 'default' : 'outline'}>
              HAPPY_HOUR_ENABLED: {happyHourEnabled ? 'ON' : 'OFF (Enable in Settings)'}
            </Badge>
          </div>
        </div>
        {loading && <span className="text-xs text-muted-foreground">Loading...</span>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Day-Part Menu Schedules */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="size-4 text-primary" />
              Day-Part Menu Windows (IST)
            </CardTitle>
            <CardDescription className="text-xs">
              Restrict tagged categories/dishes to IST time windows (supports midnight crossing like 22:00 to 02:00). Untagged items stay available all day.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate && (
              <form onSubmit={handleSaveSchedule} className="space-y-3 rounded-lg border border-border/70 bg-muted/20 p-3">
                <Input
                  required
                  placeholder="Window name (e.g. Late Night Cravings)"
                  value={schName}
                  onChange={(e) => setSchName(e.target.value)}
                  className="h-8 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-muted-foreground">Start (HH:mm IST)</label>
                    <Input
                      type="time"
                      value={schStart}
                      onChange={(e) => setSchStart(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">End (HH:mm IST)</label>
                    <Input
                      type="time"
                      value={schEnd}
                      onChange={(e) => setSchEnd(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {DAY_LABELS.map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => toggleArr(schDays, idx, setSchDays)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                        schDays.includes(idx)
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] text-muted-foreground font-medium">Categories</div>
                  <div className="flex flex-wrap gap-1">
                    {categories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleArr(schCategories, c.id, setSchCategories)}
                        className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                          schCategories.includes(c.id)
                            ? 'bg-primary/15 text-primary border-primary font-semibold'
                            : 'bg-background text-muted-foreground border-border'
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] text-muted-foreground font-medium">
                    Or Specific Dishes ({schItems.length} selected)
                  </div>
                  <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1 border rounded p-1.5 bg-background">
                    {items.slice(0, 60).map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => toggleArr(schItems, it.id, setSchItems)}
                        className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                          schItems.includes(it.id)
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 text-foreground border-border'
                        }`}
                      >
                        {it.name}
                      </button>
                    ))}
                  </div>
                </div>
                <Button type="submit" size="sm" className="h-8 text-xs gap-1.5">
                  <Plus className="size-3.5" />
                  Save Day-Part Schedule
                </Button>
              </form>
            )}

            <div className="space-y-2">
              {schedules.length === 0 ? (
                <p className="text-xs text-muted-foreground">No day-part schedules configured yet.</p>
              ) : (
                schedules.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-foreground flex items-center gap-2">
                        <span>{s.name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {formatTime24ToShortIst(s.startTime)} – {formatTime24ToShortIst(s.endTime)} IST
                        </Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Days: {s.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')} •{' '}
                        {s.categoryIds.length} cat(s), {s.menuItemIds.length} item(s)
                      </div>
                    </div>
                    {canUpdate && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          const r = await deleteMenuScheduleAction(s.id, branchId);
                          if (r.success) {
                            toast.success('Schedule deleted');
                            void loadConfig(branchId);
                          }
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Happy Hour Rules */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Flame className="size-4 text-emerald-500" />
              Happy Hour Pricing Rules
            </CardTitle>
            <CardDescription className="text-xs">
              Automatic time-boxed discounts (non-stackable with coupons by default). Leaves categories/items empty to discount the full branch menu.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate && (
              <form onSubmit={handleSaveHappyHour} className="space-y-3 rounded-lg border border-border/70 bg-muted/20 p-3">
                <Input
                  required
                  placeholder="Rule name (e.g. Campus 3-5 PM Chillers)"
                  value={hhName}
                  onChange={(e) => setHhName(e.target.value)}
                  className="h-8 text-xs"
                />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="text-[11px] text-muted-foreground">Start (IST)</label>
                    <Input
                      type="time"
                      value={hhStart}
                      onChange={(e) => setHhStart(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">End (IST)</label>
                    <Input
                      type="time"
                      value={hhEnd}
                      onChange={(e) => setHhEnd(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">Type</label>
                    <Select
                      value={hhType}
                      onValueChange={(v) => v && setHhType(v as 'PERCENTAGE' | 'FLAT')}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PERCENTAGE">% Off</SelectItem>
                        <SelectItem value="FLAT">Flat ₹ Off</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">Value</label>
                    <Input
                      type="number"
                      min={1}
                      max={hhType === 'PERCENTAGE' ? 90 : 2000}
                      value={hhValue}
                      onChange={(e) => setHhValue(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {DAY_LABELS.map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => toggleArr(hhDays, idx, setHhDays)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                        hhDays.includes(idx)
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-background text-muted-foreground border-border'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] text-muted-foreground font-medium">
                    Target Categories (leave empty for entire branch menu)
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {categories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleArr(hhCategories, c.id, setHhCategories)}
                        className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                          hhCategories.includes(c.id)
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500 font-semibold'
                            : 'bg-background text-muted-foreground border-border'
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hhStack}
                    onChange={(e) => setHhStack(e.target.checked)}
                  />
                  Allow stacking with customer promo coupons
                </label>
                <Button type="submit" size="sm" className="h-8 text-xs gap-1.5">
                  <Sparkles className="size-3.5" />
                  Save Happy Hour Rule
                </Button>
              </form>
            )}

            <div className="space-y-2">
              {rules.length === 0 ? (
                <p className="text-xs text-muted-foreground">No Happy Hour rules configured yet.</p>
              ) : (
                rules.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-foreground flex items-center gap-2 flex-wrap">
                        <span>{r.name}</span>
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
                          {r.discountType === 'PERCENTAGE'
                            ? `${r.discountValue}% OFF`
                            : `₹${r.discountValue} OFF`}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {formatTime24ToShortIst(r.startTime)} – {formatTime24ToShortIst(r.endTime)} IST
                        </Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Days: {r.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')} •{' '}
                        {r.categoryIds.length === 0 && r.menuItemIds.length === 0
                          ? 'All Items'
                          : `${r.categoryIds.length} cat(s)`}{' '}
                        • {r.stackWithCoupons ? 'Stacks w/ coupons' : 'No coupon stacking'}
                      </div>
                    </div>
                    {canUpdate && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          const res = await deleteHappyHourRuleAction(r.id, branchId);
                          if (res.success) {
                            toast.success('Rule deleted');
                            void loadConfig(branchId);
                          }
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Storefront IST Simulator */}
      <Card>
        <CardHeader className="pb-3 flex flex-wrap flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Eye className="size-4 text-primary" />
              Customer Storefront Preview (&ldquo;What Customers See&rdquo;)
            </CardTitle>
            <CardDescription className="text-xs">
              Verify which dishes are visible, timed-out, or Happy-Hour discounted right now or at any simulated IST date/time.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="datetime-local"
              aria-label="Simulate IST date and time"
              value={simDateTime}
              onChange={(e) => setSimDateTime(e.target.value)}
              className="h-8 w-auto text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={simLoading}
              onClick={() => void handleRunSimulator(false)}
              className="h-8 text-xs"
            >
              Preview Selected IST
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={simLoading}
              onClick={() => void handleRunSimulator(true)}
              className="h-8 text-xs"
            >
              Preview Right Now (IST)
            </Button>
          </div>
        </CardHeader>
        {simRows.length > 0 && (
          <CardContent className="max-h-72 overflow-y-auto divide-y text-xs">
            {simRows.map((row) => (
              <div key={row.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-semibold text-foreground">{row.name}</span>
                  <span className="text-muted-foreground ml-2">({row.categoryName})</span>
                  {row.daypartLabel && (
                    <Badge variant="outline" className="ml-2 text-[10px]">
                      {row.daypartLabel}
                    </Badge>
                  )}
                  {row.happyHourBadge && (
                    <Badge className="ml-2 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
                      {row.happyHourBadge}
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono">
                  {row.effectivePrice < row.basePrice ? (
                    <span>
                      <span className="line-through text-muted-foreground mr-1.5">
                        {formatCurrency(row.basePrice)}
                      </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(row.effectivePrice)}
                      </span>
                    </span>
                  ) : (
                    <span>{formatCurrency(row.basePrice)}</span>
                  )}
                  <Badge variant={row.isAvailableInDaypart ? 'default' : 'destructive'} className="text-[10px]">
                    {row.isAvailableInDaypart ? 'Orderable' : 'Blocked Out-of-Hours'}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        )}
      </Card>
    </div>
  );
}

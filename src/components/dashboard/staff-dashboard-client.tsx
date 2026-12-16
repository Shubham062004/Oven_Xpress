'use client';

import React, { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useRealtime } from '@/lib/realtime/use-realtime';
import {
  ChefHat,
  Clock,
  Building2,
  Calendar,
  LogIn,
  LogOut,
  Coffee,
  Sun,
  Moon,
  Flame,
  Loader2,
  AlertCircle,
  Timer,
  TrendingUp,
  TrendingDown,
  Minus,
  Award,
  UserCheck,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { StaffDashboardData } from '@/lib/reports/staff-dashboard-service';
import {
  markSelfCheckInAction,
  markSelfLunchOutAction,
  markSelfLunchInAction,
  markSelfCheckOutAction,
} from '@/lib/attendance/self-actions';
import {
  computeLiveAttendanceDurations,
  formatDurationWithSeconds,
  formatWorkedDuration,
  validateSelfCheckInEligibility,
} from '@/lib/attendance/self-utils';
import { cn } from '@/lib/utils';

interface StaffDashboardClientProps {
  data: StaffDashboardData;
}

const PRESENT_MARKER_DATE = new Date(0);

function getAttendanceStatusBadge(status: string, hasCheckedOut: boolean, isOnLunch = false) {
  if (isOnLunch) {
    return (
      <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 font-semibold text-xs">
        On Lunch Break
      </Badge>
    );
  }
  if (status === 'PRESENT' && hasCheckedOut) {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-semibold text-xs">
        Completed Shift
      </Badge>
    );
  }
  switch (status) {
    case 'PRESENT':
      return (
        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-semibold text-xs">
          Present
        </Badge>
      );
    case 'HALF_DAY':
      return (
        <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 font-semibold text-xs">
          Half Day
        </Badge>
      );
    case 'LEAVE':
      return (
        <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30 font-semibold text-xs">
          On Leave
        </Badge>
      );
    case 'ABSENT':
      return (
        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 font-semibold text-xs">
          Absent
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="text-xs font-semibold">
          {status}
        </Badge>
      );
  }
}

function DeltaPill({
  diff,
  formatAbs,
  suffix,
  invertGood = false,
}: {
  diff: number | null;
  formatAbs: (absVal: number) => string;
  suffix: string;
  invertGood?: boolean;
}) {
  if (diff === null) {
    return <span className="text-[11px] text-muted-foreground">No record {suffix}</span>;
  }
  if (diff === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
        <Minus className="size-3" />
        Same as {suffix}
      </span>
    );
  }
  const positive = diff > 0;
  const isGood = invertGood ? !positive : positive;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-[11px] font-semibold',
        isGood
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-amber-600 dark:text-amber-400'
      )}
    >
      {positive ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
      <span>
        {positive ? '+' : '-'}
        {formatAbs(Math.abs(diff))} vs {suffix}
      </span>
    </span>
  );
}

export function StaffDashboardClient({ data }: StaffDashboardClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [note, setNote] = useState('');
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [selectedMonthView, setSelectedMonthView] = useState<'CURRENT' | 'PREVIOUS'>('CURRENT');

  const todayRec = data.todayAttendance;
  const yestRec = data.yesterdayAttendance;

  useRealtime({
    branchId: data.employee.branchId || undefined,
    eventTypes: [
      'order:created',
      'order:status_changed',
      'kitchen:status_changed',
      'attendance:updated',
    ],
    onEvent: () => {
      router.refresh();
    },
  });

  // Live 1-second IST wall clock + live Work Time / Lunch Time KPIs
  useEffect(() => {
    const kick = setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    const tick = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearTimeout(kick);
      clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        router.refresh();
      }
    }, 20_000);
    return () => clearInterval(interval);
  }, [router]);

  const effectiveNowMs =
    nowMs ??
    (todayRec?.checkOutIso
      ? Date.parse(todayRec.checkOutIso)
      : todayRec?.lunchInIso
        ? Date.parse(todayRec.lunchInIso)
        : todayRec?.lunchOutIso
          ? Date.parse(todayRec.lunchOutIso)
          : todayRec?.checkInIso
            ? Date.parse(todayRec.checkInIso)
            : 0);

  const liveTimings = computeLiveAttendanceDurations(
    todayRec
      ? {
          checkIn: todayRec.checkInIso,
          lunchOut: todayRec.lunchOutIso,
          lunchIn: todayRec.lunchInIso,
          checkOut: todayRec.checkOutIso,
        }
      : null,
    effectiveNowMs
  );

  const checkInEligibility = validateSelfCheckInEligibility(
    todayRec
      ? {
          status: todayRec.status,
          checkIn: todayRec.checkInTime ? PRESENT_MARKER_DATE : null,
        }
      : null
  );

  const runPunchAction = (
    actionFn: (noteText?: string) => Promise<{
      success: boolean;
      error?: string;
      message?: string;
    }>,
    fallbackSuccessMsg: string
  ) => {
    if (isPending) return;
    setAttendanceError(null);
    startTransition(async () => {
      const res = await actionFn(note.trim() || undefined);
      if (res.success) {
        setNote('');
        toast.success(res.message || fallbackSuccessMsg);
        router.refresh();
      } else {
        const msg = res.error || 'Could not record attendance punch.';
        setAttendanceError(msg);
        toast.error(msg);
      }
    });
  };

  const scrollToShiftClock = () => {
    const el = document.getElementById('shift-clock');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const currentIstTimeDisplay =
    nowMs !== null
      ? `${new Date(nowMs).toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        })} IST`
      : 'IST Time';

  const todayWorkedMinutes =
    liveTimings.phase === 'COMPLETED'
      ? todayRec?.workedMinutes ?? liveTimings.workedMinutes
      : liveTimings.workedMinutes;
  const todayLunchMinutes =
    liveTimings.phase === 'ON_LUNCH'
      ? liveTimings.lunchMinutes
      : todayRec?.lunchMinutes ?? 0;

  const todayWorkedKpiDisplay =
    liveTimings.phase === 'NOT_STARTED'
      ? '0h 00m'
      : liveTimings.phase === 'COMPLETED'
        ? formatWorkedDuration(todayWorkedMinutes) || '0m'
        : nowMs !== null
          ? formatDurationWithSeconds(liveTimings.workedSeconds)
          : formatWorkedDuration(todayWorkedMinutes) || '0m';

  const todayLunchKpiDisplay =
    liveTimings.phase === 'ON_LUNCH'
      ? nowMs !== null
        ? formatDurationWithSeconds(liveTimings.lunchSeconds)
        : `${liveTimings.lunchMinutes}m`
      : todayRec?.lunchOutIso && todayRec?.lunchInIso
        ? formatWorkedDuration(todayRec.lunchMinutes) || '0m'
        : '0m';

  // Comparison deltas: Today vs Yesterday
  const yestWorkedMinutes = yestRec?.workedMinutes ?? null;
  const workDiffMinutes =
    yestWorkedMinutes !== null && liveTimings.phase !== 'NOT_STARTED'
      ? todayWorkedMinutes - yestWorkedMinutes
      : null;

  const yestHasLunch = Boolean(yestRec?.lunchOutTime && yestRec?.lunchInTime);
  const lunchDiffMinutes =
    yestRec && yestHasLunch && (liveTimings.phase === 'ON_LUNCH' || Boolean(todayRec?.lunchInTime))
      ? todayLunchMinutes - yestRec.lunchMinutes
      : null;

  // Comparison deltas: Current Month vs Previous Month
  const currM = data.currentMonthAttendance.stats;
  const prevM = data.previousMonthAttendance.stats;
  const monthWorkDiffMinutes =
    prevM.totalWorkedMinutes > 0 || prevM.presentDays > 0
      ? currM.totalWorkedMinutes - prevM.totalWorkedMinutes
      : null;

  // Personal Kitchen Output Comparison: Today vs Yesterday
  const myKitchenToday = data.personalKitchen.today;
  const myKitchenYest = data.personalKitchen.yesterday;
  const myKitchenCurrMonth = data.personalKitchen.currentMonth;
  const myKitchenPrevMonth = data.personalKitchen.previousMonth;
  const kitchenDiffToday =
    myKitchenYest.ordersHandled > 0 || myKitchenToday.ordersHandled > 0
      ? myKitchenToday.ordersHandled - myKitchenYest.ordersHandled
      : null;

  const hasStaffBranch = Boolean(data.employee.id && data.employee.branchId);

  const heroStatusLabel =
    liveTimings.phase === 'WORKING_MORNING' || liveTimings.phase === 'WORKING_EVENING'
      ? 'On Duty • Working'
      : liveTimings.phase === 'ON_LUNCH'
        ? 'On Lunch Break'
        : liveTimings.phase === 'COMPLETED'
          ? 'Shift Completed'
          : todayRec?.status === 'LEAVE'
            ? 'On Leave Today'
            : 'Not Checked In';

  const heroDotClass =
    liveTimings.phase === 'WORKING_MORNING' || liveTimings.phase === 'WORKING_EVENING'
      ? 'bg-emerald-500 animate-pulse'
      : liveTimings.phase === 'ON_LUNCH'
        ? 'bg-amber-500 animate-pulse'
        : liveTimings.phase === 'COMPLETED'
          ? 'bg-indigo-500'
          : 'bg-amber-500';

  const headerQuickPunch = !hasStaffBranch
    ? null
    : liveTimings.phase === 'NOT_STARTED' && checkInEligibility.allowed
      ? {
          label: 'Morning Check-In',
          iconKind: 'sun' as const,
          action: () =>
            runPunchAction(markSelfCheckInAction, 'Morning check-in marked successfully.'),
        }
      : liveTimings.phase === 'WORKING_MORNING'
        ? {
            label: 'Start Lunch',
            iconKind: 'coffee' as const,
            action: () => runPunchAction(markSelfLunchOutAction, 'Lunch break started.'),
          }
        : liveTimings.phase === 'ON_LUNCH'
          ? {
              label: 'Back from Lunch',
              iconKind: 'login' as const,
              action: () =>
                runPunchAction(
                  markSelfLunchInAction,
                  'Evening check-in recorded. Work timer resumed.'
                ),
            }
          : liveTimings.phase === 'WORKING_EVENING'
            ? {
                label: 'Night Check-Out',
                iconKind: 'logout' as const,
                action: () =>
                  runPunchAction(markSelfCheckOutAction, 'Night check-out recorded.'),
              }
            : null;

  const activeMonthDataset =
    selectedMonthView === 'CURRENT'
      ? data.currentMonthAttendance
      : data.previousMonthAttendance;

  return (
    <div className="space-y-6">
      {/* 1. Personal Performance Hero, Live IST Clock & Kitchen Entry */}
      <div className="relative overflow-hidden rounded-2xl border bg-linear-to-r from-primary/10 via-background to-primary/5 p-4 sm:p-6 md:p-7">
        <div className="relative z-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-primary">
                My Performance &amp; Shift Hub
              </span>
              <span className="text-muted-foreground">•</span>
              <span className="flex items-center gap-1 text-[11px] sm:text-xs text-muted-foreground">
                <Building2 className="size-3" />
                {data.employee.branchName}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-foreground">
              Welcome, {data.employee.name}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {data.employee.designation} • Code: {data.employee.employeeCode}
              {data.employee.shift
                ? ` • ${data.employee.shift.name} (${data.employee.shift.startTime}–${data.employee.shift.endTime})`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            {/* Live IST Clock & Duty Status */}
            <div className="flex items-center gap-2.5 rounded-xl border bg-background/85 px-3.5 py-2 min-h-11 backdrop-blur-sm">
              <span className={cn('size-2.5 rounded-full shrink-0', heroDotClass)} />
              <div className="text-left leading-tight">
                <span className="block font-mono text-xs font-bold text-foreground">
                  {currentIstTimeDisplay}
                </span>
                <span className="block text-[10px] font-medium text-muted-foreground">
                  {heroStatusLabel} • {data.todayLabel}
                </span>
              </div>
            </div>

            {headerQuickPunch && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={headerQuickPunch.action}
                disabled={isPending}
                className="min-h-11 h-11 rounded-xl text-xs sm:text-sm font-semibold gap-2 bg-background/90 hover:bg-muted"
              >
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : headerQuickPunch.iconKind === 'sun' ? (
                  <Sun className="size-4 text-primary" />
                ) : headerQuickPunch.iconKind === 'coffee' ? (
                  <Coffee className="size-4 text-amber-500" />
                ) : headerQuickPunch.iconKind === 'login' ? (
                  <LogIn className="size-4 text-emerald-500" />
                ) : (
                  <LogOut className="size-4 text-primary" />
                )}
                <span>{headerQuickPunch.label}</span>
              </Button>
            )}

            <Link
              href="/staff/kitchen"
              className={buttonVariants({
                size: 'lg',
                className:
                  'min-h-11 h-11 rounded-xl text-sm font-semibold justify-center gap-2 shadow-md',
              })}
            >
              <ChefHat className="size-4" />
              <span>Open Kitchen Display</span>
              {data.kitchenMetrics.totalActiveCount > 0 && (
                <span className="ml-0.5 rounded-full bg-background/20 px-2 py-0.5 text-xs font-bold">
                  {data.kitchenMetrics.totalActiveCount}
                </span>
              )}
            </Link>
          </div>
        </div>
      </div>

      {/* 2. Personal Performance KPIs (Today vs Yesterday & Month vs Last Month) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 min-w-0 w-full">
        {/* KPI 1: Worked Today vs Yesterday */}
        <div className="rounded-xl border bg-card p-4 shadow-xs min-w-0 space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">My Work Time Today</span>
            <Timer className="size-4 text-emerald-500 shrink-0" />
          </div>
          <div className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {todayWorkedKpiDisplay}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-muted-foreground truncate">
              {yestWorkedMinutes !== null
                ? `Yesterday: ${formatWorkedDuration(yestWorkedMinutes)}`
                : liveTimings.phase === 'ON_LUNCH'
                  ? 'Paused while on lunch break'
                  : 'No completed work log yesterday'}
            </span>
            <DeltaPill
              diff={workDiffMinutes}
              formatAbs={(m) => formatWorkedDuration(m) || `${m}m`}
              suffix="yesterday"
            />
          </div>
        </div>

        {/* KPI 2: Lunch Time Today vs Yesterday */}
        <div className="rounded-xl border bg-card p-4 shadow-xs min-w-0 space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Lunch Break Today</span>
            <Coffee
              className={cn(
                'size-4 shrink-0 text-amber-500',
                liveTimings.phase === 'ON_LUNCH' && 'animate-pulse'
              )}
            />
          </div>
          <div className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
            {todayLunchKpiDisplay}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-muted-foreground truncate">
              {yestRec && yestHasLunch
                ? `Yesterday: ${formatWorkedDuration(yestRec.lunchMinutes)}`
                : liveTimings.phase === 'ON_LUNCH'
                  ? `Started at ${todayRec?.lunchOutTime}`
                  : 'No lunch break logged yesterday'}
            </span>
            <DeltaPill
              diff={lunchDiffMinutes}
              formatAbs={(m) => formatWorkedDuration(m) || `${m}m`}
              suffix="yesterday"
              invertGood
            />
          </div>
        </div>

        {/* KPI 3: My Personal Kitchen Output (Today vs Yesterday) */}
        <div className="rounded-xl border bg-card p-4 shadow-xs min-w-0 space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">My Kitchen Orders Today</span>
            <Flame className="size-4 text-primary shrink-0" />
          </div>
          <div className="font-mono text-2xl font-bold text-foreground">
            {myKitchenToday.ordersHandled}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-muted-foreground truncate">
              {myKitchenToday.ordersReadied} readied • {myKitchenToday.ordersPassed} passed
              {myKitchenToday.avgPrepMinutes !== null
                ? ` • ${myKitchenToday.avgPrepMinutes}m avg`
                : ''}
            </span>
            <DeltaPill
              diff={kitchenDiffToday}
              formatAbs={(n) => `${n} orders`}
              suffix={`yesterday (${myKitchenYest.ordersHandled})`}
            />
          </div>
        </div>

        {/* KPI 4: Monthly Attendance & Hours (vs Last Month) */}
        <div className="rounded-xl border bg-card p-4 shadow-xs min-w-0 space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">
              Month Worked ({data.currentMonthAttendance.label.split(' ')[0]})
            </span>
            <Award className="size-4 text-indigo-500 shrink-0" />
          </div>
          <div className="font-mono text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {formatWorkedDuration(currM.totalWorkedMinutes) || '0m'}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-muted-foreground truncate">
              {currM.presentDays}d present
              {currM.onTimeRatePercent !== null
                ? ` • ${currM.onTimeRatePercent}% on-time`
                : ''}
            </span>
            <DeltaPill
              diff={monthWorkDiffMinutes}
              formatAbs={(m) => formatWorkedDuration(m) || `${m}m`}
              suffix={data.previousMonthAttendance.label.split(' ')[0]}
            />
          </div>
        </div>
      </div>

      {/* 3. Quick Workspaces — ONLY Kitchen and Shift Check-In */}
      <div className="space-y-2.5">
        <h2 className="text-sm sm:text-base font-semibold text-foreground">
          Quick Workspaces
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link
            href="/staff/kitchen"
            className="group flex items-center justify-between gap-4 rounded-xl border border-primary/35 bg-primary/5 p-4 transition-all hover:border-primary hover:bg-primary/10 hover:shadow-xs"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
                <ChefHat className="size-5" />
              </div>
              <div className="min-w-0">
                <span className="block text-sm font-bold text-foreground">
                  Kitchen Display (KDS)
                </span>
                <span className="block text-xs text-muted-foreground truncate">
                  {data.kitchenMetrics.newOrdersCount} incoming •{' '}
                  {data.kitchenMetrics.preparingCount} preparing •{' '}
                  {data.kitchenMetrics.readyCount} ready to pass
                </span>
              </div>
            </div>
            {data.kitchenMetrics.totalActiveCount > 0 && (
              <Badge className="shrink-0 font-mono text-xs font-bold">
                {data.kitchenMetrics.totalActiveCount} active
              </Badge>
            )}
          </Link>

          <button
            type="button"
            onClick={scrollToShiftClock}
            className="group flex items-center justify-between gap-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-left transition-all hover:border-emerald-500/60 hover:bg-emerald-500/10 hover:shadow-xs cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 transition-transform group-hover:scale-105">
                <UserCheck className="size-5" />
              </div>
              <div className="min-w-0">
                <span className="block text-sm font-bold text-foreground">
                  Shift Check-In &amp; Lunch Clock
                </span>
                <span className="block text-xs text-muted-foreground truncate">
                  {heroStatusLabel} • Morning In, Lunch Out/In &amp; Night Out
                </span>
              </div>
            </div>
            <Badge
              variant="outline"
              className="shrink-0 font-mono text-xs border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
            >
              {headerQuickPunch ? headerQuickPunch.label : 'Done'}
            </Badge>
          </button>
        </div>
      </div>

      {/* 4. Personal Performance Comparison (Today vs Yesterday & Monthly Kitchen Scorecard) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="rounded-2xl border border-border/80 shadow-xs">
          <CardHeader className="pb-3 border-b border-border/40">
            <CardTitle className="text-sm sm:text-base font-bold text-foreground flex items-center justify-between">
              <span>Today vs Yesterday Comparison</span>
              <span className="text-xs font-normal text-muted-foreground">
                {data.todayLabel.split(',')[0]} vs {data.yesterdayLabel}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-3 gap-2 text-xs font-medium text-muted-foreground pb-2 border-b border-border/50">
              <span>Metric</span>
              <span className="text-right text-foreground">Today</span>
              <span className="text-right">Yesterday</span>
            </div>
            <div className="divide-y divide-border/40 text-xs">
              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Morning Check-In</span>
                <span className="text-right font-mono font-semibold text-foreground">
                  {todayRec?.checkInTime || '—'}
                  {todayRec && todayRec.lateMinutes > 0 && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                      +{todayRec.lateMinutes}m late
                    </span>
                  )}
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {yestRec?.checkInTime || '—'}
                  {yestRec && yestRec.lateMinutes > 0 && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                      +{yestRec.lateMinutes}m late
                    </span>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Net Work Time</span>
                <span className="text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  {todayWorkedKpiDisplay}
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {yestWorkedMinutes !== null
                    ? formatWorkedDuration(yestWorkedMinutes)
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Lunch Spent</span>
                <span className="text-right font-mono font-semibold text-amber-600 dark:text-amber-400">
                  {todayLunchKpiDisplay}
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {yestRec && yestHasLunch
                    ? formatWorkedDuration(yestRec.lunchMinutes)
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Orders Prepared/Passed</span>
                <span className="text-right font-mono font-semibold text-foreground">
                  {myKitchenToday.ordersHandled}
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {myKitchenYest.ordersHandled}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border border-border/80 shadow-xs">
          <CardHeader className="pb-3 border-b border-border/40">
            <CardTitle className="text-sm sm:text-base font-bold text-foreground flex items-center justify-between">
              <span>My Kitchen &amp; Attendance Summary</span>
              <span className="text-xs font-normal text-muted-foreground">
                {data.currentMonthAttendance.label} vs{' '}
                {data.previousMonthAttendance.label.split(' ')[0]}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-3 gap-2 text-xs font-medium text-muted-foreground pb-2 border-b border-border/50">
              <span>Personal Metric</span>
              <span className="text-right text-foreground">This Month</span>
              <span className="text-right">Last Month</span>
            </div>
            <div className="divide-y divide-border/40 text-xs">
              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Orders Handled by Me</span>
                <span className="text-right font-mono font-semibold text-foreground">
                  {myKitchenCurrMonth.ordersHandled}
                  <span className="block text-[10px] font-normal text-muted-foreground">
                    {myKitchenCurrMonth.ordersReadied} ready • {myKitchenCurrMonth.ordersPassed}{' '}
                    passed
                  </span>
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {myKitchenPrevMonth.ordersHandled}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">On-Time Prep / Avg</span>
                <span className="text-right font-mono font-semibold text-foreground">
                  {myKitchenCurrMonth.onTimePrepRatePercent !== null
                    ? `${myKitchenCurrMonth.onTimePrepRatePercent}%`
                    : '—'}
                  {myKitchenCurrMonth.avgPrepMinutes !== null && (
                    <span className="block text-[10px] font-normal text-muted-foreground">
                      {myKitchenCurrMonth.avgPrepMinutes}m avg prep
                    </span>
                  )}
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {myKitchenPrevMonth.onTimePrepRatePercent !== null
                    ? `${myKitchenPrevMonth.onTimePrepRatePercent}%`
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">On-Time Arrival Rate</span>
                <span className="text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  {currM.onTimeRatePercent !== null ? `${currM.onTimeRatePercent}%` : '—'}
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {prevM.onTimeRatePercent !== null ? `${prevM.onTimeRatePercent}%` : '—'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Avg Shift / Avg Lunch</span>
                <span className="text-right font-mono font-semibold text-foreground">
                  {currM.avgDailyWorkedMinutes !== null
                    ? formatWorkedDuration(currM.avgDailyWorkedMinutes)
                    : '—'}
                  <span className="block text-[10px] font-normal text-muted-foreground">
                    Lunch:{' '}
                    {currM.avgDailyLunchMinutes !== null
                      ? formatWorkedDuration(currM.avgDailyLunchMinutes)
                      : '—'}
                  </span>
                </span>
                <span className="text-right font-mono text-muted-foreground">
                  {prevM.avgDailyWorkedMinutes !== null
                    ? formatWorkedDuration(prevM.avgDailyWorkedMinutes)
                    : '—'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 5. 4-Punch Shift & Lunch Clock + Full Monthly Attendance Log */}
      <div id="shift-clock" className="grid grid-cols-1 lg:grid-cols-12 gap-5 scroll-mt-20">
        <Card className="lg:col-span-5 rounded-2xl border border-border/80 shadow-xs">
          <CardHeader className="pb-3 border-b border-border/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <Clock className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-foreground">
                    Daily Check-In &amp; Lunch Clock
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">{data.todayLabel}</p>
                </div>
              </div>
              {todayRec ? (
                getAttendanceStatusBadge(
                  todayRec.status,
                  Boolean(todayRec.checkOutTime),
                  liveTimings.phase === 'ON_LUNCH'
                )
              ) : (
                <Badge
                  variant="outline"
                  className="text-xs text-amber-600 border-amber-500/40 bg-amber-500/10"
                >
                  Not Checked In
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="pt-4 space-y-4">
            {attendanceError && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive font-medium flex items-center gap-2"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{attendanceError}</span>
              </div>
            )}

            {/* 4-Step Shift Timeline */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div
                className={cn(
                  'rounded-xl border p-3 transition-colors',
                  todayRec?.checkInTime
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : liveTimings.phase === 'NOT_STARTED'
                      ? 'border-primary/40 bg-primary/5'
                      : 'border-border/60 bg-muted/15'
                )}
              >
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                  <Sun className="size-3 text-amber-500" />
                  1. Morning In
                </span>
                <span className="font-mono font-bold text-sm text-foreground mt-1 block">
                  {todayRec?.checkInTime || 'Pending'}
                </span>
                {todayRec && todayRec.lateMinutes > 0 && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                    +{todayRec.lateMinutes}m late
                  </span>
                )}
              </div>

              <div
                className={cn(
                  'rounded-xl border p-3 transition-colors',
                  todayRec?.lunchOutTime
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : liveTimings.phase === 'WORKING_MORNING'
                      ? 'border-primary/40 bg-primary/5'
                      : 'border-border/60 bg-muted/15'
                )}
              >
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                  <Coffee className="size-3 text-amber-500" />
                  2. Lunch Out
                </span>
                <span className="font-mono font-bold text-sm text-foreground mt-1 block">
                  {todayRec?.lunchOutTime ||
                    (liveTimings.phase === 'COMPLETED' ? 'Skipped' : '—')}
                </span>
              </div>

              <div
                className={cn(
                  'rounded-xl border p-3 transition-colors',
                  todayRec?.lunchInTime
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : liveTimings.phase === 'ON_LUNCH'
                      ? 'border-amber-500/50 bg-amber-500/10'
                      : 'border-border/60 bg-muted/15'
                )}
              >
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                  <LogIn className="size-3 text-emerald-500" />
                  3. Evening In
                </span>
                <span className="font-mono font-bold text-sm text-foreground mt-1 block">
                  {todayRec?.lunchInTime ||
                    (liveTimings.phase === 'COMPLETED' && !todayRec?.lunchOutTime
                      ? 'Skipped'
                      : '—')}
                </span>
              </div>

              <div
                className={cn(
                  'rounded-xl border p-3 transition-colors',
                  todayRec?.checkOutTime
                    ? 'border-indigo-500/30 bg-indigo-500/5'
                    : liveTimings.phase === 'WORKING_EVENING'
                      ? 'border-primary/40 bg-primary/5'
                      : 'border-border/60 bg-muted/15'
                )}
              >
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                  <Moon className="size-3 text-indigo-500" />
                  4. Night Out
                </span>
                <span className="font-mono font-bold text-sm text-foreground mt-1 block">
                  {todayRec?.checkOutTime || '—'}
                </span>
              </div>
            </div>

            {!hasStaffBranch ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                Your employee branch record is incomplete. Contact your Manager or Owner to enable attendance punches.
              </div>
            ) : liveTimings.phase === 'NOT_STARTED' ? (
              checkInEligibility.allowed ? (
                <div className="space-y-2.5">
                  <Input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional morning shift note..."
                    maxLength={200}
                    disabled={isPending}
                    aria-label="Attendance shift note"
                    className="h-9 rounded-xl text-xs"
                  />
                  <Button
                    type="button"
                    onClick={() =>
                      runPunchAction(
                        markSelfCheckInAction,
                        'Morning check-in marked successfully.'
                      )
                    }
                    disabled={isPending}
                    className="w-full h-11 rounded-xl text-xs sm:text-sm font-semibold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Sun className="size-4" />
                    )}
                    <span>Morning Check-In (Start Shift)</span>
                  </Button>
                </div>
              ) : (
                <div className="rounded-xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground text-center">
                  {checkInEligibility.reason}
                </div>
              )
            ) : liveTimings.phase === 'WORKING_MORNING' ? (
              <div className="space-y-2.5">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional break or handover note..."
                  maxLength={200}
                  disabled={isPending}
                  aria-label="Lunch or checkout note"
                  className="h-9 rounded-xl text-xs"
                />
                <Button
                  type="button"
                  onClick={() =>
                    runPunchAction(markSelfLunchOutAction, 'Lunch break started.')
                  }
                  disabled={isPending}
                  className="w-full h-11 rounded-xl text-xs sm:text-sm font-semibold gap-2 bg-amber-600 hover:bg-amber-700 text-white"
                >
                  {isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Coffee className="size-4" />
                  )}
                  <span>Start Lunch Break (Lunch Out)</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    runPunchAction(markSelfCheckOutAction, 'Shift check-out completed.')
                  }
                  disabled={isPending}
                  className="w-full h-9 rounded-xl text-xs font-medium gap-1.5 text-muted-foreground hover:text-foreground"
                >
                  <Moon className="size-3.5" />
                  <span>Skip Lunch &amp; End Shift Now</span>
                </Button>
              </div>
            ) : liveTimings.phase === 'ON_LUNCH' ? (
              <div className="space-y-2.5">
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between">
                  <span className="font-medium flex items-center gap-1.5">
                    <Coffee className="size-3.5" />
                    Lunch break running
                  </span>
                  <span className="font-mono font-bold">{todayLunchKpiDisplay}</span>
                </div>
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional evening resume note..."
                  maxLength={200}
                  disabled={isPending}
                  aria-label="Evening check-in note"
                  className="h-9 rounded-xl text-xs"
                />
                <Button
                  type="button"
                  onClick={() =>
                    runPunchAction(
                      markSelfLunchInAction,
                      'Evening check-in recorded. Work timer resumed.'
                    )
                  }
                  disabled={isPending}
                  className="w-full h-11 rounded-xl text-xs sm:text-sm font-semibold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <LogIn className="size-4" />
                  )}
                  <span>Evening Check-In (Back from Lunch)</span>
                </Button>
              </div>
            ) : liveTimings.phase === 'WORKING_EVENING' ? (
              <div className="space-y-2.5">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional closing note..."
                  maxLength={200}
                  disabled={isPending}
                  aria-label="Night check-out note"
                  className="h-9 rounded-xl text-xs"
                />
                <Button
                  type="button"
                  onClick={() =>
                    runPunchAction(markSelfCheckOutAction, 'Night check-out recorded.')
                  }
                  disabled={isPending}
                  className="w-full h-11 rounded-xl text-xs sm:text-sm font-semibold gap-2"
                >
                  {isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <LogOut className="size-4" />
                  )}
                  <span>Night Check-Out (End Shift)</span>
                </Button>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-800 dark:text-emerald-200 text-center space-y-0.5">
                <p className="font-semibold">Today&apos;s shift is complete</p>
                <p>
                  Net Worked: <strong className="font-mono">{todayWorkedKpiDisplay}</strong> •
                  Lunch: <strong className="font-mono">{todayLunchKpiDisplay}</strong>
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Full Monthly Attendance View with Current vs Previous Month Toggle */}
        <Card className="lg:col-span-7 rounded-2xl border border-border/80 shadow-xs overflow-hidden">
          <CardHeader className="pb-3 border-b border-border/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                  <Calendar className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-foreground">
                    My Monthly Attendance
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Full month shift &amp; lunch record for {activeMonthDataset.label}
                  </p>
                </div>
              </div>

              <div className="flex items-center rounded-xl border border-border/70 p-0.5 bg-muted/30">
                <button
                  type="button"
                  onClick={() => setSelectedMonthView('CURRENT')}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors',
                    selectedMonthView === 'CURRENT'
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {data.currentMonthAttendance.label.split(' ')[0]}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMonthView('PREVIOUS')}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors',
                    selectedMonthView === 'PREVIOUS'
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {data.previousMonthAttendance.label.split(' ')[0]}
                </button>
              </div>
            </div>

            {/* Selected Month Attendance Summary Strip */}
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 text-center">
              <div className="rounded-lg bg-emerald-500/10 px-2 py-1.5">
                <span className="block text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  {activeMonthDataset.stats.presentDays}
                </span>
                <span className="block text-[10px] text-muted-foreground">Present</span>
              </div>
              <div className="rounded-lg bg-amber-500/10 px-2 py-1.5">
                <span className="block text-sm font-bold text-amber-700 dark:text-amber-300">
                  {activeMonthDataset.stats.halfDays}
                </span>
                <span className="block text-[10px] text-muted-foreground">Half Day</span>
              </div>
              <div className="rounded-lg bg-blue-500/10 px-2 py-1.5">
                <span className="block text-sm font-bold text-blue-700 dark:text-blue-300">
                  {activeMonthDataset.stats.leaveDays}
                </span>
                <span className="block text-[10px] text-muted-foreground">Leave</span>
              </div>
              <div className="rounded-lg bg-rose-500/10 px-2 py-1.5">
                <span className="block text-sm font-bold text-rose-700 dark:text-rose-300">
                  {activeMonthDataset.stats.absentDays}
                </span>
                <span className="block text-[10px] text-muted-foreground">Absent</span>
              </div>
              <div className="col-span-4 sm:col-span-1 rounded-lg bg-indigo-500/10 px-2 py-1.5">
                <span className="block text-sm font-bold text-indigo-700 dark:text-indigo-300 font-mono">
                  {formatWorkedDuration(activeMonthDataset.stats.totalWorkedMinutes) || '0m'}
                </span>
                <span className="block text-[10px] text-muted-foreground">Net Hours</span>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {activeMonthDataset.records.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <Calendar className="size-8 mx-auto text-muted-foreground/40" />
                <p className="text-sm font-medium text-foreground">
                  No attendance entries for {activeMonthDataset.label}
                </p>
                <p className="text-xs text-muted-foreground">
                  Daily morning check-in, lunch, and night check-out logs appear here automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/50 max-h-[28rem] overflow-y-auto">
                {activeMonthDataset.records.map((record) => {
                  const netWorkLabel = formatWorkedDuration(record.workedMinutes);
                  const lunchLabel =
                    record.lunchOutTime && record.lunchInTime
                      ? formatWorkedDuration(record.lunchMinutes)
                      : null;
                  const onLunchRecord = Boolean(
                    record.lunchOutTime && !record.lunchInTime && !record.checkOutTime
                  );
                  return (
                    <div
                      key={record.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-muted/20 transition-colors"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs sm:text-sm font-semibold text-foreground">
                            {record.dateLabel}
                          </span>
                          {getAttendanceStatusBadge(
                            record.status,
                            Boolean(record.checkOutTime),
                            onLunchRecord
                          )}
                          {netWorkLabel && (
                            <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              Worked {netWorkLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground font-mono">
                          <span>In: {record.checkInTime || '—'}</span>
                          <span>
                            Lunch:{' '}
                            {record.lunchOutTime
                              ? `${record.lunchOutTime} → ${record.lunchInTime || 'Active'}${
                                  lunchLabel ? ` (${lunchLabel})` : ''
                                }`
                              : '—'}
                          </span>
                          <span>Out: {record.checkOutTime || '—'}</span>
                        </div>
                        {record.lateMinutes > 0 && (
                          <span className="inline-block text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                            Late arrival +{record.lateMinutes}m
                          </span>
                        )}
                        {record.note && (
                          <p className="text-[11px] text-muted-foreground truncate">
                            Note: {record.note}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

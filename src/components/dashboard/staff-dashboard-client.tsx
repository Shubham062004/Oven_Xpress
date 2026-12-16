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
  CalendarPlus,
  CheckCircle2,
  XCircle,
  Lock,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { StaffDashboardData } from '@/lib/reports/staff-dashboard-service';
import { MonthlyAttendanceCalendar } from '@/components/attendance/monthly-attendance-calendar';
import { applyForLeaveAction } from '@/lib/attendance/leave-actions';
import {
  LEAVE_TYPE_OPTIONS,
  validateAndCountLeaveDaysIST,
  type LeaveTypeCode,
} from '@/lib/attendance/leave-utils';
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

  // Apply for Leave Modal State
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveTypeCode>('CASUAL');
  const [leaveStartDate, setLeaveStartDate] = useState(data.todayIST);
  const [leaveEndDate, setLeaveEndDate] = useState(data.todayIST);
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [isSubmittingLeave, setIsSubmittingLeave] = useState(false);

  const todayRec = data.todayAttendance;
  const yestRec = data.yesterdayAttendance;

  useRealtime({
    branchId: data.employee.branchId || undefined,
    eventTypes: [
      'order:created',
      'order:status_changed',
      'kitchen:status_changed',
      'attendance:updated',
      'notification:new',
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

  const openLeaveModal = (prefillDate?: string) => {
    const targetDate = prefillDate && prefillDate >= data.todayIST ? prefillDate : data.todayIST;
    setLeaveError(null);
    setLeaveStartDate(targetDate);
    setLeaveEndDate(targetDate);
    setLeaveType('CASUAL');
    setLeaveReason('');
    setLeaveDialogOpen(true);
  };

  const leavePreviewCalc = validateAndCountLeaveDaysIST({
    startDateStr: leaveStartDate,
    endDateStr: leaveEndDate,
    todayIST: data.todayIST,
  });

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingLeave) return;
    setLeaveError(null);

    if (!leavePreviewCalc.ok) {
      setLeaveError(leavePreviewCalc.error);
      return;
    }

    if (leaveReason.trim().length < 5) {
      setLeaveError('Please write a brief reason (at least 5 characters).');
      return;
    }

    setIsSubmittingLeave(true);
    try {
      const res = await applyForLeaveAction({
        leaveType,
        startDate: leaveStartDate,
        endDate: leaveEndDate,
        reason: leaveReason.trim(),
      });
      if (res.success) {
        toast.success(res.message || 'Leave request sent to Owner.');
        setLeaveDialogOpen(false);
        setLeaveReason('');
        router.refresh();
      } else {
        setLeaveError(res.error || 'Could not submit leave request.');
      }
    } catch {
      setLeaveError('Something went wrong while submitting leave request.');
    } finally {
      setIsSubmittingLeave(false);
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

  const isKitchenShiftActive =
    todayRec?.status !== 'LEAVE' &&
    todayRec?.status !== 'ABSENT' &&
    (liveTimings.phase === 'WORKING_MORNING' ||
      liveTimings.phase === 'WORKING_EVENING');

  const kitchenLockButtonLabel =
    todayRec?.status === 'LEAVE'
      ? 'Kitchen Locked'
      : liveTimings.phase === 'ON_LUNCH'
        ? 'On Lunch Break'
        : liveTimings.phase === 'COMPLETED'
          ? 'Shift Ended'
          : 'Check In for Kitchen';

  const kitchenLockBadgeLabel =
    todayRec?.status === 'LEAVE'
      ? 'Locked • On Leave'
      : liveTimings.phase === 'ON_LUNCH'
        ? 'Locked • Lunch Break'
        : liveTimings.phase === 'COMPLETED'
          ? 'Locked • Checked Out'
          : 'Locked • Check In First';

  const kitchenLockToastMessage =
    todayRec?.status === 'LEAVE'
      ? 'Today is marked as Leave. Kitchen access and activities are disabled.'
      : liveTimings.phase === 'ON_LUNCH'
        ? 'Kitchen access is paused during your lunch break. Mark End Break to resume.'
        : liveTimings.phase === 'COMPLETED'
          ? 'Night Check-Out is recorded for today. Kitchen access is locked.'
          : 'Complete Morning Check-In first before opening the Kitchen Display.';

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

  return (
    <div className="space-y-6">
      {/* 1. Hero Shift Hub: Identity + Live Shift Control Dock (Check-In / Break / Check-Out) */}
      <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-linear-to-br from-primary/10 via-card to-primary/5 p-4 sm:p-6 shadow-xs">
        <div className="relative z-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {/* Left: Branch Pill, Greeting & Shift Metadata */}
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-primary/15 border border-primary/25 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-primary">
                My Performance &amp; Shift Hub
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 border border-border/60 px-2 py-0.5 text-[11px] font-medium text-foreground/90">
                <Building2 className="size-3 text-primary shrink-0" />
                <span className="truncate max-w-44 sm:max-w-none">{data.employee.branchName}</span>
              </span>
            </div>

            <div>
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-foreground truncate">
                Welcome, {data.employee.name}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                {data.employee.designation} • Code: {data.employee.employeeCode}
                {data.employee.shift
                  ? ` • ${data.employee.shift.name} (${data.employee.shift.startTime}–${data.employee.shift.endTime})`
                  : ''}
              </p>
            </div>

            {/* Compact Live Punch Progress Strip */}
            <div className="grid grid-cols-2 sm:inline-grid sm:grid-cols-4 gap-1.5 pt-1">
              <div
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center justify-between sm:justify-start gap-1.5',
                  todayRec?.checkInTime
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-border/60 bg-background/60 text-muted-foreground'
                )}
              >
                <span className="font-medium opacity-80">In</span>
                <span className="font-mono font-bold truncate">
                  {todayRec?.checkInTime || 'Pending'}
                </span>
              </div>
              <div
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center justify-between sm:justify-start gap-1.5',
                  todayRec?.lunchOutTime
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-border/60 bg-background/60 text-muted-foreground'
                )}
              >
                <span className="font-medium opacity-80">Break Out</span>
                <span className="font-mono font-bold truncate">
                  {todayRec?.lunchOutTime || '—'}
                </span>
              </div>
              <div
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center justify-between sm:justify-start gap-1.5',
                  todayRec?.lunchInTime
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-border/60 bg-background/60 text-muted-foreground'
                )}
              >
                <span className="font-medium opacity-80">Break In</span>
                <span className="font-mono font-bold truncate">
                  {todayRec?.lunchInTime || '—'}
                </span>
              </div>
              <div
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center justify-between sm:justify-start gap-1.5',
                  todayRec?.checkOutTime
                    ? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                    : 'border-border/60 bg-background/60 text-muted-foreground'
                )}
              >
                <span className="font-medium opacity-80">Out</span>
                <span className="font-mono font-bold truncate">
                  {todayRec?.checkOutTime || '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Structured Shift Control Dock */}
          <div className="w-full xl:w-auto xl:min-w-[27rem] rounded-2xl border border-border/80 bg-background/80 backdrop-blur-md p-3 sm:p-3.5 space-y-2.5 shadow-xs">
            {/* Live Clock & Status Strip */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 border border-border/60 px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={cn('size-2.5 rounded-full shrink-0', heroDotClass)} />
                <div className="leading-tight min-w-0">
                  <span className="block font-mono text-xs sm:text-sm font-bold text-foreground tabular-nums">
                    {currentIstTimeDisplay}
                  </span>
                  <span className="block text-[10px] font-medium text-muted-foreground truncate">
                    {heroStatusLabel}
                  </span>
                </div>
              </div>
              <span className="text-[10px] sm:text-[11px] font-semibold text-muted-foreground bg-background/80 border border-border/60 px-2 py-1 rounded-lg shrink-0">
                {data.todayLabel}
              </span>
            </div>

            {/* 3-Step Shift Controls: Check-In | Break | Check-Out */}
            {hasStaffBranch && (
              <div className="grid grid-cols-3 gap-1.5">
                {/* 1. Check-In Button */}
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    isPending ||
                    liveTimings.phase !== 'NOT_STARTED' ||
                    !checkInEligibility.allowed
                  }
                  onClick={() =>
                    runPunchAction(
                      markSelfCheckInAction,
                      'Morning check-in marked successfully.'
                    )
                  }
                  className={cn(
                    'h-10 rounded-xl text-[11px] sm:text-xs font-bold gap-1.5 px-2 transition-all cursor-pointer',
                    liveTimings.phase === 'NOT_STARTED' && checkInEligibility.allowed
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs'
                      : todayRec?.checkInTime
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/15 opacity-95'
                        : 'bg-muted/50 text-muted-foreground border border-border/60'
                  )}
                >
                  {todayRec?.checkInTime ? (
                    <>
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span className="truncate">Checked In</span>
                    </>
                  ) : (
                    <>
                      <Sun className="size-3.5 shrink-0" />
                      <span className="truncate">Check-In</span>
                    </>
                  )}
                </Button>

                {/* 2. Break (Lunch Out / Back from Lunch) Button */}
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    isPending ||
                    (liveTimings.phase !== 'WORKING_MORNING' &&
                      liveTimings.phase !== 'ON_LUNCH')
                  }
                  onClick={() => {
                    if (liveTimings.phase === 'WORKING_MORNING') {
                      runPunchAction(markSelfLunchOutAction, 'Lunch break started.');
                    } else if (liveTimings.phase === 'ON_LUNCH') {
                      runPunchAction(
                        markSelfLunchInAction,
                        'Evening check-in recorded. Work timer resumed.'
                      );
                    }
                  }}
                  className={cn(
                    'h-10 rounded-xl text-[11px] sm:text-xs font-bold gap-1.5 px-2 transition-all cursor-pointer',
                    liveTimings.phase === 'WORKING_MORNING'
                      ? 'bg-amber-500 hover:bg-amber-400 text-stone-950 shadow-xs'
                      : liveTimings.phase === 'ON_LUNCH'
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs ring-2 ring-emerald-400/40'
                        : todayRec?.lunchInTime
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 opacity-90'
                          : 'bg-muted/50 text-muted-foreground border border-border/60'
                  )}
                >
                  {liveTimings.phase === 'ON_LUNCH' ? (
                    <>
                      <LogIn className="size-3.5 shrink-0" />
                      <span className="truncate">End Break</span>
                    </>
                  ) : todayRec?.lunchInTime ? (
                    <>
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span className="truncate">Break Done</span>
                    </>
                  ) : (
                    <>
                      <Coffee className="size-3.5 shrink-0" />
                      <span className="truncate">Break</span>
                    </>
                  )}
                </Button>

                {/* 3. Check-Out Button */}
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    isPending ||
                    (liveTimings.phase !== 'WORKING_MORNING' &&
                      liveTimings.phase !== 'WORKING_EVENING')
                  }
                  title={
                    liveTimings.phase === 'ON_LUNCH'
                      ? 'Tap End Break before checking out'
                      : liveTimings.phase === 'NOT_STARTED'
                        ? 'Check in first'
                        : 'Complete shift check-out'
                  }
                  onClick={() =>
                    runPunchAction(markSelfCheckOutAction, 'Night check-out recorded.')
                  }
                  className={cn(
                    'h-10 rounded-xl text-[11px] sm:text-xs font-bold gap-1.5 px-2 transition-all cursor-pointer',
                    liveTimings.phase === 'WORKING_MORNING' ||
                      liveTimings.phase === 'WORKING_EVENING'
                      ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-xs'
                      : todayRec?.checkOutTime
                        ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/35 opacity-95'
                        : 'bg-muted/50 text-muted-foreground border border-border/60'
                  )}
                >
                  {todayRec?.checkOutTime ? (
                    <>
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span className="truncate">Checked Out</span>
                    </>
                  ) : (
                    <>
                      <LogOut className="size-3.5 shrink-0" />
                      <span className="truncate">Check-Out</span>
                    </>
                  )}
                </Button>
              </div>
            )}

            {/* Primary Workspace Shortcuts: Apply Leave & Kitchen Display */}
            <div className={cn('grid gap-2', hasStaffBranch ? 'grid-cols-2' : 'grid-cols-1')}>
              {hasStaffBranch && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openLeaveModal()}
                  disabled={isPending}
                  className="h-10 w-full rounded-xl text-xs font-semibold gap-1.5 bg-background/90 hover:bg-muted border-border/80 cursor-pointer"
                >
                  <CalendarPlus className="size-3.5 text-primary shrink-0" />
                  <span className="truncate">Apply for Leave</span>
                </Button>
              )}

              {isKitchenShiftActive ? (
                <Link
                  href="/staff/kitchen"
                  className={buttonVariants({
                    className:
                      'h-10 w-full rounded-xl text-xs font-bold justify-center gap-1.5 shadow-sm',
                  })}
                >
                  <ChefHat className="size-4 shrink-0" />
                  <span className="truncate">Open Kitchen</span>
                  {data.kitchenMetrics.totalActiveCount > 0 && (
                    <span className="rounded-full bg-background/20 px-1.5 py-0.5 text-[10px] font-bold">
                      {data.kitchenMetrics.totalActiveCount}
                    </span>
                  )}
                </Link>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    toast.info(kitchenLockToastMessage);
                    scrollToShiftClock();
                  }}
                  title={kitchenLockToastMessage}
                  className="h-10 w-full rounded-xl text-xs font-semibold justify-center gap-1.5 border border-border/70 bg-muted/70 text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  <Lock className="size-3.5 shrink-0" />
                  <span className="truncate">{kitchenLockButtonLabel}</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Personal Performance KPIs — 2 Columns on Mobile, 4 Columns on Desktop */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 min-w-0 w-full">
        {/* KPI 1: Worked Today vs Yesterday */}
        <div className="rounded-2xl border bg-card p-3 sm:p-4 shadow-xs min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-1 text-muted-foreground">
            <span className="text-[11px] sm:text-xs font-medium truncate">
              My Work Time Today
            </span>
            <Timer className="size-3.5 sm:size-4 text-emerald-500 shrink-0" />
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {todayWorkedKpiDisplay}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
              {yestWorkedMinutes !== null
                ? `Yesterday: ${formatWorkedDuration(yestWorkedMinutes)}`
                : liveTimings.phase === 'ON_LUNCH'
                  ? 'Paused on lunch break'
                  : 'No log yesterday'}
            </span>
            <DeltaPill
              diff={workDiffMinutes}
              formatAbs={(m) => formatWorkedDuration(m) || `${m}m`}
              suffix="yesterday"
            />
          </div>
        </div>

        {/* KPI 2: Lunch Time Today vs Yesterday */}
        <div className="rounded-2xl border bg-card p-3 sm:p-4 shadow-xs min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-1 text-muted-foreground">
            <span className="text-[11px] sm:text-xs font-medium truncate">
              Lunch Break Today
            </span>
            <Coffee
              className={cn(
                'size-3.5 sm:size-4 shrink-0 text-amber-500',
                liveTimings.phase === 'ON_LUNCH' && 'animate-pulse'
              )}
            />
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {todayLunchKpiDisplay}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
              {yestRec && yestHasLunch
                ? `Yesterday: ${formatWorkedDuration(yestRec.lunchMinutes)}`
                : liveTimings.phase === 'ON_LUNCH'
                  ? `Started ${todayRec?.lunchOutTime}`
                  : 'No lunch yesterday'}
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
        <div className="rounded-2xl border bg-card p-3 sm:p-4 shadow-xs min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-1 text-muted-foreground">
            <span className="text-[11px] sm:text-xs font-medium truncate">
              My Kitchen Orders
            </span>
            <Flame className="size-3.5 sm:size-4 text-primary shrink-0" />
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-foreground tabular-nums">
            {myKitchenToday.ordersHandled}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
              {myKitchenToday.ordersReadied} ready • {myKitchenToday.ordersPassed} pass
              {myKitchenToday.avgPrepMinutes !== null
                ? ` • ${myKitchenToday.avgPrepMinutes}m`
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
        <div className="rounded-2xl border bg-card p-3 sm:p-4 shadow-xs min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-1 text-muted-foreground">
            <span className="text-[11px] sm:text-xs font-medium truncate">
              Month ({data.currentMonthAttendance.label.split(' ')[0]})
            </span>
            <Award className="size-3.5 sm:size-4 text-indigo-500 shrink-0" />
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
            {formatWorkedDuration(currM.totalWorkedMinutes) || '0m'}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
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
          {isKitchenShiftActive ? (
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
          ) : (
            <button
              type="button"
              onClick={() => {
                toast.info(kitchenLockToastMessage);
                scrollToShiftClock();
              }}
              className="group flex items-center justify-between gap-4 rounded-xl border border-dashed border-border/80 bg-muted/35 p-4 text-left opacity-85 transition-all hover:border-amber-500/40 hover:bg-muted/50 cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <Lock className="size-5" />
                </div>
                <div className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">
                    Kitchen Display (KDS)
                  </span>
                  <span className="block text-xs text-muted-foreground truncate">
                    {kitchenLockToastMessage}
                  </span>
                </div>
              </div>
              <Badge
                variant="outline"
                className="shrink-0 text-[11px] font-semibold border-amber-500/40 text-amber-700 dark:text-amber-300"
              >
                {kitchenLockBadgeLabel}
              </Badge>
            </button>
          )}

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
            <CardTitle className="text-sm sm:text-base font-bold text-foreground flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span>Today vs Yesterday Comparison</span>
              <span className="text-xs font-normal text-muted-foreground">
                {data.todayLabel.split(',')[0]} vs {data.yesterdayLabel}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 text-xs font-medium text-muted-foreground pb-2 border-b border-border/50">
              <span>Metric</span>
              <span className="text-right text-foreground">Today</span>
              <span className="text-right">Yesterday</span>
            </div>
            <div className="divide-y divide-border/40 text-xs">
              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Morning Check-In</span>
                <span className="text-right font-mono font-semibold text-foreground tabular-nums">
                  {todayRec?.checkInTime || '—'}
                  {todayRec && todayRec.lateMinutes > 0 && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                      +{todayRec.lateMinutes}m late
                    </span>
                  )}
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {yestRec?.checkInTime || '—'}
                  {yestRec && yestRec.lateMinutes > 0 && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                      +{yestRec.lateMinutes}m late
                    </span>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Net Work Time</span>
                <span className="text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {todayWorkedKpiDisplay}
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {yestWorkedMinutes !== null
                    ? formatWorkedDuration(yestWorkedMinutes)
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Lunch Spent</span>
                <span className="text-right font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                  {todayLunchKpiDisplay}
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {yestRec && yestHasLunch
                    ? formatWorkedDuration(yestRec.lunchMinutes)
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Orders Prepared/Passed</span>
                <span className="text-right font-mono font-semibold text-foreground tabular-nums">
                  {myKitchenToday.ordersHandled}
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {myKitchenYest.ordersHandled}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border border-border/80 shadow-xs">
          <CardHeader className="pb-3 border-b border-border/40">
            <CardTitle className="text-sm sm:text-base font-bold text-foreground flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span>My Kitchen &amp; Attendance Summary</span>
              <span className="text-xs font-normal text-muted-foreground">
                {data.currentMonthAttendance.label} vs{' '}
                {data.previousMonthAttendance.label.split(' ')[0]}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 text-xs font-medium text-muted-foreground pb-2 border-b border-border/50">
              <span>Personal Metric</span>
              <span className="text-right text-foreground">This Month</span>
              <span className="text-right">Last Month</span>
            </div>
            <div className="divide-y divide-border/40 text-xs">
              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Orders Handled by Me</span>
                <span className="text-right font-mono font-semibold text-foreground tabular-nums">
                  {myKitchenCurrMonth.ordersHandled}
                  <span className="block text-[10px] font-normal text-muted-foreground whitespace-nowrap">
                    {myKitchenCurrMonth.ordersReadied}r / {myKitchenCurrMonth.ordersPassed}p
                  </span>
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {myKitchenPrevMonth.ordersHandled}
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">On-Time Prep / Avg</span>
                <span className="text-right font-mono font-semibold text-foreground tabular-nums">
                  {myKitchenCurrMonth.onTimePrepRatePercent !== null
                    ? `${myKitchenCurrMonth.onTimePrepRatePercent}%`
                    : '—'}
                  {myKitchenCurrMonth.avgPrepMinutes !== null && (
                    <span className="block text-[10px] font-normal text-muted-foreground">
                      {myKitchenCurrMonth.avgPrepMinutes}m avg
                    </span>
                  )}
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {myKitchenPrevMonth.onTimePrepRatePercent !== null
                    ? `${myKitchenPrevMonth.onTimePrepRatePercent}%`
                    : '—'}
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">On-Time Arrival Rate</span>
                <span className="text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {currM.onTimeRatePercent !== null ? `${currM.onTimeRatePercent}%` : '—'}
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {prevM.onTimeRatePercent !== null ? `${prevM.onTimeRatePercent}%` : '—'}
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 py-2.5 items-center">
                <span className="text-muted-foreground">Avg Shift / Avg Lunch</span>
                <span className="text-right font-mono font-semibold text-foreground tabular-nums">
                  {currM.avgDailyWorkedMinutes !== null
                    ? formatWorkedDuration(currM.avgDailyWorkedMinutes)
                    : '—'}
                  <span className="block text-[10px] font-normal text-muted-foreground whitespace-nowrap">
                    Lunch:{' '}
                    {currM.avgDailyLunchMinutes !== null
                      ? formatWorkedDuration(currM.avgDailyLunchMinutes)
                      : '—'}
                  </span>
                </span>
                <span className="text-right font-mono text-muted-foreground tabular-nums">
                  {prevM.avgDailyWorkedMinutes !== null
                    ? formatWorkedDuration(prevM.avgDailyWorkedMinutes)
                    : '—'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 5. Stacked Daily Check-In + My Leave Applications (Left) matched to Monthly Attendance height (Right) */}
      <div
        id="shift-clock"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch scroll-mt-20"
      >
        <div className="lg:col-span-5 flex flex-col gap-5 min-w-0">
          <Card className="shrink-0 rounded-2xl border border-border/80 shadow-xs">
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

          {/* My Leave Applications — stacked directly below Daily Check-In, flexing to match Calendar height */}
          <Card
            id="leave-requests"
            className="flex-1 flex flex-col rounded-2xl border border-border/80 shadow-xs overflow-hidden scroll-mt-20 min-h-0"
          >
            <CardHeader className="pb-3 border-b border-border/40 flex flex-row flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                  <CalendarPlus className="size-4" />
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-base font-bold text-foreground truncate">
                    My Leave Applications
                  </CardTitle>
                  <p className="text-xs text-muted-foreground truncate">
                    Sent to Owner for review &amp; approval
                  </p>
                </div>
              </div>
              {hasStaffBranch && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openLeaveModal()}
                  className="h-8 rounded-xl text-xs font-semibold gap-1.5 shrink-0 cursor-pointer"
                >
                  <CalendarPlus className="size-3.5 text-primary" />
                  <span>Apply</span>
                </Button>
              )}
            </CardHeader>

            <CardContent className="p-0 flex-1 flex flex-col min-h-0">
              {data.leaveRequests.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-8 px-4 text-center space-y-2">
                  <Calendar className="size-7 mx-auto text-muted-foreground/40" />
                  <p className="text-xs sm:text-sm font-medium text-foreground">
                    No leave applications yet
                  </p>
                  <p className="text-xs text-muted-foreground max-w-xs">
                    Tap Apply whenever you need time off. You will be notified as soon as the Owner reviews it.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border/40 flex-1 overflow-y-auto lg:max-h-72">
                  {data.leaveRequests.map((req) => {
                    const isApproved = req.status === 'APPROVED';
                    const isDisapproved = req.status === 'DISAPPROVED';
                    return (
                      <div
                        key={req.id}
                        className="p-3.5 sm:px-4 flex flex-col gap-1.5 hover:bg-muted/20 transition-colors"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-bold text-foreground">
                            {req.dateRangeLabel}
                          </span>
                          <Badge variant="secondary" className="text-[11px] font-mono">
                            {req.totalDays} {req.totalDays === 1 ? 'day' : 'days'}
                          </Badge>
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground">
                            {req.leaveTypeLabel}
                          </span>
                          {isApproved ? (
                            <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-bold gap-1">
                              <CheckCircle2 className="size-3" />
                              Approved
                            </Badge>
                          ) : isDisapproved ? (
                            <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px] font-bold gap-1">
                              <XCircle className="size-3" />
                              Disapproved
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold">
                              Pending Owner Review
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                          Reason: {req.reason}
                        </p>
                        {req.reviewedAtIso && (
                          <p className="text-[11px] text-muted-foreground">
                            Reviewed by{' '}
                            <span className="font-semibold text-foreground">
                              {req.reviewedByName || 'Owner'}
                            </span>{' '}
                            on{' '}
                            {new Date(req.reviewedAtIso).toLocaleString('en-IN', {
                              timeZone: 'Asia/Kolkata',
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: true,
                            })}{' '}
                            IST
                            {req.reviewNote ? ` • Note: "${req.reviewNote}"` : ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Full Monthly Attendance Calendar & List View */}
        <div className="lg:col-span-7 flex min-w-0">
          <MonthlyAttendanceCalendar
            todayIST={data.todayIST}
            currentMonth={data.currentMonthAttendance}
            previousMonth={data.previousMonthAttendance}
            leaveRequests={data.leaveRequests}
            canApplyLeave={hasStaffBranch}
            onApplyLeaveForDate={(dateStr) => openLeaveModal(dateStr)}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* Apply for Leave Modal */}
      <Dialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <CalendarPlus className="size-4 text-primary" />
              <span>Apply for Leave</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Your leave request goes straight to Owner notifications. You will get a notification once approved or disapproved.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitLeave} className="space-y-4 py-1">
            {leaveError && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive font-medium flex items-center gap-2"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{leaveError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="staff-leave-type" className="text-xs font-semibold">
                Leave Type
              </Label>
              <Select
                value={leaveType}
                onValueChange={(val) => {
                  if (val) setLeaveType(val as LeaveTypeCode);
                }}
              >
                <SelectTrigger id="staff-leave-type" className="h-10 rounded-xl text-xs">
                  <SelectValue placeholder="Choose leave type">
                    {(val) => {
                      const found = LEAVE_TYPE_OPTIONS.find((o) => o.value === val);
                      return found ? found.label : String(val || 'Casual Leave');
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {LEAVE_TYPE_OPTIONS.map((opt) => (
                    <SelectItem
                      key={opt.value}
                      value={opt.value}
                      label={opt.label}
                      className="text-xs"
                    >
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="staff-leave-start" className="text-xs font-semibold">
                  From Date
                </Label>
                <Input
                  id="staff-leave-start"
                  type="date"
                  min={data.todayIST}
                  value={leaveStartDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setLeaveStartDate(nextStart);
                    if (leaveEndDate < nextStart) {
                      setLeaveEndDate(nextStart);
                    }
                    setLeaveError(null);
                  }}
                  required
                  className="h-10 rounded-xl text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-leave-end" className="text-xs font-semibold">
                  To Date
                </Label>
                <Input
                  id="staff-leave-end"
                  type="date"
                  min={leaveStartDate || data.todayIST}
                  value={leaveEndDate}
                  onChange={(e) => {
                    setLeaveEndDate(e.target.value);
                    setLeaveError(null);
                  }}
                  required
                  className="h-10 rounded-xl text-xs"
                />
              </div>
            </div>

            {leavePreviewCalc.ok && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs flex items-center justify-between">
                <span className="text-muted-foreground font-medium">Duration</span>
                <span className="font-mono font-bold text-primary">
                  {leavePreviewCalc.totalDays}{' '}
                  {leavePreviewCalc.totalDays === 1 ? 'day' : 'days'}
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="staff-leave-reason" className="text-xs font-semibold">
                  Reason <span className="text-destructive">*</span>
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  {leaveReason.length}/500
                </span>
              </div>
              <Textarea
                id="staff-leave-reason"
                value={leaveReason}
                onChange={(e) => {
                  setLeaveReason(e.target.value);
                  setLeaveError(null);
                }}
                placeholder="Write why you need leave..."
                rows={4}
                maxLength={500}
                required
                className="rounded-xl text-xs leading-relaxed"
              />
            </div>

            <DialogFooter className="gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setLeaveDialogOpen(false)}
                disabled={isSubmittingLeave}
                className="rounded-xl h-10 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingLeave}
                className="rounded-xl h-10 text-xs font-semibold gap-1.5 cursor-pointer"
              >
                {isSubmittingLeave ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Sending to Owner...</span>
                  </>
                ) : (
                  <>
                    <CalendarPlus className="size-3.5" />
                    <span>Send Leave Application</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

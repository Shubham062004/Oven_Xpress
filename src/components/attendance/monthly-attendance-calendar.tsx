'use client';

import React, { useMemo, useState, useTransition } from 'react';
import {
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  List as ListIcon,
  Loader2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  StaffDashboardAttendanceRecord,
  StaffLeaveRequestItem,
} from '@/lib/reports/staff-dashboard-service';
import type { MonthlyAttendanceStats } from '@/lib/reports/staff-performance-utils';
import { formatWorkedDuration } from '@/lib/attendance/self-utils';
import {
  getMyMonthlyAttendanceAction,
  type MonthlyAttendanceDatasetResult,
} from '@/lib/attendance/self-actions';
import {
  MONDAY_FIRST_WEEKDAYS,
  buildMondayFirstCalendarGrid,
  formatMonthTitle,
  getMonthKeyFromDateStr,
  shiftMonthKey,
} from '@/lib/attendance/calendar-utils';
import { cn } from '@/lib/utils';

interface MonthlyAttendanceCalendarProps {
  todayIST: string;
  currentMonth: {
    label: string;
    stats: MonthlyAttendanceStats;
    records: StaffDashboardAttendanceRecord[];
  };
  previousMonth: {
    label: string;
    stats: MonthlyAttendanceStats;
    records: StaffDashboardAttendanceRecord[];
  };
  leaveRequests: StaffLeaveRequestItem[];
  onApplyLeaveForDate?: (dateStr: string) => void;
  canApplyLeave?: boolean;
  className?: string;
}

function renderStatusBadge(status: string, hasCheckedOut: boolean, isOnLunch = false) {
  if (isOnLunch) {
    return (
      <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold text-xs">
        On Lunch Break
      </Badge>
    );
  }
  if (status === 'PRESENT' && hasCheckedOut) {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold text-xs">
        Completed Shift
      </Badge>
    );
  }
  switch (status) {
    case 'PRESENT':
      return (
        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold text-xs">
          Present
        </Badge>
      );
    case 'HALF_DAY':
      return (
        <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold text-xs">
          Half Day
        </Badge>
      );
    case 'LEAVE':
      return (
        <Badge className="bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 font-semibold text-xs">
          On Leave
        </Badge>
      );
    case 'ABSENT':
      return (
        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-semibold text-xs">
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

export function MonthlyAttendanceCalendar({
  todayIST,
  currentMonth,
  previousMonth,
  leaveRequests,
  onApplyLeaveForDate,
  canApplyLeave = true,
  className,
}: MonthlyAttendanceCalendarProps) {
  const currentMonthKey = getMonthKeyFromDateStr(todayIST);
  const prevMonthKey = shiftMonthKey(currentMonthKey, -1);
  const maxAllowedMonthKey = shiftMonthKey(currentMonthKey, 1);

  const [viewMode, setViewMode] = useState<'CALENDAR' | 'LIST'>('CALENDAR');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayIST);
  const [fetchedMonths, setFetchedMonths] = useState<
    Record<string, MonthlyAttendanceDatasetResult>
  >({});
  const [isLoadingMonth, startMonthTransition] = useTransition();

  // Always prefer fresh server props for Current & Previous month so punches reflect immediately
  const activeDataset = useMemo(() => {
    if (selectedMonthKey === currentMonthKey) {
      return {
        monthKey: currentMonthKey,
        label: currentMonth.label,
        stats: currentMonth.stats,
        records: currentMonth.records,
      };
    }
    if (selectedMonthKey === prevMonthKey) {
      return {
        monthKey: prevMonthKey,
        label: previousMonth.label,
        stats: previousMonth.stats,
        records: previousMonth.records,
      };
    }
    const cached = fetchedMonths[selectedMonthKey];
    if (cached) {
      return cached;
    }
    return {
      monthKey: selectedMonthKey,
      label: formatMonthTitle(selectedMonthKey),
      stats: {
        presentDays: 0,
        halfDays: 0,
        leaveDays: 0,
        absentDays: 0,
        lateDays: 0,
        onTimeDays: 0,
        onTimeRatePercent: null,
        totalLunchMinutes: 0,
        totalWorkedMinutes: 0,
        avgDailyWorkedMinutes: null,
        avgDailyLunchMinutes: null,
      },
      records: [],
    };
  }, [
    selectedMonthKey,
    currentMonthKey,
    prevMonthKey,
    currentMonth,
    previousMonth,
    fetchedMonths,
  ]);

  const navigateMonth = (delta: number) => {
    const nextKey = shiftMonthKey(selectedMonthKey, delta);
    if (nextKey > maxAllowedMonthKey) return;
    setSelectedMonthKey(nextKey);
    setSelectedDateStr(nextKey === currentMonthKey ? todayIST : `${nextKey}-01`);

    if (
      nextKey !== currentMonthKey &&
      nextKey !== prevMonthKey &&
      !fetchedMonths[nextKey]
    ) {
      startMonthTransition(async () => {
        const res = await getMyMonthlyAttendanceAction(nextKey);
        if (res.success && res.data) {
          setFetchedMonths((prev) => ({
            ...prev,
            [nextKey]: res.data!,
          }));
        }
      });
    }
  };

  const calendarCells = useMemo(
    () =>
      buildMondayFirstCalendarGrid({
        monthKey: selectedMonthKey,
        todayIST,
        records: activeDataset.records,
        leaveRequests,
      }),
    [selectedMonthKey, todayIST, activeDataset.records, leaveRequests]
  );

  const selectedCell = useMemo(
    () =>
      calendarCells.find(
        (c) => c.kind === 'DAY' && c.dateStr === selectedDateStr
      ) ?? null,
    [calendarCells, selectedDateStr]
  );

  const selectedDateHuman = useMemo(() => {
    const target = selectedCell?.dateStr || selectedDateStr;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) return target;
    const [y, m, d] = target.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [selectedCell, selectedDateStr]);

  return (
    <Card
      className={cn(
        'rounded-2xl border border-border/80 shadow-xs overflow-hidden flex flex-col',
        className
      )}
    >
      <CardHeader className="pb-3 border-b border-border/40 space-y-3">
        {/* Top Row: Title & Calendar/List View Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <CalendarIcon className="size-4" />
            </div>
            <div>
              <CardTitle className="text-base font-bold text-foreground">
                My Monthly Attendance
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Calendar &amp; shift log for {activeDataset.label}
              </p>
            </div>
          </div>

          {/* Segmented Calendar / List Switcher */}
          <div
            role="group"
            aria-label="Attendance display view"
            className="flex items-center rounded-full border border-border/80 bg-muted/40 p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode('CALENDAR')}
              aria-label="Calendar view"
              title="Calendar view"
              className={cn(
                'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                viewMode === 'CALENDAR'
                  ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300 ring-1 ring-sky-500/40 shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <CalendarDays className="size-3.5" />
              <span className="hidden sm:inline">Calendar</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('LIST')}
              aria-label="List view"
              title="List view"
              className={cn(
                'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                viewMode === 'LIST'
                  ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300 ring-1 ring-sky-500/40 shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <ListIcon className="size-3.5" />
              <span className="hidden sm:inline">List</span>
            </button>
          </div>
        </div>

        {/* Monthly Stats Strip */}
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 text-center">
          <div className="rounded-lg bg-emerald-500/10 px-2 py-1.5">
            <span className="block text-sm font-bold text-emerald-700 dark:text-emerald-300">
              {activeDataset.stats.presentDays}
            </span>
            <span className="block text-[10px] text-muted-foreground">Present</span>
          </div>
          <div className="rounded-lg bg-amber-500/10 px-2 py-1.5">
            <span className="block text-sm font-bold text-amber-700 dark:text-amber-300">
              {activeDataset.stats.halfDays}
            </span>
            <span className="block text-[10px] text-muted-foreground">Half Day</span>
          </div>
          <div className="rounded-lg bg-violet-500/10 px-2 py-1.5">
            <span className="block text-sm font-bold text-violet-700 dark:text-violet-300">
              {activeDataset.stats.leaveDays}
            </span>
            <span className="block text-[10px] text-muted-foreground">Leave</span>
          </div>
          <div className="rounded-lg bg-rose-500/10 px-2 py-1.5">
            <span className="block text-sm font-bold text-rose-700 dark:text-rose-300">
              {activeDataset.stats.absentDays}
            </span>
            <span className="block text-[10px] text-muted-foreground">Absent</span>
          </div>
          <div className="col-span-4 sm:col-span-1 rounded-lg bg-indigo-500/10 px-2 py-1.5">
            <span className="block text-sm font-bold text-indigo-700 dark:text-indigo-300 font-mono">
              {formatWorkedDuration(activeDataset.stats.totalWorkedMinutes) || '0m'}
            </span>
            <span className="block text-[10px] text-muted-foreground">Net Hours</span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-4 flex-1 flex flex-col">
        {/* Month Navigation Bar (< December 2026 >) */}
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => navigateMonth(-1)}
            disabled={isLoadingMonth}
            aria-label="Previous month"
            className="size-9 rounded-full border-border/80 bg-muted/40 hover:bg-muted text-sky-600 dark:text-sky-400 cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </Button>

          <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-foreground">
            <span>{activeDataset.label}</span>
            {isLoadingMonth && <Loader2 className="size-3.5 animate-spin text-primary" />}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => navigateMonth(1)}
            disabled={isLoadingMonth || selectedMonthKey >= maxAllowedMonthKey}
            aria-label="Next month"
            className="size-9 rounded-full border-border/80 bg-muted/40 hover:bg-muted text-sky-600 dark:text-sky-400 cursor-pointer disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>

        {viewMode === 'CALENDAR' ? (
          <div className="space-y-4">
            {/* Rounded Calendar Matrix Container */}
            <div className="rounded-2xl border border-border/75 bg-muted/20 dark:bg-zinc-950/60 p-3 sm:p-4 space-y-3">
              {/* Monday-first Weekday Headers */}
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center">
                {MONDAY_FIRST_WEEKDAYS.map((dayName) => (
                  <span
                    key={dayName}
                    className="text-[11px] font-semibold text-muted-foreground py-1"
                  >
                    {dayName}
                  </span>
                ))}
              </div>

              {/* 7-Column Square Day Grid */}
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                {calendarCells.map((cell) => {
                  if (cell.kind === 'EMPTY') {
                    return <div key={cell.key} aria-hidden="true" className="h-10 sm:h-11" />;
                  }

                  const isSelected = cell.dateStr === selectedDateStr;
                  const state = cell.visualState || 'NONE';

                  let tileColorClass =
                    'bg-card/85 border-border/70 text-foreground/85 hover:bg-muted/60';
                  if (state === 'PRESENT') {
                    tileColorClass =
                      'bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/30';
                  } else if (state === 'ABSENT') {
                    tileColorClass =
                      'bg-rose-500/20 border-rose-500/45 text-rose-700 dark:text-rose-300 hover:bg-rose-500/30';
                  } else if (state === 'LEAVE') {
                    tileColorClass =
                      'bg-violet-500/20 border-violet-500/45 text-violet-700 dark:text-violet-300 hover:bg-violet-500/30';
                  } else if (state === 'PENDING_LEAVE') {
                    tileColorClass =
                      'bg-violet-500/10 border-dashed border-violet-400/60 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20';
                  } else if (state === 'HALF_DAY') {
                    tileColorClass =
                      'bg-amber-500/20 border-amber-500/45 text-amber-700 dark:text-amber-300 hover:bg-amber-500/30';
                  } else if (cell.isToday) {
                    tileColorClass =
                      'bg-sky-500/15 border-sky-500 text-sky-600 dark:text-sky-300 hover:bg-sky-500/25';
                  }

                  return (
                    <button
                      key={cell.key}
                      type="button"
                      onClick={() => cell.dateStr && setSelectedDateStr(cell.dateStr)}
                      aria-label={`${cell.dateStr}${state !== 'NONE' ? ` (${state.toLowerCase().replace('_', ' ')})` : ''}`}
                      className={cn(
                        'relative h-10 sm:h-11 rounded-xl border font-mono text-xs sm:text-sm font-bold flex items-center justify-center transition-all cursor-pointer select-none',
                        tileColorClass,
                        cell.isToday && 'ring-2 ring-sky-500 ring-offset-1 ring-offset-background',
                        isSelected && !cell.isToday && 'ring-2 ring-primary/80 ring-offset-1 ring-offset-background'
                      )}
                    >
                      <span>{cell.dayNumber}</span>
                      {cell.isLate && (
                        <span
                          title={`Late check-in (+${cell.record?.lateMinutes || 0}m)`}
                          className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-400"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Clean Color Legend inside Calendar Card */}
              <div className="pt-3 mt-1 border-t border-border/50 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full border-2 border-sky-500 inline-block" />
                  <span>Today</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-emerald-500 inline-block" />
                  <span>Present</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-rose-500 inline-block" />
                  <span>Absent</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-violet-500 inline-block" />
                  <span>On Leave</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-amber-400 inline-block" />
                  <span>Half Day</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="size-3 text-amber-400" />
                  <span>Late</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm border border-dashed border-violet-400 inline-block" />
                  <span>Pending Leave</span>
                </span>
              </div>
            </div>

            {/* Selected Day Inspection Panel */}
            {selectedCell && (
              <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-foreground">
                      {selectedDateHuman}
                    </span>
                    {selectedCell.record ? (
                      renderStatusBadge(
                        selectedCell.record.status,
                        Boolean(selectedCell.record.checkOutTime),
                        Boolean(
                          selectedCell.record.lunchOutTime &&
                            !selectedCell.record.lunchInTime &&
                            !selectedCell.record.checkOutTime
                        )
                      )
                    ) : selectedCell.visualState === 'LEAVE' ? (
                      <Badge className="bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 font-semibold text-xs">
                        Approved Leave
                      </Badge>
                    ) : selectedCell.visualState === 'PENDING_LEAVE' ? (
                      <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold text-xs">
                        Leave Pending Owner Review
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs text-muted-foreground">
                        {selectedCell.isFuture ? 'Upcoming' : 'No Entry'}
                      </Badge>
                    )}

                    {selectedCell.isLate && selectedCell.record && (
                      <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        +{selectedCell.record.lateMinutes}m late
                      </span>
                    )}
                  </div>

                  {selectedCell.record ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground font-mono">
                      <span>In: {selectedCell.record.checkInTime || '—'}</span>
                      <span>
                        Lunch:{' '}
                        {selectedCell.record.lunchOutTime
                          ? `${selectedCell.record.lunchOutTime} → ${selectedCell.record.lunchInTime || 'Active'}`
                          : '—'}
                      </span>
                      <span>Out: {selectedCell.record.checkOutTime || '—'}</span>
                      {selectedCell.record.workedMinutes !== null && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                          Net {formatWorkedDuration(selectedCell.record.workedMinutes)}
                        </span>
                      )}
                    </div>
                  ) : selectedCell.leaveRequest ? (
                    <p className="text-xs text-muted-foreground">
                      {selectedCell.leaveRequest.leaveTypeLabel}: &ldquo;{selectedCell.leaveRequest.reason}&rdquo;
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      {selectedCell.dateStr && selectedCell.dateStr >= todayIST
                        ? 'No attendance or leave recorded for this date yet.'
                        : 'No attendance punch recorded on this date.'}
                    </p>
                  )}
                </div>

                {canApplyLeave &&
                  onApplyLeaveForDate &&
                  selectedCell.dateStr &&
                  selectedCell.dateStr >= todayIST &&
                  selectedCell.visualState !== 'LEAVE' &&
                  selectedCell.visualState !== 'PENDING_LEAVE' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onApplyLeaveForDate(selectedCell.dateStr!)}
                      className="h-8 rounded-lg text-xs font-semibold gap-1.5 shrink-0 cursor-pointer"
                    >
                      <CalendarPlus className="size-3.5 text-primary" />
                      <span>Apply Leave</span>
                    </Button>
                  )}
              </div>
            )}
          </div>
        ) : activeDataset.records.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2 rounded-2xl border border-dashed border-border/60 bg-muted/10">
            <CalendarIcon className="size-8 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground">
              No attendance entries for {activeDataset.label}
            </p>
            <p className="text-xs text-muted-foreground">
              Daily morning check-in, lunch, and night check-out logs appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/50 max-h-[28rem] overflow-y-auto rounded-2xl border border-border/60">
            {activeDataset.records.map((record) => {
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
                      {renderStatusBadge(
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
  );
}

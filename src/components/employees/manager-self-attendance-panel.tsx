'use client';

import { useState, useTransition } from 'react';
import {
  LogIn,
  LogOut,
  Utensils,
  Coffee,
  CalendarPlus,
  Loader2,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  markSelfCheckInAction,
  markSelfLunchOutAction,
  markSelfLunchInAction,
  markSelfCheckOutAction,
  type MonthlyAttendanceDatasetResult,
} from '@/lib/attendance/self-actions';
import {
  applyForLeaveAction,
  type LeaveRequestSummaryItem,
} from '@/lib/attendance/leave-actions';
import { MonthlyAttendanceCalendar } from '@/components/attendance/monthly-attendance-calendar';
import type {
  StaffDashboardAttendanceRecord,
  StaffLeaveRequestItem,
} from '@/lib/reports/staff-dashboard-service';
import { formatWorkedDuration } from '@/lib/attendance/self-utils';
import { getLeaveTypeLabel } from '@/lib/attendance/leave-utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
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

interface ManagerSelfAttendancePanelProps {
  todayIST: string;
  todayRecord: StaffDashboardAttendanceRecord | null;
  currentMonth: MonthlyAttendanceDatasetResult;
  previousMonth: MonthlyAttendanceDatasetResult;
  leaveRequests: LeaveRequestSummaryItem[];
  onRefresh: () => void;
}

export function ManagerSelfAttendancePanel({
  todayIST,
  todayRecord,
  currentMonth,
  previousMonth,
  leaveRequests,
  onRefresh,
}: ManagerSelfAttendancePanelProps) {
  const [isPending, startTransition] = useTransition();
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<'CASUAL' | 'SICK' | 'EMERGENCY' | 'UNPAID'>('CASUAL');
  const [startDate, setStartDate] = useState(todayIST);
  const [endDate, setEndDate] = useState(todayIST);
  const [reason, setReason] = useState('');

  const hasCheckedIn = !!todayRecord?.checkInIso;
  const hasLunchOut = !!todayRecord?.lunchOutIso;
  const hasLunchIn = !!todayRecord?.lunchInIso;
  const hasCheckedOut = !!todayRecord?.checkOutIso;

  const runPunch = (
    action: () => Promise<{ success: boolean; message?: string; error?: string }>,
    fallbackMsg: string
  ) => {
    startTransition(async () => {
      const res = await action();
      if (res.success) {
        toast.success(res.message || fallbackMsg);
        onRefresh();
      } else {
        toast.error(res.error || 'Action failed.');
      }
    });
  };

  const handleOpenLeaveForDate = (dateStr: string) => {
    setStartDate(dateStr < todayIST ? todayIST : dateStr);
    setEndDate(dateStr < todayIST ? todayIST : dateStr);
    setLeaveDialogOpen(true);
  };

  const handleSubmitLeave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await applyForLeaveAction({
        leaveType,
        startDate,
        endDate,
        reason,
      });
      if (res.success) {
        toast.success(res.message || 'Leave request sent to Owner.');
        setLeaveDialogOpen(false);
        setReason('');
        onRefresh();
      } else {
        toast.error(res.error || 'Failed to apply for leave.');
      }
    });
  };

  const calendarLeaves: StaffLeaveRequestItem[] = leaveRequests.map((l) => ({
    id: l.id,
    leaveType: l.leaveType,
    leaveTypeLabel: getLeaveTypeLabel(l.leaveType),
    startDateStr: l.startDateStr,
    endDateStr: l.endDateStr,
    dateRangeLabel:
      l.endDateStr !== l.startDateStr
        ? `${l.startDateStr} to ${l.endDateStr}`
        : l.startDateStr,
    totalDays: l.totalDays,
    reason: l.reason,
    status: l.status as StaffLeaveRequestItem['status'],
    reviewedByName: l.reviewedByName,
    reviewedAtIso: null,
    reviewNote: l.reviewNote,
    createdAtIso: l.createdAtIso,
  }));

  return (
    <div className="space-y-4">
      {/* Today's Self Punch Card */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-4 text-primary" />
              My Attendance (Today — {todayIST})
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Server-time punches recorded as Marked By: <strong>Self</strong>. Managers cannot manually edit their own attendance.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 shrink-0"
            onClick={() => handleOpenLeaveForDate(todayIST)}
          >
            <CalendarPlus className="size-4" />
            Apply for Leave
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border bg-muted/20 p-2.5">
              <span className="text-muted-foreground block">Check-In</span>
              <span className="font-mono font-semibold text-sm">
                {todayRecord?.checkInTime ?? '—'}
              </span>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2.5">
              <span className="text-muted-foreground block">Lunch Start</span>
              <span className="font-mono font-semibold text-sm">
                {todayRecord?.lunchOutTime ?? '—'}
              </span>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2.5">
              <span className="text-muted-foreground block">Lunch End</span>
              <span className="font-mono font-semibold text-sm">
                {todayRecord?.lunchInTime ?? '—'}
              </span>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2.5">
              <span className="text-muted-foreground block">Check-Out</span>
              <span className="font-mono font-semibold text-sm">
                {todayRecord?.checkOutTime ?? '—'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={isPending || hasCheckedIn}
              onClick={() => runPunch(() => markSelfCheckInAction(), 'Check-in recorded.')}
              className="gap-1.5"
            >
              {isPending && !hasCheckedIn ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <LogIn className="size-3.5" />
              )}
              Check In
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isPending || !hasCheckedIn || hasLunchOut || hasCheckedOut}
              onClick={() => runPunch(() => markSelfLunchOutAction(), 'Lunch break started.')}
              className="gap-1.5"
            >
              <Coffee className="size-3.5" />
              Lunch Start
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isPending || !hasLunchOut || hasLunchIn || hasCheckedOut}
              onClick={() => runPunch(() => markSelfLunchInAction(), 'Returned from lunch.')}
              className="gap-1.5"
            >
              <Utensils className="size-3.5" />
              Lunch End
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={isPending || !hasCheckedIn || hasCheckedOut}
              onClick={() => runPunch(() => markSelfCheckOutAction(), 'Check-out recorded.')}
              className="gap-1.5"
            >
              <LogOut className="size-3.5" />
              Check Out
            </Button>

            {todayRecord && (todayRecord.workedMinutes !== null || todayRecord.lunchMinutes > 0) && (
              <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
                <span>
                  Lunch: <strong className="font-mono text-foreground">{formatWorkedDuration(todayRecord.lunchMinutes)}</strong>
                </span>
                {todayRecord.workedMinutes !== null && (
                  <span>
                    Work: <strong className="font-mono text-foreground">{formatWorkedDuration(todayRecord.workedMinutes)}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* My Leave Requests */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">My Leave Requests</CardTitle>
          <CardDescription className="text-xs">
            Leave requests are sent to the Owner for approval.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {leaveRequests.length === 0 ? (
            <p className="text-xs text-muted-foreground py-3">
              No leave requests submitted yet.
            </p>
          ) : (
            <div className="space-y-2">
              {leaveRequests.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <p className="font-medium text-foreground">
                      {l.leaveType} • {l.startDateStr}
                      {l.endDateStr !== l.startDateStr ? ` → ${l.endDateStr}` : ''} ({l.totalDays}{' '}
                      {l.totalDays === 1 ? 'day' : 'days'})
                    </p>
                    <p className="text-muted-foreground">{l.reason}</p>
                    {l.reviewNote && (
                      <p className="text-[11px] text-muted-foreground italic">
                        Owner note: {l.reviewNote}
                      </p>
                    )}
                  </div>
                  <Badge
                    className={
                      l.status === 'APPROVED'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : l.status === 'DISAPPROVED'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                    }
                  >
                    {l.status === 'DISAPPROVED' ? 'Rejected' : l.status === 'APPROVED' ? 'Approved' : 'Pending'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Monthly Calendar */}
      <MonthlyAttendanceCalendar
        todayIST={todayIST}
        currentMonth={{
          label: currentMonth.label,
          stats: currentMonth.stats,
          records: currentMonth.records,
        }}
        previousMonth={{
          label: previousMonth.label,
          stats: previousMonth.stats,
          records: previousMonth.records,
        }}
        leaveRequests={calendarLeaves}
        onApplyLeaveForDate={handleOpenLeaveForDate}
        canApplyLeave
      />

      {/* Apply for Leave Dialog */}
      <Dialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Apply for Leave</DialogTitle>
            <DialogDescription className="text-xs">
              Your leave request will be sent to the Owner for approval.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitLeave} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="mgr-leave-type" className="text-xs">Leave Type</Label>
              <Select
                value={leaveType}
                onValueChange={(v) =>
                  setLeaveType((v as 'CASUAL' | 'SICK' | 'EMERGENCY' | 'UNPAID') || 'CASUAL')
                }
              >
                <SelectTrigger id="mgr-leave-type" className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASUAL">Casual Leave</SelectItem>
                  <SelectItem value="SICK">Sick Leave</SelectItem>
                  <SelectItem value="EMERGENCY">Emergency Leave</SelectItem>
                  <SelectItem value="UNPAID">Unpaid Leave</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mgr-leave-start" className="text-xs">Start Date</Label>
                <Input
                  id="mgr-leave-start"
                  type="date"
                  min={todayIST}
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (endDate < e.target.value) setEndDate(e.target.value);
                  }}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mgr-leave-end" className="text-xs">End Date</Label>
                <Input
                  id="mgr-leave-end"
                  type="date"
                  min={startDate || todayIST}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mgr-leave-reason" className="text-xs">Reason</Label>
              <Textarea
                id="mgr-leave-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Brief reason for your leave request..."
                required
                minLength={5}
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLeaveDialogOpen(false)}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending || reason.trim().length < 5}>
                {isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                Submit Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

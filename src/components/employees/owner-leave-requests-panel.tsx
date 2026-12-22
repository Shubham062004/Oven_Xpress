'use client';

import { useState, useTransition } from 'react';
import { CalendarDays, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  reviewLeaveRequestAction,
  type LeaveRequestSummaryItem,
} from '@/lib/attendance/leave-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

interface OwnerLeaveRequestsPanelProps {
  initialRequests: LeaveRequestSummaryItem[];
}

export function OwnerLeaveRequestsPanel({
  initialRequests,
}: OwnerLeaveRequestsPanelProps) {
  const [requests, setRequests] = useState<LeaveRequestSummaryItem[]>(initialRequests);
  const [isPending, startTransition] = useTransition();
  const [activeId, setActiveId] = useState<string | null>(null);

  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;

  const handleDecision = (id: string, decision: 'APPROVED' | 'DISAPPROVED') => {
    setActiveId(id);
    startTransition(async () => {
      const res = await reviewLeaveRequestAction({
        leaveRequestId: id,
        decision,
      });
      setActiveId(null);
      if (res.success) {
        toast.success(res.message || `Leave request ${decision.toLowerCase()}.`);
        setRequests((prev) =>
          prev.map((r) => (r.id === id ? { ...r, status: decision } : r))
        );
      } else {
        toast.error(res.error || 'Failed to update leave request.');
      }
    });
  };

  if (requests.length === 0) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="size-4 text-primary" />
            Leave Requests
            {pendingCount > 0 && (
              <Badge variant="destructive" className="text-[11px] px-1.5 py-0">
                {pendingCount} Pending
              </Badge>
            )}
          </CardTitle>
          <CardDescription className="text-xs mt-0.5">
            Approve or reject manager and staff leave applications.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {requests.slice(0, 12).map((req) => (
          <div
            key={req.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm text-foreground">
                  {req.employeeName}
                </span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {req.employeeCode}
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {req.userRole === 'MANAGER' ? 'Branch Manager' : req.designation}
                </Badge>
                <span className="text-muted-foreground">{req.branchName}</span>
              </div>
              <p className="text-muted-foreground">
                <strong className="text-foreground">{req.leaveType}</strong> •{' '}
                {req.startDateStr}
                {req.endDateStr !== req.startDateStr ? ` → ${req.endDateStr}` : ''} ({req.totalDays}{' '}
                {req.totalDays === 1 ? 'day' : 'days'}) — &ldquo;{req.reason}&rdquo;
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {req.status === 'PENDING' ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                    disabled={isPending && activeId === req.id}
                    onClick={() => handleDecision(req.id, 'APPROVED')}
                  >
                    {isPending && activeId === req.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="size-3.5" />
                    )}
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 border-destructive/40 text-destructive hover:bg-destructive/10"
                    disabled={isPending && activeId === req.id}
                    onClick={() => handleDecision(req.id, 'DISAPPROVED')}
                  >
                    <XCircle className="size-3.5" />
                    Reject
                  </Button>
                </>
              ) : (
                <Badge
                  className={
                    req.status === 'APPROVED'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                  }
                >
                  {req.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                </Badge>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

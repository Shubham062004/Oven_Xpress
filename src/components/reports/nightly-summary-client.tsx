'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  MessageSquare,
  Send,
  Settings,
  TrendingUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils/currency';
import {
  refreshNightlyOverviewAction,
  triggerManualNightlySummaryAction,
} from '@/lib/reports/nightly-actions';
import type { BranchNightlySummaryData } from '@/lib/reports/nightly-summary-core';
import type { NightlyRunRecordView } from '@/lib/reports/nightly-summary-service';
import { toast } from 'sonner';

interface NightlyOverviewInitialData {
  targetDateIST: string;
  enabled: boolean;
  scheduleTime: string;
  configuredEmail: string;
  configuredPhone: string;
  branches: Array<{ id: string; name: string; code: string }>;
  livePreviews: BranchNightlySummaryData[];
  recentRuns: NightlyRunRecordView[];
}

export function NightlySummaryClient({
  initialData,
}: {
  initialData: NightlyOverviewInitialData;
}) {
  const [overview, setOverview] = useState(initialData);
  const [selectedDate, setSelectedDate] = useState(initialData.targetDateIST);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all');
  const [isSending, startSendTransition] = useTransition();
  const [isLoadingDate, startDateTransition] = useTransition();

  function handleDateChange(nextDate: string) {
    setSelectedDate(nextDate);
    if (!nextDate) return;
    startDateTransition(async () => {
      const updated = await refreshNightlyOverviewAction(nextDate);
      setOverview(updated);
    });
  }

  function handleSendNow() {
    startSendTransition(async () => {
      const res = await triggerManualNightlySummaryAction({
        reportDateIST: selectedDate,
        branchId: selectedBranchId,
      });
      if (!res.success || !res.result) {
        toast.error(res.error || 'Failed to send nightly closing summary.');
        return;
      }

      if (res.result.errors.length > 0 && res.result.branchesSent === 0) {
        toast.error(res.result.errors[0]);
      } else if (res.result.errors.length > 0) {
        toast.warning(
          `Digest dispatched with warnings (${res.result.branchesSent} branch(es)): ${res.result.errors[0]}`
        );
      } else {
        toast.success(
          `Nightly summary sent for ${res.result.reportDateIST} (${res.result.branchesSent} branch(es)).`
        );
      }

      const refreshed = await refreshNightlyOverviewAction(selectedDate);
      setOverview(refreshed);
    });
  }

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Nightly Owner Executive Summary
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Automated closing report dispatched via Email &amp; WhatsApp at {overview.scheduleTime} IST.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/owner/settings"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card hover:bg-muted/50 text-xs font-semibold transition-colors"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Configure Schedule &amp; Recipients</span>
          </Link>

          <Button
            onClick={handleSendNow}
            disabled={isSending}
            className="gap-2 cursor-pointer"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>Send Now</span>
          </Button>
        </div>
      </div>

      {/* Configuration & Controls Strip */}
      <Card className="p-4 border border-border/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <Badge variant={overview.enabled ? 'default' : 'secondary'}>
            {overview.enabled ? 'Auto-Schedule: ON' : 'Auto-Schedule: OFF'}
          </Badge>
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Clock className="h-3.5 w-3.5 text-primary" />
            <span>{overview.scheduleTime} IST</span>
          </span>
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Mail className="h-3.5 w-3.5 text-primary" />
            <span>
              {overview.configuredEmail
                ? overview.configuredEmail
                : 'No EXECUTIVE_NOTIFICATION_EMAIL (falls back to your login email on manual Send)'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <MessageSquare className="h-3.5 w-3.5 text-primary" />
            <span>
              {overview.configuredPhone || 'No EXECUTIVE_NOTIFICATION_PHONE set'}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => handleDateChange(e.target.value)}
            className="h-9 w-40 text-xs"
            aria-label="Report date in IST"
          />
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Filter branch"
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
          >
            <option value="all">All Active Branches</option>
            {overview.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>
          {isLoadingDate && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      </Card>

      {/* Live Preview Cards per Branch */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {overview.livePreviews
          .filter((p) => selectedBranchId === 'all' || p.branchId === selectedBranchId)
          .map((preview) => (
            <Card key={preview.branchId} className="p-5 border border-border/70 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    {preview.branchName} ({preview.branchCode})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Digest preview for {preview.reportDateIST}
                  </p>
                </div>
                <Badge variant="outline" className="gap-1">
                  <TrendingUp className="h-3 w-3 text-primary" />
                  <span>{formatCurrency(preview.sales.netRevenue)} Net</span>
                </Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Orders</div>
                  <div className="font-bold text-sm mt-0.5">
                    {preview.sales.completedOrders} / {preview.sales.totalOrders}
                  </div>
                </div>
                <div className="rounded-xl bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Cancelled</div>
                  <div className="font-bold text-sm mt-0.5 text-destructive">
                    {preview.sales.cancelledOrders}
                  </div>
                </div>
                <div className="rounded-xl bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Discounts</div>
                  <div className="font-bold text-sm mt-0.5">
                    {formatCurrency(preview.sales.discounts)}
                  </div>
                </div>
                <div className="rounded-xl bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Low / OOS</div>
                  <div className="font-bold text-sm mt-0.5">
                    {preview.inventory.lowStockCount + preview.inventory.outOfStockCount} items
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">Top Selling Items</p>
                  {preview.topItems.length === 0 ? (
                    <p className="text-muted-foreground">No items sold yet.</p>
                  ) : (
                    <ul className="space-y-0.5 text-muted-foreground">
                      {preview.topItems.map((item) => (
                        <li key={item.name} className="flex justify-between gap-2">
                          <span className="truncate">{item.name}</span>
                          <span className="font-semibold text-foreground">
                            x{item.quantitySold} ({formatCurrency(item.netSales)})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-1">
                  <p className="font-semibold text-foreground">Tender &amp; Ops</p>
                  <ul className="space-y-0.5 text-muted-foreground">
                    {preview.tenders.map((t) => (
                      <li key={t.method} className="flex justify-between gap-2">
                        <span>{t.method}</span>
                        <span className="font-semibold text-foreground">
                          {formatCurrency(t.amount)} ({t.count})
                        </span>
                      </li>
                    ))}
                    <li className="flex justify-between gap-2 pt-1 border-t border-border/50">
                      <span>Wastage Events</span>
                      <span className="font-semibold text-foreground">
                        {preview.wastage.totalEvents} ({preview.wastage.totalQuantity} units)
                      </span>
                    </li>
                    <li className="flex justify-between gap-2">
                      <span>Staff Present / Late</span>
                      <span className="font-semibold text-foreground">
                        {preview.attendance.presentCount} / {preview.attendance.lateArrivalsCount} late
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </Card>
          ))}
      </div>

      {/* Delivery Run Log */}
      <Card className="p-5 border border-border/70 space-y-3">
        <h2 className="text-base font-bold text-foreground">Recent Dispatch Runs</h2>
        {overview.recentRuns.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4">
            No nightly summary dispatches recorded yet. Use &ldquo;Send Now&rdquo; to test delivery cleanly.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-border/60 text-muted-foreground">
                  <th className="py-2 pr-3">Date (IST)</th>
                  <th className="py-2 pr-3">Branch</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Channels</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Attempts</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {overview.recentRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{run.reportDateIST}</td>
                    <td className="py-2.5 pr-3">
                      {run.branchName} ({run.branchCode})
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={
                          run.status === 'SENT'
                            ? 'default'
                            : run.status === 'FAILED'
                              ? 'destructive'
                              : 'secondary'
                        }
                        className="gap-1"
                      >
                        {run.status === 'SENT' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        <span>{run.status}</span>
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {[
                        run.emailSent ? `Email (${run.recipientEmail || 'sent'})` : null,
                        run.whatsappSent ? `WhatsApp (${run.recipientPhone || 'sent'})` : null,
                      ]
                        .filter(Boolean)
                        .join(' + ') || 'None'}
                    </td>
                    <td className="py-2.5 pr-3">{run.triggeredBy}</td>
                    <td className="py-2.5 pr-3">{run.attempts}</td>
                    <td className="py-2.5 text-muted-foreground max-w-xs truncate">
                      {run.lastError || (run.sentAt ? `Sent at ${new Date(run.sentAt).toLocaleString('en-IN')}` : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

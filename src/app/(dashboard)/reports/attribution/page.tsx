import type { Metadata } from 'next';
import Link from 'next/link';
import { QrCode, TrendingUp } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { getCampaignAttributionReport } from '@/lib/marketing/attribution-service';
import { getCheckoutNudgeReportMetrics } from '@/lib/notifications/checkout-nudge-service';
import { formatCurrency } from '@/lib/utils/currency';
import { buttonVariants } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'QR & Campaign Attribution Report',
  description: 'Track orders and revenue originating from hostel posters and QR zone links.',
};

export default async function CampaignAttributionReportPage({
  searchParams,
}: {
  searchParams?: Promise<{ days?: string }>;
}) {
  const user = await requireRole(['OWNER', 'MANAGER']);
  const sp = searchParams ? await searchParams : undefined;
  const days = sp?.days === '7' ? 7 : sp?.days === '90' ? 90 : 30;

  let scopedBranchId: string | null = null;
  if (user.role === 'MANAGER') {
    const emp = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: { branchId: true },
    });
    scopedBranchId = emp?.branchId ?? null;
  }

  const [report, nudgeMetrics] = await Promise.all([
    getCampaignAttributionReport({
      days,
      branchId: scopedBranchId,
    }),
    getCheckoutNudgeReportMetrics({
      days,
      branchId: scopedBranchId,
    }),
  ]);

  const rolePrefix = user.role ? `/${user.role.toLowerCase()}` : '';

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black tracking-tight text-foreground flex items-center gap-2">
            <TrendingUp className="size-5 text-primary" />
            <span>QR &amp; Campus Campaign Attribution</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            Orders placed within 7 days of scanning a tagged hostel or campus QR poster.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {[7, 30, 90].map((d) => (
            <Link
              key={d}
              href={`${rolePrefix}/reports/attribution?days=${d}`}
              className={buttonVariants({
                variant: days === d ? 'default' : 'outline',
                size: 'sm',
                className: 'h-8 text-xs',
              })}
            >
              {d}d
            </Link>
          ))}
          <Link
            href={`${rolePrefix}/marketing/qr-posters`}
            className={buttonVariants({ variant: 'outline', size: 'sm', className: 'h-8 text-xs gap-1.5' })}
          >
            <QrCode className="size-3.5" />
            <span>QR Poster Builder</span>
          </Link>
        </div>
      </div>

      {/* Abandoned Checkout Recovery Nudge Conversion Strip */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-foreground">
              Abandoned Checkout WhatsApp Recovery Nudges ({days}d)
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Single opted-in WhatsApp reminder after 30m idle (respecting 22:00–08:00 IST quiet hours &amp; 24h cap).
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
            {nudgeMetrics.conversionRatePct.toFixed(1)}% recovery rate
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg bg-muted/30 p-3">
            <div className="text-muted-foreground">Tracked Intents</div>
            <div className="text-lg font-black text-foreground mt-0.5">{nudgeMetrics.totalIntents}</div>
          </div>
          <div className="rounded-lg bg-muted/30 p-3">
            <div className="text-muted-foreground">Nudges Sent</div>
            <div className="text-lg font-black text-foreground mt-0.5">{nudgeMetrics.nudgesSent}</div>
          </div>
          <div className="rounded-lg bg-muted/30 p-3">
            <div className="text-muted-foreground">Converted After Nudge</div>
            <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
              {nudgeMetrics.convertedAfterNudge}
            </div>
          </div>
          <div className="rounded-lg bg-muted/30 p-3">
            <div className="text-muted-foreground">Recovered Cart Value</div>
            <div className="text-lg font-black text-foreground mt-0.5">
              {formatCurrency(nudgeMetrics.recoveredSubtotalInr)}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Attributed Orders ({days}d)</div>
          <div className="text-2xl font-black text-foreground mt-1">
            {report.totalAttributedOrders}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Attributed Revenue ({days}d)</div>
          <div className="text-2xl font-black text-foreground mt-1">
            {formatCurrency(report.totalAttributedRevenue)}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Active Campaigns / Zones</div>
          <div className="text-2xl font-black text-foreground mt-1">{report.rows.length}</div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        {report.rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-muted-foreground space-y-2">
            <p className="font-semibold text-foreground">No QR-attributed orders in this window yet.</p>
            <p>
              Print posters from the QR Poster Builder with `?utm_source=...&amp;utm_medium=qr&amp;utm_campaign=...&amp;zone=BH-4`.
            </p>
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-muted-foreground">
                <th className="py-3 px-4 font-semibold">Campaign</th>
                <th className="py-3 px-4 font-semibold">Campus Zone</th>
                <th className="py-3 px-4 font-semibold">Source / Medium</th>
                <th className="py-3 px-4 text-right font-semibold">Orders</th>
                <th className="py-3 px-4 text-right font-semibold">Completed</th>
                <th className="py-3 px-4 text-right font-semibold">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {report.rows.map((row) => (
                <tr key={row.key} className="hover:bg-muted/30">
                  <td className="py-3 px-4 font-mono font-bold text-foreground">
                    {row.utmCampaign}
                  </td>
                  <td className="py-3 px-4 font-semibold text-primary">{row.utmZone}</td>
                  <td className="py-3 px-4 text-muted-foreground">
                    {row.utmSource} / {row.utmMedium}
                  </td>
                  <td className="py-3 px-4 text-right font-bold">{row.orderCount}</td>
                  <td className="py-3 px-4 text-right">{row.completedCount}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold">
                    {formatCurrency(row.totalRevenue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

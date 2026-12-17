import type { Metadata } from 'next';
import Link from 'next/link';
import { Sparkles, Settings } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getOwnerLoyaltyLiabilityReport } from '@/lib/loyalty/loyalty-service';
import { formatCurrency } from '@/lib/utils/currency';
import { buttonVariants } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Loyalty & Points Liability Report',
  description: 'Outstanding customer loyalty points balance, rupee liability, redemptions, and referral stats.',
};

export default async function LoyaltyLiabilityReportPage() {
  const user = await requireRole(['OWNER', 'MANAGER']);
  const report = await getOwnerLoyaltyLiabilityReport();
  const rolePrefix = user.role ? `/${user.role.toLowerCase()}` : '';

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black tracking-tight text-foreground flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            <span>Loyalty Points &amp; Referral Liability</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            Track issued loyalty liability, redemptions, expirations, and campus referral conversions.
          </p>
        </div>

        <Link
          href={`${rolePrefix}/settings`}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'h-8 text-xs gap-1.5' })}
        >
          <Settings className="size-3.5" />
          <span>Configure Rates ({report.config.enabled ? 'Enabled' : 'Disabled'})</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Outstanding Points</div>
          <div className="text-2xl font-black text-foreground mt-1">
            {report.outstandingPoints.toLocaleString('en-IN')} pts
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            Across {report.accountsCount} customer wallets
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Estimated Point Liability</div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
            {formatCurrency(report.estimatedLiabilityInr)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            @ ₹{report.config.rupeePerPoint} per point ({report.config.maxRedeemPct}% order cap)
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Lifetime Earned / Redeemed</div>
          <div className="text-2xl font-black text-foreground mt-1">
            {report.lifetimeEarned} / {report.lifetimeRedeemed}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {report.config.expiryDays}-day expiration policy
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Referred Customers</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
            {report.totalReferrals}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            Reward: {report.config.referralBonusPoints} pts after 1st order
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/40 text-xs font-bold uppercase tracking-wider">
            Ledger Breakdown by Type
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/60 text-left text-muted-foreground">
                <th className="py-2.5 px-4 font-semibold">Transaction Type</th>
                <th className="py-2.5 px-4 text-right font-semibold">Entries</th>
                <th className="py-2.5 px-4 text-right font-semibold">Net Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {report.byType.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-muted-foreground">
                    No loyalty transactions recorded yet.
                  </td>
                </tr>
              ) : (
                report.byType.map((row) => (
                  <tr key={row.type}>
                    <td className="py-2.5 px-4 font-semibold">{row.type}</td>
                    <td className="py-2.5 px-4 text-right">{row.count}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold">
                      {row.sumPoints >= 0 ? `+${row.sumPoints}` : row.sumPoints}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/40 text-xs font-bold uppercase tracking-wider">
            Top Customer Balances
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/60 text-left text-muted-foreground">
                <th className="py-2.5 px-4 font-semibold">Customer</th>
                <th className="py-2.5 px-4 font-semibold">Ref Code</th>
                <th className="py-2.5 px-4 text-right font-semibold">Balance</th>
                <th className="py-2.5 px-4 text-right font-semibold">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {report.topHolders.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted-foreground">
                    No active customer point balances yet.
                  </td>
                </tr>
              ) : (
                report.topHolders.map((h, i) => (
                  <tr key={`${h.referralCode || i}`}>
                    <td className="py-2.5 px-4 font-semibold">{h.userName}</td>
                    <td className="py-2.5 px-4 font-mono text-muted-foreground">
                      {h.referralCode || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold">{h.pointsBalance} pts</td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {formatCurrency(h.rupeeValue)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

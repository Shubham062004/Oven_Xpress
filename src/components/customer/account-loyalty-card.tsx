'use client';

import { useState, useTransition } from 'react';
import { CheckCircle2, Copy, Gift, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils/currency';
import { claimReferralCodeAction } from '@/lib/loyalty/loyalty-actions';
import type { CustomerLoyaltySummary } from '@/lib/loyalty/loyalty-service';
import { toast } from 'sonner';

export function AccountLoyaltyCard({
  summary: initialSummary,
}: {
  summary: CustomerLoyaltySummary;
}) {
  const [summary, setSummary] = useState(initialSummary);
  const [referralInput, setReferralInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!summary.config.enabled) {
    return null;
  }

  function handleClaimReferral(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await claimReferralCodeAction(referralInput);
      if (!res.success) {
        setError(res.error || 'Unable to apply referral code.');
        return;
      }
      toast.success(`Referral code linked! Your friend earns ${summary.config.referralBonusPoints} pts after your first completed order.`);
      setSummary((prev) => ({
        ...prev,
        canClaimReferral: false,
        referredByCode: referralInput.trim().toUpperCase(),
      }));
      setReferralInput('');
    });
  }

  return (
    <section className="rounded-3xl border border-border/70 bg-card p-6 space-y-5 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/50 pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-primary">
            <Sparkles className="size-4" />
            <span>Oven Xpress Rewards</span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-3xl font-black text-foreground">
              {summary.pointsBalance} pts
            </span>
            <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              (&approx; {formatCurrency(summary.rupeeValue)} value)
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Earn {summary.config.pointsPer100Inr} pts per ₹100 completed order • Valid for {summary.config.expiryDays} days • Redeem min {summary.config.minRedeemPoints} pts at checkout.
          </p>
        </div>

        <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 text-xs space-y-1.5 shrink-0">
          <div className="font-bold text-foreground flex items-center gap-1.5">
            <Gift className="size-3.5 text-primary" />
            <span>Your Referral Code ({summary.config.referralBonusPoints} pts reward)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-black text-sm px-2.5 py-1 rounded-lg bg-background border border-border tracking-wider">
              {summary.referralCode}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(summary.referralCode);
                toast.success('Referral code copied!');
              }}
              className="h-8 text-xs gap-1"
            >
              <Copy className="size-3" />
              <span>Copy</span>
            </Button>
          </div>
        </div>
      </div>

      {summary.canClaimReferral ? (
        <form onSubmit={handleClaimReferral} className="space-y-2">
          <label htmlFor="claim-referral-input" className="text-xs font-semibold text-foreground block">
            Have a friend&apos;s referral code? (Apply before your first completed order)
          </label>
          <div className="flex items-center gap-2 max-w-md">
            <Input
              id="claim-referral-input"
              value={referralInput}
              onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
              placeholder="e.g. OXA7K2P9"
              className="h-9 text-xs font-mono uppercase"
            />
            <Button type="submit" size="sm" disabled={isPending} className="h-9 text-xs font-bold">
              {isPending ? <Loader2 className="size-3.5 animate-spin" /> : 'Apply'}
            </Button>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
      ) : summary.referredByCode ? (
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-3.5" />
          <span>Referral linked ({summary.referredByCode}) — rewards trigger after your first completed order.</span>
        </div>
      ) : null}

      {summary.recentTransactions.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Recent Points Activity
          </h3>
          <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-background/50">
            {summary.recentTransactions.slice(0, 6).map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">
                    {t.description || t.type}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {new Date(t.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    })}
                    {t.expiresAt && t.points > 0
                      ? ` • Expires ${new Date(t.expiresAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}`
                      : ''}
                  </p>
                </div>
                <span
                  className={`font-mono font-black shrink-0 ${
                    t.points >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {t.points >= 0 ? `+${t.points}` : t.points} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

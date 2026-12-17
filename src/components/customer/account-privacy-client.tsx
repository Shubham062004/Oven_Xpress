'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { setAnalyticsConsent } from '@/lib/analytics/events';
import {
  CONSENT_POLICY_VERSION,
  DPDP_CHOICE_STORAGE_KEY,
} from '@/lib/privacy/privacy-core';
import {
  deleteMyCustomerAccountAction,
  downloadCustomerPersonalDataAction,
  updateCustomerPrivacyConsentsAction,
} from '@/lib/privacy/privacy-actions';
import type { CustomerConsentSnapshot } from '@/lib/privacy/privacy-service';
import { toast } from 'sonner';

export function AccountPrivacyClient({
  initialSnapshot,
  userEmail,
}: {
  initialSnapshot: CustomerConsentSnapshot;
  userEmail: string;
}) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [analytics, setAnalytics] = useState(initialSnapshot.analyticsGranted);
  const [whatsappUpdates, setWhatsappUpdates] = useState(
    initialSnapshot.whatsappUpdatesGranted
  );
  const [marketing, setMarketing] = useState(initialSnapshot.marketingGranted);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [isSaving, startSaveTransition] = useTransition();
  const [isDownloading, startDownloadTransition] = useTransition();
  const [isDeleting, startDeleteTransition] = useTransition();

  function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    startSaveTransition(async () => {
      try {
        const res = await updateCustomerPrivacyConsentsAction({
          analytics,
          whatsappUpdates,
          marketing,
        });
        setSnapshot(res.snapshot);
        setAnalyticsConsent(analytics);
        try {
          window.localStorage.setItem(
            DPDP_CHOICE_STORAGE_KEY,
            JSON.stringify({
              essential: true,
              analytics,
              marketing,
              version: CONSENT_POLICY_VERSION,
              updatedAt: new Date().toISOString(),
            })
          );
          window.dispatchEvent(new Event('ox-dpdp-consent-updated'));
        } catch {
          // Ignore client storage failures
        }
        toast.success('Your DPDP privacy preferences have been saved.');
      } catch {
        toast.error('Failed to update privacy choices.');
      }
    });
  }

  function handleDownloadData() {
    startDownloadTransition(async () => {
      try {
        const res = await downloadCustomerPersonalDataAction();
        const blob = new Blob([res.jsonContent], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = res.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        toast.success('Your personal data archive (JSON) is downloading.');
      } catch {
        toast.error('Could not generate personal data archive.');
      }
    });
  }

  function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    startDeleteTransition(async () => {
      const res = await deleteMyCustomerAccountAction(deletePhrase);
      if (!res.success) {
        toast.error(res.error || 'Account anonymization could not be completed.');
        return;
      }
      toast.success('Your account personal details have been permanently anonymized.');
      router.push('/?privacyDeleted=1');
      router.refresh();
    });
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <Link
            href="/account"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary mb-2"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to My Account</span>
          </Link>
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            Privacy, Consent &amp; Personal Data
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage Digital Personal Data Protection (DPDP Act 2023) rights for {userEmail}.
          </p>
        </div>

        <Link
          href="/privacy"
          className="text-xs font-semibold text-primary hover:underline self-start sm:self-center"
        >
          Read Full Privacy Notice &rarr;
        </Link>
      </div>

      {/* 1. Consent Preferences */}
      <Card className="p-5 border border-border/70">
        <form onSubmit={handleSavePreferences} className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <span>Active Processing Consents</span>
            </h2>
            <Badge variant="outline" className="text-[11px]">
              Policy v{CONSENT_POLICY_VERSION}
            </Badge>
          </div>

          <div className="divide-y divide-border/50 text-xs">
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-foreground">Essential Operations</p>
                <p className="text-muted-foreground">
                  Session cookies, shopping cart, pickup codes, and order fulfillment.
                </p>
              </div>
              <Badge variant="secondary">Always Active</Badge>
            </div>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="font-semibold text-foreground">
                  Anonymized Funnel Analytics
                </p>
                <p className="text-muted-foreground">
                  Helps measure menu &amp; checkout speed without sending email, phone, or address PII.
                </p>
              </div>
              <input
                type="checkbox"
                checked={analytics}
                onChange={(e) => setAnalytics(e.target.checked)}
                className="size-4 accent-primary"
              />
            </label>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="font-semibold text-foreground">
                  WhatsApp Order Updates
                </p>
                <p className="text-muted-foreground">
                  Instant WhatsApp / SMS pings when your order is confirmed or ready at the Food Square counter.
                </p>
              </div>
              <input
                type="checkbox"
                checked={whatsappUpdates}
                onChange={(e) => setWhatsappUpdates(e.target.checked)}
                className="size-4 accent-primary"
              />
            </label>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="font-semibold text-foreground">
                  Campus Offers &amp; Promotions
                </p>
                <p className="text-muted-foreground">
                  Occasional announcements about campus festival deals and loyalty point reminders.
                </p>
              </div>
              <input
                type="checkbox"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
                className="size-4 accent-primary"
              />
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <Button type="submit" disabled={isSaving} className="gap-2 cursor-pointer">
              {isSaving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              <span>Save Privacy Preferences</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* 2. Right to Access / Data Export */}
      <Card className="p-5 border border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-foreground">Download My Personal Data</h2>
          <p className="text-xs text-muted-foreground">
            Export a structured JSON copy of your profile, saved addresses, {snapshot.stats.ordersCount} order(s),{' '}
            {snapshot.stats.reviewsCount} review(s), loyalty ledger, and consent timestamps.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={isDownloading}
          onClick={handleDownloadData}
          className="gap-2 shrink-0 cursor-pointer"
        >
          {isDownloading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          <span>Download JSON</span>
        </Button>
      </Card>

      {/* 3. Consent Audit Log */}
      {snapshot.recentLogs.length > 0 && (
        <Card className="p-5 border border-border/70 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Recent Consent History</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-border/60 text-muted-foreground">
                  <th className="py-2 pr-3">Purpose</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Granted</th>
                  <th className="py-2">Withdrawn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {snapshot.recentLogs.slice(0, 10).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 font-mono font-semibold">{log.purpose}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={log.withdrawnAt ? 'secondary' : 'default'}>
                        {log.withdrawnAt ? 'Withdrawn' : 'Active'}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">
                      {new Date(log.grantedAt).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2 text-muted-foreground">
                      {log.withdrawnAt
                        ? new Date(log.withdrawnAt).toLocaleString('en-IN')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 4. Right to Erasure / Account Anonymization */}
      <Card className="p-5 border border-destructive/40 bg-destructive/5 space-y-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="size-5 text-destructive shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-destructive">
              Delete &amp; Anonymize My Account
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              This permanently removes your name, email, phone number, addresses, active sessions, and wishlist.
              Historical order totals and GST tax invoices ({snapshot.stats.invoicesCount} invoice(s)) are retained in anonymized form to satisfy Indian statutory GST &amp; accounting retention laws.
            </p>
          </div>
        </div>

        <form onSubmit={handleDeleteAccount} className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <Input
            value={deletePhrase}
            onChange={(e) => setDeletePhrase(e.target.value)}
            placeholder="Type DELETE MY ACCOUNT to confirm"
            aria-label="Confirmation phrase DELETE MY ACCOUNT"
            className="text-xs bg-background"
          />
          <Button
            type="submit"
            variant="destructive"
            disabled={isDeleting || deletePhrase.trim().toUpperCase() !== 'DELETE MY ACCOUNT'}
            className="gap-2 shrink-0 cursor-pointer"
          >
            {isDeleting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Trash2 className="size-4" />
            )}
            <span>Delete My Account</span>
          </Button>
        </form>
      </Card>
    </div>
  );
}

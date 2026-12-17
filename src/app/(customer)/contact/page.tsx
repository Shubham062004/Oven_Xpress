import type { Metadata } from 'next';
import { connection } from 'next/server';
import Link from 'next/link';
import { Phone, MapPin, Clock, Mail, Bug, ShieldCheck } from 'lucide-react';
import { InfoPageShell } from '@/components/customer/info-page-shell';
import { getPublicBusinessInfoWithBuildStatus } from '@/lib/settings/business-info';
import { formatIndianPhone, toTelHref } from '@/lib/customer/branch-utils';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Contact Us',
  description:
    'Location, phone number, campus kitchen hours, and customer care details for Oven Xpress at Food Square LPU.',
};

export default async function ContactPage() {
  const { businessInfo, buildFallback } = await getPublicBusinessInfoWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  const displayPhone = businessInfo.supportPhone || '+91 80054 97014';
  const displayAddress =
    businessInfo.fullAddress ||
    'Food Square, Block 14 Food Court, Lovely Professional University, Phagwara, Punjab 144411';

  return (
    <InfoPageShell
      badge="Reach Out"
      title="Contact & Directions"
      subtitle="Need help with an order, bulk society catering, or pickup timing? Connect directly with our campus counter."
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <MapPin className="size-4 text-primary" />
            <span>Flagship Kitchen</span>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {businessInfo.brandName} — {displayAddress}
          </p>
          {businessInfo.legalName ? (
            <p className="text-[11px] text-muted-foreground">
              Operated by {businessInfo.legalName}
            </p>
          ) : null}
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Clock className="size-4 text-primary" />
            <span>Kitchen Hours (IST)</span>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Monday – Sunday: 11:00 AM – 11:00 PM IST
            <br />
            Average Pickup Ready Time: ~15 mins
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Phone className="size-4 text-primary" />
            <span>Order Desk Phone</span>
          </div>
          <a
            href={toTelHref(displayPhone)}
            className="text-primary font-bold hover:underline inline-block"
          >
            {formatIndianPhone(displayPhone)}
          </a>
          <p className="text-[11px] text-muted-foreground">Tap to call during kitchen hours</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Mail className="size-4 text-primary" />
            <span>Customer Support</span>
          </div>
          {businessInfo.supportEmail ? (
            <a
              href={`mailto:${businessInfo.supportEmail}`}
              className="text-foreground font-semibold hover:text-primary hover:underline block break-all"
            >
              {businessInfo.supportEmail}
            </a>
          ) : null}
          {businessInfo.fssai || businessInfo.gstin ? (
            <p className="text-[11px] text-muted-foreground inline-flex items-center gap-1 flex-wrap">
              <ShieldCheck className="size-3.5 text-emerald-600 shrink-0" />
              {[
                businessInfo.fssai ? `FSSAI: ${businessInfo.fssai}` : null,
                businessInfo.gstin ? `GSTIN: ${businessInfo.gstin}` : null,
              ]
                .filter(Boolean)
                .join(' • ')}
            </p>
          ) : null}
          <Link
            href="/report-bug"
            className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
          >
            <Bug className="size-3.5" />
            <span>Report a website bug or payment issue</span>
          </Link>
        </div>
      </div>
    </InfoPageShell>
  );
}

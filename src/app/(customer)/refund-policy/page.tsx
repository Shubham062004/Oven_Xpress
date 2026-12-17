import type { Metadata } from 'next';
import { connection } from 'next/server';
import Link from 'next/link';
import { InfoPageShell } from '@/components/customer/info-page-shell';
import { getPublicBusinessInfoWithBuildStatus } from '@/lib/settings/business-info';
import { formatIndianPhone, toTelHref } from '@/lib/customer/branch-utils';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Refund & Cancellation Policy',
  description:
    'Cancellation window before preparation, Razorpay/UPI refund processing timelines, and issue resolution at Oven Xpress.',
};

export default async function RefundPolicyPage() {
  const { businessInfo, buildFallback } = await getPublicBusinessInfoWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  const subtitleParts = [
    businessInfo.effectiveDate ? `Effective Date: ${businessInfo.effectiveDate}` : null,
    businessInfo.legalName || businessInfo.brandName,
    businessInfo.gstin ? `GSTIN: ${businessInfo.gstin}` : null,
  ].filter(Boolean);
  const displayPhone = businessInfo.supportPhone || '+91 80054 97014';

  return (
    <InfoPageShell
      badge="Refunds & Cancellations"
      title="Refund & Cancellation Policy"
      subtitle={subtitleParts.join(' • ')}
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">
          1. Self-Service Cancellation Before Kitchen Preparation
        </h2>
        <p className="text-muted-foreground">
          You may cancel an order directly from your live tracking page (<strong>/track/[orderNumber]</strong>) at no charge while the status is still <strong>Confirmed</strong> or <strong>Pending</strong>. Once the kitchen team taps <strong>Start Preparing</strong> and ingredients enter the oven, orders become non-cancellable.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">
          2. Prepaid Refund Timelines (UPI / Cards / Razorpay)
        </h2>
        <p className="text-muted-foreground">
          Approved refunds for cancelled prepaid orders or failed duplicate debits are automatically initiated back to the original UPI ID, bank account, or card via Razorpay. Most UPI refunds reflect within <strong>2–5 business days</strong> (up to 5–7 business days depending on your issuing bank).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">
          3. Missing, Wrong, or Quality Issues
        </h2>
        <p className="text-muted-foreground">
          If an item is missing or packed incorrectly upon Counter Pickup or Hostel Delivery, notify the Food Square counter team immediately or contact us within 2 hours of order completion with your Order ID and a photo. Eligible cases are resolved via priority replacement or credit/refund.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">
          4. Support &amp; Escalation Desk
        </h2>
        <p className="text-muted-foreground">
          Phone:{' '}
          <a href={toTelHref(displayPhone)} className="text-primary font-semibold hover:underline">
            {formatIndianPhone(displayPhone)}
          </a>
          {businessInfo.supportEmail ? (
            <>
              {' '}
              • Email:{' '}
              <a
                href={`mailto:${businessInfo.supportEmail}`}
                className="font-semibold text-primary hover:underline"
              >
                {businessInfo.supportEmail}
              </a>
            </>
          ) : null}
          {businessInfo.fssai ? (
            <>
              {' '}
              • FSSAI Lic. No.: <strong>{businessInfo.fssai}</strong>
            </>
          ) : null}{' '}
          •{' '}
          <Link href="/contact" className="text-primary font-semibold hover:underline">
            Contact Details
          </Link>
        </p>
      </section>
    </InfoPageShell>
  );
}

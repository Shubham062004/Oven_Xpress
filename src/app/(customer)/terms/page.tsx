import type { Metadata } from 'next';
import { connection } from 'next/server';
import { InfoPageShell } from '@/components/customer/info-page-shell';
import { getPublicBusinessInfoWithBuildStatus } from '@/lib/settings/business-info';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms governing online ordering, counter pickup, campus delivery, pricing, and cancellations at Oven Xpress.',
};

export default async function TermsOfServicePage() {
  const { businessInfo, buildFallback } = await getPublicBusinessInfoWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  const subtitleParts = [
    businessInfo.effectiveDate ? `Last Updated: ${businessInfo.effectiveDate}` : null,
    `Entity: ${businessInfo.legalName || businessInfo.brandName}`,
    businessInfo.gstin ? `GSTIN: ${businessInfo.gstin}` : null,
  ].filter(Boolean);

  return (
    <InfoPageShell
      badge="Terms & Conditions"
      title="Terms of Service"
      subtitle={subtitleParts.join(' • ')}
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">1. Ordering &amp; Acceptance</h2>
        <p className="text-muted-foreground">
          Orders placed on {businessInfo.brandName} are subject to item availability and operating kitchen hours (typically 11:00 AM – 11:00 PM IST at Food Square, LPU Phagwara). Once the kitchen marks an order as Preparing, bespoke oven items cannot be modified.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">2. Pricing, Taxes &amp; Fees</h2>
        <p className="text-muted-foreground">
          All menu prices are listed in Indian Rupees (INR ₹). Applicable GST (default 5%), packaging charges, and delivery charges (where campus hostel/block delivery is selected below the free-delivery threshold) are displayed transparently at cart and checkout before payment.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">3. Pickup &amp; Campus Delivery</h2>
        <p className="text-muted-foreground">
          For Pickup orders, please collect your box from the dedicated Food Square counter once the live tracker shows Ready. For Campus Delivery, provide an accurate hostel/block and room/gate contact number; couriers deliver within the defined branch service area.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">4. Cancellations &amp; Disputes</h2>
        <p className="text-muted-foreground">
          Orders may be cancelled prior to kitchen preparation start. Approved prepaid refunds are routed back to the original payment method within 5–7 business days via Razorpay.
          {businessInfo.jurisdictionCity ? (
            <> Governing jurisdiction: {businessInfo.jurisdictionCity}.</>
          ) : null}
        </p>
      </section>
    </InfoPageShell>
  );
}

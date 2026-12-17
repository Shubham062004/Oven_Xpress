import type { Metadata } from 'next';
import { connection } from 'next/server';
import { InfoPageShell } from '@/components/customer/info-page-shell';
import { getPublicBusinessInfoWithBuildStatus } from '@/lib/settings/business-info';
import { formatIndianPhone, toTelHref } from '@/lib/customer/branch-utils';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'How Oven Xpress collects, uses, and protects your account, order, and contact details.',
};

export default async function PrivacyPolicyPage() {
  const { businessInfo, buildFallback } = await getPublicBusinessInfoWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  const operatorLabel = businessInfo.legalName
    ? `${businessInfo.legalName} (${businessInfo.brandName})`
    : businessInfo.brandName;
  const subtitleParts = [
    businessInfo.effectiveDate ? `Effective Date: ${businessInfo.effectiveDate}` : null,
    `Operated by ${operatorLabel}`,
  ].filter(Boolean);
  const displayPhone = businessInfo.supportPhone || '+91 80054 97014';

  return (
    <InfoPageShell
      badge="Legal & Privacy"
      title="Privacy Policy"
      subtitle={subtitleParts.join(' • ')}
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">1. Information We Collect</h2>
        <p className="text-muted-foreground">
          When you place an order, create an account, or contact {operatorLabel}, we collect only information necessary to prepare and fulfill your order: your name, phone number, email address, saved campus hostel/block delivery addresses, order items, and payment transaction references (processed securely via Razorpay; we never store full card numbers).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">2. How We Use Your Information</h2>
        <p className="text-muted-foreground">
          We use your contact and order details solely to process food orders, notify you when counter pickup or hostel delivery is ready, validate promotional coupons, resolve support issues, and comply with tax and food-safety regulations in India.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">3. Cookies &amp; Session Storage</h2>
        <p className="text-muted-foreground">
          {businessInfo.brandName} uses strictly necessary HTTP-only session cookies (`ox_session`) for authenticated login, along with local storage and lightweight preference cookies (`ox_order_mode`, `ox_branch_slug`) to remember your active kitchen branch, selected Pickup/Delivery mode, and shopping cart across visits.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">4. Data Retention &amp; Your Rights</h2>
        <p className="text-muted-foreground">
          Under the Digital Personal Data Protection Act, 2023 (India), you may review, update, or request deletion of your personal profile data by{' '}
          {businessInfo.supportEmail ? (
            <>
              writing to our Grievance Officer at{' '}
              <a
                href={`mailto:${businessInfo.supportEmail}`}
                className="font-semibold text-primary hover:underline"
              >
                {businessInfo.supportEmail}
              </a>{' '}
              or{' '}
            </>
          ) : null}
          calling{' '}
          <a href={toTelHref(displayPhone)} className="font-semibold text-primary hover:underline">
            {formatIndianPhone(displayPhone)}
          </a>
          .
          {businessInfo.fullAddress ? (
            <> Registered office: {businessInfo.fullAddress}.</>
          ) : null}
        </p>
      </section>
    </InfoPageShell>
  );
}

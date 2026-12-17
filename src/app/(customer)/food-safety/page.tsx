import type { Metadata } from 'next';
import { connection } from 'next/server';
import { InfoPageShell } from '@/components/customer/info-page-shell';
import { getPublicBusinessInfoWithBuildStatus } from '@/lib/settings/business-info';
import { formatIndianPhone, toTelHref } from '@/lib/customer/branch-utils';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Food Safety & FSSAI Info',
  description:
    'Hygiene standards, allergen guidance, veg/non-veg/egg classification, and FSSAI registration information.',
};

export default async function FoodSafetyPage() {
  const { businessInfo, buildFallback } = await getPublicBusinessInfoWithBuildStatus();
  if (buildFallback && process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }

  const subtitleParts = [
    businessInfo.legalName ? `Legal Entity: ${businessInfo.legalName}` : null,
    businessInfo.fssai ? `FSSAI License No.: ${businessInfo.fssai}` : null,
    businessInfo.fullAddress || 'Food Square, LPU Phagwara',
  ].filter(Boolean);

  const contactItems = [
    businessInfo.fssai ? { label: 'FSSAI Registration / License', value: businessInfo.fssai } : null,
    businessInfo.gstin ? { label: 'GSTIN', value: businessInfo.gstin } : null,
    businessInfo.supportEmail ? { label: 'Quality Desk', value: businessInfo.supportEmail } : null,
  ].filter((x): x is { label: string; value: string } => Boolean(x));

  const displayPhone = businessInfo.supportPhone || '+91 80054 97014';

  return (
    <InfoPageShell
      badge="Hygiene & Compliance"
      title="Food Safety & FSSAI Information"
      subtitle={subtitleParts.join(' • ')}
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">
          1. 100% Beef-Free Kitchen Commitment
        </h2>
        <p className="text-muted-foreground">
          {businessInfo.brandName} operates an entirely beef-free kitchen. All non-vegetarian dishes clearly specify chicken or egg ingredients (such as Chicken Pepperoni and Crispy Chicken Zinger).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">2. Veg, Egg &amp; Non-Veg Legend</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
          <li>
            <strong>Green Square Dot (Pure Veg):</strong> Contains no meat, poultry, seafood, or egg.
          </li>
          <li>
            <strong>Brown Square Dot (Contains Egg):</strong> Vegetarian preparation containing egg ingredients (e.g., Classic Tiramisu Jar).
          </li>
          <li>
            <strong>Red Square Dot (Non-Veg):</strong> Contains chicken poultry.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">
          3. Allergen Disclaimer &amp; Cross-Contact Notice
        </h2>
        <p className="text-muted-foreground">
          Our kitchen handles wheat/gluten, dairy cheese, soy sauces, sesame buns, nuts, and egg desserts on shared baking decks and prep counters. While we maintain clean prep utensils between veg and non-veg stations, traces of allergens may remain. Please notify kitchen staff via order notes for severe allergies.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">4. Regulatory Contact</h2>
        <p className="text-muted-foreground">
          {contactItems.map((item) => (
            <span key={item.label}>
              {item.label}: <strong>{item.value}</strong> |{' '}
            </span>
          ))}
          <a href={toTelHref(displayPhone)} className="text-primary font-semibold hover:underline">
            {formatIndianPhone(displayPhone)}
          </a>
          .
        </p>
      </section>
    </InfoPageShell>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { InfoPageShell } from '@/components/customer/info-page-shell';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';

export const metadata: Metadata = {
  title: 'About Oven Xpress',
  description: 'Meet the Food Square LPU campus kitchen team behind Oven Xpress — built for fast between-class meals and campus hostel cravings.',
};

export default function AboutPage() {
  return (
    <InfoPageShell
      badge="Our Campus Story"
      title="About Oven Xpress"
      subtitle="Fresh stone-baked pizzas, loaded garlic breads, crispy burgers, and value student combos at Food Square, LPU."
    >
      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">Built for Lovely Professional University</h2>
        <p className="text-muted-foreground">
          Standing in long lunch queues between back-to-back lectures should never cost you your break. Oven Xpress at Food Square (LPU Phagwara) was designed from the ground up so students and faculty can pre-order pizzas, burgers, fries, and cold coffee directly from their phone, track live kitchen progress, and pick up their hot order at the counter in roughly 15 minutes.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-foreground">Fresh Preparation &amp; Fair Campus Pricing</h2>
        <p className="text-muted-foreground">
          From ₹89 Peri-Peri Fries and ₹119 Brownies to ₹199 Margherita Pizzas and ₹249 Solo Combos, every item is priced fairly for daily campus meals. Our kitchen uses verified veg, paneer, and chicken ingredients (100% beef-free), sealed eco-safe packaging, and transparent INR pricing.
        </p>
      </section>

      <div className="pt-2">
        <Link
          href={`/b/${DEFAULT_BRANCH_SLUG}/menu`}
          className="inline-flex items-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-sm"
        >
          Browse Food Square Menu
        </Link>
      </div>
    </InfoPageShell>
  );
}

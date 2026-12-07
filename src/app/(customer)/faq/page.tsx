import type { Metadata } from 'next';
import Link from 'next/link';
import { InfoPageShell } from '@/components/customer/info-page-shell';

export const metadata: Metadata = {
  title: 'Frequently Asked Questions',
  description: 'Answers about Pickup between classes, LPU hostel delivery, UPI/cash payments, and cancellations at Oven Xpress.',
};

const FAQS = [
  {
    q: 'How does Pickup between classes work?',
    a: 'Switch the header mode to Pickup, place your order, and follow the live order tracker (Confirmed → Preparing → Ready). When status turns Ready (~15 minutes), walk straight to the Xpress Pickup counter at Food Square without queuing to order.',
  },
  {
    q: 'Do you deliver to LPU Hostels and Academic Blocks?',
    a: 'Yes! Select Delivery mode in the header when ordering from Food Square or Law Gate kitchens. Enter your hostel/block and room number at checkout. Delivery fee, minimum order threshold, and estimated ~30-minute ETA are displayed clearly before you pay.',
  },
  {
    q: 'Do any dishes contain beef?',
    a: 'Never. Oven Xpress operates a strictly beef-free kitchen. All dishes carry FSSAI-style Veg (green), Contains Egg (brown), or Chicken Non-Veg (red) indicators and allergen tags.',
  },
  {
    q: 'What payment methods are accepted?',
    a: 'We accept UPI QR Code (GPay, PhonePe, Paytm), UPI apps, Cards & NetBanking via Razorpay, as well as Pay at Counter / Cash when enabled by the branch.',
  },
  {
    q: 'Can I cancel my order after placing it?',
    a: 'Yes, you can cancel directly from your order tracking page or My Orders before the kitchen begins preparing your food. Once Preparing starts, food cannot be cancelled.',
  },
  {
    q: 'How are taxes and packaging charges calculated?',
    a: 'Your Cart and Checkout always show a transparent whole-rupee breakdown: Subtotal, Discount (if any), Packaging Charge, Delivery Fee (for delivery mode only), and GST (default 5%).',
  },
];

export default function FaqPage() {
  return (
    <InfoPageShell
      badge="Help Center"
      title="Frequently Asked Questions"
      subtitle="Everything LPU students and guests ask about pickup timings, hostel delivery, dietary labels, and refunds."
    >
      <div className="space-y-4">
        {FAQS.map((item) => (
          <div key={item.q} className="rounded-2xl border border-border bg-card p-5 space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-foreground">{item.q}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl bg-muted/40 border border-border/60 p-4 text-xs text-muted-foreground">
        Still need assistance? Visit our{' '}
        <Link href="/contact" className="text-primary font-bold hover:underline">
          Contact page
        </Link>{' '}
        or call <a href="tel:+918005497014" className="text-foreground font-bold hover:underline">+91 80054 97014</a>.
      </div>
    </InfoPageShell>
  );
}

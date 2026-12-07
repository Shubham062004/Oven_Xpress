import type { Metadata } from 'next';
import Link from 'next/link';
import { Phone, MapPin, Clock, Mail, Bug } from 'lucide-react';
import { InfoPageShell } from '@/components/customer/info-page-shell';

export const metadata: Metadata = {
  title: 'Contact Us',
  description: 'Location, phone number, campus kitchen hours, and customer care details for Oven Xpress at Food Square LPU.',
};

export default function ContactPage() {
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
            Oven Xpress — Food Square, Block 14 Food Court<br />
            Lovely Professional University, Phagwara, Punjab 144411
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Clock className="size-4 text-primary" />
            <span>Kitchen Hours (IST)</span>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Monday – Sunday: 11:00 AM – 11:00 PM IST<br />
            Average Pickup Ready Time: ~15 mins
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Phone className="size-4 text-primary" />
            <span>Order Desk Phone</span>
          </div>
          <a
            href="tel:+918005497014"
            className="text-primary font-bold hover:underline inline-block"
          >
            +91 80054 97014
          </a>
          <p className="text-[11px] text-muted-foreground">Tap to call during kitchen hours</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <Mail className="size-4 text-primary" />
            <span>Email &amp; Support</span>
          </div>
          <p className="text-foreground font-semibold">[SUPPORT_EMAIL]</p>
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

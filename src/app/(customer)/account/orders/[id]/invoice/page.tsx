import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Receipt } from 'lucide-react';
import { requireAuthentication } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/prisma';
import { getPrintableInvoiceForOrder } from '@/lib/invoices/invoice-service';
import { PrintableGstInvoice } from '@/components/invoices/printable-gst-invoice';
import { getSetting } from '@/lib/settings/settings-service';
import { buttonVariants } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'GST Tax Invoice',
  description: 'Download or print your Oven Xpress GST tax invoice.',
};

export default async function CustomerOrderInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAuthentication('/account/orders');
  const { id } = await params;

  const order = await prisma.order.findFirst({
    where: {
      OR: [{ id }, { orderNumber: id }],
    },
    select: {
      id: true,
      orderNumber: true,
      createdBy: true,
      customer: { select: { userId: true } },
    },
  });

  if (!order) {
    notFound();
  }

  const isOwnerOrder =
    order.createdBy === user.id || order.customer?.userId === user.id;
  if (!isOwnerOrder && user.role !== 'OWNER') {
    notFound();
  }

  const gstEnabled = Boolean(await getSetting<boolean>('GST_INVOICES_ENABLED'));
  if (!gstEnabled) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="size-14 mx-auto rounded-2xl bg-muted flex items-center justify-center text-muted-foreground">
          <Receipt className="size-7" />
        </div>
        <h1 className="text-lg font-bold text-foreground">GST Tax Invoices Disabled</h1>
        <p className="text-xs text-muted-foreground">
          Formal GST tax invoice generation is currently disabled in store settings. You can still print your order receipt from the tracking page.
        </p>
        <Link href={`/track/${order.orderNumber}`} className={buttonVariants({ size: 'sm' })}>
          Go to Order Tracker
        </Link>
      </div>
    );
  }

  const invoiceData = await getPrintableInvoiceForOrder({
    orderIdOrNumber: order.id,
    allowAutoIssue: true,
  });

  if (!invoiceData) {
    notFound();
  }

  return (
    <PrintableGstInvoice
      data={invoiceData}
      backHref="/account/orders"
      backLabel="Back to My Orders"
    />
  );
}

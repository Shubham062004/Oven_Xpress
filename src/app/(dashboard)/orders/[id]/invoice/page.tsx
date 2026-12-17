import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Receipt } from 'lucide-react';
import {
  getAuthorizedBranchScope,
  isBranchAuthorized,
  requirePermission,
} from '@/lib/auth/guards';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { prisma } from '@/lib/db/prisma';
import { getPrintableInvoiceForOrder } from '@/lib/invoices/invoice-service';
import { PrintableGstInvoice } from '@/components/invoices/printable-gst-invoice';
import { getSetting } from '@/lib/settings/settings-service';
import { buttonVariants } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Order GST Invoice',
  description: 'Printable GST tax invoice for store management and customer records.',
};

export default async function DashboardOrderInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePermission(PERMISSIONS.ORDER_READ);
  const scope = await getAuthorizedBranchScope(user);
  const { id } = await params;

  const order = await prisma.order.findFirst({
    where: { OR: [{ id }, { orderNumber: id }] },
    select: { id: true, branchId: true, orderNumber: true },
  });

  if (!order) {
    notFound();
  }

  if (!isBranchAuthorized(scope, order.branchId)) {
    redirect('/unauthorized');
  }

  const rolePrefix = user.role ? `/${user.role.toLowerCase()}` : '';
  const backHref = `${rolePrefix}/orders/${order.id}`;

  const gstEnabled = Boolean(await getSetting<boolean>('GST_INVOICES_ENABLED'));
  if (!gstEnabled) {
    return (
      <div className="max-w-md mx-auto py-16 text-center space-y-4">
        <div className="size-14 mx-auto rounded-2xl bg-muted flex items-center justify-center text-muted-foreground">
          <Receipt className="size-7" />
        </div>
        <h1 className="text-lg font-bold text-foreground">GST Tax Invoices Disabled</h1>
        <p className="text-xs text-muted-foreground">
          Enable &ldquo;GST Tax Invoices&rdquo; (`GST_INVOICES_ENABLED`) under Settings &rarr; Feature Flags to issue sequential GST tax invoices.
        </p>
        <Link href={backHref} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
          Back to Order #{order.orderNumber}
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
      backHref={backHref}
      backLabel={`Back to Order #${order.orderNumber}`}
    />
  );
}

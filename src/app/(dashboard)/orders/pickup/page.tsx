import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, QrCode } from 'lucide-react';
import { requireAuthentication } from '@/lib/auth/guards';
import { hasAnyPermission } from '@/lib/permissions/check';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { prisma } from '@/lib/db/prisma';
import { PickupVerificationPanel } from '@/components/kitchen/pickup-verification-panel';
import { buttonVariants } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Counter Pickup Verification',
  description: 'Scan customer pickup QR codes or enter short verification codes to complete READY orders.',
};

export default async function OrdersPickupPage() {
  const user = await requireAuthentication('/orders/pickup');
  if (!hasAnyPermission(user, [PERMISSIONS.ORDER_STATUS, PERMISSIONS.KITCHEN_COMPLETE])) {
    redirect('/unauthorized');
  }

  let activeBranchId: string | null = null;
  if (user.role === 'MANAGER' || user.role === 'STAFF') {
    const emp = await prisma.employee.findUnique({
      where: { userId: user.id },
      select: { branchId: true },
    });
    activeBranchId = emp?.branchId ?? null;
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-black tracking-tight text-foreground flex items-center gap-2">
            <QrCode className="size-5 text-primary" />
            <span>Counter Pickup Verification</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            Verify the customer&apos;s QR or counter short code before handing over READY orders.
          </p>
        </div>

        <Link
          href="/kitchen"
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'text-xs gap-1.5' })}
        >
          <ArrowLeft className="size-3.5" />
          Back to KDS
        </Link>
      </div>

      <PickupVerificationPanel activeBranchId={activeBranchId} />
    </div>
  );
}

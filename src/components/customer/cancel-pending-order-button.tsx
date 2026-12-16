'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, XCircle } from 'lucide-react';
import { cancelCustomerOrderAction } from '@/lib/customer/order-actions';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface CancelPendingOrderButtonProps {
  orderNumber: string;
}

export function CancelPendingOrderButton({ orderNumber }: CancelPendingOrderButtonProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const handleCancel = async () => {
    setIsCancelling(true);
    try {
      const res = await cancelCustomerOrderAction(orderNumber);
      if (res.success) {
        toast.success(`Pending order #${orderNumber} has been cancelled.`);
        setConfirmOpen(false);
        router.refresh();
      } else {
        toast.error(res.error || 'Could not cancel order.');
      }
    } catch {
      toast.error('Failed to cancel order.');
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        disabled={isCancelling}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-destructive/40 bg-destructive/10 hover:bg-destructive/15 text-destructive font-bold text-xs transition-colors disabled:opacity-60 cursor-pointer"
      >
        {isCancelling ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <XCircle className="size-3.5" />
        )}
        <span>{isCancelling ? 'Cancelling...' : 'Cancel Pending'}</span>
      </button>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Cancel order #${orderNumber}?`}
        description="This unpaid pending order will be cancelled."
        confirmLabel="Cancel Order"
        variant="destructive"
        isLoading={isCancelling}
        onConfirm={handleCancel}
      />
    </>
  );
}

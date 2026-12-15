'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, XCircle } from 'lucide-react';
import { cancelCustomerOrderAction } from '@/lib/customer/order-actions';
import { toast } from 'sonner';

interface CancelPendingOrderButtonProps {
  orderNumber: string;
}

export function CancelPendingOrderButton({ orderNumber }: CancelPendingOrderButtonProps) {
  const router = useRouter();
  const [isCancelling, setIsCancelling] = useState(false);

  const handleCancel = async () => {
    if (!window.confirm(`Cancel unpaid pending order #${orderNumber}?`)) return;
    setIsCancelling(true);
    try {
      const res = await cancelCustomerOrderAction(orderNumber);
      if (res.success) {
        toast.success(`Pending order #${orderNumber} has been cancelled.`);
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
    <button
      type="button"
      onClick={handleCancel}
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
  );
}

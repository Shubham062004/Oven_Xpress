export interface RecoveryCouponPrefill {
  orderNumber: string;
  branchId: string;
  branchName: string;
  customerUserId: string;
  customerName: string;
  customerPhone: string;
  reason: string;
  suggestedCode: string;
}

/**
 * Builds a clean, single-use friendly recovery code from an order number
 * e.g. OX-20261215-9275 -> SORRY-9275
 */
export function suggestRecoveryCouponCode(orderNumber: string): string {
  const cleaned = orderNumber.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = cleaned.slice(-4) || 'CARE';
  return `SORRY-${suffix}`.slice(0, 20);
}

/**
 * Generates the deep-link URL placed in Owner notifications so clicking
 * "Give Recovery Coupon" opens the Owner Coupons screen pre-filled for
 * that specific affected customer and cancelled order.
 */
export function buildRecoveryCouponUrl(params: {
  orderNumber: string;
  branchId: string;
  branchName?: string | null;
  customerUserId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  reason: string;
}): string {
  const search = new URLSearchParams();
  search.set('issueRecoveryOrder', params.orderNumber);
  search.set('branchId', params.branchId);
  if (params.branchName) search.set('branchName', params.branchName);
  if (params.customerUserId) search.set('customerUserId', params.customerUserId);
  search.set('customerName', params.customerName);
  if (params.customerPhone) search.set('customerPhone', params.customerPhone);
  search.set('reason', params.reason.slice(0, 300));
  return `/owner/coupons?${search.toString()}`;
}

export function isRecoveryCouponActionUrl(actionUrl?: string | null): boolean {
  return Boolean(actionUrl && actionUrl.includes('issueRecoveryOrder='));
}

function getParamValue(
  raw: string | string[] | undefined | null
): string {
  if (Array.isArray(raw)) return (raw[0] ?? '').trim();
  return (raw ?? '').trim();
}

export function parseRecoverySearchParams(
  input:
    | URLSearchParams
    | Record<string, string | string[] | undefined>
    | null
    | undefined
): RecoveryCouponPrefill | null {
  if (!input) return null;

  const read = (key: string): string => {
    if (input instanceof URLSearchParams) {
      return (input.get(key) ?? '').trim();
    }
    return getParamValue(input[key]);
  };

  const orderNumber = read('issueRecoveryOrder');
  if (!orderNumber) return null;

  return {
    orderNumber,
    branchId: read('branchId'),
    branchName: read('branchName'),
    customerUserId: read('customerUserId'),
    customerName: read('customerName') || 'Customer',
    customerPhone: read('customerPhone'),
    reason: read('reason') || 'Order cancelled due to insufficient ingredient stock',
    suggestedCode: suggestRecoveryCouponCode(orderNumber),
  };
}

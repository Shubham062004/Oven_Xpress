export const DUPLICATE_ORDER_WINDOW_MINUTES = 15;
export const STALE_PENDING_ORDER_MINUTES = 15;

export interface CanonicalOrderLineInput {
  menuItemId: string;
  quantity: number;
  variantName?: string | null;
  addOnIds?: readonly string[] | null;
}

export interface DuplicateOrderInfo {
  orderId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  orderType: string;
  totalAmount: number;
  createdAt: string;
  minutesAgo: number;
  trackingUrl: string;
  isUnpaidPending: boolean;
  itemCount: number;
}

export function normalizeAddOnIds(addOnIds?: readonly string[] | null): string[] {
  if (!Array.isArray(addOnIds) || addOnIds.length === 0) {
    return [];
  }
  return addOnIds
    .map((id) => String(id).trim().toLowerCase())
    .filter(Boolean)
    .sort();
}

export function extractStoredAddOnIds(addOns: unknown): string[] {
  if (!Array.isArray(addOns) || addOns.length === 0) {
    return [];
  }

  const ids: string[] = [];
  for (const entry of addOns) {
    if (typeof entry === 'string') {
      const normalized = entry.trim().toLowerCase();
      if (normalized) ids.push(normalized);
      continue;
    }

    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const rawValue = record.id ?? record.name;
      if (rawValue !== undefined && rawValue !== null) {
        const normalized = String(rawValue).trim().toLowerCase();
        if (normalized) ids.push(normalized);
      }
    }
  }

  return ids.sort();
}

/**
 * Produces a deterministic fingerprint for (branchId, orderType, sorted canonical lines).
 * Independent of item insertion order or add-on selection order.
 */
export function buildOrderFingerprint(params: {
  branchId: string;
  orderType: string;
  items: readonly CanonicalOrderLineInput[];
}): string {
  const { branchId, orderType, items } = params;
  const lineTokens = items
    .map((item) => {
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      const variant = (item.variantName || '').trim().toLowerCase();
      const addOns = normalizeAddOnIds(item.addOnIds).join(',');
      return `${item.menuItemId}::${qty}::${variant}::${addOns}`;
    })
    .sort();

  return `${branchId}::${orderType.toUpperCase()}::${lineTokens.join('|')}`;
}

export function isStalePendingOrder(
  order: { status: string; createdAt: Date | string; paymentStatus?: string | null },
  now: Date = new Date(),
  staleMinutes: number = STALE_PENDING_ORDER_MINUTES
): boolean {
  if (order.status !== 'PENDING') return false;
  if (order.paymentStatus === 'SUCCESS') return false;
  const createdMs =
    order.createdAt instanceof Date
      ? order.createdAt.getTime()
      : new Date(order.createdAt).getTime();
  if (!Number.isFinite(createdMs)) return false;
  return now.getTime() - createdMs >= staleMinutes * 60 * 1000;
}

export function isPlacedKitchenOrderStatus(status: string): boolean {
  return (
    status === 'CONFIRMED' ||
    status === 'PREPARING' ||
    status === 'READY' ||
    status === 'COMPLETED'
  );
}

export function formatMinutesAgoLabel(minutesAgo: number): string {
  if (minutesAgo <= 0) return 'just now';
  if (minutesAgo === 1) return '1 minute ago';
  return `${minutesAgo} minutes ago`;
}

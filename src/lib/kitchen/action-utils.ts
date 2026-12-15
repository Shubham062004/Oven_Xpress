import { IN_TRANSACTION_TYPES } from '@/lib/inventory/types';
import type { StockTransactionType } from '@prisma/client';

export interface GroupedIngredientStockRow {
  ingredientId: string;
  type: StockTransactionType;
  _sum: {
    quantity: { toNumber?: () => number } | number | string | null;
  };
}

/**
 * Computes net current stock per ingredient from a single grouped StockTransaction query result.
 */
export function buildIngredientStockMap(
  groups: GroupedIngredientStockRow[]
): Map<string, number> {
  const stockMap = new Map<string, number>();

  for (const group of groups) {
    const raw = group._sum?.quantity;
    const qty =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'string'
        ? Number(raw) || 0
        : raw && typeof raw.toNumber === 'function'
        ? raw.toNumber()
        : Number(raw ?? 0) || 0;

    const existing = stockMap.get(group.ingredientId) ?? 0;
    const updated = IN_TRANSACTION_TYPES.includes(group.type)
      ? existing + qty
      : existing - qty;

    stockMap.set(group.ingredientId, updated);
  }

  for (const [id, val] of stockMap.entries()) {
    stockMap.set(id, Math.round(val * 1000) / 1000);
  }

  return stockMap;
}

/**
 * Translates Prisma / runtime errors into safe, non-leaky operational messages
 * for KDS toast feedback while avoiding raw SQL or stack trace leaks.
 */
export function formatKitchenActionError(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') {
    return fallback;
  }

  const maybe = error as { code?: unknown; message?: unknown };
  const code = typeof maybe.code === 'string' ? maybe.code : '';
  const msg = typeof maybe.message === 'string' ? maybe.message : '';

  if (code === 'P2028' || msg.includes('Transaction already closed') || msg.includes('timeout')) {
    return `${fallback}: database transaction timed out. Please try again.`;
  }
  if (code === 'P1001' || code === 'P1002' || code === 'P1008' || code === 'P2024') {
    return `${fallback}: database connection is busy. Please try again.`;
  }
  if (code === 'P2025') {
    return `${fallback}: target record was updated concurrently. Refreshing board.`;
  }

  return fallback;
}

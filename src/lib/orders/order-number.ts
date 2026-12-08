import type { Prisma } from '@prisma/client';
import { getISTDateParts } from '@/lib/customer/branch-utils';

export function formatOrderNumberDateKeyIST(date: Date = new Date()): string {
  const ist = getISTDateParts(date);
  return `${ist.year}${String(ist.month).padStart(2, '0')}${String(ist.day).padStart(2, '0')}`;
}

export function extractOrderSequence(orderNumber: string, prefix: string): number {
  if (!orderNumber.startsWith(prefix)) return 0;
  const suffix = orderNumber.slice(prefix.length);
  if (!/^\d+$/.test(suffix)) return 0;
  const parsed = Number.parseInt(suffix, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function formatSequentialOrderNumber(
  dateKey: string,
  sequence: number,
  prefixCode: string = 'OX'
): string {
  return `${prefixCode}-${dateKey}-${String(Math.max(1, sequence)).padStart(4, '0')}`;
}

export interface OrderNumberTxClient {
  $executeRaw: Prisma.TransactionClient['$executeRaw'];
  order: {
    findMany: (args: {
      where: { orderNumber: { startsWith: string }; branchId?: string };
      select: { orderNumber: true };
      orderBy: Array<{ createdAt: 'desc' }>;
      take: number;
    }) => Promise<Array<{ orderNumber: string }>>;
  };
}

/**
 * Concurrency-safe shared sequential order number generator.
 * Format: OX-YYYYMMDD-NNNN (per IST day, serialized via PostgreSQL pg_advisory_xact_lock).
 */
export async function generateOrderNumber(
  tx: OrderNumberTxClient,
  branchId?: string,
  now: Date = new Date()
): Promise<string> {
  const dateKey = formatOrderNumberDateKeyIST(now);
  const prefix = `OX-${dateKey}-`;
  // Global daily lock keeps Order.orderNumber @unique globally collision-free even across concurrent branches.
  const lockKey = branchId ? `ox_order_num:${dateKey}` : `ox_order_num:${dateKey}`;

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

  const recentMatchingOrders = await tx.order.findMany({
    where: {
      orderNumber: { startsWith: prefix },
    },
    select: { orderNumber: true },
    orderBy: [{ createdAt: 'desc' }],
    take: 50,
  });

  let maxSequence = 0;
  for (const row of recentMatchingOrders) {
    const seq = extractOrderSequence(row.orderNumber, prefix);
    if (seq > maxSequence) {
      maxSequence = seq;
    }
  }

  return formatSequentialOrderNumber(dateKey, maxSequence + 1);
}

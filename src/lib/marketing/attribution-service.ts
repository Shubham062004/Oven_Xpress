import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { OrderStatus } from '@prisma/client';
import { ensureAttributionSchema } from './attribution-schema-ensure';

export interface AttributionSummaryRow {
  key: string;
  utmCampaign: string;
  utmZone: string;
  utmSource: string;
  utmMedium: string;
  orderCount: number;
  completedCount: number;
  totalRevenue: number;
  lastOrderAt: string;
}

export async function getCampaignAttributionReport(params: {
  days?: number;
  branchId?: string | null;
}): Promise<{
  rows: AttributionSummaryRow[];
  totalAttributedOrders: number;
  totalAttributedRevenue: number;
}> {
  await ensureAttributionSchema();

  const safeDays = Math.min(Math.max(params.days ?? 30, 1), 365);
  const cutoff = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);

  const orders = await prisma.order.findMany({
    where: {
      createdAt: { gte: cutoff },
      ...(params.branchId ? { branchId: params.branchId } : {}),
      OR: [{ utmCampaign: { not: null } }, { utmZone: { not: null } }],
    },
    select: {
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
      utmZone: true,
      status: true,
      totalAmount: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 5000,
  });

  const buckets = new Map<string, AttributionSummaryRow>();
  let totalAttributedOrders = 0;
  let totalAttributedRevenue = 0;

  for (const ord of orders) {
    if (ord.status === OrderStatus.CANCELLED || ord.status === OrderStatus.REFUNDED) {
      continue;
    }

    const utmCampaign = ord.utmCampaign || '(Direct / No Campaign)';
    const utmZone = ord.utmZone || '(General Campus)';
    const utmSource = ord.utmSource || 'qr';
    const utmMedium = ord.utmMedium || 'qr';
    const key = `${utmCampaign}::${utmZone}::${utmSource}::${utmMedium}`;

    const amt = Number(ord.totalAmount) || 0;
    const isCompleted = ord.status === OrderStatus.COMPLETED ? 1 : 0;

    totalAttributedOrders += 1;
    totalAttributedRevenue += amt;

    const existing = buckets.get(key);
    if (existing) {
      existing.orderCount += 1;
      existing.completedCount += isCompleted;
      existing.totalRevenue = Math.round((existing.totalRevenue + amt) * 100) / 100;
      if (ord.createdAt.toISOString() > existing.lastOrderAt) {
        existing.lastOrderAt = ord.createdAt.toISOString();
      }
    } else {
      buckets.set(key, {
        key,
        utmCampaign,
        utmZone,
        utmSource,
        utmMedium,
        orderCount: 1,
        completedCount: isCompleted,
        totalRevenue: Math.round(amt * 100) / 100,
        lastOrderAt: ord.createdAt.toISOString(),
      });
    }
  }

  const rows = Array.from(buckets.values()).sort((a, b) => b.orderCount - a.orderCount);
  return {
    rows,
    totalAttributedOrders,
    totalAttributedRevenue: Math.round(totalAttributedRevenue * 100) / 100,
  };
}

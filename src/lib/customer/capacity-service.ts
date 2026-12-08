import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import {
  buildCheckoutSlotsIST,
  clampSlotLengthMinutes,
  computeBranchLiveEtaInfo,
  getSlotWindowUTC,
  type BranchLiveEtaInfo,
  type CheckoutSlotItem,
} from './capacity-utils';

type DbLike = Prisma.TransactionClient | typeof prisma;

const ACTIVE_RUSH_STATUSES = ['CONFIRMED', 'PREPARING', 'READY'] as const;
const SLOT_RESERVED_STATUSES = ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'] as const;
const NEAR_FUTURE_CUTOFF_MINUTES = 20;

export async function countCurrentActiveRushOrders(
  db: DbLike,
  branchId: string,
  now: Date = new Date()
): Promise<number> {
  const cutoff = new Date(now.getTime() + NEAR_FUTURE_CUTOFF_MINUTES * 60_000);
  return db.order.count({
    where: {
      branchId,
      status: { in: [...ACTIVE_RUSH_STATUSES] },
      OR: [{ scheduledFor: null }, { scheduledFor: { lte: cutoff } }],
    },
  });
}

export async function countScheduledSlotOrders(
  db: DbLike,
  branchId: string,
  slotStartUtc: Date,
  slotEndUtc: Date
): Promise<number> {
  return db.order.count({
    where: {
      branchId,
      status: { in: [...SLOT_RESERVED_STATUSES] },
      scheduledFor: {
        gte: slotStartUtc,
        lt: slotEndUtc,
      },
    },
  });
}

export async function assertBranchCapacityAvailable(
  db: DbLike,
  branch: {
    id: string;
    name: string;
    maxConcurrentOrders: number;
    slotLengthMinutes: number;
  },
  scheduledDate: Date | null,
  now: Date = new Date()
): Promise<{ allowed: true } | { allowed: false; error: string }> {
  const maxConcurrent = Math.max(1, branch.maxConcurrentOrders || 15);
  const slotLen = clampSlotLengthMinutes(branch.slotLengthMinutes);

  if (!scheduledDate) {
    const activeCount = await countCurrentActiveRushOrders(db, branch.id, now);
    if (activeCount >= maxConcurrent) {
      return {
        allowed: false,
        error: `${branch.name} is currently at full kitchen capacity (${activeCount}/${maxConcurrent} active orders). Please schedule a preparation slot for later today or tomorrow.`,
      };
    }
    return { allowed: true };
  }

  const { startUtc, endUtc } = getSlotWindowUTC(scheduledDate, slotLen);
  const slotCount = await countScheduledSlotOrders(db, branch.id, startUtc, endUtc);
  if (slotCount >= maxConcurrent) {
    return {
      allowed: false,
      error: `That preparation slot is full (${slotCount}/${maxConcurrent} orders booked). Please pick another available slot.`,
    };
  }

  return { allowed: true };
}

export async function getBranchLiveSlotsAndEta(branchSlugOrId: string): Promise<{
  branchId: string;
  branchName: string;
  branchSlug: string;
  openingTime: string | null;
  closingTime: string | null;
  eta: BranchLiveEtaInfo;
  slots: CheckoutSlotItem[];
} | null> {
  const normalized = branchSlugOrId.trim().toLowerCase();
  if (!normalized) return null;

  const branch = await prisma.branch.findFirst({
    where: {
      status: 'ACTIVE',
      OR: [
        { slug: { equals: normalized, mode: 'insensitive' } },
        { code: { equals: normalized, mode: 'insensitive' } },
        { id: branchSlugOrId },
      ],
    },
    select: {
      id: true,
      name: true,
      slug: true,
      code: true,
      openingTime: true,
      closingTime: true,
      estimatedPickupMinutes: true,
      estimatedDeliveryMinutes: true,
      maxConcurrentOrders: true,
      surgeExtraMinutesPerOrders: true,
      slotLengthMinutes: true,
    },
  });

  if (!branch) return null;

  const now = new Date();
  const windowEnd = new Date(now.getTime() + 25 * 60 * 60 * 1000);
  const safeSlotLen = clampSlotLengthMinutes(branch.slotLengthMinutes);

  const [activeOrderCount, scheduledOrders] = await Promise.all([
    countCurrentActiveRushOrders(prisma, branch.id, now),
    prisma.order.findMany({
      where: {
        branchId: branch.id,
        status: { in: [...SLOT_RESERVED_STATUSES] },
        scheduledFor: {
          gte: now,
          lte: windowEnd,
        },
      },
      select: { scheduledFor: true },
    }),
  ]);

  const slotCountsByBucketIso: Record<string, number> = {};
  for (const row of scheduledOrders) {
    if (!row.scheduledFor) continue;
    const { bucketKey } = getSlotWindowUTC(row.scheduledFor, safeSlotLen);
    slotCountsByBucketIso[bucketKey] = (slotCountsByBucketIso[bucketKey] ?? 0) + 1;
  }

  const eta = computeBranchLiveEtaInfo({
    activeOrderCount,
    estimatedPickupMinutes: branch.estimatedPickupMinutes,
    estimatedDeliveryMinutes: branch.estimatedDeliveryMinutes,
    maxConcurrentOrders: branch.maxConcurrentOrders,
    surgeExtraMinutesPerOrders: branch.surgeExtraMinutesPerOrders,
    slotLengthMinutes: safeSlotLen,
  });

  const slots = buildCheckoutSlotsIST({
    referenceDate: now,
    openingTime: branch.openingTime,
    closingTime: branch.closingTime,
    slotLengthMinutes: safeSlotLen,
    maxConcurrentOrders: branch.maxConcurrentOrders,
    slotCountsByBucketIso,
  });

  return {
    branchId: branch.id,
    branchName: branch.name,
    branchSlug: branch.slug || branch.code.toLowerCase(),
    openingTime: branch.openingTime,
    closingTime: branch.closingTime,
    eta,
    slots,
  };
}

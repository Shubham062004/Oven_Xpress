import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { LoyaltyTransactionType, OrderStatus, type Prisma } from '@prisma/client';
import { getSetting } from '@/lib/settings/settings-service';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { ensureLoyaltySchema } from './loyalty-schema-ensure';
import {
  calculateEarnedPoints,
  calculateRedemptionQuote,
  generateCustomerReferralCode,
  planExpiringPointsDeductions,
  validateReferralClaimEligibility,
  type LoyaltyRateConfig,
} from './loyalty-core';

export async function getLoyaltyRateConfig(): Promise<LoyaltyRateConfig> {
  const [
    enabled,
    pointsPer100Inr,
    rupeePerPoint,
    minRedeemPoints,
    maxRedeemPct,
    expiryDays,
    referralBonusPoints,
  ] = await Promise.all([
    getSetting<boolean>('LOYALTY_ENABLED'),
    getSetting<number>('LOYALTY_POINTS_PER_100_INR'),
    getSetting<number>('LOYALTY_RUPEE_PER_POINT'),
    getSetting<number>('LOYALTY_MIN_REDEEM_POINTS'),
    getSetting<number>('LOYALTY_MAX_REDEEM_PCT'),
    getSetting<number>('LOYALTY_POINT_EXPIRY_DAYS'),
    getSetting<number>('REFERRAL_BONUS_POINTS'),
  ]);

  return {
    enabled: Boolean(enabled),
    pointsPer100Inr: Math.max(1, Number(pointsPer100Inr ?? 5)),
    rupeePerPoint: Math.max(1, Number(rupeePerPoint ?? 1)),
    minRedeemPoints: Math.max(1, Number(minRedeemPoints ?? 25)),
    maxRedeemPct: Math.min(100, Math.max(5, Number(maxRedeemPct ?? 25))),
    expiryDays: Math.max(7, Number(expiryDays ?? 90)),
    referralBonusPoints: Math.max(0, Number(referralBonusPoints ?? 50)),
  };
}

export interface CustomerLoyaltySummary {
  config: LoyaltyRateConfig;
  pointsBalance: number;
  rupeeValue: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  referralCode: string;
  referredByCode: string | null;
  canClaimReferral: boolean;
  recentTransactions: {
    id: string;
    type: LoyaltyTransactionType;
    points: number;
    description: string | null;
    expiresAt: string | null;
    createdAt: string;
  }[];
}

export async function getCustomerLoyaltySummary(
  userId: string
): Promise<CustomerLoyaltySummary> {
  const config = await getLoyaltyRateConfig();
  await ensureLoyaltySchema();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      referralCode: true,
      referredById: true,
      customer: { select: { id: true } },
    },
  });

  let referralCode = user?.referralCode || generateCustomerReferralCode(userId);
  if (user && !user.referralCode) {
    try {
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { referralCode },
        select: { referralCode: true },
      });
      if (updated.referralCode) referralCode = updated.referralCode;
    } catch {
      // Fallback safely if concurrent update occurred
    }
  }

  let account = await prisma.loyaltyAccount.findUnique({
    where: { userId },
    include: {
      transactions: {
        orderBy: { createdAt: 'desc' },
        take: 15,
      },
    },
  });

  if (!account && config.enabled) {
    account = await prisma.loyaltyAccount.create({
      data: { userId },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 15,
        },
      },
    });
  }

  let referredByCode: string | null = null;
  if (user?.referredById) {
    const referrer = await prisma.user.findUnique({
      where: { id: user.referredById },
      select: { referralCode: true },
    });
    referredByCode = referrer?.referralCode ?? 'APPLIED';
  }

  const completedCount = await prisma.order.count({
    where: {
      status: OrderStatus.COMPLETED,
      OR: [
        { createdBy: userId },
        ...(user?.customer?.id ? [{ customerId: user.customer.id }] : []),
      ],
    },
  });

  const balance = account?.pointsBalance ?? 0;

  return {
    config,
    pointsBalance: balance,
    rupeeValue: balance * config.rupeePerPoint,
    lifetimeEarned: account?.lifetimeEarned ?? 0,
    lifetimeRedeemed: account?.lifetimeRedeemed ?? 0,
    referralCode,
    referredByCode,
    canClaimReferral: !user?.referredById && completedCount === 0,
    recentTransactions: (account?.transactions ?? []).map((t) => ({
      id: t.id,
      type: t.type,
      points: t.points,
      description: t.description,
      expiresAt: t.expiresAt?.toISOString() ?? null,
      createdAt: t.createdAt.toISOString(),
    })),
  };
}

export async function claimCustomerReferralCode(params: {
  userId: string;
  referralCode: string;
}): Promise<{ success: boolean; error?: string; referrerName?: string }> {
  const config = await getLoyaltyRateConfig();
  if (!config.enabled) {
    return { success: false, error: 'Loyalty & referral program is currently disabled.' };
  }

  await ensureLoyaltySchema();

  const cleanCode = params.referralCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanCode.length < 4) {
    return { success: false, error: 'Please enter a valid referral code.' };
  }

  const [referrer, referee] = await Promise.all([
    prisma.user.findFirst({
      where: {
        referralCode: cleanCode,
        role: { name: 'CUSTOMER' },
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        referredById: true,
        isActive: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: params.userId },
      select: {
        id: true,
        email: true,
        phone: true,
        referredById: true,
        customer: { select: { id: true } },
      },
    }),
  ]);

  if (!referrer) {
    return { success: false, error: 'Referral code not found.' };
  }
  if (!referee) {
    return { success: false, error: 'Customer account not found.' };
  }

  const completedOrdersCount = await prisma.order.count({
    where: {
      status: OrderStatus.COMPLETED,
      OR: [
        { createdBy: referee.id },
        ...(referee.customer?.id ? [{ customerId: referee.customer.id }] : []),
      ],
    },
  });

  const check = validateReferralClaimEligibility({
    referrer,
    referee: {
      id: referee.id,
      email: referee.email,
      phone: referee.phone,
      referredById: referee.referredById,
      completedOrdersCount,
    },
  });

  if (!check.allowed) {
    return { success: false, error: check.reason };
  }

  await prisma.user.update({
    where: { id: referee.id },
    data: { referredById: referrer.id },
  });

  await createAuditLog({
    actorUserId: referee.id,
    action: AUDIT_ACTIONS.PROFILE_UPDATED,
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: referee.id,
    description: `Customer linked referral code ${cleanCode}`,
    afterData: { referredById: referrer.id },
  }).catch(() => {});

  return {
    success: true,
    referrerName: referrer.name,
  };
}

/**
 * Consumes loyalty points atomically inside an Order checkout transaction.
 * Locks LoyaltyAccount FOR UPDATE and updates balance + FIFO remainingPts.
 */
export async function redeemLoyaltyPointsInTx(params: {
  tx: Prisma.TransactionClient;
  userId: string;
  orderId: string;
  orderNumber: string;
  requestedPoints: number;
  subtotalAfterCoupon: number;
  config: LoyaltyRateConfig;
}): Promise<{ redeemedPoints: number; discountRupees: number }> {
  if (!params.config.enabled || params.requestedPoints <= 0) {
    return { redeemedPoints: 0, discountRupees: 0 };
  }

  let account = await params.tx.loyaltyAccount.findUnique({
    where: { userId: params.userId },
  });

  if (!account) {
    return { redeemedPoints: 0, discountRupees: 0 };
  }

  await params.tx.$executeRaw`SELECT "id" FROM "LoyaltyAccount" WHERE "id" = ${account.id} FOR UPDATE`;
  account = await params.tx.loyaltyAccount.findUnique({
    where: { id: account.id },
  });

  if (!account) {
    return { redeemedPoints: 0, discountRupees: 0 };
  }

  const quote = calculateRedemptionQuote({
    requestedPoints: params.requestedPoints,
    pointsBalance: account.pointsBalance,
    orderSubtotalAfterCoupon: params.subtotalAfterCoupon,
    config: params.config,
  });

  if (quote.error || quote.redeemablePoints <= 0) {
    throw new Error(quote.error || 'Unable to apply loyalty points.');
  }

  // Consume FIFO remainingPts from active earned batches so expiry doesn't double-expire spent points
  let toConsume = quote.redeemablePoints;
  const openBatches = await params.tx.loyaltyTransaction.findMany({
    where: {
      accountId: account.id,
      remainingPts: { gt: 0 },
      expiredAt: null,
    },
    orderBy: [{ expiresAt: 'asc' }, { createdAt: 'asc' }],
    take: 50,
  });

  for (const batch of openBatches) {
    if (toConsume <= 0) break;
    const deduct = Math.min(toConsume, batch.remainingPts);
    await params.tx.loyaltyTransaction.update({
      where: { id: batch.id },
      data: { remainingPts: batch.remainingPts - deduct },
    });
    toConsume -= deduct;
  }

  await params.tx.loyaltyAccount.update({
    where: { id: account.id },
    data: {
      pointsBalance: { decrement: quote.redeemablePoints },
      lifetimeRedeemed: { increment: quote.redeemablePoints },
    },
  });

  await params.tx.loyaltyTransaction.create({
    data: {
      accountId: account.id,
      userId: params.userId,
      orderId: params.orderId,
      type: LoyaltyTransactionType.REDEEM,
      points: -quote.redeemablePoints,
      remainingPts: 0,
      description: `Redeemed ${quote.redeemablePoints} pts (₹${quote.discountRupees} off) on #${params.orderNumber}`,
      idempotencyKey: `REDEEM:${params.orderId}`,
    },
  });

  return {
    redeemedPoints: quote.redeemablePoints,
    discountRupees: quote.discountRupees,
  };
}

/**
 * Idempotently credits earned points (and 1st-order referral bonus) when an order
 * reaches COMPLETED. Non-blocking; never fails caller.
 */
export async function awardLoyaltyOnOrderCompleted(
  orderId: string,
  deps?: { bypassFeatureFlag?: boolean }
): Promise<void> {
  try {
    const config = await getLoyaltyRateConfig();
    if (!deps?.bypassFeatureFlag && !config.enabled) {
      return;
    }

    await ensureLoyaltySchema();

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: {
          select: { id: true, userId: true },
        },
      },
    });

    if (!order || order.status !== OrderStatus.COMPLETED) {
      return;
    }

    const userId =
      order.customer?.userId ||
      (order.createdBy && order.createdBy !== 'CUSTOMER_SELF_SERVICE' ? order.createdBy : null);

    if (!userId) return;

    const ownerUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        referredById: true,
        role: { select: { name: true } },
      },
    });
    if (!ownerUser || ownerUser.role.name.toUpperCase() !== 'CUSTOMER') {
      return;
    }

    const pointsEarned = calculateEarnedPoints({
      netOrderTotalInr: Number(order.totalAmount),
      pointsPer100Inr: config.pointsPer100Inr,
    });

    const now = new Date();
    const expiresAt = new Date(now.getTime() + config.expiryDays * 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      if (pointsEarned > 0) {
        const earnKey = `EARN:${order.id}`;
        const existingEarn = await tx.loyaltyTransaction.findUnique({
          where: { idempotencyKey: earnKey },
        });
        if (!existingEarn) {
          let acct = await tx.loyaltyAccount.findUnique({ where: { userId } });
          if (!acct) {
            acct = await tx.loyaltyAccount.create({ data: { userId } });
          }
          await tx.$executeRaw`SELECT "id" FROM "LoyaltyAccount" WHERE "id" = ${acct.id} FOR UPDATE`;

          await tx.loyaltyAccount.update({
            where: { id: acct.id },
            data: {
              pointsBalance: { increment: pointsEarned },
              lifetimeEarned: { increment: pointsEarned },
            },
          });

          await tx.loyaltyTransaction.create({
            data: {
              accountId: acct.id,
              userId,
              orderId: order.id,
              type: LoyaltyTransactionType.EARN,
              points: pointsEarned,
              remainingPts: pointsEarned,
              expiresAt,
              description: `Earned ${pointsEarned} pts from order #${order.orderNumber}`,
              idempotencyKey: earnKey,
            },
          });
        }
      }

      // First completed order referral reward
      if (ownerUser.referredById && config.referralBonusPoints > 0) {
        const refKey = `REFERRAL_HOST:${userId}`;
        const existingRef = await tx.loyaltyTransaction.findUnique({
          where: { idempotencyKey: refKey },
        });
        if (!existingRef) {
          const priorCompleted = await tx.order.count({
            where: {
              id: { not: order.id },
              status: OrderStatus.COMPLETED,
              OR: [
                { createdBy: userId },
                ...(order.customer?.id ? [{ customerId: order.customer.id }] : []),
              ],
            },
          });

          if (priorCompleted === 0) {
            const referrerId = ownerUser.referredById;
            let refAcct = await tx.loyaltyAccount.findUnique({
              where: { userId: referrerId },
            });
            if (!refAcct) {
              refAcct = await tx.loyaltyAccount.create({
                data: { userId: referrerId },
              });
            }
            await tx.$executeRaw`SELECT "id" FROM "LoyaltyAccount" WHERE "id" = ${refAcct.id} FOR UPDATE`;

            await tx.loyaltyAccount.update({
              where: { id: refAcct.id },
              data: {
                pointsBalance: { increment: config.referralBonusPoints },
                lifetimeEarned: { increment: config.referralBonusPoints },
              },
            });

            await tx.loyaltyTransaction.create({
              data: {
                accountId: refAcct.id,
                userId: referrerId,
                orderId: order.id,
                type: LoyaltyTransactionType.REFERRAL_BONUS,
                points: config.referralBonusPoints,
                remainingPts: config.referralBonusPoints,
                expiresAt,
                description: `Referral reward on friend's first completed order (#${order.orderNumber})`,
                idempotencyKey: refKey,
              },
            });
          }
        }
      }
    });
  } catch (err) {
    console.error('[Loyalty] Non-blocking award failed:', err);
  }
}

/**
 * Reverses loyalty redemptions (refunds spent points back to customer) and any
 * earned points when an order is cancelled. Idempotent and fail-safe.
 */
export async function reverseLoyaltyOnOrderCancelled(orderId: string): Promise<void> {
  try {
    await ensureLoyaltySchema();

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        loyaltyPointsRedeemed: true,
      },
    });
    if (!order) return;

    const txns = await prisma.loyaltyTransaction.findMany({
      where: { orderId },
    });
    if (txns.length === 0) return;

    const config = await getLoyaltyRateConfig();
    const now = new Date();
    const restoredExpiry = new Date(now.getTime() + config.expiryDays * 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      const redeemTxn = txns.find((t) => t.type === LoyaltyTransactionType.REDEEM);
      if (redeemTxn) {
        const revKey = `REVERSE_REDEEM:${order.id}`;
        const existingRev = await tx.loyaltyTransaction.findUnique({
          where: { idempotencyKey: revKey },
        });
        if (!existingRev) {
          const restorePts = Math.abs(redeemTxn.points);
          await tx.$executeRaw`SELECT "id" FROM "LoyaltyAccount" WHERE "id" = ${redeemTxn.accountId} FOR UPDATE`;
          await tx.loyaltyAccount.update({
            where: { id: redeemTxn.accountId },
            data: {
              pointsBalance: { increment: restorePts },
              lifetimeRedeemed: { decrement: restorePts },
            },
          });
          await tx.loyaltyTransaction.create({
            data: {
              accountId: redeemTxn.accountId,
              userId: redeemTxn.userId,
              orderId: order.id,
              type: LoyaltyTransactionType.REVERSAL,
              points: restorePts,
              remainingPts: restorePts,
              expiresAt: restoredExpiry,
              description: `Refunded ${restorePts} redeemed pts after cancellation of #${order.orderNumber}`,
              idempotencyKey: revKey,
            },
          });
        }
      }

      const earnTxn = txns.find((t) => t.type === LoyaltyTransactionType.EARN);
      if (earnTxn && earnTxn.points > 0) {
        const revEarnKey = `REVERSE_EARN:${order.id}`;
        const existingRevEarn = await tx.loyaltyTransaction.findUnique({
          where: { idempotencyKey: revEarnKey },
        });
        if (!existingRevEarn) {
          const acct = await tx.loyaltyAccount.findUnique({ where: { id: earnTxn.accountId } });
          if (acct) {
            await tx.$executeRaw`SELECT "id" FROM "LoyaltyAccount" WHERE "id" = ${acct.id} FOR UPDATE`;
            const deductPts = Math.min(acct.pointsBalance, earnTxn.points);
            if (deductPts > 0) {
              await tx.loyaltyAccount.update({
                where: { id: acct.id },
                data: {
                  pointsBalance: { decrement: deductPts },
                },
              });
            }
            await tx.loyaltyTransaction.update({
              where: { id: earnTxn.id },
              data: { remainingPts: 0, expiredAt: now },
            });
            await tx.loyaltyTransaction.create({
              data: {
                accountId: acct.id,
                userId: earnTxn.userId,
                orderId: order.id,
                type: LoyaltyTransactionType.REVERSAL,
                points: -deductPts,
                remainingPts: 0,
                description: `Reversed ${deductPts} earned pts after cancellation of #${order.orderNumber}`,
                idempotencyKey: revEarnKey,
              },
            });
          }
        }
      }
    });
  } catch (err) {
    console.error('[Loyalty] Non-blocking cancellation reversal failed:', err);
  }
}

export async function processExpiringLoyaltyPointsBatch(now: Date = new Date()): Promise<{
  accountsProcessed: number;
  pointsExpired: number;
}> {
  await ensureLoyaltySchema();

  const dueBatches = await prisma.loyaltyTransaction.findMany({
    where: {
      expiresAt: { lte: now },
      expiredAt: null,
      remainingPts: { gt: 0 },
    },
    orderBy: { expiresAt: 'asc' },
    take: 500,
  });

  if (dueBatches.length === 0) {
    return { accountsProcessed: 0, pointsExpired: 0 };
  }

  const byAccount = new Map<string, typeof dueBatches>();
  for (const row of dueBatches) {
    const list = byAccount.get(row.accountId) || [];
    list.push(row);
    byAccount.set(row.accountId, list);
  }

  let accountsProcessed = 0;
  let pointsExpired = 0;

  for (const [accountId, txns] of byAccount.entries()) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT "id" FROM "LoyaltyAccount" WHERE "id" = ${accountId} FOR UPDATE`;
      const acct = await tx.loyaltyAccount.findUnique({ where: { id: accountId } });
      if (!acct) return;

      const plan = planExpiringPointsDeductions({
        balanceBefore: acct.pointsBalance,
        candidateTxns: txns,
        now,
      });

      if (plan.expiredIds.length === 0) return;

      await tx.loyaltyTransaction.updateMany({
        where: { id: { in: plan.expiredIds }, expiredAt: null },
        data: { expiredAt: now, remainingPts: 0 },
      });

      if (plan.totalPointsToDeduct > 0) {
        await tx.loyaltyAccount.update({
          where: { id: acct.id },
          data: { pointsBalance: { decrement: plan.totalPointsToDeduct } },
        });
        await tx.loyaltyTransaction.create({
          data: {
            accountId: acct.id,
            userId: acct.userId,
            type: LoyaltyTransactionType.EXPIRE,
            points: -plan.totalPointsToDeduct,
            remainingPts: 0,
            description: `Expired ${plan.totalPointsToDeduct} unused points after validity window`,
            idempotencyKey: `EXPIRE:${plan.expiredIds[0]}:${now.toISOString().slice(0, 10)}`,
          },
        });
        pointsExpired += plan.totalPointsToDeduct;
      }
      accountsProcessed += 1;
    });
  }

  return { accountsProcessed, pointsExpired };
}

export async function getOwnerLoyaltyLiabilityReport() {
  const config = await getLoyaltyRateConfig();
  await ensureLoyaltySchema();

  const [aggregates, topHolders, totalReferrals, txAgg] = await Promise.all([
    prisma.loyaltyAccount.aggregate({
      _sum: {
        pointsBalance: true,
        lifetimeEarned: true,
        lifetimeRedeemed: true,
      },
      _count: { id: true },
    }),
    prisma.loyaltyAccount.findMany({
      where: { pointsBalance: { gt: 0 } },
      orderBy: { pointsBalance: 'desc' },
      take: 15,
      include: {
        user: {
          select: { name: true, referralCode: true },
        },
      },
    }),
    prisma.user.count({ where: { referredById: { not: null } } }),
    prisma.loyaltyTransaction.groupBy({
      by: ['type'],
      _sum: { points: true },
      _count: { id: true },
    }),
  ]);

  const outstandingPoints = aggregates._sum.pointsBalance ?? 0;
  return {
    config,
    accountsCount: aggregates._count.id,
    outstandingPoints,
    estimatedLiabilityInr: outstandingPoints * config.rupeePerPoint,
    lifetimeEarned: aggregates._sum.lifetimeEarned ?? 0,
    lifetimeRedeemed: aggregates._sum.lifetimeRedeemed ?? 0,
    totalReferrals,
    byType: txAgg.map((row) => ({
      type: row.type,
      count: row._count.id,
      sumPoints: row._sum.points ?? 0,
    })),
    topHolders: topHolders.map((h) => ({
      userName: h.user.name,
      referralCode: h.user.referralCode,
      pointsBalance: h.pointsBalance,
      rupeeValue: h.pointsBalance * config.rupeePerPoint,
      lifetimeEarned: h.lifetimeEarned,
    })),
  };
}

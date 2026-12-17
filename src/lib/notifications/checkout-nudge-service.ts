import { prisma } from '@/lib/db/prisma';
import { getCurrentUser } from '@/lib/auth/guards';
import { getSetting } from '@/lib/settings/settings-service';
import { normalizeIndianPhone, toE164IndianPhone } from '@/lib/utils/phone';
import { hashOtpIdentifier } from '@/lib/auth/otp-core';
import { ensureNotificationOutboxSchema } from './outbox-schema-ensure';
import { ensureCheckoutNudgeSchema } from './checkout-nudge-schema-ensure';
import {
  buildCheckoutNudgeTemplatePayload,
  CART_NUDGE_COOLDOWN_HOURS,
  CART_NUDGE_MAX_AGE_HOURS,
  evaluateCheckoutNudgeEligibility,
  isIstQuietHours,
} from './checkout-nudge-core';
import type { Prisma } from '@prisma/client';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

function getNudgeHashSecret(): string {
  return (
    process.env.AUTH_COOKIE_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    'dev-oven-xpress-nudge-secret'
  );
}

export async function recordCheckoutIntent(params: {
  branchId: string;
  branchSlug: string;
  sessionKey: string;
  customerPhone?: string | null;
  whatsappOptIn?: boolean;
  itemCount: number;
  subtotalInr: number;
}): Promise<{ recorded: boolean }> {
  try {
    const enabled = Boolean(await getSetting<boolean>('CART_NUDGE_ENABLED'));
    if (!enabled) return { recorded: false };

    await ensureCheckoutNudgeSchema();

    const user = await getCurrentUser().catch(() => null);
    let resolvedOptIn = Boolean(params.whatsappOptIn);
    let resolvedPhone = toE164IndianPhone(params.customerPhone || null);

    if (user?.id) {
      const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { phone: true, whatsappOptIn: true },
      });
      if (dbUser?.whatsappOptIn) resolvedOptIn = true;
      if (!resolvedPhone && dbUser?.phone) {
        resolvedPhone = toE164IndianPhone(dbUser.phone);
      }
    }

    const cleanSession = params.sessionKey.trim().slice(0, 80);
    if (!cleanSession) return { recorded: false };

    const phoneHash = resolvedPhone
      ? hashOtpIdentifier(resolvedPhone, getNudgeHashSecret())
      : null;

    await prisma.checkoutIntent.upsert({
      where: {
        sessionKey_branchId: {
          sessionKey: cleanSession,
          branchId: params.branchId,
        },
      },
      update: {
        userId: user?.id ?? undefined,
        branchSlug: params.branchSlug,
        customerPhoneHash: phoneHash ?? undefined,
        recipientPhone: resolvedOptIn && resolvedPhone ? resolvedPhone : null,
        whatsappOptIn: resolvedOptIn,
        itemCount: Math.max(1, Math.round(params.itemCount)),
        subtotalInr: Math.max(0, Math.round(params.subtotalInr)),
      },
      create: {
        userId: user?.id ?? null,
        branchId: params.branchId,
        branchSlug: params.branchSlug,
        sessionKey: cleanSession,
        customerPhoneHash: phoneHash,
        recipientPhone: resolvedOptIn && resolvedPhone ? resolvedPhone : null,
        whatsappOptIn: resolvedOptIn,
        itemCount: Math.max(1, Math.round(params.itemCount)),
        subtotalInr: Math.max(0, Math.round(params.subtotalInr)),
      },
    });

    return { recorded: true };
  } catch (err) {
    console.warn('[CheckoutNudge] Failed to record checkout intent safely:', err);
    return { recorded: false };
  }
}

export async function markCheckoutIntentConverted(params: {
  branchId: string;
  orderId: string;
  customerPhone?: string | null;
  userId?: string | null;
}): Promise<void> {
  try {
    await ensureCheckoutNudgeSchema();
    const e164 = params.customerPhone ? toE164IndianPhone(normalizeIndianPhone(params.customerPhone) || params.customerPhone) : null;
    const phoneHash = e164 ? hashOtpIdentifier(e164, getNudgeHashSecret()) : null;

    const orConditions: Prisma.CheckoutIntentWhereInput[] = [];
    if (params.userId) orConditions.push({ userId: params.userId });
    if (phoneHash) orConditions.push({ customerPhoneHash: phoneHash });
    if (orConditions.length === 0) return;

    await prisma.checkoutIntent.updateMany({
      where: {
        branchId: params.branchId,
        convertedAt: null,
        OR: orConditions,
      },
      data: {
        convertedOrderId: params.orderId,
        convertedAt: new Date(),
      },
    });
  } catch (err) {
    console.warn('[CheckoutNudge] Non-blocking conversion mark failed:', err);
  }
}

export async function processAbandonedCheckoutNudgesBatch(options?: {
  now?: Date;
  limit?: number;
}): Promise<{
  skippedReason?: string;
  scanned: number;
  queuedNudges: number;
  skippedByRule: Record<string, number>;
}> {
  const now = options?.now ?? new Date();
  const limit = Math.min(100, options?.limit ?? 50);

  const [nudgeEnabled, whatsappEnabled] = await Promise.all([
    getSetting<boolean>('CART_NUDGE_ENABLED'),
    getSetting<boolean>('WHATSAPP_ALERTS_ENABLED'),
  ]);

  if (!nudgeEnabled || !whatsappEnabled) {
    return {
      skippedReason: 'CART_NUDGE_ENABLED or WHATSAPP_ALERTS_ENABLED is OFF',
      scanned: 0,
      queuedNudges: 0,
      skippedByRule: {},
    };
  }

  if (isIstQuietHours(now)) {
    return {
      skippedReason: 'IST quiet hours active (22:00 - 08:00 IST)',
      scanned: 0,
      queuedNudges: 0,
      skippedByRule: {},
    };
  }

  await Promise.all([ensureCheckoutNudgeSchema(), ensureNotificationOutboxSchema()]);

  const oldestCreated = new Date(now.getTime() - CART_NUDGE_MAX_AGE_HOURS * 60 * 60 * 1000);
  const cooldownStart = new Date(now.getTime() - CART_NUDGE_COOLDOWN_HOURS * 60 * 60 * 1000);

  const [candidates, recentNudges] = await Promise.all([
    prisma.checkoutIntent.findMany({
      where: {
        nudgedAt: null,
        convertedAt: null,
        whatsappOptIn: true,
        updatedAt: { gte: oldestCreated },
      },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            slug: true,
            openingTime: true,
            closingTime: true,
            status: true,
          },
        },
      },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    }),
    prisma.checkoutIntent.findMany({
      where: {
        nudgedAt: { gte: cooldownStart },
        customerPhoneHash: { not: null },
      },
      select: { customerPhoneHash: true },
    }),
  ]);

  const recentlyNudgedHashes = new Set<string>(
    recentNudges
      .map((r) => r.customerPhoneHash)
      .filter((h): h is string => Boolean(h))
  );

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || 'https://oven-xpress.vercel.app';
  let queuedNudges = 0;
  const skippedByRule: Record<string, number> = {};

  for (const intent of candidates) {
    if (intent.branch.status !== 'ACTIVE') {
      skippedByRule['BRANCH_INACTIVE'] = (skippedByRule['BRANCH_INACTIVE'] ?? 0) + 1;
      continue;
    }

    const decision = evaluateCheckoutNudgeEligibility({
      featureEnabled: Boolean(nudgeEnabled),
      whatsappAlertsEnabled: Boolean(whatsappEnabled),
      candidate: {
        id: intent.id,
        updatedAt: intent.updatedAt,
        nudgedAt: intent.nudgedAt,
        convertedAt: intent.convertedAt,
        whatsappOptIn: intent.whatsappOptIn,
        recipientPhone: intent.recipientPhone,
        customerPhoneHash: intent.customerPhoneHash,
        branchOpeningTime: intent.branch.openingTime,
        branchClosingTime: intent.branch.closingTime,
        itemCount: intent.itemCount,
        subtotalInr: intent.subtotalInr,
      },
      recentlyNudgedHashes,
      now,
    });

    if (!decision.eligible) {
      skippedByRule[decision.reason] = (skippedByRule[decision.reason] ?? 0) + 1;
      continue;
    }

    if (!intent.recipientPhone) continue;

    const payload = buildCheckoutNudgeTemplatePayload({
      branchName: intent.branch.name,
      branchSlug: intent.branch.slug || 'fs-lpu',
      itemCount: intent.itemCount,
      subtotalInr: intent.subtotalInr,
      appUrl,
    });

    const dedupeKey = `checkout-nudge:${intent.id}`;
    const recipientHash =
      intent.customerPhoneHash ||
      hashOtpIdentifier(intent.recipientPhone, getNudgeHashSecret());

    try {
      await prisma.$transaction([
        prisma.notificationOutbox.upsert({
          where: { dedupeKey },
          update: {},
          create: {
            channel: 'WHATSAPP',
            eventType: 'CHECKOUT_NUDGE',
            recipientE164: intent.recipientPhone,
            recipientHash,
            payload: payload as unknown as Prisma.InputJsonValue,
            branchId: intent.branchId,
            userId: intent.userId,
            status: 'PENDING',
            attempts: 0,
            maxAttempts: 5,
            nextAttemptAt: now,
            dedupeKey,
          },
        }),
        prisma.checkoutIntent.update({
          where: { id: intent.id },
          data: { nudgedAt: now },
        }),
      ]);

      if (intent.customerPhoneHash) {
        recentlyNudgedHashes.add(intent.customerPhoneHash);
      }
      queuedNudges += 1;
    } catch (err) {
      console.error('[CheckoutNudge] Enqueue failed safely for intent', intent.id, err);
    }
  }

  return {
    scanned: candidates.length,
    queuedNudges,
    skippedByRule,
  };
}

export async function getCheckoutNudgeReportMetrics(params: {
  days: number;
  branchId?: string | null;
}) {
  if (isDummyBuildDatabase()) {
    return {
      totalIntents: 0,
      nudgesSent: 0,
      convertedAfterNudge: 0,
      conversionRatePct: 0,
      recoveredSubtotalInr: 0,
    };
  }

  await ensureCheckoutNudgeSchema();
  const since = new Date(Date.now() - params.days * 86_400_000);
  const branchWhere = params.branchId ? { branchId: params.branchId } : {};

  const rows = await prisma.checkoutIntent.findMany({
    where: {
      createdAt: { gte: since },
      ...branchWhere,
    },
    select: {
      nudgedAt: true,
      convertedAt: true,
      subtotalInr: true,
    },
  });

  const totalIntents = rows.length;
  const nudgedRows = rows.filter((r) => r.nudgedAt !== null);
  const convertedAfterNudgeRows = nudgedRows.filter(
    (r) => r.convertedAt !== null && r.nudgedAt !== null && r.convertedAt >= r.nudgedAt
  );
  const recoveredSubtotalInr = convertedAfterNudgeRows.reduce((s, r) => s + r.subtotalInr, 0);

  return {
    totalIntents,
    nudgesSent: nudgedRows.length,
    convertedAfterNudge: convertedAfterNudgeRows.length,
    conversionRatePct:
      nudgedRows.length > 0
        ? Math.round((convertedAfterNudgeRows.length / nudgedRows.length) * 1000) / 10
        : 0,
    recoveredSubtotalInr,
  };
}

import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { NotificationChannel, NotificationOutboxStatus, type Prisma } from '@prisma/client';
import { getSetting } from '@/lib/settings/settings-service';
import { toE164IndianPhone } from '@/lib/utils/phone';
import { maskPhone } from '@/lib/security/pii-mask';
import { hashOtpIdentifier } from '@/lib/auth/otp-core';
import { ensureNotificationOutboxSchema } from '@/lib/notifications/outbox-schema-ensure';
import {
  buildOrderAlertMessagePayload,
  computeNextRetryTimestamp,
  evaluateCustomerAlertConsent,
  resolveOrderAlertTemplate,
  type OrderAlertEventType,
} from '@/lib/notifications/outbox-core';
import {
  getWhatsAppProvider,
  type WhatsAppProvider,
} from '@/lib/notifications/whatsapp-provider';
import { getSmsProvider, type SmsProvider } from '@/lib/sms/sms-provider';

function getHashSecret(): string {
  return (
    process.env.AUTH_COOKIE_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    'dev-oven-xpress-outbox-secret'
  );
}

interface OutboxPayloadShape {
  templateName: string;
  customerName?: string;
  bodyValues: string[];
  optOutNote: string;
  smsSummary: string;
  smsFallbackTemplateId?: string | null;
}

/**
 * Enqueues an idempotent customer order alert into NotificationOutbox if both
 * WHATSAPP_ALERTS_ENABLED and the user's explicit whatsappOptIn are true.
 * Never throws or blocks an order/kitchen mutation.
 */
export async function dispatchOrderStatusAlerts(
  params: {
    eventType: OrderAlertEventType;
    orderId: string;
    orderNumber: string;
    branchId: string;
    branchName?: string | null;
    orderType: string;
    userId?: string | null;
    customerPhone?: string | null;
    customerName?: string | null;
    pickupCode?: string | null;
  },
  deps?: {
    whatsappProvider?: WhatsAppProvider;
    smsProvider?: SmsProvider;
    bypassFeatureFlag?: boolean;
    skipInlineFlush?: boolean;
  }
): Promise<{ queued: boolean; reason?: string; outboxId?: string }> {
  try {
    const featureEnabled =
      deps?.bypassFeatureFlag ||
      Boolean(await getSetting<boolean>('WHATSAPP_ALERTS_ENABLED'));

    if (!featureEnabled) {
      return { queued: false, reason: 'FEATURE_DISABLED' };
    }

    await ensureNotificationOutboxSchema();

    let userOptIn = false;
    let resolvedPhone = toE164IndianPhone(params.customerPhone);
    let resolvedName = params.customerName || 'Guest';

    if (params.userId) {
      const dbUser = await prisma.user.findUnique({
        where: { id: params.userId },
        select: {
          whatsappOptIn: true,
          phone: true,
          name: true,
        },
      });
      userOptIn = Boolean(dbUser?.whatsappOptIn);
      if (!resolvedPhone && dbUser?.phone) {
        resolvedPhone = toE164IndianPhone(dbUser.phone);
      }
      if (dbUser?.name && (!params.customerName || params.customerName === 'Customer')) {
        resolvedName = dbUser.name;
      }
    }

    const consent = evaluateCustomerAlertConsent({
      featureEnabled,
      userWhatsAppOptIn: userOptIn,
      phoneE164: resolvedPhone,
    });

    if (!consent.allowed || !resolvedPhone) {
      return { queued: false, reason: consent.reason || 'NO_OPT_IN' };
    }

    const template = resolveOrderAlertTemplate(params.eventType);
    if (!template.templateName) {
      return { queued: false, reason: 'TEMPLATE_NOT_CONFIGURED' };
    }

    const msgPayload = buildOrderAlertMessagePayload({
      eventType: params.eventType,
      orderNumber: params.orderNumber,
      customerName: resolvedName,
      branchName: params.branchName,
      orderType: params.orderType,
      pickupCode: params.pickupCode,
      templateName: template.templateName,
    });

    const dedupeKey = `WA:${params.eventType}:${params.orderId}`;
    const recipientHash = hashOtpIdentifier(resolvedPhone, getHashSecret());

    const existing = await prisma.notificationOutbox.findUnique({
      where: { dedupeKey },
      select: { id: true },
    });
    if (existing) {
      return { queued: false, reason: 'ALREADY_QUEUED', outboxId: existing.id };
    }

    const created = await prisma.notificationOutbox.create({
      data: {
        channel: NotificationChannel.WHATSAPP,
        eventType: params.eventType,
        orderId: params.orderId,
        branchId: params.branchId,
        userId: params.userId ?? null,
        recipientHash,
        recipientE164: resolvedPhone,
        payload: {
          ...msgPayload,
          smsFallbackTemplateId: template.smsFallbackTemplateId,
        } as unknown as Prisma.InputJsonValue,
        status: NotificationOutboxStatus.PENDING,
        attempts: 0,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        dedupeKey,
      },
      select: { id: true },
    });

    // Optional Upstash QStash async trigger, otherwise best-effort single inline flush
    if (!deps?.skipInlineFlush) {
      const triggeredQStash = await tryTriggerQStashNotificationJob();
      if (!triggeredQStash) {
        await processNotificationOutboxBatch(
          { limit: 3, outboxId: created.id },
          {
            whatsappProvider: deps?.whatsappProvider,
            smsProvider: deps?.smsProvider,
          }
        );
      }
    }

    return { queued: true, outboxId: created.id };
  } catch (err) {
    console.error(
      `[Outbox] Non-blocking alert enqueue failed for order ${params.orderNumber}:`,
      err instanceof Error ? err.message : 'Unknown error'
    );
    return { queued: false, reason: 'INTERNAL_ERROR' };
  }
}

async function tryTriggerQStashNotificationJob(): Promise<boolean> {
  const qstashToken = process.env.QSTASH_TOKEN?.trim();
  const qstashUrl = (process.env.QSTASH_URL || 'https://qstash.upstash.io').replace(/\/+$/, '');
  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
  ).replace(/\/+$/, '');

  if (!qstashToken || !appUrl || appUrl.includes('localhost')) {
    return false;
  }

  try {
    const targetUrl = `${appUrl}/api/jobs/notifications`;
    const res = await fetch(`${qstashUrl}/v2/publish/${targetUrl}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${qstashToken}`,
        'content-type': 'application/json',
        'Upstash-Retries': '3',
      },
      body: JSON.stringify({ trigger: 'outbox-enqueue' }),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function processNotificationOutboxBatch(
  opts?: { limit?: number; outboxId?: string },
  deps?: {
    whatsappProvider?: WhatsAppProvider;
    smsProvider?: SmsProvider;
    now?: Date;
  }
): Promise<{
  processed: number;
  sent: number;
  failed: number;
  dead: number;
}> {
  await ensureNotificationOutboxSchema();

  const now = deps?.now ?? new Date();
  const limit = Math.min(Math.max(opts?.limit ?? 25, 1), 100);
  const waProvider = deps?.whatsappProvider ?? getWhatsAppProvider();
  const smsProvider = deps?.smsProvider ?? getSmsProvider();

  const dueRows = await prisma.notificationOutbox.findMany({
    where: {
      ...(opts?.outboxId ? { id: opts.outboxId } : {}),
      status: {
        in: [NotificationOutboxStatus.PENDING, NotificationOutboxStatus.FAILED],
      },
      nextAttemptAt: { lte: now },
    },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
  });

  let processed = 0;
  let sent = 0;
  let failed = 0;
  let dead = 0;

  for (const row of dueRows) {
    // Claim atomically to prevent double delivery across overlapping workers
    const claimed = await prisma.notificationOutbox.updateMany({
      where: {
        id: row.id,
        status: {
          in: [NotificationOutboxStatus.PENDING, NotificationOutboxStatus.FAILED],
        },
      },
      data: {
        status: NotificationOutboxStatus.PROCESSING,
      },
    });

    if (claimed.count !== 1) {
      continue;
    }

    processed += 1;
    const payload = (row.payload || {}) as unknown as OutboxPayloadShape;
    const phone = row.recipientE164;

    if (!phone) {
      await prisma.notificationOutbox.update({
        where: { id: row.id },
        data: {
          status: NotificationOutboxStatus.DEAD,
          attempts: row.attempts + 1,
          lastError: 'Missing recipient phone number',
        },
      });
      dead += 1;
      continue;
    }

    let delivered = false;
    let failureMsg = 'Unknown delivery failure';

    try {
      const waResult = await waProvider.sendTemplateMessage({
        phoneE164: phone,
        templateName: payload.templateName || 'order_ready_alert',
        customerName: payload.customerName,
        bodyValues: Array.isArray(payload.bodyValues) ? payload.bodyValues : [],
        optOutNote: payload.optOutNote || 'Reply STOP to opt out.',
      });

      if (waResult.sent) {
        delivered = true;
      } else {
        failureMsg = waResult.error || 'WhatsApp delivery rejected';

        // SMS fallback when explicitly configured for transactional order alerts
        if (payload.smsFallbackTemplateId && smsProvider.sendTransactional) {
          const smsRes = await smsProvider.sendTransactional({
            phoneE164: phone,
            message: payload.smsSummary || '',
            flowTemplateId: payload.smsFallbackTemplateId,
            variables: {
              var1: payload.bodyValues?.[1] || '',
            },
          });
          if (smsRes.sent) {
            delivered = true;
          } else if (smsRes.error) {
            failureMsg = `${failureMsg}; SMS fallback: ${smsRes.error}`;
          }
        }
      }
    } catch (err) {
      failureMsg = err instanceof Error ? err.message : 'Exception during send';
    }

    const nextAttempts = row.attempts + 1;

    if (delivered) {
      await prisma.notificationOutbox.update({
        where: { id: row.id },
        data: {
          status: NotificationOutboxStatus.SENT,
          attempts: nextAttempts,
          sentAt: now,
          lastError: null,
        },
      });
      sent += 1;
    } else {
      const retryDecision = computeNextRetryTimestamp({
        attemptsAfterFailure: nextAttempts,
        now,
      });

      await prisma.notificationOutbox.update({
        where: { id: row.id },
        data: {
          status:
            retryDecision.status === 'DEAD'
              ? NotificationOutboxStatus.DEAD
              : NotificationOutboxStatus.FAILED,
          attempts: nextAttempts,
          nextAttemptAt: retryDecision.nextAttemptAt,
          lastError: failureMsg.slice(0, 500),
        },
      });

      console.warn(
        `[Outbox] Delivery attempt ${nextAttempts} failed (${retryDecision.status}) for ${maskPhone(phone)}: ${failureMsg}`
      );

      if (retryDecision.status === 'DEAD') {
        dead += 1;
      } else {
        failed += 1;
      }
    }
  }

  return { processed, sent, failed, dead };
}

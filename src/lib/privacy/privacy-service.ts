import 'server-only';
import crypto from 'crypto';
import { cookies } from 'next/headers';
import { ConsentPurpose, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { maskEmail, maskPhone } from '@/lib/security/pii-mask';
import { ROLE_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/lib/auth/session';
import { ensureLoyaltySchema } from '@/lib/loyalty/loyalty-schema-ensure';
import { ensureInvoiceSchema } from '@/lib/invoices/invoice-schema-ensure';
import { ensurePrivacyConsentSchema } from './privacy-schema-ensure';
import {
  buildAnonymizedUserFields,
  CONSENT_POLICY_VERSION,
  sanitizePrivacyExportJson,
} from './privacy-core';

export interface CustomerConsentSnapshot {
  essentialGranted: boolean;
  analyticsGranted: boolean;
  whatsappUpdatesGranted: boolean;
  marketingGranted: boolean;
  recentLogs: Array<{
    id: string;
    purpose: ConsentPurpose;
    version: string;
    grantedAt: string;
    withdrawnAt: string | null;
  }>;
  stats: {
    ordersCount: number;
    invoicesCount: number;
    reviewsCount: number;
  };
}

export async function recordConsentChoices(params: {
  userId?: string | null;
  anonymousId?: string | null;
  choices: Partial<Record<ConsentPurpose, boolean>>;
  version?: string;
}): Promise<void> {
  await ensurePrivacyConsentSchema();
  const version = params.version || CONSENT_POLICY_VERSION;
  const now = new Date();

  const entries = Object.entries(params.choices) as Array<
    [ConsentPurpose, boolean | undefined]
  >;

  await prisma.$transaction(async (tx) => {
    for (const [purpose, granted] of entries) {
      if (granted === undefined) continue;

      if (granted) {
        if (params.userId) {
          await tx.consentLog.updateMany({
            where: {
              userId: params.userId,
              purpose,
              withdrawnAt: null,
            },
            data: { withdrawnAt: now },
          });
        }
        await tx.consentLog.create({
          data: {
            userId: params.userId ?? null,
            anonymousId: params.anonymousId ?? null,
            purpose,
            version,
            grantedAt: now,
            withdrawnAt: null,
          },
        });
      } else {
        if (params.userId) {
          const updated = await tx.consentLog.updateMany({
            where: {
              userId: params.userId,
              purpose,
              withdrawnAt: null,
            },
            data: { withdrawnAt: now },
          });
          if (updated.count === 0) {
            await tx.consentLog.create({
              data: {
                userId: params.userId,
                anonymousId: params.anonymousId ?? null,
                purpose,
                version,
                grantedAt: now,
                withdrawnAt: now,
              },
            });
          }
        } else if (params.anonymousId) {
          const updated = await tx.consentLog.updateMany({
            where: {
              anonymousId: params.anonymousId,
              purpose,
              withdrawnAt: null,
            },
            data: { withdrawnAt: now },
          });
          if (updated.count === 0) {
            await tx.consentLog.create({
              data: {
                userId: null,
                anonymousId: params.anonymousId,
                purpose,
                version,
                grantedAt: now,
                withdrawnAt: now,
              },
            });
          }
        }
      }
    }

    if (params.userId && params.choices.WHATSAPP_UPDATES !== undefined) {
      await tx.user.update({
        where: { id: params.userId },
        data: { whatsappOptIn: Boolean(params.choices.WHATSAPP_UPDATES) },
      });
    }
  });
}

export async function getCustomerPrivacySnapshot(
  userId: string
): Promise<CustomerConsentSnapshot> {
  await Promise.all([ensurePrivacyConsentSchema(), ensureInvoiceSchema()]);

  const [user, logs, ordersCount, invoicesCount, reviewsCount] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          whatsappOptIn: true,
          customer: { select: { id: true } },
        },
      }),
      prisma.consentLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.order.count({
        where: {
          OR: [{ createdBy: userId }, { customer: { userId } }],
        },
      }),
      prisma.invoice.count({
        where: {
          order: {
            OR: [{ createdBy: userId }, { customer: { userId } }],
          },
        },
      }),
      prisma.review.count({
        where: { customer: { userId } },
      }),
    ]);

  const latestByPurpose = new Map<ConsentPurpose, (typeof logs)[number]>();
  for (const log of logs) {
    if (!latestByPurpose.has(log.purpose)) {
      latestByPurpose.set(log.purpose, log);
    }
  }

  const isGranted = (purpose: ConsentPurpose, fallback = false) => {
    const rec = latestByPurpose.get(purpose);
    if (!rec) return fallback;
    return rec.withdrawnAt === null;
  };

  return {
    essentialGranted: true,
    analyticsGranted: isGranted(ConsentPurpose.ANALYTICS, false),
    whatsappUpdatesGranted: Boolean(
      user?.whatsappOptIn ?? isGranted(ConsentPurpose.WHATSAPP_UPDATES, false)
    ),
    marketingGranted: isGranted(ConsentPurpose.MARKETING, false),
    recentLogs: logs.map((l) => ({
      id: l.id,
      purpose: l.purpose,
      version: l.version,
      grantedAt: l.grantedAt.toISOString(),
      withdrawnAt: l.withdrawnAt ? l.withdrawnAt.toISOString() : null,
    })),
    stats: {
      ordersCount,
      invoicesCount,
      reviewsCount,
    },
  };
}

export async function exportCustomerPersonalData(userId: string): Promise<{
  filename: string;
  jsonContent: string;
}> {
  await Promise.all([
    ensurePrivacyConsentSchema(),
    ensureLoyaltySchema(),
    ensureInvoiceSchema(),
  ]);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      addresses: true,
      whatsappOptIn: true,
      referralCode: true,
      emailVerified: true,
      phoneVerified: true,
      createdAt: true,
      role: { select: { name: true } },
      customer: {
        select: {
          id: true,
          address: true,
          notes: true,
          reviews: {
            select: {
              id: true,
              rating: true,
              comment: true,
              status: true,
              createdAt: true,
              menuItem: { select: { name: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      },
      loyaltyAccount: {
        select: {
          pointsBalance: true,
          lifetimeEarned: true,
          lifetimeRedeemed: true,
          transactions: {
            select: {
              id: true,
              type: true,
              points: true,
              description: true,
              expiresAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      },
      consentLogs: {
        select: {
          purpose: true,
          version: true,
          grantedAt: true,
          withdrawnAt: true,
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (!user) {
    throw new Error('User account not found.');
  }

  const orders = await prisma.order.findMany({
    where: {
      OR: [
        { createdBy: userId },
        ...(user.customer?.id ? [{ customerId: user.customer.id }] : []),
      ],
    },
    orderBy: { createdAt: 'desc' },
    select: {
      orderNumber: true,
      orderType: true,
      status: true,
      deliveryAddress: true,
      subtotal: true,
      discountAmount: true,
      taxAmount: true,
      packagingCharge: true,
      deliveryCharge: true,
      totalAmount: true,
      couponCode: true,
      createdAt: true,
      branch: { select: { name: true, slug: true } },
      items: {
        select: {
          itemName: true,
          variantName: true,
          quantity: true,
          unitPrice: true,
          totalPrice: true,
        },
      },
      invoice: {
        select: {
          invoiceNumber: true,
          financialYear: true,
          total: true,
          issuedAt: true,
        },
      },
    },
  });

  const exportPayload = {
    schemaVersion: 'dpdp-export-v1',
    exportedAt: new Date().toISOString(),
    profile: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role.name,
      whatsappOptIn: user.whatsappOptIn,
      emailVerifiedAt: user.emailVerified?.toISOString() ?? null,
      phoneVerifiedAt: user.phoneVerified?.toISOString() ?? null,
      referralCode: user.referralCode,
      memberSince: user.createdAt.toISOString(),
    },
    addresses: {
      defaultAddress: user.customer?.address ?? null,
      savedAddresses: Array.isArray(user.addresses) ? user.addresses : [],
    },
    orders: orders.map((o) => ({
      orderNumber: o.orderNumber,
      branch: o.branch.name,
      orderType: o.orderType,
      status: o.status,
      deliveryAddress: o.deliveryAddress,
      subtotal: Number(o.subtotal),
      discountAmount: Number(o.discountAmount),
      taxAmount: Number(o.taxAmount),
      packagingCharge: Number(o.packagingCharge),
      deliveryCharge: Number(o.deliveryCharge),
      totalAmount: Number(o.totalAmount),
      couponCode: o.couponCode,
      placedAt: o.createdAt.toISOString(),
      items: o.items.map((it) => ({
        name: it.itemName,
        variant: it.variantName,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        totalPrice: Number(it.totalPrice),
      })),
      gstInvoice: o.invoice
        ? {
            invoiceNumber: o.invoice.invoiceNumber,
            financialYear: o.invoice.financialYear,
            total: Number(o.invoice.total),
            issuedAt: o.invoice.issuedAt.toISOString(),
          }
        : null,
    })),
    reviews: (user.customer?.reviews ?? []).map((r) => ({
      item: r.menuItem?.name ?? null,
      rating: r.rating,
      comment: r.comment,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
    loyalty: user.loyaltyAccount
      ? {
          pointsBalance: user.loyaltyAccount.pointsBalance,
          lifetimeEarned: user.loyaltyAccount.lifetimeEarned,
          lifetimeRedeemed: user.loyaltyAccount.lifetimeRedeemed,
          transactions: user.loyaltyAccount.transactions.map((tx) => ({
            type: tx.type,
            points: tx.points,
            description: tx.description,
            expiresAt: tx.expiresAt?.toISOString() ?? null,
            createdAt: tx.createdAt.toISOString(),
          })),
        }
      : null,
    consents: user.consentLogs.map((c) => ({
      purpose: c.purpose,
      version: c.version,
      grantedAt: c.grantedAt.toISOString(),
      withdrawnAt: c.withdrawnAt?.toISOString() ?? null,
    })),
  };

  await createAuditLog({
    actorUserId: userId,
    action: 'PRIVACY_DATA_EXPORTED',
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: userId,
    description: `Customer (${maskEmail(user.email)}) downloaded self-service DPDP personal data JSON archive`,
    metadata: {
      orderCount: orders.length,
    },
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  return {
    filename: `oven-xpress-personal-data-${dateTag}.json`,
    jsonContent: sanitizePrivacyExportJson(exportPayload),
  };
}

export async function anonymizeCustomerAccount(params: {
  userId: string;
  confirmationText: string;
}): Promise<{ success: boolean; error?: string }> {
  if (params.confirmationText.trim().toUpperCase() !== 'DELETE MY ACCOUNT') {
    return {
      success: false,
      error: 'Please type DELETE MY ACCOUNT exactly to confirm permanent anonymization.',
    };
  }

  await Promise.all([ensurePrivacyConsentSchema(), ensureInvoiceSchema()]);

  const existingUser = await prisma.user.findUnique({
    where: { id: params.userId },
    include: {
      role: { select: { name: true } },
      customer: { select: { id: true } },
    },
  });

  if (!existingUser) {
    return { success: false, error: 'Account not found.' };
  }

  if (existingUser.role.name.toUpperCase() !== 'CUSTOMER') {
    return {
      success: false,
      error:
        'Staff, Manager, and Owner accounts cannot be self-deleted for audit continuity. Contact the business Owner.',
    };
  }

  const anon = buildAnonymizedUserFields(params.userId);
  const maskedOriginalEmail = maskEmail(existingUser.email);
  const maskedOriginalPhone = existingUser.phone
    ? maskPhone(existingUser.phone)
    : null;
  const randomInvalidPasswordHash = `DELETED_${crypto.randomBytes(32).toString('hex')}`;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany({ where: { userId: params.userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId: params.userId } });
    await tx.emailVerificationToken.deleteMany({ where: { userId: params.userId } });
    await tx.customerWishlist.deleteMany({ where: { userId: params.userId } });

    await tx.consentLog.updateMany({
      where: { userId: params.userId, withdrawnAt: null },
      data: { withdrawnAt: now },
    });

    await tx.user.update({
      where: { id: params.userId },
      data: {
        name: anon.name,
        email: anon.email,
        phone: null,
        addresses: [] as Prisma.InputJsonValue,
        avatarUrl: null,
        passwordHash: randomInvalidPasswordHash,
        isActive: false,
        emailVerified: null,
        phoneVerified: null,
        whatsappOptIn: false,
        referralCode: null,
      },
    });

    const customerIds: string[] = [];
    if (existingUser.customer?.id) {
      customerIds.push(existingUser.customer.id);
      await tx.customer.update({
        where: { id: existingUser.customer.id },
        data: {
          name: anon.name,
          phone: anon.customerPhone,
          email: null,
          address: null,
          notes: 'Anonymized per customer DPDP erasure request.',
          status: 'INACTIVE',
        },
      });
    }

    // Preserve financial Order & Invoice records while stripping PII
    const affectedOrders = await tx.order.findMany({
      where: {
        OR: [
          { createdBy: params.userId },
          ...(customerIds.length > 0 ? [{ customerId: { in: customerIds } }] : []),
        ],
      },
      select: { id: true },
    });
    const orderIds = affectedOrders.map((o) => o.id);

    if (orderIds.length > 0) {
      await tx.order.updateMany({
        where: { id: { in: orderIds } },
        data: {
          customerName: anon.name,
          customerPhone: anon.orderPhone,
          deliveryAddress: null,
          deliveryNotes: null,
          notes: null,
        },
      });

      await tx.invoice.updateMany({
        where: { orderId: { in: orderIds } },
        data: {
          buyerName: anon.name,
          buyerGstin: null,
        },
      });
    }

    await tx.couponUsage.updateMany({
      where: {
        OR: [
          { userId: params.userId },
          ...(customerIds.length > 0 ? [{ customerId: { in: customerIds } }] : []),
        ],
      },
      data: {
        customerName: anon.name,
        customerPhone: null,
        customerEmail: null,
      },
    });
  });

  await createAuditLog({
    actorUserId: params.userId,
    action: 'PRIVACY_ACCOUNT_DELETED',
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: params.userId,
    description: `Customer account (${maskedOriginalEmail}) completed DPDP self-service erasure; orders/invoices preserved as anonymized accounting rows.`,
    metadata: {
      maskedEmail: maskedOriginalEmail,
      maskedPhone: maskedOriginalPhone,
      anonymizedRef: anon.digest,
    },
  });

  try {
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE_NAME);
    cookieStore.delete(ROLE_COOKIE_NAME);
  } catch {
    // Ignore outside cookie-mutable context
  }

  return { success: true };
}

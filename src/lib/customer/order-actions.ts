'use server';

import { randomInt } from 'node:crypto';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/db/prisma';
import { getCurrentUser } from '@/lib/auth/guards';
import { revalidatePath } from 'next/cache';
import type { OrderType, PaymentMethod, Prisma } from '@prisma/client';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { publishOrderCreated, publishOrderStatusChanged, publishPaymentUpdated } from '@/lib/realtime/event-bus';
import { generateTrackingToken, authorizeOrderAccess } from '@/lib/customer/tracking-token';
import { recordCouponUsage } from '@/lib/coupons/coupon-service';
import { prepareValidatedCustomerOrder } from '@/lib/customer/order-pricing-server';
import { dispatchOrderStatusAlerts } from '@/lib/notifications/order-alert-dispatcher';
import { markCheckoutIntentConverted } from '@/lib/notifications/checkout-nudge-service';
import { ensureNotificationOutboxSchema } from '@/lib/notifications/outbox-schema-ensure';
import { buildPickupQrPayload, generatePickupQrDataUrl } from '@/lib/orders/pickup-code';
import { ensureInvoiceSchema } from '@/lib/invoices/invoice-schema-ensure';
import { validateOptionalGstin } from '@/lib/settings/legal-validators';
import { ensureAttributionSchema } from '@/lib/marketing/attribution-schema-ensure';
import {
  parseAttributionCookie,
  UTM_COOKIE_NAME,
} from '@/lib/marketing/attribution-core';
import { ensureLoyaltySchema } from '@/lib/loyalty/loyalty-schema-ensure';
import {
  getLoyaltyRateConfig,
  redeemLoyaltyPointsInTx,
  reverseLoyaltyOnOrderCancelled,
} from '@/lib/loyalty/loyalty-service';
import { calculateRedemptionQuote } from '@/lib/loyalty/loyalty-core';
import { getProductImage } from '@/lib/customer/menu-utils';
import { canCustomerCancelOrderStatus } from '@/lib/orders/transitions';
import { sanitizeCustomerCancellationReason } from '@/lib/orders/cancellation-utils';
import { generateOrderNumber, formatOrderNumberDateKeyIST } from '@/lib/orders/order-number';
import { assertBranchCapacityAvailable } from '@/lib/customer/capacity-service';
import { invalidateDashboardCaches } from '@/lib/cache/cache-service';
import {
  buildOrderFingerprint,
  DUPLICATE_ORDER_WINDOW_MINUTES,
  extractStoredAddOnIds,
  formatMinutesAgoLabel,
  type DuplicateOrderInfo,
} from '@/lib/orders/duplicate-order-utils';
import { expireStalePendingOnlineOrders } from '@/lib/orders/pending-expiry';
import {
  buildPhoneMatchVariants,
  normalizeIndianPhone,
} from '@/lib/utils/phone';

class BranchCapacityExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BranchCapacityExceededError';
  }
}

class DuplicateOrderDetectedError extends Error {
  duplicateOrder: DuplicateOrderInfo;

  constructor(duplicateOrder: DuplicateOrderInfo, message: string) {
    super(message);
    this.name = 'DuplicateOrderDetectedError';
    this.duplicateOrder = duplicateOrder;
  }
}

export interface CheckoutOrderItem {
  menuItemId: string;
  quantity: number;
  variantName?: string;
  addOnIds?: string[];
}

export interface CheckoutPayload {
  branchId: string;
  orderType: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';
  tableNumber?: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress?: string;
  deliveryNotes?: string;
  items: CheckoutOrderItem[];
  couponCode?: string;
  couponInstruction?: string;
  paymentMethod: 'CASH' | 'UPI' | 'ONLINE' | 'CARD';
  scheduledFor?: string;
  allowDuplicate?: boolean;
  replacePendingOrderId?: string;
  whatsappOptIn?: boolean;
  buyerGstin?: string;
  redeemLoyaltyPoints?: number;
}

export interface CheckoutResult {
  success: boolean;
  error?: string;
  code?: 'DUPLICATE_ORDER';
  duplicateOrder?: DuplicateOrderInfo;
  orderNumber?: string;
  orderId?: string;
  trackingToken?: string;
  trackingUrl?: string;
}

type DbReader = Prisma.TransactionClient | typeof prisma;

function normalizePhoneDigits(phone?: string | null): string {
  return (phone || '').replace(/\D/g, '');
}

async function resolveCustomerLookupForActor(params: {
  currentUserId?: string;
  customerPhone?: string;
}) {
  if (params.currentUserId) {
    const linkedCustomer = await prisma.customer.findUnique({
      where: { userId: params.currentUserId },
      select: { id: true },
    });
    return linkedCustomer?.id ?? null;
  }
  const cleanPhone = params.customerPhone?.trim();
  if (cleanPhone) {
    const guestCustomer = await prisma.customer.findUnique({
      where: { phone: cleanPhone },
      select: { id: true, userId: true },
    });
    if (guestCustomer && !guestCustomer.userId) {
      return guestCustomer.id;
    }
  }
  return null;
}

async function findRecentMatchingCustomerOrder(
  db: DbReader,
  params: {
    branchId: string;
    orderType: string;
    items: CheckoutOrderItem[];
    currentUserId?: string;
    customerId?: string | null;
    customerPhone?: string;
    excludeOrderId?: string;
  }
): Promise<DuplicateOrderInfo | null> {
  const {
    branchId,
    orderType,
    items,
    currentUserId,
    customerId,
    customerPhone,
    excludeOrderId,
  } = params;

  if (!items || items.length === 0 || !branchId) return null;

  const cleanPhone = customerPhone?.trim() || '';
  const phoneDigits = normalizePhoneDigits(cleanPhone);

  const actorConditions: Prisma.OrderWhereInput[] = [];
  if (currentUserId) {
    actorConditions.push({ createdBy: currentUserId });
  }
  if (customerId) {
    actorConditions.push({ customerId });
  }
  if (cleanPhone && phoneDigits.length >= 8) {
    if (currentUserId) {
      actorConditions.push({ customerPhone: cleanPhone });
    } else {
      actorConditions.push({
        customerPhone: cleanPhone,
        createdBy: 'CUSTOMER_SELF_SERVICE',
      });
    }
  }

  if (actorConditions.length === 0) {
    return null;
  }

  const cutoff = new Date(Date.now() - DUPLICATE_ORDER_WINDOW_MINUTES * 60 * 1000);
  const targetFingerprint = buildOrderFingerprint({ branchId, orderType, items });

  const recentCandidates = await db.order.findMany({
    where: {
      branchId,
      orderType: orderType as OrderType,
      createdAt: { gte: cutoff },
      status: {
        in: [
          OrderStatus.PENDING,
          OrderStatus.CONFIRMED,
          OrderStatus.PREPARING,
          OrderStatus.READY,
        ],
      },
      ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
      OR: actorConditions,
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: {
      id: true,
      orderNumber: true,
      branchId: true,
      orderType: true,
      status: true,
      totalAmount: true,
      createdAt: true,
      items: {
        select: {
          menuItemId: true,
          quantity: true,
          variantName: true,
          addOns: true,
        },
      },
      payments: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          method: true,
          status: true,
        },
      },
    },
  });

  const nowMs = Date.now();
  const orderedCandidates = [...recentCandidates].sort((a, b) => {
    const aIsPending = a.status === OrderStatus.PENDING ? 1 : 0;
    const bIsPending = b.status === OrderStatus.PENDING ? 1 : 0;
    if (aIsPending !== bIsPending) return aIsPending - bIsPending;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  for (const candidate of orderedCandidates) {
    const candidateFingerprint = buildOrderFingerprint({
      branchId: candidate.branchId,
      orderType: candidate.orderType,
      items: candidate.items.map((i) => ({
        menuItemId: i.menuItemId,
        quantity: i.quantity,
        variantName: i.variantName,
        addOnIds: extractStoredAddOnIds(i.addOns),
      })),
    });

    if (candidateFingerprint !== targetFingerprint) {
      continue;
    }

    const paymentMethod = candidate.payments[0]?.method || 'CASH';
    const paymentStatus = candidate.payments[0]?.status || 'PENDING';
    const isUnpaidPending =
      candidate.status === OrderStatus.PENDING && paymentStatus !== PaymentStatus.SUCCESS;
    const minutesAgo = Math.max(
      0,
      Math.floor((nowMs - candidate.createdAt.getTime()) / 60000)
    );

    return {
      orderId: candidate.id,
      orderNumber: candidate.orderNumber,
      status: candidate.status,
      paymentStatus,
      paymentMethod,
      orderType: candidate.orderType,
      totalAmount: Number(candidate.totalAmount),
      createdAt: candidate.createdAt.toISOString(),
      minutesAgo,
      trackingUrl: `/track/${candidate.orderNumber}`,
      isUnpaidPending,
      itemCount: candidate.items.reduce((sum, i) => sum + i.quantity, 0),
    };
  }

  return null;
}

export async function checkDuplicateCustomerOrderAction(params: {
  branchId: string;
  orderType: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';
  customerPhone?: string;
  items: CheckoutOrderItem[];
  excludeOrderId?: string;
}): Promise<{ hasDuplicate: boolean; duplicateOrder?: DuplicateOrderInfo }> {
  try {
    const currentUser = await getCurrentUser();
    const customerId = await resolveCustomerLookupForActor({
      currentUserId: currentUser?.id,
      customerPhone: params.customerPhone,
    });

    await expireStalePendingOnlineOrders({
      userId: currentUser?.id,
      customerId: customerId || undefined,
    });

    const match = await findRecentMatchingCustomerOrder(prisma, {
      branchId: params.branchId,
      orderType: params.orderType,
      items: params.items,
      currentUserId: currentUser?.id,
      customerId,
      customerPhone: params.customerPhone,
      excludeOrderId: params.excludeOrderId,
    });

    if (!match) {
      return { hasDuplicate: false };
    }

    return { hasDuplicate: true, duplicateOrder: match };
  } catch (err) {
    console.error('checkDuplicateCustomerOrderAction error:', err);
    return { hasDuplicate: false };
  }
}

export async function abandonPendingOrderAction(
  orderId: string,
  trackingToken?: string,
  reason?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!orderId) return { success: false, error: 'Missing order ID.' };

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        branchId: true,
        orderType: true,
        customerId: true,
        trackingTokenHash: true,
        createdBy: true,
        payments: {
          select: { status: true },
        },
      },
    });

    if (!order) {
      return { success: false, error: 'Pending order not found.' };
    }

    const currentUser = await getCurrentUser();
    const auth = await authorizeOrderAccess(order, currentUser, trackingToken);
    if (!auth.authorized) {
      return { success: false, error: 'Not authorized to cancel this pending order.' };
    }

    if (order.status !== OrderStatus.PENDING) {
      return { success: false, error: `Order #${order.orderNumber} is already ${order.status}.` };
    }

    if (order.payments.some((p) => p.status === PaymentStatus.SUCCESS)) {
      return {
        success: false,
        error: `Order #${order.orderNumber} already has a verified payment.`,
      };
    }

    const now = new Date();
    const cancellationReason =
      reason || 'Abandoned unpaid online checkout before completing payment';

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: now,
          cancellationReason,
        },
      });

      await tx.payment.updateMany({
        where: {
          orderId: order.id,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: {
          status: PaymentStatus.CANCELLED,
          notes: cancellationReason,
        },
      });

      await tx.orderAuditLog.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.PENDING,
          toStatus: OrderStatus.CANCELLED,
          performedBy: currentUser?.name || 'CUSTOMER',
          userId: currentUser?.id || null,
          notes: cancellationReason,
        },
      });
    });

    try {
      publishOrderStatusChanged({
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        fromStatus: 'PENDING',
        toStatus: 'CANCELLED',
        orderType: order.orderType,
        updatedAt: now.toISOString(),
      });
    } catch {
      // Non-critical realtime error
    }

    try {
      await invalidateDashboardCaches();
      revalidatePath('/orders');
      revalidatePath('/owner');
      revalidatePath('/manager');
      revalidatePath('/staff');
      revalidatePath('/kitchen');
      revalidatePath('/account');
      revalidatePath('/account/orders');
      revalidatePath(`/track/${order.orderNumber}`);
    } catch {
      // Non-critical revalidation error
    }

    return { success: true };
  } catch (err) {
    console.error('abandonPendingOrderAction error:', err);
    return { success: false, error: 'Could not cancel pending order.' };
  }
}

export async function createCustomerOrderAction(
  payload: CheckoutPayload
): Promise<CheckoutResult> {
  try {
    const {
      branchId,
      orderType,
      tableNumber,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryNotes,
      items,
      couponCode,
      couponInstruction,
      paymentMethod,
      allowDuplicate = false,
      replacePendingOrderId,
      whatsappOptIn,
      buyerGstin,
      redeemLoyaltyPoints = 0,
    } = payload;

    let cleanBuyerGstin: string | null = null;
    if (buyerGstin && buyerGstin.trim().length > 0) {
      const gstCheck = validateOptionalGstin(buyerGstin);
      if (!gstCheck.success) {
        return {
          success: false,
          error: gstCheck.error || 'Invalid 15-character Buyer GSTIN format.',
        };
      }
      cleanBuyerGstin = gstCheck.data || null;
    }

    await Promise.all([
      ensureInvoiceSchema(),
      ensureAttributionSchema(),
      ensureLoyaltySchema(),
    ]);

    let orderAttribution = null;
    try {
      const cookieStore = await cookies();
      orderAttribution = parseAttributionCookie(cookieStore.get(UTM_COOKIE_NAME)?.value);
    } catch {
      orderAttribution = null;
    }

    if (!items || items.length === 0) {
      return { success: false, error: 'Your cart is empty. Please add items to order.' };
    }

    if (!customerName?.trim() || !customerPhone?.trim()) {
      return { success: false, error: 'Name and phone number are required.' };
    }

    const cleanCustomerPhone = normalizeIndianPhone(customerPhone);
    if (!cleanCustomerPhone) {
      return {
        success: false,
        error: 'Please enter a valid 10-digit Indian mobile number (starting with 6-9).',
      };
    }
    const customerPhoneVariants = buildPhoneMatchVariants(cleanCustomerPhone);

    if (orderType === 'DELIVERY' && !deliveryAddress?.trim()) {
      return { success: false, error: 'Delivery address is required for delivery orders.' };
    }

    // 1–4. Validate branch, operating hours, item prices/variants/add-ons, coupons, and pricing breakdown
    const currentUser = await getCurrentUser();
    const prep = await prepareValidatedCustomerOrder({
      branchId,
      orderType,
      items,
      couponCode,
      couponInstruction,
      customerPhone: cleanCustomerPhone,
      currentUserId: currentUser?.id,
      currentUserEmail: currentUser?.email,
      scheduledFor: payload.scheduledFor,
    });

    if (!prep.success) {
      return { success: false, error: prep.error };
    }

    if (paymentMethod === 'CASH' && !prep.pricingConfig.allowPayAtCounter) {
      return {
        success: false,
        error: 'Pay at counter / Cash is currently disabled at this branch. Please pay online via UPI or Card.',
      };
    }

    const {
      branch,
      validatedOrderItems,
      validatedCouponData,
      subtotal,
      discountAmount,
      taxAmount,
      packagingCharge,
      deliveryCharge,
      totalAmount,
      scheduledDate,
      asJsonAddOns,
    } = prep;

    let preValidatedRedeemPts = 0;
    let preValidatedLoyaltyDiscount = 0;
    const loyaltyConfig = await getLoyaltyRateConfig();
    if (redeemLoyaltyPoints > 0) {
      if (!currentUser?.id) {
        return {
          success: false,
          error: 'Please sign in to redeem loyalty points on your order.',
        };
      }
      const acct = await prisma.loyaltyAccount.findUnique({
        where: { userId: currentUser.id },
        select: { pointsBalance: true },
      });
      const quote = calculateRedemptionQuote({
        requestedPoints: redeemLoyaltyPoints,
        pointsBalance: acct?.pointsBalance ?? 0,
        orderSubtotalAfterCoupon: Math.max(0, subtotal - discountAmount),
        config: loyaltyConfig,
      });
      if (quote.error || quote.redeemablePoints <= 0) {
        return {
          success: false,
          error: quote.error || 'Unable to redeem loyalty points on this order.',
        };
      }
      preValidatedRedeemPts = quote.redeemablePoints;
      preValidatedLoyaltyDiscount = quote.discountRupees;
    }

    let customerId: string | null = null;

    if (currentUser) {
      // Find customer strictly tied to authenticated user to avoid unsafe automatic account linking
      let customer = await prisma.customer.findUnique({
        where: { userId: currentUser.id },
      });

      if (!customer) {
        // Check if an unlinked guest customer record with any variant of this phone exists
        const existingByPhone = await prisma.customer.findFirst({
          where: { phone: { in: customerPhoneVariants } },
        });

        if (existingByPhone && !existingByPhone.userId) {
          customer = await prisma.customer.update({
            where: { id: existingByPhone.id },
            data: {
              userId: currentUser.id,
              phone: cleanCustomerPhone,
              name: customerName,
              email: currentUser.email,
            },
          });
        } else if (!existingByPhone) {
          customer = await prisma.customer.create({
            data: {
              userId: currentUser.id,
              name: customerName,
              phone: cleanCustomerPhone,
              email: currentUser.email,
              address: deliveryAddress || null,
              status: 'ACTIVE',
            },
          });
        }
      }
      customerId = customer?.id || null;
    } else {
      // Guest customer: look up existing customer by normalized phone variants
      const existingCustomer = await prisma.customer.findFirst({
        where: { phone: { in: customerPhoneVariants } },
      });

      if (existingCustomer) {
        // Only associate if it is a pure guest record (not linked to an account)
        if (!existingCustomer.userId) {
          customerId = existingCustomer.id;
        } else {
          // Do not link guest order to a registered customer's account to prevent account contamination.
          customerId = null;
        }
      } else {
        const newCustomer = await prisma.customer.create({
          data: {
            name: customerName,
            phone: cleanCustomerPhone,
            address: deliveryAddress || null,
            status: 'ACTIVE',
          },
        });
        customerId = newCustomer.id;
      }
    }

    // 6. Generate paymentNumber & tracking token; generate sequential OX orderNumber atomically inside tx
    await expireStalePendingOnlineOrders({
      userId: currentUser?.id,
      customerId: customerId || undefined,
    });

    const datePrefix = formatOrderNumberDateKeyIST();
    const paymentNumber = `PAY-${datePrefix}-${randomInt(1000, 9999)}`;
    const { token: trackingToken, tokenHash: trackingTokenHash } = generateTrackingToken();
    const actorLockKey = currentUser?.id || customerId || cleanCustomerPhone || 'guest';

    // 7. Atomic transaction to serialize actor+branch, replace any abandoned pending order,
    //    guard against accidental duplicates, verify rush/slot capacity, and create order + payment
    const createdOrder = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('dup-ord:' || ${actorLockKey} || ':' || ${branchId}))`;

      if (replacePendingOrderId) {
        const pendingToCancel = await tx.order.findUnique({
          where: { id: replacePendingOrderId },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            createdBy: true,
            customerId: true,
            customerPhone: true,
            payments: { select: { status: true } },
          },
        });

        const canCancelPending =
          pendingToCancel &&
          pendingToCancel.status === OrderStatus.PENDING &&
          pendingToCancel.payments.every((p) => p.status !== PaymentStatus.SUCCESS) &&
          ((currentUser?.id &&
            (pendingToCancel.createdBy === currentUser.id ||
              (customerId && pendingToCancel.customerId === customerId))) ||
            (pendingToCancel.createdBy === 'CUSTOMER_SELF_SERVICE' &&
              pendingToCancel.customerPhone === customerPhone.trim()));

        if (canCancelPending && pendingToCancel) {
          const now = new Date();
          await tx.order.update({
            where: { id: pendingToCancel.id },
            data: {
              status: OrderStatus.CANCELLED,
              cancelledAt: now,
              cancellationReason: 'Replaced by new customer order before online payment completion',
            },
          });
          await tx.payment.updateMany({
            where: {
              orderId: pendingToCancel.id,
              status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
            },
            data: {
              status: PaymentStatus.CANCELLED,
              notes: 'Replaced by new customer order attempt',
            },
          });
          await tx.orderAuditLog.create({
            data: {
              orderId: pendingToCancel.id,
              fromStatus: OrderStatus.PENDING,
              toStatus: OrderStatus.CANCELLED,
              performedBy: currentUser?.name || 'CUSTOMER',
              userId: currentUser?.id || null,
              notes: 'Customer replaced unfinished online order with a new checkout submission.',
            },
          });
        }
      }

      if (!allowDuplicate) {
        const duplicateOrder = await findRecentMatchingCustomerOrder(tx, {
          branchId,
          orderType,
          items,
          currentUserId: currentUser?.id,
          customerId,
          customerPhone: cleanCustomerPhone,
          excludeOrderId: replacePendingOrderId,
        });

        if (duplicateOrder) {
          throw new DuplicateOrderDetectedError(
            duplicateOrder,
            `You already placed an identical order (#${duplicateOrder.orderNumber}) ${formatMinutesAgoLabel(duplicateOrder.minutesAgo)}.`
          );
        }
      }

      // Serialize capacity check per branch + target bucket across concurrent checkout requests
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('branch-cap:' || ${branchId}))`;
      const capacityCheck = await assertBranchCapacityAvailable(
        tx,
        branch,
        scheduledDate
      );
      if (!capacityCheck.allowed) {
        throw new BranchCapacityExceededError(capacityCheck.error);
      }

      const orderNumber = await generateOrderNumber(tx, branchId);
      const finalTotalAmount = Math.max(0, totalAmount - preValidatedLoyaltyDiscount);

      // Create order
      const order = await tx.order.create({
        data: {
          orderNumber,
          trackingTokenHash,
          branchId,
          orderType: orderType as OrderType,
          status: 'CONFIRMED',
          customerId,
          customerName,
          customerPhone: cleanCustomerPhone,
          deliveryAddress: deliveryAddress || null,
          deliveryNotes: deliveryNotes || (tableNumber ? `Table: ${tableNumber}` : null),
          subtotal,
          discountAmount: discountAmount + preValidatedLoyaltyDiscount,
          taxAmount,
          packagingCharge,
          deliveryCharge,
          totalAmount: finalTotalAmount,
          loyaltyPointsRedeemed: preValidatedRedeemPts,
          loyaltyDiscountAmount: preValidatedLoyaltyDiscount,
          scheduledFor: scheduledDate,
          notes: deliveryNotes || null,
          couponCode: validatedCouponData?.code || null,
          couponInstruction: validatedCouponData?.instruction || null,
          confirmedAt: new Date(),
          buyerGstin: cleanBuyerGstin,
          utmSource: orderAttribution?.utmSource || null,
          utmMedium: orderAttribution?.utmMedium || null,
          utmCampaign: orderAttribution?.utmCampaign || null,
          utmZone: orderAttribution?.utmZone || null,
          createdBy: currentUser ? currentUser.id : 'CUSTOMER_SELF_SERVICE',
          items: {
            create: validatedOrderItems.map((item) => ({
              menuItemId: item.menuItemId,
              itemName: item.itemName,
              variantName: item.variantName,
              addOns: asJsonAddOns(item.addOns),
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              happyHourDiscountAmount: item.happyHourDiscountAmount,
              totalPrice: item.totalPrice,
            })),
          },
          auditLogs: {
            create: {
              fromStatus: 'PENDING',
              toStatus: 'CONFIRMED',
              performedBy: 'CUSTOMER',
              userId: currentUser?.id || null,
              notes: 'Customer placed order via online storefront',
            },
          },
        },
      });

      if (preValidatedRedeemPts > 0 && currentUser?.id) {
        await redeemLoyaltyPointsInTx({
          tx,
          userId: currentUser.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          requestedPoints: preValidatedRedeemPts,
          subtotalAfterCoupon: Math.max(0, subtotal - discountAmount),
          config: loyaltyConfig,
        });
      }

      // Create Payment record
      await tx.payment.create({
        data: {
          paymentNumber,
          orderId: order.id,
          branchId,
          amount: finalTotalAmount,
          method: paymentMethod as PaymentMethod,
          // TODO(payments): verify non-CASH payment status transitions remain payment-owned
          status: paymentMethod === 'CASH' ? 'PENDING' : 'SUCCESS',
          processedBy: currentUser ? currentUser.name : customerName,
          notes: `Customer checkout via ${paymentMethod}`,
        },
      });

      return order;
    });

    // Record coupon usage in database
    if (validatedCouponData) {
      await recordCouponUsage({
        couponCode: validatedCouponData.code,
        userId: currentUser?.id,
        customerId,
        customerPhone,
        customerEmail: currentUser?.email,
        customerName,
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        discountAmount,
        instruction: validatedCouponData.instruction,
      });
    }

    // Mark any prior abandoned checkout intent as converted
    // TODO(payments): also invoke markCheckoutIntentConverted inside payment webhook on capture
    void markCheckoutIntentConverted({
      branchId,
      orderId: createdOrder.id,
      customerPhone: cleanCustomerPhone,
      userId: currentUser?.id ?? null,
    });

    try {
      await invalidateDashboardCaches();
      revalidatePath(`/track/${createdOrder.orderNumber}`);
      revalidatePath('/account/orders');
      revalidatePath('/owner');
      revalidatePath('/manager');
      revalidatePath('/staff');
      revalidatePath('/orders');
      revalidatePath('/kitchen');
    } catch {
      // Graceful fallback when invoked outside a Next.js request context (e.g. CLI, tests)
    }

    // Emit real-time events strictly after transaction commits
    try {
      if (currentUser?.id && typeof whatsappOptIn === 'boolean') {
        await ensureNotificationOutboxSchema();
        await prisma.user.update({
          where: { id: currentUser.id },
          data: { whatsappOptIn },
        });
      }

      if (createdOrder.status === OrderStatus.CONFIRMED) {
        void dispatchOrderStatusAlerts({
          eventType: 'ORDER_CONFIRMED',
          orderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
          branchId: createdOrder.branchId,
          branchName: branch.name,
          orderType: createdOrder.orderType,
          userId: currentUser?.id ?? null,
          customerPhone: cleanCustomerPhone,
          customerName,
        });
      }
      // // TODO(payments): dispatch ORDER_CONFIRMED WhatsApp alert after Razorpay payment verification succeeds

      publishOrderCreated({
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        branchId: createdOrder.branchId,
        orderType: createdOrder.orderType,
        status: createdOrder.status,
        totalAmount: Number(createdOrder.totalAmount),
        customerName: customerName || 'Customer',
        tableNumber: tableNumber || null,
        itemCount: validatedOrderItems.length,
        createdAt: createdOrder.createdAt.toISOString(),
      });

      if (paymentMethod !== 'CASH') {
        publishPaymentUpdated({
          paymentId: paymentNumber,
          orderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
          branchId: createdOrder.branchId,
          amount: Number(createdOrder.totalAmount),
          status: 'SUCCESS',
          method: paymentMethod,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (realtimeErr) {
      console.error('[Realtime] Failed to publish order created event:', realtimeErr);
    }

    return {
      success: true,
      orderNumber: createdOrder.orderNumber,
      orderId: createdOrder.id,
      trackingToken,
      trackingUrl: `/track/${createdOrder.orderNumber}?token=${trackingToken}`,
    };
  } catch (error) {
    if (error instanceof DuplicateOrderDetectedError) {
      return {
        success: false,
        code: 'DUPLICATE_ORDER',
        duplicateOrder: error.duplicateOrder,
        error: error.message,
      };
    }
    if (error instanceof BranchCapacityExceededError) {
      return {
        success: false,
        error: error.message,
      };
    }
    console.error('Customer checkout error:', error);
    return {
      success: false,
      error: 'An unexpected error occurred while placing your order. Please try again.',
    };
  }
}

export async function getCustomerOrdersAction() {
  const user = await getCurrentUser();
  if (!user || !user.id) return [];

  await Promise.all([
    ensureInvoiceSchema(),
    ensureAttributionSchema(),
    ensureLoyaltySchema(),
  ]);

  // Strictly query customer record belonging to this authenticated user account
  const customer = await prisma.customer.findUnique({
    where: { userId: user.id },
  });

  await expireStalePendingOnlineOrders({
    userId: user.id,
    customerId: customer?.id,
  });

  // Query only orders that were created by this user ID,
  // or assigned to this user's verified customer record.
  const orders = await prisma.order.findMany({
    where: {
      OR: [
        { createdBy: user.id },
        ...(customer ? [{ customerId: customer.id }] : []),
      ],
    },
    include: {
      branch: {
        select: {
          id: true,
          name: true,
          slug: true,
          phone: true,
          address: true,
        },
      },
      items: {
        include: {
          menuItem: {
            select: {
              id: true,
              imageUrl: true,
              description: true,
              category: { select: { name: true } },
            },
          },
        },
      },
      payments: {
        select: {
          method: true,
          status: true,
        },
      },
      auditLogs: {
        where: { notes: 'RECOVERY_COUPON_ISSUED' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { metadata: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return orders.map((o) => {
    const recoveryMeta = o.auditLogs[0]?.metadata as Record<string, unknown> | null;
    const recoveryCode =
      o.status === 'CANCELLED' && typeof recoveryMeta?.couponCode === 'string'
        ? recoveryMeta.couponCode
        : null;
    const recoveryTitle =
      o.status === 'CANCELLED' && typeof recoveryMeta?.title === 'string'
        ? recoveryMeta.title
        : null;

    return {
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      orderType: o.orderType,
      totalAmount: Number(o.totalAmount),
      subtotal: Number(o.subtotal),
      taxAmount: Number(o.taxAmount),
      deliveryCharge: Number(o.deliveryCharge),
      discountAmount: Number(o.discountAmount),
      cancellationReason: sanitizeCustomerCancellationReason(o.cancellationReason),
      recoveryCouponCode: recoveryCode,
      recoveryCouponTitle: recoveryTitle,
      createdAt: o.createdAt.toISOString(),
    branchId: o.branch.id,
    branchName: o.branch.name,
    branchSlug: o.branch.slug,
    branchPhone: o.branch.phone,
    branchAddress: o.branch.address,
    deliveryAddress: o.deliveryAddress,
    paymentMethod: o.payments[0]?.method || 'CASH',
    paymentStatus: o.payments[0]?.status || 'PENDING',
    items: o.items.map((i) => ({
      id: i.id,
      menuItemId: i.menuItemId,
      name: i.itemName,
      quantity: i.quantity,
      price: Number(i.unitPrice),
      totalPrice: Number(i.totalPrice),
      imageUrl: getProductImage(
        i.itemName,
        i.menuItem?.category?.name ?? 'Pizzas',
        i.menuItem?.imageUrl
      ),
      variantName: i.variantName || undefined,
      description: i.menuItem?.description || undefined,
    })),
  };
  });
}

/**
 * Checks whether an order exists and whether the current viewer is authorized to access it.
 */
export async function checkOrderAccess(orderNumber: string, token?: string): Promise<{
  exists: boolean;
  authorized: boolean;
  reason?: string;
}> {
  if (!orderNumber || typeof orderNumber !== 'string') {
    return { exists: false, authorized: false, reason: 'INVALID_ORDER_NUMBER' };
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber },
    select: {
      id: true,
      orderNumber: true,
      branchId: true,
      customerId: true,
      createdBy: true,
      trackingTokenHash: true,
    },
  });

  if (!order) {
    return { exists: false, authorized: false, reason: 'NOT_FOUND' };
  }

  const currentUser = await getCurrentUser();
  const auth = await authorizeOrderAccess(order, currentUser, token);

  return {
    exists: true,
    authorized: auth.authorized,
    reason: auth.reason,
  };
}


export async function getCustomerOrderDetails(orderNumber: string, token?: string) {
  if (!orderNumber || typeof orderNumber !== 'string') {
    return null;
  }

  await Promise.all([
    ensureInvoiceSchema(),
    ensureAttributionSchema(),
    ensureLoyaltySchema(),
  ]);

  const order = await prisma.order.findUnique({
    where: { orderNumber },
    include: {
      branch: {
        select: {
          id: true,
          name: true,
          slug: true,
          phone: true,
          address: true,
          city: true,
        },
      },
      items: {
        include: {
          menuItem: {
            select: {
              id: true,
              imageUrl: true,
              description: true,
              category: { select: { name: true } },
            },
          },
        },
      },
      payments: {
        select: {
          method: true,
          status: true,
          paymentNumber: true,
        },
      },
      auditLogs: {
        where: { notes: 'RECOVERY_COUPON_ISSUED' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { metadata: true },
      },
    },
  });

  if (!order) return null;

  // Strict server-side authorization:
  // Requires Executive role, branch staff assignment, owning authenticated customer,
  // or a cryptographically valid guest tracking token matching the stored token hash.
  const currentUser = await getCurrentUser();
  const auth = await authorizeOrderAccess(order, currentUser, token);
  if (!auth.authorized) {
    // Fail closed: Return null (consistent 404 response without leaking existence or sensitive PII)
    return null;
  }

  let recoveryCoupon: {
    code: string;
    title: string;
    description: string | null;
  } | null = null;
  if (order.status === 'CANCELLED') {
    const recoveryMeta = order.auditLogs[0]?.metadata as Record<string, unknown> | null;
    const recCode = typeof recoveryMeta?.couponCode === 'string' ? recoveryMeta.couponCode : null;
    if (recCode) {
      const activeCoupon = await prisma.coupon.findUnique({
        where: { code: recCode },
        select: { code: true, title: true, description: true, isActive: true },
      });
      if (activeCoupon?.isActive) {
        recoveryCoupon = {
          code: activeCoupon.code,
          title: activeCoupon.title,
          description: activeCoupon.description,
        };
      }
    }
  }

  const pickupPass = buildPickupQrPayload({
    orderId: order.id,
    orderNumber: order.orderNumber,
  });
  const pickupQrDataUrl =
    order.status !== 'CANCELLED' && order.status !== 'COMPLETED'
      ? await generatePickupQrDataUrl(pickupPass.qrPayload).catch(() => null)
      : null;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    orderType: order.orderType,
    pickupCode: pickupPass.formattedCode,
    pickupQrDataUrl,
    subtotal: Number(order.subtotal),
    taxAmount: Number(order.taxAmount),
    packagingCharge: Number(order.packagingCharge ?? 0),
    deliveryCharge: Number(order.deliveryCharge),
    discountAmount: Number(order.discountAmount),
    totalAmount: Number(order.totalAmount),
    cancellationReason: sanitizeCustomerCancellationReason(order.cancellationReason),
    recoveryCoupon,
    scheduledFor: order.scheduledFor?.toISOString() || null,
    createdAt: order.createdAt.toISOString(),
    confirmedAt: order.confirmedAt?.toISOString() || null,
    preparingAt: order.preparingAt?.toISOString() || null,
    readyAt: order.readyAt?.toISOString() || null,
    completedAt: order.completedAt?.toISOString() || null,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryAddress: order.deliveryAddress,
    deliveryNotes: order.deliveryNotes,
    couponCode: order.couponCode,
    couponInstruction: order.couponInstruction,
    branch: {
      id: order.branch.id,
      name: order.branch.name,
      slug: order.branch.slug,
      phone: order.branch.phone,
      address: order.branch.address,
      city: order.branch.city,
    },
    payment: {
      method: order.payments[0]?.method || 'CASH',
      status: order.payments[0]?.status || 'PENDING',
      paymentNumber: order.payments[0]?.paymentNumber || '',
    },
    items: order.items.map((i) => ({
      id: i.id,
      menuItemId: i.menuItemId,
      name: i.itemName,
      quantity: i.quantity,
      price: Number(i.unitPrice),
      totalPrice: Number(i.totalPrice),
      imageUrl: getProductImage(
        i.itemName,
        i.menuItem?.category?.name ?? 'Pizzas',
        i.menuItem?.imageUrl
      ),
      variantName: i.variantName || undefined,
      description: i.menuItem?.description || undefined,
    })),
  };
}

/**
 * Allows an authorized customer (signed in or holding a valid guest tracking token)
 * to cancel their order strictly BEFORE kitchen preparation begins.
 */
export async function cancelCustomerOrderAction(
  orderNumber: string,
  token?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const order = await prisma.order.findUnique({
      where: { orderNumber },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        branchId: true,
        orderType: true,
        customerId: true,
        trackingTokenHash: true,
        createdBy: true,
      },
    });

    if (!order) {
      return { success: false, error: 'Order not found.' };
    }

    const currentUser = await getCurrentUser();
    const auth = await authorizeOrderAccess(order, currentUser, token);
    if (!auth.authorized) {
      return { success: false, error: 'You are not authorized to cancel this order.' };
    }

    if (!canCustomerCancelOrderStatus(order.status)) {
      return {
        success: false,
        error: `Cannot cancel order because kitchen status is already ${order.status}.`,
      };
    }

    const actorName = currentUser?.name || 'Customer';
    const prevStatus = order.status;

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancellationReason: 'Cancelled by customer before preparation started',
        },
      });

      await tx.payment.updateMany({
        where: {
          orderId: order.id,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: {
          status: PaymentStatus.CANCELLED,
          notes: 'Order cancelled by customer before preparation started',
        },
      });

      await tx.orderAuditLog.create({
        data: {
          orderId: order.id,
          fromStatus: prevStatus,
          toStatus: 'CANCELLED',
          performedBy: actorName,
          userId: currentUser?.id || null,
          notes: 'Customer cancelled order before preparation started.',
        },
      });
    });

    void reverseLoyaltyOnOrderCancelled(order.id);

    try {
      publishOrderStatusChanged({
        orderId: order.id,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        fromStatus: prevStatus,
        toStatus: 'CANCELLED',
        orderType: order.orderType,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Non-critical realtime failure
    }

    try {
      await invalidateDashboardCaches();
      revalidatePath('/kitchen');
      revalidatePath('/orders');
      revalidatePath('/owner');
      revalidatePath('/manager');
      revalidatePath('/staff');
      revalidatePath(`/track/${order.orderNumber}`);
      revalidatePath('/account/orders');
    } catch {
      // Non-critical revalidation failure
    }

    return { success: true };
  } catch (err) {
    console.error('cancelCustomerOrderAction error:', err);
    return { success: false, error: 'Unable to cancel order right now. Please contact the kitchen counter.' };
  }
}

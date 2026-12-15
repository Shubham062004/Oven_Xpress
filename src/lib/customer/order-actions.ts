'use server';

import { randomInt } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { getCurrentUser } from '@/lib/auth/guards';
import { revalidatePath } from 'next/cache';
import type { OrderType, PaymentMethod } from '@prisma/client';
import { publishOrderCreated, publishOrderStatusChanged, publishPaymentUpdated } from '@/lib/realtime/event-bus';
import { generateTrackingToken, authorizeOrderAccess } from '@/lib/customer/tracking-token';
import { recordCouponUsage } from '@/lib/coupons/coupon-service';
import { prepareValidatedCustomerOrder } from '@/lib/customer/order-pricing-server';
import { getProductImage } from '@/lib/customer/menu-utils';
import { canCustomerCancelOrderStatus } from '@/lib/orders/transitions';
import { generateOrderNumber, formatOrderNumberDateKeyIST } from '@/lib/orders/order-number';
import { assertBranchCapacityAvailable } from '@/lib/customer/capacity-service';
import { invalidateDashboardCaches } from '@/lib/cache/cache-service';

class BranchCapacityExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BranchCapacityExceededError';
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
}

export interface CheckoutResult {
  success: boolean;
  error?: string;
  orderNumber?: string;
  orderId?: string;
  trackingToken?: string;
  trackingUrl?: string;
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
    } = payload;

    if (!items || items.length === 0) {
      return { success: false, error: 'Your cart is empty. Please add items to order.' };
    }

    if (!customerName?.trim() || !customerPhone?.trim()) {
      return { success: false, error: 'Name and phone number are required.' };
    }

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
      customerPhone,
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

    let customerId: string | null = null;

    if (currentUser) {
      // Find customer strictly tied to authenticated user to avoid unsafe automatic account linking
      let customer = await prisma.customer.findUnique({
        where: { userId: currentUser.id },
      });

      if (!customer) {
        // Check if an unlinked guest customer record with this phone exists
        const existingByPhone = await prisma.customer.findUnique({
          where: { phone: customerPhone },
        });

        if (existingByPhone && !existingByPhone.userId) {
          customer = await prisma.customer.update({
            where: { id: existingByPhone.id },
            data: {
              userId: currentUser.id,
              name: customerName,
              email: currentUser.email,
            },
          });
        } else if (!existingByPhone) {
          customer = await prisma.customer.create({
            data: {
              userId: currentUser.id,
              name: customerName,
              phone: customerPhone,
              email: currentUser.email,
              address: deliveryAddress || null,
              status: 'ACTIVE',
            },
          });
        }
      }
      customerId = customer?.id || null;
    } else {
      // Guest customer: look up existing customer by phone if any
      const existingCustomer = await prisma.customer.findUnique({
        where: { phone: customerPhone },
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
            phone: customerPhone,
            address: deliveryAddress || null,
            status: 'ACTIVE',
          },
        });
        customerId = newCustomer.id;
      }
    }

    // 6. Generate paymentNumber & tracking token; generate sequential OX orderNumber atomically inside tx
    const datePrefix = formatOrderNumberDateKeyIST();
    const paymentNumber = `PAY-${datePrefix}-${randomInt(1000, 9999)}`;
    const { token: trackingToken, tokenHash: trackingTokenHash } = generateTrackingToken();

    // 7. Atomic transaction to verify rush/slot capacity, generate sequential OX orderNumber, create order & payment
    const createdOrder = await prisma.$transaction(async (tx) => {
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
          customerPhone,
          deliveryAddress: deliveryAddress || null,
          deliveryNotes: deliveryNotes || (tableNumber ? `Table: ${tableNumber}` : null),
          subtotal,
          discountAmount,
          taxAmount,
          packagingCharge,
          deliveryCharge,
          totalAmount,
          scheduledFor: scheduledDate,
          notes: deliveryNotes || null,
          couponCode: validatedCouponData?.code || null,
          couponInstruction: validatedCouponData?.instruction || null,
          confirmedAt: new Date(),
          createdBy: currentUser ? currentUser.id : 'CUSTOMER_SELF_SERVICE',
          items: {
            create: validatedOrderItems.map((item) => ({
              menuItemId: item.menuItemId,
              itemName: item.itemName,
              variantName: item.variantName,
              addOns: asJsonAddOns(item.addOns),
              quantity: item.quantity,
              unitPrice: item.unitPrice,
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

      // Create Payment record
      await tx.payment.create({
        data: {
          paymentNumber,
          orderId: order.id,
          branchId,
          amount: totalAmount,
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

  // Strictly query customer record belonging to this authenticated user account
  const customer = await prisma.customer.findUnique({
    where: { userId: user.id },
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
    },
    orderBy: { createdAt: 'desc' },
  });

  return orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    orderType: o.orderType,
    totalAmount: Number(o.totalAmount),
    subtotal: Number(o.subtotal),
    taxAmount: Number(o.taxAmount),
    deliveryCharge: Number(o.deliveryCharge),
    discountAmount: Number(o.discountAmount),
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
  }));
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

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    orderType: order.orderType,
    subtotal: Number(order.subtotal),
    taxAmount: Number(order.taxAmount),
    packagingCharge: Number(order.packagingCharge ?? 0),
    deliveryCharge: Number(order.deliveryCharge),
    discountAmount: Number(order.discountAmount),
    totalAmount: Number(order.totalAmount),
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

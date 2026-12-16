'use server';

import { prisma } from '@/lib/db/prisma';
import { requirePermission, getCurrentUser } from '@/lib/auth/guards';
import { PERMISSIONS, ROLES } from '@/lib/permissions/definitions';
import {
  validateCoupon,
  type ValidateCouponParams,
  type ValidateCouponResult,
} from './coupon-service';
import { revalidatePath } from 'next/cache';
import { revalidateHomeOffersCache } from '@/lib/customer/revalidate-storefront';
import { createNotification } from '@/lib/notifications/notification-service';
import { NotificationSeverity, NotificationType } from '@prisma/client';
import { validateAndNormalizeCouponInput } from './coupon-validation';
import { ensureCouponBillFixedTypeSchema } from './coupon-schema-ensure';
import type {
  CouponDiscountType,
  CouponUserFilter,
  CouponWithStats,
  CreateCouponInput,
  UpdateCouponInput,
  CouponUsageDetail,
  CouponUsageSummaryItem,
} from './coupon-types';

export type {
  CouponDiscountType,
  CouponUserFilter,
  CouponWithStats,
  CreateCouponInput,
  UpdateCouponInput,
  CouponUsageDetail,
  CouponUsageSummaryItem,
};

async function requireOwnerCouponAccess(permissionCode: string) {
  const user = await requirePermission(permissionCode);
  if (user.role.toUpperCase() !== ROLES.OWNER) {
    throw new Error('Forbidden: Coupons management is restricted strictly to the Owner.');
  }
  return user;
}

function mapCouponRecordToStats(c: {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: CouponDiscountType;
  discountValue: unknown;
  minOrderAmount: unknown;
  maxDiscountAmount: unknown;
  freeItemName: string | null;
  requiresInstruction: boolean;
  instructionPrompt: string | null;
  allBranches: boolean;
  branchIds: unknown;
  userFilter: CouponUserFilter;
  targetedUserIds: unknown;
  maxUsesPerUser: number | null;
  totalMaxUses: number | null;
  isActive: boolean;
  startDate: Date | null;
  endDate: Date | null;
  createdAt: Date;
  usages: Array<{
    id: string;
    customerName: string | null;
    customerPhone: string | null;
    customerEmail: string | null;
    orderNumber: string | null;
    discountAmount: unknown;
    instruction: string | null;
    createdAt: Date;
  }>;
}): CouponWithStats {
  const usages = c.usages.map((u) => ({
    id: u.id,
    customerName: u.customerName,
    customerPhone: u.customerPhone,
    customerEmail: u.customerEmail,
    orderNumber: u.orderNumber,
    discountAmount: Number(u.discountAmount),
    instruction: u.instruction,
    createdAt: u.createdAt.toISOString(),
  }));

  const totalDiscountGiven = usages.reduce((sum, u) => sum + u.discountAmount, 0);

  const userMap = new Map<
    string,
    { identifier: string; count: number; totalSaved: number; lastUsed: string }
  >();

  for (const u of usages) {
    const key = u.customerPhone || u.customerEmail || u.customerName || 'Guest User';
    const existing = userMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalSaved += u.discountAmount;
    } else {
      userMap.set(key, {
        identifier: key,
        count: 1,
        totalSaved: u.discountAmount,
        lastUsed: u.createdAt,
      });
    }
  }

  const userUsageSummary = Array.from(userMap.values()).sort((a, b) => b.count - a.count);

  return {
    id: c.id,
    code: c.code,
    title: c.title,
    description: c.description,
    discountType: c.discountType,
    discountValue: Number(c.discountValue),
    minOrderAmount: Number(c.minOrderAmount),
    maxDiscountAmount: c.maxDiscountAmount ? Number(c.maxDiscountAmount) : null,
    freeItemName: c.freeItemName,
    requiresInstruction: c.requiresInstruction,
    instructionPrompt: c.instructionPrompt,
    allBranches: c.allBranches,
    branchIds: Array.isArray(c.branchIds) ? (c.branchIds as string[]) : [],
    userFilter: c.userFilter,
    targetedUserIds: Array.isArray(c.targetedUserIds) ? (c.targetedUserIds as string[]) : [],
    maxUsesPerUser: c.maxUsesPerUser,
    totalMaxUses: c.totalMaxUses,
    isActive: c.isActive,
    startDate: c.startDate ? c.startDate.toISOString() : null,
    endDate: c.endDate ? c.endDate.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    totalUsages: usages.length,
    uniqueUsersCount: userMap.size,
    totalDiscountGiven,
    usages,
    userUsageSummary,
  };
}

function revalidateCouponPaths() {
  revalidatePath('/owner/coupons');
  revalidatePath('/coupons');
  revalidatePath('/cart');
  revalidateHomeOffersCache();
}

/**
 * Public action for customer cart and checkout to validate coupons.
 */
export async function validateCustomerCouponAction(
  params: ValidateCouponParams
): Promise<ValidateCouponResult> {
  const currentUser = await getCurrentUser();
  const userId = params.userId || currentUser?.id || null;
  const customerEmail = params.customerEmail || currentUser?.email || null;

  return await validateCoupon({
    ...params,
    userId,
    customerEmail,
  });
}

/**
 * Owner-only action: Fetch all coupons with usage statistics.
 */
export async function getOwnerCouponsAction(): Promise<{
  success: boolean;
  data?: CouponWithStats[];
  error?: string;
}> {
  try {
    await requireOwnerCouponAccess(PERMISSIONS.COUPON_READ);
    await ensureCouponBillFixedTypeSchema();

    const coupons = await prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        usages: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    return {
      success: true,
      data: coupons.map(mapCouponRecordToStats),
    };
  } catch (error) {
    console.error('[Coupons] Failed to get owner coupons:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to retrieve coupons list',
    };
  }
}

/**
 * Owner-only action: Create a new coupon with validated discount rules & restrictions.
 */
export async function createCouponAction(input: CreateCouponInput): Promise<{
  success: boolean;
  error?: string;
  couponId?: string;
  coupon?: CouponWithStats;
}> {
  try {
    const ownerUser = await requireOwnerCouponAccess(PERMISSIONS.COUPON_MANAGE);
    await ensureCouponBillFixedTypeSchema();

    const validated = validateAndNormalizeCouponInput(input);
    if (!validated.ok) {
      return { success: false, error: validated.error };
    }
    const payload = validated.data;

    const existing = await prisma.coupon.findUnique({
      where: { code: payload.code },
      select: { id: true },
    });
    if (existing) {
      return { success: false, error: `Coupon code "${payload.code}" already exists.` };
    }

    const created = await prisma.coupon.create({
      data: {
        code: payload.code,
        title: payload.title,
        description: payload.description,
        discountType: payload.discountType,
        discountValue: payload.discountValue,
        minOrderAmount: payload.minOrderAmount,
        maxDiscountAmount: payload.maxDiscountAmount,
        freeItemName: payload.freeItemName,
        requiresInstruction: payload.requiresInstruction,
        instructionPrompt: payload.instructionPrompt,
        allBranches: payload.allBranches,
        branchIds: payload.branchIds,
        userFilter: payload.userFilter,
        targetedUserIds: payload.targetedUserIds,
        maxUsesPerUser: payload.maxUsesPerUser,
        totalMaxUses: payload.totalMaxUses,
        isActive: payload.isActive,
        startDate: payload.startDate,
        endDate: payload.endDate,
      },
      include: {
        usages: true,
      },
    });

    if (input.recoveryOrderNumber?.trim()) {
      const targetOrder = await prisma.order.findUnique({
        where: { orderNumber: input.recoveryOrderNumber.trim() },
        select: { id: true, orderNumber: true, status: true, branchId: true },
      });
      if (targetOrder) {
        await prisma.orderAuditLog.create({
          data: {
            orderId: targetOrder.id,
            fromStatus: targetOrder.status,
            toStatus: targetOrder.status,
            performedBy: ownerUser.name,
            userId: ownerUser.id,
            notes: 'RECOVERY_COUPON_ISSUED',
            metadata: {
              couponId: created.id,
              couponCode: created.code,
              title: created.title,
              discountType: created.discountType,
              discountValue: Number(created.discountValue),
              targetedUserIds: payload.targetedUserIds,
            },
          },
        });

        for (const customerUid of payload.targetedUserIds) {
          await createNotification({
            recipientUserId: customerUid,
            branchId: targetOrder.branchId,
            type: NotificationType.OPERATIONAL_EXCEPTION,
            severity: NotificationSeverity.INFO,
            title: `Exclusive Recovery Coupon: ${created.code}`,
            message: `We're sorry about cancelled order #${targetOrder.orderNumber}. Enjoy "${created.title}" with code ${created.code} — locked strictly to your account.`,
            entityType: 'Order',
            entityId: targetOrder.id,
            actionUrl: `/track/${targetOrder.orderNumber}`,
            dedupeKey: `recovery-coupon:${created.id}:${customerUid}`,
          });
        }

        revalidatePath(`/track/${targetOrder.orderNumber}`);
        revalidatePath('/account/orders');
      }
    }

    revalidateCouponPaths();

    return {
      success: true,
      couponId: created.id,
      coupon: mapCouponRecordToStats(created),
    };
  } catch (error) {
    console.error('[Coupons] Failed to create coupon:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create coupon',
    };
  }
}

/**
 * Owner-only action: Edit an existing coupon while preserving redemption logs.
 */
export async function updateCouponAction(input: UpdateCouponInput): Promise<{
  success: boolean;
  error?: string;
  coupon?: CouponWithStats;
}> {
  try {
    await requireOwnerCouponAccess(PERMISSIONS.COUPON_MANAGE);
    await ensureCouponBillFixedTypeSchema();

    if (!input.id?.trim()) {
      return { success: false, error: 'Missing coupon ID.' };
    }

    const existingCoupon = await prisma.coupon.findUnique({
      where: { id: input.id },
      select: { id: true },
    });
    if (!existingCoupon) {
      return { success: false, error: 'Coupon not found.' };
    }

    const validated = validateAndNormalizeCouponInput(input);
    if (!validated.ok) {
      return { success: false, error: validated.error };
    }
    const payload = validated.data;

    const duplicateCode = await prisma.coupon.findFirst({
      where: {
        code: payload.code,
        id: { not: input.id },
      },
      select: { id: true },
    });
    if (duplicateCode) {
      return {
        success: false,
        error: `Another coupon already uses code "${payload.code}".`,
      };
    }

    const updated = await prisma.coupon.update({
      where: { id: input.id },
      data: {
        code: payload.code,
        title: payload.title,
        description: payload.description,
        discountType: payload.discountType,
        discountValue: payload.discountValue,
        minOrderAmount: payload.minOrderAmount,
        maxDiscountAmount: payload.maxDiscountAmount,
        freeItemName: payload.freeItemName,
        requiresInstruction: payload.requiresInstruction,
        instructionPrompt: payload.instructionPrompt,
        allBranches: payload.allBranches,
        branchIds: payload.branchIds,
        userFilter: payload.userFilter,
        targetedUserIds: payload.targetedUserIds,
        maxUsesPerUser: payload.maxUsesPerUser,
        totalMaxUses: payload.totalMaxUses,
        isActive: payload.isActive,
        startDate: payload.startDate,
        endDate: payload.endDate,
      },
      include: {
        usages: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    revalidateCouponPaths();

    return {
      success: true,
      coupon: mapCouponRecordToStats(updated),
    };
  } catch (error) {
    console.error('[Coupons] Failed to update coupon:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update coupon',
    };
  }
}

/**
 * Owner-only action: Toggle coupon active/inactive status.
 */
export async function toggleCouponStatusAction(
  couponId: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireOwnerCouponAccess(PERMISSIONS.COUPON_MANAGE);
    await ensureCouponBillFixedTypeSchema();

    await prisma.coupon.update({
      where: { id: couponId },
      data: { isActive },
    });

    revalidateCouponPaths();

    return { success: true };
  } catch (error) {
    console.error('[Coupons] Failed to toggle coupon status:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update coupon status',
    };
  }
}

/**
 * Owner-only action: Delete a coupon.
 */
export async function deleteCouponAction(
  couponId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireOwnerCouponAccess(PERMISSIONS.COUPON_MANAGE);
    await ensureCouponBillFixedTypeSchema();

    await prisma.coupon.delete({
      where: { id: couponId },
    });

    revalidateCouponPaths();

    return { success: true };
  } catch (error) {
    console.error('[Coupons] Failed to delete coupon:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete coupon',
    };
  }
}

/**
 * Owner-only: Returns branches list for branch selection checkboxes.
 */
export async function getBranchesForCouponsAction() {
  try {
    const user = await getCurrentUser();
    if (!user || user.role.toUpperCase() !== ROLES.OWNER) {
      return [];
    }
    return await prisma.branch.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true, city: true },
      orderBy: { name: 'asc' },
    });
  } catch {
    return [];
  }
}

/**
 * Owner-only: Returns users list with join date and order counts for coupon targeting.
 */
export async function getTargetableUsersAction(ensureUserId?: string | null) {
  try {
    const current = await getCurrentUser();
    if (!current || current.role.toUpperCase() !== ROLES.OWNER) {
      return [];
    }

    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
        customer: {
          select: {
            orders: {
              where: { status: { in: ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'] } },
              select: { id: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const mapped = users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      joinedAt: u.createdAt.toISOString(),
      orderCount: u.customer?.orders?.length || 0,
    }));

    if (ensureUserId && !mapped.some((u) => u.id === ensureUserId)) {
      const extraUser = await prisma.user.findUnique({
        where: { id: ensureUserId },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          createdAt: true,
          customer: {
            select: {
              orders: {
                where: { status: { in: ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'] } },
                select: { id: true },
              },
            },
          },
        },
      });
      if (extraUser) {
        mapped.unshift({
          id: extraUser.id,
          name: extraUser.name,
          email: extraUser.email,
          phone: extraUser.phone,
          joinedAt: extraUser.createdAt.toISOString(),
          orderCount: extraUser.customer?.orders?.length || 0,
        });
      }
    }

    return mapped;
  } catch {
    return [];
  }
}

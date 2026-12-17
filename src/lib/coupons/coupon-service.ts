import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { getCustomerPricingConfig, getSetting } from '@/lib/settings/settings-service';
import { calculateOrderPricingBreakdown } from '@/lib/customer/pricing';
import { computeCouponDiscount, evaluateBasicCouponRules } from './coupon-math';
import { ensureCampusCouponFilterSchema } from './coupon-schema-ensure';
import { isVerifiedCampusEmailEligible } from './coupon-validation';

export interface ValidateCouponParams {
  code: string;
  subtotal: number;
  branchId?: string;
  orderType?: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';
  userId?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  instruction?: string;
}

export interface ValidateCouponResult {
  valid: boolean;
  message: string;
  code?: string;
  title?: string;
  discountType?: 'percentage' | 'fixed' | 'bill_fixed' | 'free_item';
  discountAmount?: number;
  /** Configured flat/bill value from coupon definition so client switches (Pickup/Delivery) clamp cleanly. */
  discountValue?: number;
  percentage?: number;
  maxDiscountAmount?: number | null;
  freeItemName?: string;
  requiresInstruction?: boolean;
  instructionPrompt?: string;
  instruction?: string;
}

/**
 * Validates a coupon code against subtotal, branch, and user conditions.
 */
export async function validateCoupon({
  code,
  subtotal,
  branchId,
  orderType = 'TAKEAWAY',
  userId,
  customerPhone,
  customerEmail,
  instruction,
}: ValidateCouponParams): Promise<ValidateCouponResult> {
  await ensureCampusCouponFilterSchema();

  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, message: 'Please enter a coupon code' };
  }

  const coupon = await prisma.coupon.findUnique({
    where: { code: cleanCode },
  });

  if (!coupon) {
    return { valid: false, message: 'Invalid or inactive coupon code' };
  }

  let billTotalForDiscount = subtotal;
  if (coupon.discountType === 'BILL_FIXED' && subtotal > 0) {
    const pricingConfig = await getCustomerPricingConfig(branchId || undefined);
    const normalizedMode = orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY';
    const preDiscountBreakdown = calculateOrderPricingBreakdown({
      subtotal,
      discountAmount: 0,
      discountScope: 'BILL',
      orderType: normalizedMode,
      config: pricingConfig,
    });
    billTotalForDiscount = preDiscountBreakdown.total;
  }

  const maxDiscount = coupon.maxDiscountAmount ? Number(coupon.maxDiscountAmount) : null;
  const basicEval = evaluateBasicCouponRules({
    code: coupon.code,
    isActive: coupon.isActive,
    startDate: coupon.startDate,
    endDate: coupon.endDate,
    minOrderAmount: Number(coupon.minOrderAmount),
    discountType: coupon.discountType,
    discountValue: Number(coupon.discountValue),
    maxDiscountAmount: maxDiscount,
    subtotal,
    billTotal: billTotalForDiscount,
  });

  if (!basicEval.valid) {
    return { valid: false, message: basicEval.message };
  }

  // Check branch restriction
  if (!coupon.allBranches && coupon.branchIds && branchId) {
    const allowedBranches = Array.isArray(coupon.branchIds)
      ? (coupon.branchIds as string[])
      : [];
    if (allowedBranches.length > 0 && !allowedBranches.includes(branchId)) {
      return {
        valid: false,
        message: 'This coupon is not valid at the selected branch',
      };
    }
  }

  // Check total usage cap
  if (coupon.totalMaxUses && coupon.totalMaxUses > 0) {
    const totalUsed = await prisma.couponUsage.count({
      where: { couponId: coupon.id },
    });
    if (totalUsed >= coupon.totalMaxUses) {
      return { valid: false, message: 'This coupon has reached its maximum total usage limit' };
    }
  }

  // Check user filter & eligibility
  let userRecord: {
    id: string;
    createdAt: Date;
    email: string;
    emailVerified: Date | null;
  } | null = null;
  if (userId) {
    userRecord = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, createdAt: true, email: true, emailVerified: true },
    });
  }

  // Check Prior Orders (for FIRST_ORDER_ONLY / FIRST50)
  if (coupon.userFilter === 'FIRST_ORDER_ONLY' || coupon.code === 'FIRST50') {
    let priorOrdersCount = 0;

    if (userId) {
      priorOrdersCount = await prisma.order.count({
        where: {
          OR: [
            { customer: { userId } },
            { customerPhone: customerPhone || undefined },
            { customer: { email: customerEmail || undefined } },
          ],
          status: { in: ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'] },
        },
      });
    } else if (customerPhone || customerEmail) {
      priorOrdersCount = await prisma.order.count({
        where: {
          OR: [
            { customerPhone: customerPhone || undefined },
            { customer: { email: customerEmail || undefined } },
          ],
          status: { in: ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'] },
        },
      });
    }

    if (priorOrdersCount > 0) {
      return {
        valid: false,
        message: 'Coupon "FIRST50" is valid only on your very first order',
      };
    }
  }

  // Check Join Date Filters
  if (coupon.userFilter === 'JOINED_LAST_10_DAYS') {
    if (!userRecord) {
      return {
        valid: false,
        message: 'Please sign in to your account to use this special new member coupon',
      };
    }
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    if (userRecord.createdAt < tenDaysAgo) {
      return {
        valid: false,
        message: 'This coupon is only available to members who joined in the last 10 days',
      };
    }
  }

  if (coupon.userFilter === 'JOINED_LAST_30_DAYS') {
    if (!userRecord) {
      return {
        valid: false,
        message: 'Please sign in to your account to use this special new member coupon',
      };
    }
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    if (userRecord.createdAt < thirtyDaysAgo) {
      return {
        valid: false,
        message: 'This coupon is only available to members who joined in the last 30 days',
      };
    }
  }

  // Check Specific Users List
  if (coupon.userFilter === 'SPECIFIC_USERS') {
    const targetedUsers = Array.isArray(coupon.targetedUserIds)
      ? (coupon.targetedUserIds as string[])
      : [];
    if (!userId || !targetedUsers.includes(userId)) {
      return {
        valid: false,
        message: 'This exclusive coupon is not available for this account',
      };
    }
  }

  // Check Verified Campus Email Requirement (domain allowlist + emailVerified)
  if (coupon.userFilter === 'VERIFIED_CAMPUS_EMAIL') {
    if (!userRecord) {
      return {
        valid: false,
        message:
          'Please sign in with a verified campus email account to unlock this student coupon',
      };
    }

    const allowlistRaw = await getSetting<string>('CAMPUS_EMAIL_ALLOWLIST');
    const campusCheck = isVerifiedCampusEmailEligible({
      email: userRecord.email,
      emailVerified: userRecord.emailVerified,
      allowlistRaw,
    });

    if (!campusCheck.eligible) {
      if (campusCheck.reason === 'EMAIL_NOT_VERIFIED') {
        return {
          valid: false,
          message:
            'Please verify your campus email address in your Account Profile before using this student coupon',
        };
      }
      const allowedListDisplay = campusCheck.allowlist.map((d) => `@${d}`).join(', ');
      return {
        valid: false,
        message: `This coupon is exclusively for verified campus email accounts (${allowedListDisplay})`,
      };
    }
  }

  // Check max usages per user
  if (coupon.maxUsesPerUser && coupon.maxUsesPerUser > 0) {
    let userUsages = 0;
    if (userId) {
      userUsages = await prisma.couponUsage.count({
        where: {
          couponId: coupon.id,
          OR: [
            { userId },
            { customerPhone: customerPhone || undefined },
            { customerEmail: customerEmail || undefined },
          ],
        },
      });
    } else if (customerPhone || customerEmail) {
      userUsages = await prisma.couponUsage.count({
        where: {
          couponId: coupon.id,
          OR: [
            { customerPhone: customerPhone || undefined },
            { customerEmail: customerEmail || undefined },
          ],
        },
      });
    }

    if (userUsages >= coupon.maxUsesPerUser) {
      return {
        valid: false,
        message: `You have already used coupon "${coupon.code}" the maximum allowed number of times`,
      };
    }
  }

  // Calculate discount via shared coupon math helper
  const clientDiscountType = basicEval.discountType;
  const percentageValue = basicEval.percentage;
  const configuredValue = Number(coupon.discountValue);
  const discountAmount = computeCouponDiscount({
    discountType: coupon.discountType,
    discountValue: configuredValue,
    maxDiscountAmount: maxDiscount,
    subtotal,
    billTotal: billTotalForDiscount,
  });

  return {
    valid: true,
    message:
      coupon.discountType === 'FREE_ITEM'
        ? `"${coupon.code}" applied! Free ${coupon.freeItemName || 'Item'} added to your order!`
        : coupon.discountType === 'BILL_FIXED'
          ? `Full-bill coupon "${coupon.code}" applied! Saved ₹${discountAmount.toFixed(0)} on total bill`
          : `Coupon "${coupon.code}" applied successfully! Saved ₹${discountAmount.toFixed(2)}`,
    code: coupon.code,
    title: coupon.title,
    discountType: clientDiscountType,
    discountAmount,
    discountValue: configuredValue,
    percentage: percentageValue,
    maxDiscountAmount: maxDiscount,
    freeItemName: coupon.freeItemName || undefined,
    requiresInstruction: coupon.requiresInstruction,
    instructionPrompt: coupon.instructionPrompt || undefined,
    instruction: instruction || undefined,
  };
}

/**
 * Records a coupon usage in the database when an order is finalized.
 */
export async function recordCouponUsage({
  couponCode,
  userId,
  customerId,
  customerPhone,
  customerEmail,
  customerName,
  orderId,
  orderNumber,
  discountAmount,
  instruction,
}: {
  couponCode: string;
  userId?: string | null;
  customerId?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  customerName?: string | null;
  orderId?: string | null;
  orderNumber?: string | null;
  discountAmount?: number;
  instruction?: string | null;
}) {
  try {
    const coupon = await prisma.coupon.findUnique({
      where: { code: couponCode.trim().toUpperCase() },
    });
    if (!coupon) return null;

    return await prisma.couponUsage.create({
      data: {
        couponId: coupon.id,
        couponCode: coupon.code,
        userId: userId || null,
        customerId: customerId || null,
        customerPhone: customerPhone || null,
        customerEmail: customerEmail || null,
        customerName: customerName || null,
        orderId: orderId || null,
        orderNumber: orderNumber || null,
        discountAmount: discountAmount || 0,
        instruction: instruction || null,
      },
    });
  } catch (err) {
    console.error('[Coupons] Failed to record coupon usage:', err);
    return null;
  }
}

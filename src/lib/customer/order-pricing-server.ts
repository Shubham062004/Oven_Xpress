import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { getCustomerPricingConfig } from '@/lib/settings/settings-service';
import { calculateOrderPricingBreakdown } from '@/lib/customer/pricing';
import { validateCoupon } from '@/lib/coupons/coupon-service';
import {
  isBranchCurrentlyOpen,
  formatTime12Hour,
  validateScheduledForIST,
} from '@/lib/customer/branch-utils';
import { assertBranchCapacityAvailable } from '@/lib/customer/capacity-service';
import type { Prisma } from '@prisma/client';
import { normalizeIndianPhone } from '@/lib/utils/phone';
import { getPublicBranchSchedulesAndHappyHour } from '@/lib/menu/schedule-actions';
import {
  evaluateItemScheduleAndHappyHour,
  resolveHappyHourVsCouponStacking,
} from '@/lib/menu/schedule-core';

export interface ServerOrderLineInput {
  menuItemId: string;
  quantity: number;
  variantName?: string;
  addOnIds?: string[];
}

export interface ValidatedOrderLine {
  menuItemId: string;
  itemName: string;
  variantName: string | null;
  addOns: { id: string; name: string; price: number }[];
  quantity: number;
  unitPrice: number;
  happyHourDiscountAmount: number;
  totalPrice: number;
}

export async function prepareValidatedCustomerOrder(params: {
  branchId: string;
  orderType: 'DELIVERY' | 'TAKEAWAY' | 'DINE_IN';
  items: ServerOrderLineInput[];
  couponCode?: string;
  couponInstruction?: string;
  customerPhone: string;
  currentUserId?: string;
  currentUserEmail?: string;
  scheduledFor?: string;
  requireOnlineMinimum?: boolean;
}) {
  const {
    branchId,
    orderType,
    items,
    couponCode,
    couponInstruction,
    customerPhone,
    currentUserId,
    currentUserEmail,
    scheduledFor,
    requireOnlineMinimum = false,
  } = params;

  const normalizedCustomerPhone = normalizeIndianPhone(customerPhone);
  if (!normalizedCustomerPhone) {
    return {
      success: false as const,
      error: 'Please enter a valid 10-digit mobile number (starting with 6-9).',
    };
  }

  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
  });

  if (!branch || branch.status !== 'ACTIVE') {
    return { success: false as const, error: 'Selected branch is currently unavailable.' };
  }

  const pricingConfig = await getCustomerPricingConfig(branch.id);

  if (orderType === 'DELIVERY' && !pricingConfig.deliveryEnabled) {
    return {
      success: false as const,
      error: `Delivery is currently unavailable for ${branch.name}. Please choose Pickup.`,
    };
  }
  if (orderType === 'TAKEAWAY' && !pricingConfig.pickupEnabled) {
    return {
      success: false as const,
      error: `Pickup is currently disabled for ${branch.name}.`,
    };
  }

  const isOpenNow = isBranchCurrentlyOpen(branch.openingTime, branch.closingTime);
  if (!isOpenNow && !scheduledFor) {
    return {
      success: false as const,
      error: `${branch.name} is currently closed (Opens at ${formatTime12Hour(branch.openingTime)} IST). Schedule your order or check back during opening hours.`,
    };
  }

  let validatedScheduledDate: Date | null = null;
  if (scheduledFor) {
    const scheduleCheck = validateScheduledForIST(
      scheduledFor,
      branch.openingTime,
      branch.closingTime,
      new Date(),
      branch.slotLengthMinutes
    );
    if (!scheduleCheck.valid) {
      return {
        success: false as const,
        error: scheduleCheck.error,
      };
    }
    validatedScheduledDate = scheduleCheck.date;
  }

  const capacityCheck = await assertBranchCapacityAvailable(
    prisma,
    branch,
    validatedScheduledDate
  );
  if (!capacityCheck.allowed) {
    return {
      success: false as const,
      error: capacityCheck.error,
    };
  }

  const uniqueIds = [...new Set(items.map((i) => i.menuItemId))];
  const dbMenuItems = await prisma.menuItem.findMany({
    where: {
      id: { in: uniqueIds },
      status: 'ACTIVE',
    },
    include: {
      branchAvailability: {
        where: { branchId },
      },
    },
  });

  if (dbMenuItems.length !== uniqueIds.length) {
    return {
      success: false as const,
      error: 'Some items in your cart are no longer available. Please review your cart.',
    };
  }

  let subtotal = 0;
  let totalHappyHourDiscount = 0;
  let allowHappyHourStackWithCoupons = true;
  const validatedOrderItems: (ValidatedOrderLine & {
    rawBaseItemUnitPrice: number;
    rawHappyHourPerUnit: number;
  })[] = [];

  const scheduleConfig = await getPublicBranchSchedulesAndHappyHour(branch.id);
  const nowCheckDate = validatedScheduledDate ?? new Date();

  for (const cartItem of items) {
    const dbItem = dbMenuItems.find((i) => i.id === cartItem.menuItemId);
    if (!dbItem) continue;

    const branchOverride = dbItem.branchAvailability[0];
    if (!dbItem.isAvailable || (branchOverride && !branchOverride.isAvailable)) {
      return {
        success: false as const,
        error: `"${dbItem.name}" is currently sold out at this branch.`,
      };
    }

    const basePrice =
      branchOverride?.price !== null && branchOverride?.price !== undefined
        ? Math.round(Number(branchOverride.price))
        : Math.round(Number(dbItem.price));

    // Resolve variant price from authoritative DB JSON
    let resolvedVariantName: string | null = null;
    let baseOrVariantPrice = basePrice;
    const rawVariants = Array.isArray(dbItem.variants)
      ? (dbItem.variants as Array<Record<string, unknown>>)
      : [];

    if (cartItem.variantName && rawVariants.length > 0) {
      const matchedVariant = rawVariants.find(
        (v) =>
          typeof v?.name === 'string' &&
          v.name.toLowerCase() === cartItem.variantName!.toLowerCase()
      );
      if (matchedVariant && Number(matchedVariant.price) > 0) {
        resolvedVariantName = String(matchedVariant.name);
        baseOrVariantPrice = Math.round(Number(matchedVariant.price));
      }
    }

    // Resolve add-on prices from authoritative DB JSON
    const rawAddOns = Array.isArray(dbItem.addOns)
      ? (dbItem.addOns as Array<Record<string, unknown>>)
      : [];
    const selectedAddOns: { id: string; name: string; price: number }[] = [];
    if (Array.isArray(cartItem.addOnIds) && cartItem.addOnIds.length > 0) {
      for (const addOnId of cartItem.addOnIds) {
        const matched = rawAddOns.find(
          (a) => a && (String(a.id) === addOnId || String(a.name) === addOnId)
        );
        if (matched && typeof matched.name === 'string') {
          selectedAddOns.push({
            id: String(matched.id || addOnId),
            name: matched.name,
            price: Math.max(0, Math.round(Number(matched.price ?? 0))),
          });
        }
      }
    }

    // Day-part schedule enforcement + Happy Hour computation in Asia/Kolkata
    const scheduleEval = evaluateItemScheduleAndHappyHour({
      item: {
        id: dbItem.id,
        name: dbItem.name,
        categoryId: dbItem.categoryId,
        price: baseOrVariantPrice,
      },
      schedules: scheduleConfig.schedules,
      happyHourRules: scheduleConfig.happyHourRules,
      daypartEnabled: scheduleConfig.daypartMenusEnabled,
      happyHourEnabled: scheduleConfig.happyHourEnabled,
      now: nowCheckDate,
    });

    if (!scheduleEval.isAvailableInDaypart) {
      return {
        success: false as const,
        error:
          scheduleEval.daypartUnavailableReason ||
          `"${dbItem.name}" is outside its active day-part serving window.`,
      };
    }

    if (scheduleEval.happyHourRule && !scheduleEval.happyHourRule.stackWithCoupons) {
      allowHappyHourStackWithCoupons = false;
    }

    const addOnsSum = selectedAddOns.reduce((acc, a) => acc + a.price, 0);
    const rawBaseUnitPrice = baseOrVariantPrice + addOnsSum;
    const happyHourPerUnit = scheduleEval.happyHourDiscountPerUnit;
    const unitPrice = Math.max(0, rawBaseUnitPrice - happyHourPerUnit);
    const qty = Math.max(1, Math.min(50, Math.round(cartItem.quantity)));
    const happyHourLineDiscount = happyHourPerUnit * qty;
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;
    totalHappyHourDiscount += happyHourLineDiscount;

    const suffixParts: string[] = [];
    if (resolvedVariantName) suffixParts.push(resolvedVariantName);
    if (selectedAddOns.length > 0) {
      suffixParts.push(`+${selectedAddOns.map((a) => a.name).join(', ')}`);
    }

    validatedOrderItems.push({
      menuItemId: dbItem.id,
      itemName:
        suffixParts.length > 0 ? `${dbItem.name} (${suffixParts.join(' • ')})` : dbItem.name,
      variantName: resolvedVariantName,
      addOns: selectedAddOns,
      quantity: qty,
      unitPrice,
      happyHourDiscountAmount: happyHourLineDiscount,
      totalPrice: lineTotal,
      rawBaseItemUnitPrice: rawBaseUnitPrice,
      rawHappyHourPerUnit: happyHourPerUnit,
    });
  }

  let discountAmount = 0;
  let discountScope: 'ITEM' | 'BILL' = 'ITEM';
  let validatedCouponData: { code: string; freeItemName?: string; instruction?: string } | null =
    null;

  if (couponCode) {
    // Evaluate coupon against pre-happy-hour subtotal so stacking rule can compare fairly
    const baseSubtotalBeforeHappyHour = subtotal + totalHappyHourDiscount;
    const couponValidation = await validateCoupon({
      code: couponCode,
      subtotal: allowHappyHourStackWithCoupons ? subtotal : baseSubtotalBeforeHappyHour,
      branchId,
      orderType,
      userId: currentUserId,
      customerPhone: normalizedCustomerPhone,
      customerEmail: currentUserEmail,
      instruction: couponInstruction,
    });

    if (!couponValidation.valid) {
      return { success: false as const, error: couponValidation.message };
    }

    const candidateCouponDiscount = Math.round(couponValidation.discountAmount || 0);
    const stackDecision = resolveHappyHourVsCouponStacking({
      happyHourTotalDiscount: totalHappyHourDiscount,
      couponDiscount: candidateCouponDiscount,
      allowStacking: allowHappyHourStackWithCoupons,
    });

    if (!stackDecision.useHappyHour && totalHappyHourDiscount > 0) {
      // Revert Happy Hour pricing cleanly when coupon wins and non-stackable
      subtotal = 0;
      for (const line of validatedOrderItems) {
        line.unitPrice = line.rawBaseItemUnitPrice;
        line.happyHourDiscountAmount = 0;
        line.totalPrice = line.unitPrice * line.quantity;
        subtotal += line.totalPrice;
      }
      totalHappyHourDiscount = 0;
    }

    if (stackDecision.useCoupon) {
      discountAmount = candidateCouponDiscount;
      if (couponValidation.discountType === 'bill_fixed') {
        discountScope = 'BILL';
      }
      validatedCouponData = {
        code: couponValidation.code || couponCode.trim().toUpperCase(),
        freeItemName: couponValidation.freeItemName,
        instruction:
          couponInstruction ||
          (couponValidation.freeItemName
            ? `Free Gift: ${couponValidation.freeItemName}`
            : undefined),
      };
    }
  }

  const breakdown = calculateOrderPricingBreakdown({
    subtotal,
    discountAmount,
    discountScope,
    orderType: orderType === 'DELIVERY' ? 'DELIVERY' : 'TAKEAWAY',
    config: pricingConfig,
  });

  if (!breakdown.meetsMinOrder) {
    return {
      success: false as const,
      error: `Minimum order for delivery at ${branch.name} is ₹${pricingConfig.minOrderValue}. Add ₹${breakdown.minOrderShortfall} more or switch to Pickup.`,
    };
  }

  const totalAmount = requireOnlineMinimum
    ? Math.max(1, breakdown.total)
    : breakdown.total;

  return {
    success: true as const,
    branch,
    pricingConfig,
    validatedOrderItems,
    validatedCouponData,
    subtotal: breakdown.subtotal,
    discountAmount: breakdown.discount,
    taxAmount: breakdown.gstAmount,
    packagingCharge: breakdown.packagingCharge,
    deliveryCharge: breakdown.deliveryFee,
    totalAmount,
    scheduledDate: validatedScheduledDate,
    asJsonAddOns: (addOns: ValidatedOrderLine['addOns']) =>
      addOns.length > 0 ? (addOns as unknown as Prisma.InputJsonValue) : undefined,
  };
}

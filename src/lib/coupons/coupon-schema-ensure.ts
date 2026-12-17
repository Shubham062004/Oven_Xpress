import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForCouponSchema = globalThis as unknown as {
  __oxCouponBillFixedReady?: boolean;
  __oxCouponBillFixedPromise?: Promise<boolean> | null;
};

/**
 * Ensures PostgreSQL enum CouponDiscountType contains BILL_FIXED even if
 * `prisma migrate deploy` has not yet run on the target Neon instance.
 */
export async function ensureCouponBillFixedTypeSchema(
  force = false
): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForCouponSchema.__oxCouponBillFixedReady && !force) {
    return true;
  }

  if (globalForCouponSchema.__oxCouponBillFixedPromise && !force) {
    return globalForCouponSchema.__oxCouponBillFixedPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "CouponDiscountType" ADD VALUE IF NOT EXISTS 'BILL_FIXED';`
      );
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "CouponUserFilter" ADD VALUE IF NOT EXISTS 'VERIFIED_CAMPUS_EMAIL';`
      );
      globalForCouponSchema.__oxCouponBillFixedReady = true;
      return true;
    } catch (error) {
      console.error('[coupon-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForCouponSchema.__oxCouponBillFixedPromise = null;
    }
  })();

  globalForCouponSchema.__oxCouponBillFixedPromise = promise;
  return promise;
}

export const ensureCampusCouponFilterSchema = ensureCouponBillFixedTypeSchema;

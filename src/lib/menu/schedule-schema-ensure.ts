import { prisma } from '@/lib/db/prisma';

const globalForScheduleSchema = globalThis as unknown as {
  __oxMenuScheduleSchemaEnsured?: boolean;
};

/**
 * Idempotently ensures MenuSchedule, HappyHourRule, and OrderItem.happyHourDiscountAmount
 * exist on live Neon/PostgreSQL databases even before `prisma migrate deploy` finishes.
 */
export async function ensureMenuScheduleSchema(): Promise<void> {
  if (globalForScheduleSchema.__oxMenuScheduleSchemaEnsured) return;

  try {
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HappyHourDiscountType') THEN
          CREATE TYPE "HappyHourDiscountType" AS ENUM ('PERCENTAGE', 'FLAT');
        END IF;
      END $$;
    `);

    await prisma.$executeRawUnsafe(`
      ALTER TABLE "OrderItem"
        ADD COLUMN IF NOT EXISTS "happyHourDiscountAmount" DECIMAL(10, 2) NOT NULL DEFAULT 0;
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "MenuSchedule" (
        "id" TEXT NOT NULL,
        "branchId" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "daysOfWeek" INTEGER[] NOT NULL,
        "startTime" TEXT NOT NULL,
        "endTime" TEXT NOT NULL,
        "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
        "categoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "menuItemIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "MenuSchedule_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "MenuSchedule_branchId_fkey"
          FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "MenuSchedule_branchId_isActive_idx"
        ON "MenuSchedule"("branchId", "isActive");
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "HappyHourRule" (
        "id" TEXT NOT NULL,
        "branchId" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "daysOfWeek" INTEGER[] NOT NULL,
        "startTime" TEXT NOT NULL,
        "endTime" TEXT NOT NULL,
        "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
        "discountType" "HappyHourDiscountType" NOT NULL DEFAULT 'PERCENTAGE',
        "discountValue" INTEGER NOT NULL,
        "categoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "menuItemIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "stackWithCoupons" BOOLEAN NOT NULL DEFAULT false,
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "HappyHourRule_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "HappyHourRule_branchId_fkey"
          FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "HappyHourRule_branchId_isActive_idx"
        ON "HappyHourRule"("branchId", "isActive");
    `);

    globalForScheduleSchema.__oxMenuScheduleSchemaEnsured = true;
  } catch (err) {
    console.warn('[MenuScheduleSchemaEnsure] Partial/skip during ensure:', err);
  }
}

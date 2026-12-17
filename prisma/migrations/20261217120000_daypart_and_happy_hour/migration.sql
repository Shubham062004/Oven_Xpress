-- Migration: 20261217120000_daypart_and_happy_hour

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HappyHourDiscountType') THEN
    CREATE TYPE "HappyHourDiscountType" AS ENUM ('PERCENTAGE', 'FLAT');
  END IF;
END $$;

ALTER TABLE "OrderItem"
  ADD COLUMN IF NOT EXISTS "happyHourDiscountAmount" DECIMAL(10, 2) NOT NULL DEFAULT 0;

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
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MenuSchedule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MenuSchedule_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "MenuSchedule_branchId_isActive_idx"
  ON "MenuSchedule"("branchId", "isActive");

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
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HappyHourRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HappyHourRule_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "HappyHourRule_branchId_isActive_idx"
  ON "HappyHourRule"("branchId", "isActive");

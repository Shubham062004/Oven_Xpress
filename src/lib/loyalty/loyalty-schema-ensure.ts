import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForLoyaltySchema = globalThis as unknown as {
  __oxLoyaltySchemaReady?: boolean;
  __oxLoyaltySchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures User referral columns, Order loyalty redemption columns, LoyaltyAccount,
 * and LoyaltyTransaction exist idempotently before reads/writes.
 */
export async function ensureLoyaltySchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForLoyaltySchema.__oxLoyaltySchemaReady && !force) {
    return true;
  }

  if (globalForLoyaltySchema.__oxLoyaltySchemaPromise && !force) {
    return globalForLoyaltySchema.__oxLoyaltySchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "User"
          ADD COLUMN IF NOT EXISTS "referralCode" TEXT,
          ADD COLUMN IF NOT EXISTS "referredById" TEXT;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "User_referralCode_key" ON "User"("referralCode");
      `);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Order"
          ADD COLUMN IF NOT EXISTS "loyaltyPointsRedeemed" INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS "loyaltyDiscountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "LoyaltyTransactionType" AS ENUM (
            'EARN',
            'REDEEM',
            'EXPIRE',
            'REFERRAL_BONUS',
            'ADJUSTMENT',
            'REVERSAL'
          );
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "LoyaltyAccount" (
          "id" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "pointsBalance" INTEGER NOT NULL DEFAULT 0,
          "lifetimeEarned" INTEGER NOT NULL DEFAULT 0,
          "lifetimeRedeemed" INTEGER NOT NULL DEFAULT 0,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "LoyaltyAccount_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "LoyaltyAccount_userId_key" ON "LoyaltyAccount"("userId");
      `);
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LoyaltyAccount"
            ADD CONSTRAINT "LoyaltyAccount_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "LoyaltyTransaction" (
          "id" TEXT NOT NULL,
          "accountId" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "orderId" TEXT,
          "type" "LoyaltyTransactionType" NOT NULL,
          "points" INTEGER NOT NULL,
          "remainingPts" INTEGER NOT NULL DEFAULT 0,
          "expiresAt" TIMESTAMP(3),
          "expiredAt" TIMESTAMP(3),
          "description" TEXT,
          "idempotencyKey" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "LoyaltyTransaction_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "LoyaltyTransaction_idempotencyKey_key"
          ON "LoyaltyTransaction"("idempotencyKey");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoyaltyTransaction_userId_createdAt_idx"
          ON "LoyaltyTransaction"("userId", "createdAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoyaltyTransaction_expiresAt_expiredAt_idx"
          ON "LoyaltyTransaction"("expiresAt", "expiredAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoyaltyTransaction_orderId_idx"
          ON "LoyaltyTransaction"("orderId");
      `);
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LoyaltyTransaction"
            ADD CONSTRAINT "LoyaltyTransaction_accountId_fkey"
            FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LoyaltyTransaction"
            ADD CONSTRAINT "LoyaltyTransaction_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LoyaltyTransaction"
            ADD CONSTRAINT "LoyaltyTransaction_orderId_fkey"
            FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      globalForLoyaltySchema.__oxLoyaltySchemaReady = true;
      return true;
    } catch (error) {
      console.error('[loyalty-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForLoyaltySchema.__oxLoyaltySchemaPromise = null;
    }
  })();

  globalForLoyaltySchema.__oxLoyaltySchemaPromise = promise;
  return promise;
}

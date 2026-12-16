import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForCancelSchema = globalThis as unknown as {
  __oxCancelRequestSchemaReady?: boolean;
  __oxCancelRequestSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures OrderCancellationRequestStatus, OrderCancellationRequest table, and
 * NotificationType.ORDER_CANCELLATION_REQUEST exist even before `prisma migrate deploy`.
 */
export async function ensureOrderCancellationSchema(
  force = false
): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForCancelSchema.__oxCancelRequestSchemaReady && !force) {
    return true;
  }

  if (globalForCancelSchema.__oxCancelRequestSchemaPromise && !force) {
    return globalForCancelSchema.__oxCancelRequestSchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ORDER_CANCELLATION_REQUEST';`
      );

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "OrderCancellationRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "OrderCancellationRequest" (
          "id" TEXT NOT NULL,
          "orderId" TEXT NOT NULL,
          "branchId" TEXT NOT NULL,
          "requestedByUserId" TEXT NOT NULL,
          "requestedByName" TEXT NOT NULL,
          "staffNote" TEXT NOT NULL,
          "shortagesJson" JSONB,
          "status" "OrderCancellationRequestStatus" NOT NULL DEFAULT 'PENDING',
          "reviewedByUserId" TEXT,
          "reviewedByName" TEXT,
          "reviewedByRole" TEXT,
          "customerReason" TEXT,
          "reviewNote" TEXT,
          "reviewedAt" TIMESTAMP(3),
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL,
          CONSTRAINT "OrderCancellationRequest_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "OrderCancellationRequest_orderId_status_idx" ON "OrderCancellationRequest"("orderId", "status");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "OrderCancellationRequest_branchId_status_idx" ON "OrderCancellationRequest"("branchId", "status");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "OrderCancellationRequest_createdAt_idx" ON "OrderCancellationRequest"("createdAt");`
      );

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "OrderCancellationRequest"
            ADD CONSTRAINT "OrderCancellationRequest_orderId_fkey"
            FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "OrderCancellationRequest"
            ADD CONSTRAINT "OrderCancellationRequest_branchId_fkey"
            FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      globalForCancelSchema.__oxCancelRequestSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[cancel-request-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForCancelSchema.__oxCancelRequestSchemaPromise = null;
    }
  })();

  globalForCancelSchema.__oxCancelRequestSchemaPromise = promise;
  return promise;
}

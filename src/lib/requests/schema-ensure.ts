import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForReqSchema = globalThis as unknown as {
  __oxBranchRequestReady?: boolean;
  __oxBranchRequestPromise?: Promise<boolean> | null;
};

/**
 * Ensures PostgreSQL BranchRequest enums/table exist even before
 * `prisma migrate deploy` finishes running on the target instance.
 */
export async function ensureBranchRequestSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }
  if (globalForReqSchema.__oxBranchRequestReady && !force) {
    return true;
  }
  if (globalForReqSchema.__oxBranchRequestPromise && !force) {
    return globalForReqSchema.__oxBranchRequestPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchRequestType') THEN
            CREATE TYPE "BranchRequestType" AS ENUM ('MAINTENANCE', 'REPAIR', 'EQUIPMENT', 'UTILITY_BILL', 'SUPPLIES', 'OTHER');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchRequestUrgency') THEN
            CREATE TYPE "BranchRequestUrgency" AS ENUM ('LOW', 'MEDIUM', 'URGENT');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchRequestStatus') THEN
            CREATE TYPE "BranchRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED');
          END IF;
        END $$;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "BranchRequest" (
          "id" TEXT NOT NULL,
          "requestNumber" TEXT NOT NULL,
          "branchId" TEXT NOT NULL,
          "requestedById" TEXT NOT NULL,
          "type" "BranchRequestType" NOT NULL,
          "title" TEXT NOT NULL,
          "description" TEXT NOT NULL,
          "urgency" "BranchRequestUrgency" NOT NULL DEFAULT 'MEDIUM',
          "photos" TEXT[] DEFAULT ARRAY[]::TEXT[],
          "estimatedCost" DECIMAL(12, 2),
          "status" "BranchRequestStatus" NOT NULL DEFAULT 'PENDING',
          "ownerNote" TEXT,
          "reviewedById" TEXT,
          "reviewedAt" TIMESTAMP(3),
          "completedAt" TIMESTAMP(3),
          "expenseId" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL,
          CONSTRAINT "BranchRequest_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "BranchRequest_requestNumber_key" ON "BranchRequest"("requestNumber");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "BranchRequest_expenseId_key" ON "BranchRequest"("expenseId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "BranchRequest_branchId_status_idx" ON "BranchRequest"("branchId", "status");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "BranchRequest_status_urgency_createdAt_idx" ON "BranchRequest"("status", "urgency", "createdAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "BranchRequest_requestedById_idx" ON "BranchRequest"("requestedById");
      `);
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BranchRequest_branchId_fkey') THEN
            ALTER TABLE "BranchRequest" ADD CONSTRAINT "BranchRequest_branchId_fkey"
              FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BranchRequest_requestedById_fkey') THEN
            ALTER TABLE "BranchRequest" ADD CONSTRAINT "BranchRequest_requestedById_fkey"
              FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BranchRequest_expenseId_fkey') THEN
            ALTER TABLE "BranchRequest" ADD CONSTRAINT "BranchRequest_expenseId_fkey"
              FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
          END IF;
        END $$;
      `);
      globalForReqSchema.__oxBranchRequestReady = true;
      return true;
    } catch (error) {
      console.error('[branch-request-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForReqSchema.__oxBranchRequestPromise = null;
    }
  })();

  globalForReqSchema.__oxBranchRequestPromise = promise;
  return promise;
}

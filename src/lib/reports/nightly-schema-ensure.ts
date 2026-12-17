import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForNightlySchema = globalThis as unknown as {
  __oxNightlySchemaReady?: boolean;
  __oxNightlySchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures NightlyReportRun table and enum exist idempotently even if
 * `prisma migrate deploy` has not yet executed on the target Neon instance.
 */
export async function ensureNightlyReportSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForNightlySchema.__oxNightlySchemaReady && !force) {
    return true;
  }

  if (globalForNightlySchema.__oxNightlySchemaPromise && !force) {
    return globalForNightlySchema.__oxNightlySchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          CREATE TYPE "NightlyReportStatus" AS ENUM ('PENDING', 'SENT', 'PARTIAL', 'FAILED');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "NightlyReportRun" (
          "id" TEXT NOT NULL,
          "branchId" TEXT NOT NULL,
          "reportDateIST" TEXT NOT NULL,
          "status" "NightlyReportStatus" NOT NULL DEFAULT 'PENDING',
          "emailSent" BOOLEAN NOT NULL DEFAULT false,
          "whatsappSent" BOOLEAN NOT NULL DEFAULT false,
          "recipientEmail" TEXT,
          "recipientPhone" TEXT,
          "attempts" INTEGER NOT NULL DEFAULT 0,
          "lastError" TEXT,
          "summaryJson" JSONB,
          "triggeredBy" TEXT NOT NULL DEFAULT 'CRON',
          "sentAt" TIMESTAMP(3),
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "NightlyReportRun_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "NightlyReportRun_branchId_reportDateIST_key"
        ON "NightlyReportRun"("branchId", "reportDateIST");
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "NightlyReportRun_reportDateIST_status_idx"
        ON "NightlyReportRun"("reportDateIST", "status");
      `);

      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'NightlyReportRun_branchId_fkey'
          ) THEN
            ALTER TABLE "NightlyReportRun"
            ADD CONSTRAINT "NightlyReportRun_branchId_fkey"
            FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END $$;
      `);

      globalForNightlySchema.__oxNightlySchemaReady = true;
      return true;
    } catch (error) {
      console.error('[nightly-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForNightlySchema.__oxNightlySchemaPromise = null;
    }
  })();

  globalForNightlySchema.__oxNightlySchemaPromise = promise;
  return promise;
}

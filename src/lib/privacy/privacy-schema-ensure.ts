import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForPrivacySchema = globalThis as unknown as {
  __oxPrivacyConsentSchemaReady?: boolean;
  __oxPrivacyConsentSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures ConsentPurpose enum and ConsentLog table exist idempotently even if
 * `prisma migrate deploy` has not yet run on a live Neon database.
 */
export async function ensurePrivacyConsentSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForPrivacySchema.__oxPrivacyConsentSchemaReady && !force) {
    return true;
  }

  if (globalForPrivacySchema.__oxPrivacyConsentSchemaPromise && !force) {
    return globalForPrivacySchema.__oxPrivacyConsentSchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          CREATE TYPE "ConsentPurpose" AS ENUM ('ESSENTIAL', 'ANALYTICS', 'WHATSAPP_UPDATES', 'MARKETING');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "ConsentLog" (
          "id" TEXT NOT NULL,
          "userId" TEXT,
          "anonymousId" TEXT,
          "purpose" "ConsentPurpose" NOT NULL,
          "version" TEXT NOT NULL DEFAULT '2026-12',
          "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "withdrawnAt" TIMESTAMP(3),
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "ConsentLog_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ConsentLog_userId_purpose_idx"
        ON "ConsentLog"("userId", "purpose");
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ConsentLog_anonymousId_purpose_idx"
        ON "ConsentLog"("anonymousId", "purpose");
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ConsentLog_createdAt_idx"
        ON "ConsentLog"("createdAt");
      `);

      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'ConsentLog_userId_fkey'
          ) THEN
            ALTER TABLE "ConsentLog"
            ADD CONSTRAINT "ConsentLog_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END $$;
      `);

      globalForPrivacySchema.__oxPrivacyConsentSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[privacy-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForPrivacySchema.__oxPrivacyConsentSchemaPromise = null;
    }
  })();

  globalForPrivacySchema.__oxPrivacyConsentSchemaPromise = promise;
  return promise;
}

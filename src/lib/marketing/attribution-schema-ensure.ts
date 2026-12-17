import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForAttributionSchema = globalThis as unknown as {
  __oxAttributionSchemaReady?: boolean;
  __oxAttributionSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures Order.utmSource / utmMedium / utmCampaign / utmZone and indexes exist
 * idempotently even before `prisma migrate deploy` executes in production.
 */
export async function ensureAttributionSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForAttributionSchema.__oxAttributionSchemaReady && !force) {
    return true;
  }

  if (globalForAttributionSchema.__oxAttributionSchemaPromise && !force) {
    return globalForAttributionSchema.__oxAttributionSchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Order"
          ADD COLUMN IF NOT EXISTS "utmSource" TEXT,
          ADD COLUMN IF NOT EXISTS "utmMedium" TEXT,
          ADD COLUMN IF NOT EXISTS "utmCampaign" TEXT,
          ADD COLUMN IF NOT EXISTS "utmZone" TEXT;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Order_utmCampaign_idx" ON "Order"("utmCampaign");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Order_utmZone_idx" ON "Order"("utmZone");
      `);

      globalForAttributionSchema.__oxAttributionSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[attribution-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForAttributionSchema.__oxAttributionSchemaPromise = null;
    }
  })();

  globalForAttributionSchema.__oxAttributionSchemaPromise = promise;
  return promise;
}

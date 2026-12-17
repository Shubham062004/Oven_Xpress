import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForSessionSchema = globalThis as unknown as {
  __oxSessionSchemaReady?: boolean;
  __oxSessionSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures Session.revokedAt and Session.endReason exist in PostgreSQL even if
 * `prisma migrate deploy` has not yet been applied to the production database.
 * Runs idempotently once per serverless instance after succeeding.
 */
export async function ensureSessionHistorySchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForSessionSchema.__oxSessionSchemaReady && !force) {
    return true;
  }

  if (globalForSessionSchema.__oxSessionSchemaPromise && !force) {
    return globalForSessionSchema.__oxSessionSchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Session"
          ADD COLUMN IF NOT EXISTS "revokedAt" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "endReason" TEXT;
      `);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "User"
          ADD COLUMN IF NOT EXISTS "phoneVerified" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "whatsappOptIn" BOOLEAN NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS "referralCode" TEXT,
          ADD COLUMN IF NOT EXISTS "referredById" TEXT,
          ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS "totpSecretEnc" TEXT,
          ADD COLUMN IF NOT EXISTS "totpPendingSecretEnc" TEXT,
          ADD COLUMN IF NOT EXISTS "totpBackupHashes" JSONB DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS "totpEnrolledAt" TIMESTAMP(3);
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "User_phone_idx"
          ON "User"("phone");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Session_userId_createdAt_idx"
          ON "Session"("userId", "createdAt");
      `);
      globalForSessionSchema.__oxSessionSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[session-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForSessionSchema.__oxSessionSchemaPromise = null;
    }
  })();

  globalForSessionSchema.__oxSessionSchemaPromise = promise;
  return promise;
}

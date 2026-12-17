import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForOtpSchema = globalThis as unknown as {
  __oxOtpSchemaReady?: boolean;
  __oxOtpSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures OtpPurpose, OtpToken, User.phoneVerified, and User_phone_idx exist
 * idempotently even before `prisma migrate deploy` runs in a target environment.
 */
export async function ensureOtpSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForOtpSchema.__oxOtpSchemaReady && !force) {
    return true;
  }

  if (globalForOtpSchema.__oxOtpSchemaPromise && !force) {
    return globalForOtpSchema.__oxOtpSchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "OtpPurpose" AS ENUM ('LOGIN', 'PHONE_VERIFY');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        ALTER TABLE "User"
          ADD COLUMN IF NOT EXISTS "phoneVerified" TIMESTAMP(3);
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "User_phone_idx" ON "User"("phone");
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "OtpToken" (
          "id" TEXT NOT NULL,
          "phoneE164" TEXT NOT NULL,
          "phoneHash" TEXT NOT NULL,
          "otpHash" TEXT NOT NULL,
          "purpose" "OtpPurpose" NOT NULL DEFAULT 'LOGIN',
          "userId" TEXT,
          "expiresAt" TIMESTAMP(3) NOT NULL,
          "attempts" INTEGER NOT NULL DEFAULT 0,
          "verifiedAt" TIMESTAMP(3),
          "ipHash" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "OtpToken_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "OtpToken_phoneHash_purpose_createdAt_idx"
          ON "OtpToken"("phoneHash", "purpose", "createdAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "OtpToken_ipHash_createdAt_idx"
          ON "OtpToken"("ipHash", "createdAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "OtpToken_expiresAt_idx"
          ON "OtpToken"("expiresAt");
      `);

      globalForOtpSchema.__oxOtpSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[otp-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForOtpSchema.__oxOtpSchemaPromise = null;
    }
  })();

  globalForOtpSchema.__oxOtpSchemaPromise = promise;
  return promise;
}

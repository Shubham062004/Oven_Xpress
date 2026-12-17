import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';
import { ensureSessionHistorySchema } from '@/lib/auth/session-schema';

const globalForLoginSecuritySchema = globalThis as unknown as {
  __oxLoginSecuritySchemaReady?: boolean;
  __oxLoginSecuritySchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures login lockout columns on "User", "SecurityEventType" enum,
 * "NotificationType.SECURITY_ALERT", and "LoginSecurityEvent" table exist
 * idempotently even if `prisma migrate deploy` has not yet run.
 */
export async function ensureLoginSecuritySchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForLoginSecuritySchema.__oxLoginSecuritySchemaReady && !force) {
    return true;
  }

  if (globalForLoginSecuritySchema.__oxLoginSecuritySchemaPromise && !force) {
    return globalForLoginSecuritySchema.__oxLoginSecuritySchemaPromise;
  }

  const promise = (async () => {
    try {
      await ensureSessionHistorySchema(force);

      try {
        await prisma.$executeRawUnsafe(
          `ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SECURITY_ALERT';`
        );
      } catch (enumErr) {
        // Ignore if enum already includes value or unsupported in older context
        console.warn('[login-security-schema] NotificationType enum check:', enumErr);
      }

      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          CREATE TYPE "SecurityEventType" AS ENUM (
            'FAILED_ATTEMPT_LOCKED',
            'OWNER_LOCKED_3',
            'OWNER_LOCKED_5',
            'OWNER_LOCKED_9',
            'OWNER_DEFAULT_RESET_FLAGGED',
            'PASSWORD_RESET_TO_DEFAULT',
            'SUSPICIOUS_LOGIN_ATTEMPT'
          );
        EXCEPTION
          WHEN duplicate_object THEN NULL;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        ALTER TABLE "User"
          ADD COLUMN IF NOT EXISTS "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS "loginLockedUntil" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "lastFailedLoginAt" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "suspiciousFlaggedAt" TIMESTAMP(3);
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "LoginSecurityEvent" (
          "id" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "userEmail" TEXT NOT NULL,
          "userRole" TEXT NOT NULL,
          "eventType" "SecurityEventType" NOT NULL,
          "severity" TEXT NOT NULL DEFAULT 'WARNING',
          "attemptCount" INTEGER NOT NULL,
          "lockedUntil" TIMESTAMP(3),
          "resetToDefault" BOOLEAN NOT NULL DEFAULT false,
          "isFlagged" BOOLEAN NOT NULL DEFAULT false,
          "isAcknowledged" BOOLEAN NOT NULL DEFAULT false,
          "acknowledgedAt" TIMESTAMP(3),
          "portal" TEXT,
          "ipAddress" TEXT,
          "userAgent" TEXT,
          "deviceLabel" TEXT,
          "browser" TEXT,
          "os" TEXT,
          "geoLocation" TEXT,
          "systemDetails" JSONB,
          "message" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "LoginSecurityEvent_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_userId_createdAt_idx"
          ON "LoginSecurityEvent"("userId", "createdAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_isFlagged_createdAt_idx"
          ON "LoginSecurityEvent"("isFlagged", "createdAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_isAcknowledged_userId_idx"
          ON "LoginSecurityEvent"("isAcknowledged", "userId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_createdAt_idx"
          ON "LoginSecurityEvent"("createdAt");
      `);

      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'LoginSecurityEvent_userId_fkey'
          ) THEN
            ALTER TABLE "LoginSecurityEvent"
              ADD CONSTRAINT "LoginSecurityEvent_userId_fkey"
              FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END $$;
      `);

      globalForLoginSecuritySchema.__oxLoginSecuritySchemaReady = true;
      return true;
    } catch (error) {
      console.error('[login-security-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForLoginSecuritySchema.__oxLoginSecuritySchemaPromise = null;
    }
  })();

  globalForLoginSecuritySchema.__oxLoginSecuritySchemaPromise = promise;
  return promise;
}

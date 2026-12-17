import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForOutboxSchema = globalThis as unknown as {
  __oxNotificationOutboxReady?: boolean;
  __oxNotificationOutboxPromise?: Promise<boolean> | null;
};

/**
 * Ensures User.whatsappOptIn, NotificationOutboxStatus, NotificationChannel,
 * and NotificationOutbox exist idempotently before runtime reads/writes.
 */
export async function ensureNotificationOutboxSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForOutboxSchema.__oxNotificationOutboxReady && !force) {
    return true;
  }

  if (globalForOutboxSchema.__oxNotificationOutboxPromise && !force) {
    return globalForOutboxSchema.__oxNotificationOutboxPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "User"
          ADD COLUMN IF NOT EXISTS "whatsappOptIn" BOOLEAN NOT NULL DEFAULT false;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "NotificationOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'WHATSAPP', 'SMS');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "NotificationOutbox" (
          "id" TEXT NOT NULL,
          "channel" "NotificationChannel" NOT NULL DEFAULT 'WHATSAPP',
          "eventType" TEXT NOT NULL,
          "orderId" TEXT,
          "branchId" TEXT,
          "userId" TEXT,
          "recipientHash" TEXT NOT NULL,
          "recipientE164" TEXT,
          "payload" JSONB NOT NULL,
          "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
          "attempts" INTEGER NOT NULL DEFAULT 0,
          "maxAttempts" INTEGER NOT NULL DEFAULT 5,
          "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "sentAt" TIMESTAMP(3),
          "lastError" TEXT,
          "dedupeKey" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "NotificationOutbox_dedupeKey_key"
          ON "NotificationOutbox"("dedupeKey");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "NotificationOutbox_status_nextAttemptAt_idx"
          ON "NotificationOutbox"("status", "nextAttemptAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "NotificationOutbox_orderId_idx"
          ON "NotificationOutbox"("orderId");
      `);

      globalForOutboxSchema.__oxNotificationOutboxReady = true;
      return true;
    } catch (error) {
      console.error('[outbox-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForOutboxSchema.__oxNotificationOutboxPromise = null;
    }
  })();

  globalForOutboxSchema.__oxNotificationOutboxPromise = promise;
  return promise;
}

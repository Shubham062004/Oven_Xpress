import { prisma } from '@/lib/db/prisma';

const globalForCheckoutNudgeSchema = globalThis as unknown as {
  __oxCheckoutNudgeSchemaEnsured?: boolean;
};

export async function ensureCheckoutNudgeSchema(): Promise<void> {
  if (globalForCheckoutNudgeSchema.__oxCheckoutNudgeSchemaEnsured) return;

  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "CheckoutIntent" (
        "id" TEXT NOT NULL,
        "userId" TEXT,
        "branchId" TEXT NOT NULL,
        "branchSlug" TEXT NOT NULL,
        "sessionKey" TEXT NOT NULL,
        "customerPhoneHash" TEXT,
        "recipientPhone" TEXT,
        "whatsappOptIn" BOOLEAN NOT NULL DEFAULT false,
        "itemCount" INTEGER NOT NULL DEFAULT 1,
        "subtotalInr" INTEGER NOT NULL DEFAULT 0,
        "nudgedAt" TIMESTAMP(3),
        "convertedOrderId" TEXT,
        "convertedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "CheckoutIntent_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "CheckoutIntent_branchId_fkey"
          FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "CheckoutIntent_sessionKey_branchId_key"
        ON "CheckoutIntent"("sessionKey", "branchId");
      CREATE INDEX IF NOT EXISTS "CheckoutIntent_nudgedAt_convertedAt_updatedAt_idx"
        ON "CheckoutIntent"("nudgedAt", "convertedAt", "updatedAt");
      CREATE INDEX IF NOT EXISTS "CheckoutIntent_customerPhoneHash_nudgedAt_idx"
        ON "CheckoutIntent"("customerPhoneHash", "nudgedAt");
    `);

    globalForCheckoutNudgeSchema.__oxCheckoutNudgeSchemaEnsured = true;
  } catch (err) {
    console.warn('[CheckoutNudgeSchemaEnsure] Partial/skip during ensure:', err);
  }
}

import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForInvoiceSchema = globalThis as unknown as {
  __oxInvoiceSchemaReady?: boolean;
  __oxInvoiceSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures Order.buyerGstin and Invoice table/constraints exist idempotently
 * even before `prisma migrate deploy` executes in production.
 */
export async function ensureInvoiceSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForInvoiceSchema.__oxInvoiceSchemaReady && !force) {
    return true;
  }

  if (globalForInvoiceSchema.__oxInvoiceSchemaPromise && !force) {
    return globalForInvoiceSchema.__oxInvoiceSchemaPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Order"
          ADD COLUMN IF NOT EXISTS "buyerGstin" TEXT;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "Invoice" (
          "id" TEXT NOT NULL,
          "invoiceNumber" TEXT NOT NULL,
          "financialYear" TEXT NOT NULL,
          "branchId" TEXT NOT NULL,
          "orderId" TEXT NOT NULL,
          "buyerName" TEXT NOT NULL,
          "buyerGstin" TEXT,
          "sacCode" TEXT NOT NULL DEFAULT '996331',
          "taxableValue" DECIMAL(10,2) NOT NULL,
          "cgst" DECIMAL(10,2) NOT NULL DEFAULT 0,
          "sgst" DECIMAL(10,2) NOT NULL DEFAULT 0,
          "igst" DECIMAL(10,2) NOT NULL DEFAULT 0,
          "roundOff" DECIMAL(10,2) NOT NULL DEFAULT 0,
          "total" DECIMAL(10,2) NOT NULL,
          "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "pdfUrl" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_orderId_key" ON "Invoice"("orderId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_branchId_financialYear_invoiceNumber_key"
          ON "Invoice"("branchId", "financialYear", "invoiceNumber");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Invoice_branchId_issuedAt_idx" ON "Invoice"("branchId", "issuedAt");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Invoice_financialYear_idx" ON "Invoice"("financialYear");
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "Invoice"
            ADD CONSTRAINT "Invoice_branchId_fkey"
            FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "Invoice"
            ADD CONSTRAINT "Invoice_orderId_fkey"
            FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      globalForInvoiceSchema.__oxInvoiceSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[invoice-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForInvoiceSchema.__oxInvoiceSchemaPromise = null;
    }
  })();

  globalForInvoiceSchema.__oxInvoiceSchemaPromise = promise;
  return promise;
}

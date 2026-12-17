-- AlterTable: Optional buyer GSTIN captured at checkout for B2B tax invoices
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "buyerGstin" TEXT;

-- CreateTable: Sequentially numbered GST Tax Invoices (per branch per Indian Financial Year)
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

CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_orderId_key"
  ON "Invoice"("orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_branchId_financialYear_invoiceNumber_key"
  ON "Invoice"("branchId", "financialYear", "invoiceNumber");
CREATE INDEX IF NOT EXISTS "Invoice_branchId_issuedAt_idx"
  ON "Invoice"("branchId", "issuedAt");
CREATE INDEX IF NOT EXISTS "Invoice_financialYear_idx"
  ON "Invoice"("financialYear");

DO $$ BEGIN
  ALTER TABLE "Invoice"
    ADD CONSTRAINT "Invoice_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "Invoice"
    ADD CONSTRAINT "Invoice_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

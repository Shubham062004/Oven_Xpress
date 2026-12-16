-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "OrderCancellationRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ORDER_CANCELLATION_REQUEST';

-- CreateTable
CREATE TABLE IF NOT EXISTS "OrderCancellationRequest" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "requestedByName" TEXT NOT NULL,
  "staffNote" TEXT NOT NULL,
  "shortagesJson" JSONB,
  "status" "OrderCancellationRequestStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedByUserId" TEXT,
  "reviewedByName" TEXT,
  "reviewedByRole" TEXT,
  "customerReason" TEXT,
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderCancellationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderCancellationRequest_orderId_status_idx" ON "OrderCancellationRequest"("orderId", "status");
CREATE INDEX IF NOT EXISTS "OrderCancellationRequest_branchId_status_idx" ON "OrderCancellationRequest"("branchId", "status");
CREATE INDEX IF NOT EXISTS "OrderCancellationRequest_createdAt_idx" ON "OrderCancellationRequest"("createdAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "OrderCancellationRequest"
    ADD CONSTRAINT "OrderCancellationRequest_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "OrderCancellationRequest"
    ADD CONSTRAINT "OrderCancellationRequest_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

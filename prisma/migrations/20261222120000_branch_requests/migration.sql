-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchRequestType') THEN
    CREATE TYPE "BranchRequestType" AS ENUM ('MAINTENANCE', 'REPAIR', 'EQUIPMENT', 'UTILITY_BILL', 'SUPPLIES', 'OTHER');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchRequestUrgency') THEN
    CREATE TYPE "BranchRequestUrgency" AS ENUM ('LOW', 'MEDIUM', 'URGENT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchRequestStatus') THEN
    CREATE TYPE "BranchRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED');
  END IF;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "BranchRequest" (
  "id" TEXT NOT NULL,
  "requestNumber" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "type" "BranchRequestType" NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "urgency" "BranchRequestUrgency" NOT NULL DEFAULT 'MEDIUM',
  "photos" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "estimatedCost" DECIMAL(12, 2),
  "status" "BranchRequestStatus" NOT NULL DEFAULT 'PENDING',
  "ownerNote" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "expenseId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BranchRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BranchRequest_requestNumber_key" ON "BranchRequest"("requestNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "BranchRequest_expenseId_key" ON "BranchRequest"("expenseId");
CREATE INDEX IF NOT EXISTS "BranchRequest_branchId_status_idx" ON "BranchRequest"("branchId", "status");
CREATE INDEX IF NOT EXISTS "BranchRequest_status_urgency_createdAt_idx" ON "BranchRequest"("status", "urgency", "createdAt");
CREATE INDEX IF NOT EXISTS "BranchRequest_requestedById_idx" ON "BranchRequest"("requestedById");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BranchRequest_branchId_fkey') THEN
    ALTER TABLE "BranchRequest" ADD CONSTRAINT "BranchRequest_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BranchRequest_requestedById_fkey') THEN
    ALTER TABLE "BranchRequest" ADD CONSTRAINT "BranchRequest_requestedById_fkey"
      FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BranchRequest_expenseId_fkey') THEN
    ALTER TABLE "BranchRequest" ADD CONSTRAINT "BranchRequest_expenseId_fkey"
      FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

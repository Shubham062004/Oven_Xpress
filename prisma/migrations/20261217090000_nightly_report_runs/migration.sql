-- CreateEnum
DO $$
BEGIN
    CREATE TYPE "NightlyReportStatus" AS ENUM ('PENDING', 'SENT', 'PARTIAL', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END
$$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "NightlyReportRun" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "reportDateIST" TEXT NOT NULL,
    "status" "NightlyReportStatus" NOT NULL DEFAULT 'PENDING',
    "emailSent" BOOLEAN NOT NULL DEFAULT false,
    "whatsappSent" BOOLEAN NOT NULL DEFAULT false,
    "recipientEmail" TEXT,
    "recipientPhone" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "summaryJson" JSONB,
    "triggeredBy" TEXT NOT NULL DEFAULT 'CRON',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NightlyReportRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "NightlyReportRun_branchId_reportDateIST_key" ON "NightlyReportRun"("branchId", "reportDateIST");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NightlyReportRun_reportDateIST_status_idx" ON "NightlyReportRun"("reportDateIST", "status");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'NightlyReportRun_branchId_fkey'
    ) THEN
        ALTER TABLE "NightlyReportRun" ADD CONSTRAINT "NightlyReportRun_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;

-- CreateEnum
DO $$
BEGIN
    CREATE TYPE "ConsentPurpose" AS ENUM ('ESSENTIAL', 'ANALYTICS', 'WHATSAPP_UPDATES', 'MARKETING');
EXCEPTION
    WHEN duplicate_object THEN null;
END
$$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConsentLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "anonymousId" TEXT,
    "purpose" "ConsentPurpose" NOT NULL,
    "version" TEXT NOT NULL DEFAULT '2026-12',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConsentLog_userId_purpose_idx" ON "ConsentLog"("userId", "purpose");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConsentLog_anonymousId_purpose_idx" ON "ConsentLog"("anonymousId", "purpose");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConsentLog_createdAt_idx" ON "ConsentLog"("createdAt");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ConsentLog_userId_fkey'
    ) THEN
        ALTER TABLE "ConsentLog" ADD CONSTRAINT "ConsentLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;

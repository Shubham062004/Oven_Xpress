-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SECURITY_ALERT';

-- CreateEnum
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

-- AlterTable
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loginLockedUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastFailedLoginAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "suspiciousFlaggedAt" TIMESTAMP(3);

-- CreateTable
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

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_userId_createdAt_idx" ON "LoginSecurityEvent"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_isFlagged_createdAt_idx" ON "LoginSecurityEvent"("isFlagged", "createdAt");
CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_isAcknowledged_userId_idx" ON "LoginSecurityEvent"("isAcknowledged", "userId");
CREATE INDEX IF NOT EXISTS "LoginSecurityEvent_createdAt_idx" ON "LoginSecurityEvent"("createdAt");

-- AddForeignKey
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

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "OtpPurpose" AS ENUM ('LOGIN', 'PHONE_VERIFY');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterTable: Track phone verification timestamp on User and index phone lookups
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "phoneVerified" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "User_phone_idx" ON "User"("phone");

-- CreateTable: Passwordless SMS OTP Tokens
CREATE TABLE IF NOT EXISTS "OtpToken" (
  "id" TEXT NOT NULL,
  "phoneE164" TEXT NOT NULL,
  "phoneHash" TEXT NOT NULL,
  "otpHash" TEXT NOT NULL,
  "purpose" "OtpPurpose" NOT NULL DEFAULT 'LOGIN',
  "userId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "verifiedAt" TIMESTAMP(3),
  "ipHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OtpToken_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "OtpToken_phoneHash_purpose_createdAt_idx" ON "OtpToken"("phoneHash", "purpose", "createdAt");
CREATE INDEX IF NOT EXISTS "OtpToken_ipHash_createdAt_idx" ON "OtpToken"("ipHash", "createdAt");
CREATE INDEX IF NOT EXISTS "OtpToken_expiresAt_idx" ON "OtpToken"("expiresAt");

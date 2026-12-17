-- AlterTable: First-party QR & campaign attribution on Orders
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "utmSource" TEXT,
  ADD COLUMN IF NOT EXISTS "utmMedium" TEXT,
  ADD COLUMN IF NOT EXISTS "utmCampaign" TEXT,
  ADD COLUMN IF NOT EXISTS "utmZone" TEXT;

CREATE INDEX IF NOT EXISTS "Order_utmCampaign_idx" ON "Order"("utmCampaign");
CREATE INDEX IF NOT EXISTS "Order_utmZone_idx" ON "Order"("utmZone");

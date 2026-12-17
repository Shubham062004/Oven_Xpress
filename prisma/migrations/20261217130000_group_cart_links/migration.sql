-- Migration: 20261217130000_group_cart_links

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GroupCartStatus') THEN
    CREATE TYPE "GroupCartStatus" AS ENUM ('OPEN', 'LOCKED', 'ORDERED', 'EXPIRED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "GroupCart" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "hostTokenHash" TEXT NOT NULL,
  "hostUserId" TEXT,
  "hostName" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "orderType" "OrderType" NOT NULL DEFAULT 'TAKEAWAY',
  "status" "GroupCartStatus" NOT NULL DEFAULT 'OPEN',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "convertedOrderNumber" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GroupCart_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GroupCart_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GroupCart_code_key" ON "GroupCart"("code");
CREATE INDEX IF NOT EXISTS "GroupCart_status_expiresAt_idx" ON "GroupCart"("status", "expiresAt");
CREATE INDEX IF NOT EXISTS "GroupCart_branchId_idx" ON "GroupCart"("branchId");

CREATE TABLE IF NOT EXISTS "GroupCartItem" (
  "id" TEXT NOT NULL,
  "groupCartId" TEXT NOT NULL,
  "participantTokenHash" TEXT NOT NULL,
  "participantName" TEXT NOT NULL,
  "menuItemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "variantName" TEXT,
  "addOns" JSONB,
  "unitPrice" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GroupCartItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GroupCartItem_groupCartId_fkey"
    FOREIGN KEY ("groupCartId") REFERENCES "GroupCart"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "GroupCartItem_menuItemId_fkey"
    FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "GroupCartItem_groupCartId_idx"
  ON "GroupCartItem"("groupCartId");
CREATE INDEX IF NOT EXISTS "GroupCartItem_groupCartId_participantTokenHash_idx"
  ON "GroupCartItem"("groupCartId", "participantTokenHash");

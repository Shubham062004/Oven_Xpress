-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "maxConcurrentOrders" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "slotLengthMinutes" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "surgeExtraMinutesPerOrders" INTEGER NOT NULL DEFAULT 5;

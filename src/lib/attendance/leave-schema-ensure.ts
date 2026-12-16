import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForLeaveSchema = globalThis as unknown as {
  __oxLeaveSchemaReady?: boolean;
  __oxLeaveSchemaPromise?: Promise<boolean> | null;
};

/**
 * Ensures LeaveType, LeaveRequestStatus, LeaveRequest table, and
 * NotificationType enum extensions exist even before `prisma migrate deploy` runs.
 */
export async function ensureLeaveRequestSchema(force = false): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForLeaveSchema.__oxLeaveSchemaReady && !force) {
    return true;
  }

  if (globalForLeaveSchema.__oxLeaveSchemaPromise && !force) {
    return globalForLeaveSchema.__oxLeaveSchemaPromise;
  }

  const promise = (async () => {
    try {
      // Enum extensions must execute outside explicit transaction blocks in PostgreSQL
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAVE_REQUEST';`
      );
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAVE_STATUS';`
      );

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "LeaveType" AS ENUM ('CASUAL', 'SICK', 'EMERGENCY', 'UNPAID');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          CREATE TYPE "LeaveRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DISAPPROVED');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "LeaveRequest" (
          "id" TEXT NOT NULL,
          "employeeId" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "branchId" TEXT NOT NULL,
          "leaveType" "LeaveType" NOT NULL DEFAULT 'CASUAL',
          "startDate" DATE NOT NULL,
          "endDate" DATE NOT NULL,
          "totalDays" INTEGER NOT NULL,
          "reason" TEXT NOT NULL,
          "status" "LeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
          "reviewedByUserId" TEXT,
          "reviewedByName" TEXT,
          "reviewedAt" TIMESTAMP(3),
          "reviewNote" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL,
          CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
        );
      `);

      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "LeaveRequest_employeeId_status_idx" ON "LeaveRequest"("employeeId", "status");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "LeaveRequest_branchId_status_idx" ON "LeaveRequest"("branchId", "status");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "LeaveRequest_userId_createdAt_idx" ON "LeaveRequest"("userId", "createdAt");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "LeaveRequest_startDate_endDate_idx" ON "LeaveRequest"("startDate", "endDate");`
      );

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LeaveRequest"
            ADD CONSTRAINT "LeaveRequest_employeeId_fkey"
            FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LeaveRequest"
            ADD CONSTRAINT "LeaveRequest_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "LeaveRequest"
            ADD CONSTRAINT "LeaveRequest_branchId_fkey"
            FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      globalForLeaveSchema.__oxLeaveSchemaReady = true;
      return true;
    } catch (error) {
      console.error('[leave-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForLeaveSchema.__oxLeaveSchemaPromise = null;
    }
  })();

  globalForLeaveSchema.__oxLeaveSchemaPromise = promise;
  return promise;
}

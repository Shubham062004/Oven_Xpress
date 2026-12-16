import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForAttendanceSchema = globalThis as unknown as {
  __oxAttendanceLunchReady?: boolean;
  __oxAttendanceLunchPromise?: Promise<boolean> | null;
};

/**
 * Ensures PostgreSQL Attendance table contains lunchOut & lunchIn columns even
 * if `prisma migrate deploy` has not yet run on the target Neon instance.
 */
export async function ensureAttendanceLunchColumns(
  force = false
): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForAttendanceSchema.__oxAttendanceLunchReady && !force) {
    return true;
  }

  if (globalForAttendanceSchema.__oxAttendanceLunchPromise && !force) {
    return globalForAttendanceSchema.__oxAttendanceLunchPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Attendance"
          ADD COLUMN IF NOT EXISTS "lunchOut" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "lunchIn" TIMESTAMP(3);
      `);
      globalForAttendanceSchema.__oxAttendanceLunchReady = true;
      return true;
    } catch (error) {
      console.error('[attendance-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForAttendanceSchema.__oxAttendanceLunchPromise = null;
    }
  })();

  globalForAttendanceSchema.__oxAttendanceLunchPromise = promise;
  return promise;
}

import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForBugReportSchema = globalThis as unknown as {
  __oxBugReportCategoryReady?: boolean;
  __oxBugReportCategoryPromise?: Promise<boolean> | null;
};

/**
 * Ensures PostgreSQL enum BugReportCategory contains PERSONAL_ISSUE even if
 * `prisma migrate deploy` has not yet run on the target Neon instance.
 */
export async function ensureBugReportPersonalCategorySchema(
  force = false
): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForBugReportSchema.__oxBugReportCategoryReady && !force) {
    return true;
  }

  if (globalForBugReportSchema.__oxBugReportCategoryPromise && !force) {
    return globalForBugReportSchema.__oxBugReportCategoryPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(
        `ALTER TYPE "BugReportCategory" ADD VALUE IF NOT EXISTS 'PERSONAL_ISSUE';`
      );
      globalForBugReportSchema.__oxBugReportCategoryReady = true;
      return true;
    } catch (error) {
      console.error('[bug-report-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForBugReportSchema.__oxBugReportCategoryPromise = null;
    }
  })();

  globalForBugReportSchema.__oxBugReportCategoryPromise = promise;
  return promise;
}

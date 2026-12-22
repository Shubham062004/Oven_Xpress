import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

const globalForEmpCatSchema = globalThis as unknown as {
  __oxEmployeeCategoryReady?: boolean;
  __oxEmployeeCategoryPromise?: Promise<boolean> | null;
};

/**
 * Ensures PostgreSQL EmployeeCategory join table exists even if
 * `prisma migrate deploy` has not yet run on the target instance.
 */
export async function ensureEmployeeCategorySchema(
  force = false
): Promise<boolean> {
  if (isDummyBuildDatabase()) {
    return true;
  }

  if (globalForEmpCatSchema.__oxEmployeeCategoryReady && !force) {
    return true;
  }

  if (globalForEmpCatSchema.__oxEmployeeCategoryPromise && !force) {
    return globalForEmpCatSchema.__oxEmployeeCategoryPromise;
  }

  const promise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "EmployeeCategory" (
          "id" TEXT NOT NULL,
          "employeeId" TEXT NOT NULL,
          "categoryId" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "EmployeeCategory_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "EmployeeCategory_employeeId_categoryId_key"
          ON "EmployeeCategory"("employeeId", "categoryId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "EmployeeCategory_employeeId_idx"
          ON "EmployeeCategory"("employeeId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "EmployeeCategory_categoryId_idx"
          ON "EmployeeCategory"("categoryId");
      `);
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeCategory_employeeId_fkey'
          ) THEN
            ALTER TABLE "EmployeeCategory" ADD CONSTRAINT "EmployeeCategory_employeeId_fkey"
              FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeCategory_categoryId_fkey'
          ) THEN
            ALTER TABLE "EmployeeCategory" ADD CONSTRAINT "EmployeeCategory_categoryId_fkey"
              FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END $$;
      `);
      globalForEmpCatSchema.__oxEmployeeCategoryReady = true;
      return true;
    } catch (error) {
      console.error('[employee-category-schema] Auto-migration check failed:', error);
      return false;
    } finally {
      globalForEmpCatSchema.__oxEmployeeCategoryPromise = null;
    }
  })();

  globalForEmpCatSchema.__oxEmployeeCategoryPromise = promise;
  return promise;
}

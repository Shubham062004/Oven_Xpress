-- CreateTable
CREATE TABLE IF NOT EXISTS "EmployeeCategory" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EmployeeCategory_employeeId_categoryId_key" ON "EmployeeCategory"("employeeId", "categoryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeCategory_employeeId_idx" ON "EmployeeCategory"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeCategory_categoryId_idx" ON "EmployeeCategory"("categoryId");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeCategory_employeeId_fkey'
    ) THEN
        ALTER TABLE "EmployeeCategory" ADD CONSTRAINT "EmployeeCategory_employeeId_fkey"
            FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeCategory_categoryId_fkey'
    ) THEN
        ALTER TABLE "EmployeeCategory" ADD CONSTRAINT "EmployeeCategory_categoryId_fkey"
            FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Add PERSONAL_ISSUE category to BugReportCategory enum for Staff workplace/personal reporting
ALTER TYPE "BugReportCategory" ADD VALUE IF NOT EXISTS 'PERSONAL_ISSUE';

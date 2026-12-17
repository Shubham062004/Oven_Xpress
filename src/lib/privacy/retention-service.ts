import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { deleteBugReportScreenshot } from '@/lib/storage/bug-reports';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import {
  computeRetentionCutoffs,
  extractBugReportFilename,
} from './privacy-core';
import { ensureOtpSchema } from '@/lib/auth/otp-schema-ensure';
import { ensureNotificationOutboxSchema } from '@/lib/notifications/outbox-schema-ensure';

export interface RetentionRunSummary {
  expiredOtpDeleted: number;
  staleOutboxDeleted: number;
  staleBugMediaCleaned: number;
  executedAt: string;
}

/**
 * Deletes expired OTP tokens, notification outbox logs older than 90 days,
 * and uploaded bug-report screenshot media older than 180 days.
 */
export async function runDataRetentionCleanup(
  now: Date = new Date()
): Promise<RetentionRunSummary> {
  await Promise.all([ensureOtpSchema(), ensureNotificationOutboxSchema()]);

  const { otpExpiredBefore, outboxCutoff, bugMediaCutoff } =
    computeRetentionCutoffs(now);

  const [otpRes, outboxRes, staleReports] = await Promise.all([
    prisma.otpToken.deleteMany({
      where: {
        expiresAt: { lt: otpExpiredBefore },
      },
    }),
    prisma.notificationOutbox.deleteMany({
      where: {
        createdAt: { lt: outboxCutoff },
      },
    }),
    prisma.bugReport.findMany({
      where: {
        createdAt: { lt: bugMediaCutoff },
        screenshotUrl: { not: null },
      },
      select: {
        id: true,
        screenshotUrl: true,
      },
      take: 250,
    }),
  ]);

  let staleBugMediaCleaned = 0;
  for (const report of staleReports) {
    const filename = extractBugReportFilename(report.screenshotUrl);
    if (filename) {
      await deleteBugReportScreenshot(filename).catch(() => false);
    }
    await prisma.bugReport.update({
      where: { id: report.id },
      data: { screenshotUrl: null },
    });
    staleBugMediaCleaned += 1;
  }

  const summary: RetentionRunSummary = {
    expiredOtpDeleted: otpRes.count,
    staleOutboxDeleted: outboxRes.count,
    staleBugMediaCleaned,
    executedAt: now.toISOString(),
  };

  await createAuditLog({
    action: 'DATA_RETENTION_CLEANUP',
    entityType: AUDIT_ENTITY_TYPES.SYSTEM,
    entityId: 'retention-cron',
    description: `Data retention job pruned ${otpRes.count} expired OTP(s), ${outboxRes.count} outbox row(s), and ${staleBugMediaCleaned} aged bug screenshot(s).`,
    metadata: summary as unknown as Record<string, unknown>,
  }).catch(() => {});

  return summary;
}

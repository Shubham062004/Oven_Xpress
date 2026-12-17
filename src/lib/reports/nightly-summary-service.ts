import 'server-only';
import { prisma } from '@/lib/db/prisma';
import { NightlyReportStatus, type Prisma } from '@prisma/client';
import type { AuthUser } from '@/lib/auth/types';
import { PERMISSIONS } from '@/lib/permissions/definitions';
import { getSetting } from '@/lib/settings/settings-service';
import { sendTransactionalMail } from '@/lib/mail/mailer';
import { getWhatsAppProvider } from '@/lib/notifications/whatsapp-provider';
import { createAuditLog } from '@/lib/audit/audit-service';
import { AUDIT_ENTITY_TYPES } from '@/lib/audit/audit-types';
import { maskEmail, maskPhone } from '@/lib/security/pii-mask';
import { toE164IndianPhone } from '@/lib/utils/phone';
import { parseDateRange, formatDateLocal } from './constants';
import {
  getAttendanceReportData,
  getInventoryReportData,
  getOrdersReportData,
  getProductSalesReportData,
  getSalesReportData,
  getWastageReportData,
} from './report-service';
import { ensureNightlyReportSchema } from './nightly-schema-ensure';
import {
  buildNightlyExecutiveEmailHtml,
  buildNightlySummaryFromReports,
  buildNightlyWhatsAppBodyValues,
  shouldTriggerNightlyReportAtIST,
  type BranchNightlySummaryData,
} from './nightly-summary-core';

const SYSTEM_NIGHTLY_OWNER: AuthUser = {
  id: 'SYSTEM_NIGHTLY_CRON',
  name: 'Oven Xpress Nightly Reporter',
  email: 'system@ovenxpress.internal',
  role: 'OWNER',
  permissions: Object.values(PERMISSIONS),
  isActive: true,
};

export interface NightlyDispatchResult {
  executed: boolean;
  skippedReason?: string;
  reportDateIST: string;
  branchesProcessed: number;
  branchesSent: number;
  branchesSkippedIdempotent: number;
  errors: string[];
  summaries: BranchNightlySummaryData[];
}

export interface NightlyRunRecordView {
  id: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  reportDateIST: string;
  status: NightlyReportStatus;
  emailSent: boolean;
  whatsappSent: boolean;
  recipientEmail: string | null;
  recipientPhone: string | null;
  attempts: number;
  lastError: string | null;
  triggeredBy: string;
  sentAt: string | null;
  updatedAt: string;
}

export async function gatherBranchNightlySummary(
  branch: { id: string; name: string; code: string },
  reportDateIST: string
): Promise<BranchNightlySummaryData> {
  const { startDateTime, endDateTime } = parseDateRange({
    startDate: reportDateIST,
    endDate: reportDateIST,
  });

  const [
    salesRes,
    ordersRes,
    productsRes,
    inventoryRes,
    wastageRes,
    attendanceRes,
    tenderGroups,
  ] = await Promise.all([
    getSalesReportData(
      { branchId: branch.id, startDate: reportDateIST, endDate: reportDateIST, limit: 10 },
      SYSTEM_NIGHTLY_OWNER
    ),
    getOrdersReportData(
      { branchId: branch.id, startDate: reportDateIST, endDate: reportDateIST, limit: 10 },
      SYSTEM_NIGHTLY_OWNER
    ),
    getProductSalesReportData(
      { branchId: branch.id, startDate: reportDateIST, endDate: reportDateIST, limit: 100 },
      SYSTEM_NIGHTLY_OWNER
    ),
    getInventoryReportData({ branchId: branch.id, limit: 100 }, SYSTEM_NIGHTLY_OWNER),
    getWastageReportData(
      { branchId: branch.id, startDate: reportDateIST, endDate: reportDateIST, limit: 20 },
      SYSTEM_NIGHTLY_OWNER
    ),
    getAttendanceReportData(
      { branchId: branch.id, startDate: reportDateIST, endDate: reportDateIST, limit: 20 },
      SYSTEM_NIGHTLY_OWNER
    ),
    prisma.payment.groupBy({
      by: ['method'],
      where: {
        branchId: branch.id,
        status: 'SUCCESS',
        createdAt: { gte: startDateTime, lte: endDateTime },
      },
      _count: { id: true },
      _sum: { amount: true },
    }),
  ]);

  const tenders = tenderGroups.map((g) => ({
    method: g.method,
    count: g._count.id,
    amount: Number(Number(g._sum.amount ?? 0).toFixed(2)),
  }));

  return buildNightlySummaryFromReports({
    branchId: branch.id,
    branchName: branch.name,
    branchCode: branch.code,
    reportDateIST,
    salesSummary: salesRes.summary,
    ordersSummary: ordersRes.summary,
    productsRows: productsRes.rows,
    tenders,
    inventoryRows: inventoryRes.rows,
    inventorySummary: inventoryRes.summary,
    wastageSummary: wastageRes.summary,
    attendanceSummary: attendanceRes.summary,
  });
}

export async function runNightlySummaryJob(params?: {
  reportDateIST?: string;
  branchId?: string;
  forceManual?: boolean;
  actorUserId?: string;
  actorFallbackEmail?: string;
}): Promise<NightlyDispatchResult> {
  await ensureNightlyReportSchema();

  const [
    featureEnabled,
    scheduleTime,
    configuredEmail,
    configuredPhone,
    businessLegalName,
  ] = await Promise.all([
    getSetting<boolean>('NIGHTLY_REPORT_ENABLED'),
    getSetting<string>('NIGHTLY_REPORT_TIME'),
    getSetting<string>('EXECUTIVE_NOTIFICATION_EMAIL'),
    getSetting<string>('EXECUTIVE_NOTIFICATION_PHONE'),
    getSetting<string>('BUSINESS_LEGAL_NAME'),
  ]);

  const scheduleEval = shouldTriggerNightlyReportAtIST({
    scheduledTimeHHmm: scheduleTime,
  });
  const targetDateIST = params?.reportDateIST?.trim() || scheduleEval.targetDateIST;

  if (!params?.forceManual && !featureEnabled) {
    return {
      executed: false,
      skippedReason: 'NIGHTLY_REPORT_ENABLED is disabled.',
      reportDateIST: targetDateIST,
      branchesProcessed: 0,
      branchesSent: 0,
      branchesSkippedIdempotent: 0,
      errors: [],
      summaries: [],
    };
  }

  if (!params?.forceManual && !scheduleEval.due) {
    return {
      executed: false,
      skippedReason: `Scheduled time ${scheduleTime || '23:30'} IST has not been reached (${scheduleEval.istTimeLabel}).`,
      reportDateIST: targetDateIST,
      branchesProcessed: 0,
      branchesSent: 0,
      branchesSkippedIdempotent: 0,
      errors: [],
      summaries: [],
    };
  }

  const recipientEmail =
    configuredEmail?.trim() ||
    (params?.forceManual ? params.actorFallbackEmail?.trim() || '' : '');
  const recipientPhoneE164 = toE164IndianPhone(configuredPhone || '');

  const branches = await prisma.branch.findMany({
    where: {
      status: 'ACTIVE',
      ...(params?.branchId && params.branchId !== 'all' ? { id: params.branchId } : {}),
    },
    select: { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  });

  const summaries: BranchNightlySummaryData[] = [];
  const errors: string[] = [];
  let branchesSent = 0;
  let branchesSkippedIdempotent = 0;

  const existingRuns = await prisma.nightlyReportRun.findMany({
    where: {
      reportDateIST: targetDateIST,
      branchId: { in: branches.map((b) => b.id) },
    },
  });
  const runByBranchId = new Map(existingRuns.map((r) => [r.branchId, r]));

  const pendingBranches: Array<{ id: string; name: string; code: string }> = [];
  for (const branch of branches) {
    const existing = runByBranchId.get(branch.id);
    if (existing && existing.status === NightlyReportStatus.SENT && !params?.forceManual) {
      branchesSkippedIdempotent += 1;
      continue;
    }
    pendingBranches.push(branch);
  }

  for (const branch of pendingBranches) {
    const summary = await gatherBranchNightlySummary(branch, targetDateIST);
    summaries.push(summary);
  }

  if (pendingBranches.length === 0) {
    return {
      executed: true,
      reportDateIST: targetDateIST,
      branchesProcessed: branches.length,
      branchesSent: 0,
      branchesSkippedIdempotent,
      errors: [],
      summaries: [],
    };
  }

  const generatedAtLabel = scheduleEval.istTimeLabel;
  const brandName = businessLegalName?.trim() || 'Oven Xpress';

  // Send one consolidated multi-branch Executive HTML email when email is configured
  let consolidatedEmailOk = false;
  let consolidatedEmailErr: string | null = null;
  if (recipientEmail) {
    const digest = buildNightlyExecutiveEmailHtml({
      summaries,
      reportDateIST: targetDateIST,
      generatedAtLabel,
      businessLegalName: brandName,
    });
    const mailRes = await sendTransactionalMail({
      to: recipientEmail,
      subject: digest.subject,
      html: digest.html,
      text: digest.text,
      attachments: [
        {
          filename: `oven-xpress-closing-${targetDateIST}.html`,
          content: digest.html,
        },
      ],
    });
    consolidatedEmailOk = mailRes.ok;
    if (!mailRes.ok) {
      consolidatedEmailErr = mailRes.error || 'Email send failed';
      errors.push(consolidatedEmailErr);
    }
  } else {
    consolidatedEmailErr = 'EXECUTIVE_NOTIFICATION_EMAIL is not configured.';
  }

  const waProvider = getWhatsAppProvider();
  const waTemplateName =
    process.env.WHATSAPP_TEMPLATE_NIGHTLY_SUMMARY?.trim() || 'oven_xpress_nightly_summary';

  for (const summary of summaries) {
    let whatsappOk = false;
    let waError: string | null = null;

    if (recipientPhoneE164) {
      const waRes = await waProvider.sendTemplateMessage({
        phoneE164: recipientPhoneE164,
        templateName: waTemplateName,
        customerName: `${brandName} Owner`,
        bodyValues: buildNightlyWhatsAppBodyValues(summary),
        optOutNote: 'Automated Oven Xpress nightly closing summary.',
      });
      whatsappOk = waRes.sent;
      if (!waRes.sent) {
        waError = waRes.error || 'WhatsApp dispatch failed';
      }
    }

    const nextStatus: NightlyReportStatus =
      consolidatedEmailOk && (!recipientPhoneE164 || whatsappOk)
        ? NightlyReportStatus.SENT
        : consolidatedEmailOk || whatsappOk
          ? NightlyReportStatus.PARTIAL
          : NightlyReportStatus.FAILED;

    const combinedErr = [consolidatedEmailErr, waError].filter(Boolean).join(' | ') || null;
    const maskedEmail = recipientEmail ? maskEmail(recipientEmail) : null;
    const maskedPhone = recipientPhoneE164 ? maskPhone(recipientPhoneE164) : null;

    await prisma.nightlyReportRun.upsert({
      where: {
        branchId_reportDateIST: {
          branchId: summary.branchId,
          reportDateIST: targetDateIST,
        },
      },
      create: {
        branchId: summary.branchId,
        reportDateIST: targetDateIST,
        status: nextStatus,
        emailSent: consolidatedEmailOk,
        whatsappSent: whatsappOk,
        recipientEmail: maskedEmail,
        recipientPhone: maskedPhone,
        attempts: 1,
        lastError: combinedErr,
        summaryJson: summary as unknown as Prisma.InputJsonValue,
        triggeredBy: params?.forceManual ? 'MANUAL' : 'CRON',
        sentAt: nextStatus === NightlyReportStatus.SENT ? new Date() : null,
      },
      update: {
        status: nextStatus,
        emailSent: consolidatedEmailOk,
        whatsappSent: whatsappOk,
        recipientEmail: maskedEmail,
        recipientPhone: maskedPhone,
        attempts: { increment: 1 },
        lastError: combinedErr,
        summaryJson: summary as unknown as Prisma.InputJsonValue,
        triggeredBy: params?.forceManual ? 'MANUAL' : 'CRON',
        sentAt: nextStatus === NightlyReportStatus.SENT ? new Date() : undefined,
      },
    });

    if (nextStatus === NightlyReportStatus.SENT || nextStatus === NightlyReportStatus.PARTIAL) {
      branchesSent += 1;
    }

    await createAuditLog({
      actorUserId: params?.actorUserId ?? null,
      branchId: summary.branchId,
      action: 'NIGHTLY_SUMMARY_DISPATCH',
      entityType: AUDIT_ENTITY_TYPES.SYSTEM,
      entityId: `${summary.branchId}:${targetDateIST}`,
      description: `Nightly summary (${targetDateIST}) for ${summary.branchName}: status=${nextStatus}`,
      metadata: {
        reportDateIST: targetDateIST,
        status: nextStatus,
        emailSent: consolidatedEmailOk,
        whatsappSent: whatsappOk,
        recipientEmail: maskedEmail,
        recipientPhone: maskedPhone,
        triggeredBy: params?.forceManual ? 'MANUAL' : 'CRON',
      },
    });
  }

  return {
    executed: true,
    reportDateIST: targetDateIST,
    branchesProcessed: branches.length,
    branchesSent,
    branchesSkippedIdempotent,
    errors,
    summaries,
  };
}

export async function getNightlySummaryOverview(reportDateIST?: string): Promise<{
  targetDateIST: string;
  enabled: boolean;
  scheduleTime: string;
  configuredEmail: string;
  configuredPhone: string;
  branches: Array<{ id: string; name: string; code: string }>;
  livePreviews: BranchNightlySummaryData[];
  recentRuns: NightlyRunRecordView[];
}> {
  await ensureNightlyReportSchema();
  const targetDate = reportDateIST?.trim() || formatDateLocal(new Date());

  const [enabled, scheduleTime, configuredEmail, configuredPhone, branches, runs] =
    await Promise.all([
      getSetting<boolean>('NIGHTLY_REPORT_ENABLED'),
      getSetting<string>('NIGHTLY_REPORT_TIME'),
      getSetting<string>('EXECUTIVE_NOTIFICATION_EMAIL'),
      getSetting<string>('EXECUTIVE_NOTIFICATION_PHONE'),
      prisma.branch.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
        orderBy: { name: 'asc' },
      }),
      prisma.nightlyReportRun.findMany({
        orderBy: [{ reportDateIST: 'desc' }, { updatedAt: 'desc' }],
        take: 20,
        include: {
          branch: { select: { name: true, code: true } },
        },
      }),
    ]);

  const livePreviews = await Promise.all(
    branches.map((branch) => gatherBranchNightlySummary(branch, targetDate))
  );

  return {
    targetDateIST: targetDate,
    enabled: Boolean(enabled),
    scheduleTime: scheduleTime || '23:30',
    configuredEmail: configuredEmail || '',
    configuredPhone: configuredPhone || '',
    branches,
    livePreviews,
    recentRuns: runs.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      branchName: r.branch.name,
      branchCode: r.branch.code,
      reportDateIST: r.reportDateIST,
      status: r.status,
      emailSent: r.emailSent,
      whatsappSent: r.whatsappSent,
      recipientEmail: r.recipientEmail,
      recipientPhone: r.recipientPhone,
      attempts: r.attempts,
      lastError: r.lastError,
      triggeredBy: r.triggeredBy,
      sentAt: r.sentAt ? r.sentAt.toISOString() : null,
      updatedAt: r.updatedAt.toISOString(),
    })),
  };
}

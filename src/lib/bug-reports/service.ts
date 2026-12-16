import { prisma } from '@/lib/db/prisma';
import {
  BugReportCategory,
  BugReportStatus,
  NotificationType,
  NotificationSeverity,
  Prisma,
} from '@prisma/client';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { saveBugReportScreenshot } from '@/lib/storage/bug-reports';
import { createNotification } from '@/lib/notifications/notification-service';
import { publishBugReport } from '@/lib/realtime/event-bus';
import { isOperationalRole } from '@/lib/permissions/definitions';
import { PRIMARY_OWNER_EMAIL } from '@/lib/users/cleanup-rules';
import {
  createBugReportSchema,
  updateBugReportStatusSchema,
  creatorBugReportStatusSchema,
  bugReportFilterSchema,
  type CreateBugReportInput,
  type UpdateBugReportStatusInput,
  type CreatorBugReportStatusInput,
  type BugReportFilterInput,
} from '@/lib/validations/bug-reports';
import { ensureBugReportPersonalCategorySchema } from './schema-ensure';
import {
  deriveBugReportTitle,
  extractBugReportOrigin,
  formatOriginSummary,
  getBugCategoryLabel,
  INTERNAL_ORIGIN_METADATA_KEYS,
  parseBugReportThread,
  appendThreadEntryToDeviceInfo,
  canViewBugReport,
  canCloseBugReport,
  canReopenBugReport,
  type BugReportThreadEntry,
} from './helpers';

export interface SubmitBugReportOptions {
  input: CreateBugReportInput;
  screenshotFile?: File | null;
  currentUserId?: string | null;
  clientIp?: string;
}

export type BugReportDeviceInfo = Record<string, unknown>;

export interface BugReportItem {
  id: string;
  reportNumber: string;
  title: string;
  description: string;
  category: BugReportCategory;
  status: BugReportStatus;
  userId: string | null;
  user?: {
    id: string;
    name: string;
    email: string;
  } | null;
  reporterName: string | null;
  reporterEmail: string | null;
  reporterPhone: string | null;
  pageUrl: string | null;
  userAgent: string | null;
  deviceInfo: BugReportDeviceInfo | null;
  replies: BugReportThreadEntry[];
  screenshotUrl: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BugReportStats {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  closed: number;
}

export interface BugReportListResponse {
  reports: BugReportItem[];
  stats: BugReportStats;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/**
 * Generates an idempotent, unique bug report reference number:
 * e.g. BUG-20261014-A8F2
 */
async function generateUniqueReportNumber(): Promise<string> {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const datePrefix = `BUG-${year}${month}${day}`;

  for (let attempt = 0; attempt < 5; attempt++) {
    const randomHex = Math.random().toString(16).substring(2, 6).toUpperCase();
    const candidate = `${datePrefix}-${randomHex}`;

    const exists = await prisma.bugReport.findUnique({
      where: { reportNumber: candidate },
      select: { id: true },
    });

    if (!exists) {
      return candidate;
    }
  }

  // Fallback with timestamp millis
  return `${datePrefix}-${Date.now().toString().slice(-4)}`;
}

/**
 * Submits a new bug report from customer or guest.
 * Includes rate-limiting abuse protection and notifies Owner role ONLY.
 */
export async function createBugReport(
  options: SubmitBugReportOptions
): Promise<{ success: boolean; report?: BugReportItem; error?: string }> {
  const { input, screenshotFile, currentUserId, clientIp = '127.0.0.1' } = options;

  // 1. Rate Limiting: Max 5 bug reports per 15 minutes per IP
  const rateLimitKey = `bug-report:${clientIp}`;
  const rateCheck = await checkRateLimit(rateLimitKey, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
  });

  if (!rateCheck.allowed) {
    return {
      success: false,
      error: `Too many submissions. Please wait ${rateCheck.retryAfterSeconds} seconds before submitting another bug report.`,
    };
  }

  // 2. Validate input schema
  const parsed = createBugReportSchema.safeParse(input);
  if (!parsed.success) {
    const errorMsg = parsed.error.issues.map((e) => e.message).join(', ');
    return { success: false, error: errorMsg };
  }
  const data = parsed.data;

  // Enforce operational-role guard & rebuild server-authoritative origin metadata
  // (protects both server action callers and direct POST /api/bug-reports requests).
  const sanitizedClientInfo: Record<string, unknown> = {};
  let requestedOriginPath: string | null = null;
  if (data.deviceInfo && typeof data.deviceInfo === 'object' && !Array.isArray(data.deviceInfo)) {
    for (const [key, val] of Object.entries(data.deviceInfo)) {
      if (key === 'originPath' && typeof val === 'string' && val.trim().startsWith('/')) {
        requestedOriginPath = val.trim().slice(0, 200);
      } else if (!INTERNAL_ORIGIN_METADATA_KEYS.has(key)) {
        sanitizedClientInfo[key] = val;
      }
    }
  }

  let dbUser: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    role: { name: string } | null;
    employee: {
      employeeCode: string;
      designation: string;
      branch: { id: string; name: string; code: string } | null;
    } | null;
  } | null = null;

  if (currentUserId) {
    dbUser = await prisma.user.findUnique({
      where: { id: currentUserId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: { select: { name: true } },
        employee: {
          select: {
            employeeCode: true,
            designation: true,
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
    });
  }

  const callerRole = dbUser?.role?.name || '';
  const callerIsOperational = Boolean(dbUser && isOperationalRole(callerRole));

  if ((data.category === BugReportCategory.PERSONAL_ISSUE || data.isAnonymous) && !callerIsOperational) {
    return {
      success: false,
      error: 'Forbidden: Only operational team members can submit personal or anonymous staff reports.',
    };
  }

  if (!callerIsOperational && (data.title ?? '').trim().length < 3) {
    return {
      success: false,
      error: 'Bug title must be at least 3 characters',
    };
  }

  const resolvedAnonymous = callerIsOperational && Boolean(data.isAnonymous);
  const originMeta: Record<string, unknown> = dbUser
    ? {
        isAnonymous: resolvedAnonymous,
        submittedAs: resolvedAnonymous ? 'ANONYMOUS' : 'NAMED',
        originBranchId: dbUser.employee?.branch?.id ?? null,
        originBranchName: dbUser.employee?.branch?.name ?? null,
        originBranchCode: dbUser.employee?.branch?.code ?? null,
        originRole: callerRole || null,
        originDesignation: dbUser.employee?.designation ?? null,
        originEmployeeCode: dbUser.employee?.employeeCode ?? null,
        originPath: requestedOriginPath || data.pageUrl || null,
        actualReporterId: dbUser.id,
        actualReporterName: dbUser.name,
        actualReporterEmail: dbUser.email,
      }
    : {};

  const authoritativeDeviceInfo =
    Object.keys(sanitizedClientInfo).length > 0 || Object.keys(originMeta).length > 0
      ? ({ ...sanitizedClientInfo, ...originMeta } as Prisma.InputJsonObject)
      : undefined;

  // 3. Process optional screenshot file if attached
  await ensureBugReportPersonalCategorySchema();
  let screenshotUrl: string | null = null;
  if (screenshotFile && screenshotFile.size > 0) {
    try {
      const arrayBuffer = await screenshotFile.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const uploadRes = await saveBugReportScreenshot(
        buffer,
        screenshotFile.type,
        screenshotFile.name
      );
      screenshotUrl = uploadRes.url;
    } catch (err: unknown) {
      return {
        success: false,
        error: `Screenshot upload failed: ${err instanceof Error ? err.message : 'Invalid image file'}`,
      };
    }
  }

  // 4. Generate unique report reference
  const reportNumber = await generateUniqueReportNumber();

  // 5. Save report to DB
  const resolvedTitle = deriveBugReportTitle(
    data.category,
    data.title,
    data.description
  );

  const created = await prisma.bugReport.create({
    data: {
      reportNumber,
      title: resolvedTitle,
      description: data.description,
      category: data.category,
      status: BugReportStatus.OPEN,
      userId: currentUserId || null,
      reporterName: resolvedAnonymous ? 'Anonymous' : data.reporterName || null,
      reporterEmail: resolvedAnonymous ? null : data.reporterEmail || null,
      reporterPhone: resolvedAnonymous ? null : data.reporterPhone || dbUser?.phone || null,
      pageUrl: data.pageUrl || null,
      userAgent: data.userAgent || null,
      deviceInfo: authoritativeDeviceInfo,
      screenshotUrl,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  const origin = extractBugReportOrigin(
    created.deviceInfo,
    created.user,
    created.pageUrl
  );
  const originLabel = formatOriginSummary(origin);
  const senderTrace = origin.isAnonymous
    ? `Sent as Anonymous • Sent by: ${origin.actualReporterName || created.user?.name || 'Staff User'}`
    : origin.actualReporterName ||
      created.user?.name ||
      created.reporterName ||
      'Guest';

  // 6. Notify OWNER role accounts ONLY
  try {
    const ownerUsers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          name: 'OWNER',
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });

    const ownerTitle =
      created.category === BugReportCategory.PERSONAL_ISSUE
        ? `Personal Issue (${created.reportNumber})${origin.isAnonymous ? ' • Anonymous' : ''}`
        : `Bug Report: ${created.reportNumber}`;
    const ownerMessage = [
      `[${getBugCategoryLabel(created.category)}]`,
      originLabel ? `From ${originLabel}` : null,
      senderTrace,
      created.title,
    ]
      .filter(Boolean)
      .join(' • ');

    for (const owner of ownerUsers) {
      await createNotification({
        recipientUserId: owner.id,
        branchId: origin.originBranchId ?? null,
        type: NotificationType.BUG_REPORT,
        severity: NotificationSeverity.WARNING,
        title: ownerTitle,
        message: ownerMessage,
        entityType: 'BugReport',
        entityId: created.id,
        actionUrl: `/owner/bug-reports/${created.id}`,
        dedupeKey: `bug-report:${created.id}:${owner.id}`,
      });
    }

    // Also notify the reporting user so it shows up in their Notification section
    if (currentUserId) {
      const reporter = await prisma.user.findUnique({
        where: { id: currentUserId },
        select: { role: { select: { name: true } } },
      });
      const reporterActionUrl = isOperationalRole(reporter?.role?.name || '')
        ? `/bug-reports/${created.id}`
        : `/account/reports/${created.id}`;

      await createNotification({
        recipientUserId: currentUserId,
        branchId: null,
        type: NotificationType.BUG_REPORT,
        severity: NotificationSeverity.INFO,
        title: `Bug Report Submitted: ${created.reportNumber}`,
        message: `Your bug report "${created.title}" has been submitted successfully to technical support.`,
        entityType: 'BugReport',
        entityId: created.id,
        actionUrl: reporterActionUrl,
        dedupeKey: `bug-report-submit:${created.id}:${currentUserId}`,
      });
    }

    // Emit real-time bug report event strictly to the owner channel
    try {
      publishBugReport({
        reportId: created.id,
        reportNumber: created.reportNumber,
        title: created.title,
        category: created.category,
        createdAt: created.createdAt.toISOString(),
      });
    } catch (realtimeErr) {
      console.error('[Realtime] Failed to emit owner bug report event:', realtimeErr);
    }
  } catch (notifyErr) {
    console.error('[BugReport] Failed to dispatch owner notifications:', notifyErr);
    // Don't fail the user report submission if notification dispatch encountered an error
  }

  return {
    success: true,
    report: mapBugReportToItem(created),
  };
}

/**
 * Retrieves paginated bug reports.
 * If filterInput.userId is provided, scopes results exclusively to that user.
 */
export async function getBugReports(
  filterInput: Partial<BugReportFilterInput>
): Promise<BugReportListResponse> {
  await ensureBugReportPersonalCategorySchema();
  const filter = bugReportFilterSchema.parse(filterInput);

  const whereClause: Record<string, unknown> = {};

  if (filter.userId) {
    whereClause.userId = filter.userId;
  }

  if (filter.status && filter.status !== 'ALL') {
    whereClause.status = filter.status;
  }

  if (filter.category && filter.category !== 'ALL') {
    whereClause.category = filter.category;
  }

  if (filter.search && filter.search.trim()) {
    const s = filter.search.trim();
    const searchClauses: Record<string, unknown>[] = [
      { reportNumber: { contains: s, mode: 'insensitive' } },
      { title: { contains: s, mode: 'insensitive' } },
      { description: { contains: s, mode: 'insensitive' } },
      { reporterName: { contains: s, mode: 'insensitive' } },
      { reporterEmail: { contains: s, mode: 'insensitive' } },
    ];
    if (!filter.userId) {
      searchClauses.push(
        { user: { is: { name: { contains: s, mode: 'insensitive' } } } },
        { user: { is: { email: { contains: s, mode: 'insensitive' } } } }
      );
    }
    whereClause.OR = searchClauses;
  }

  const baseStatsWhere = filter.userId ? { userId: filter.userId } : {};

  const [total, reports, openCount, inProgressCount, resolvedCount, closedCount] =
    await Promise.all([
      prisma.bugReport.count({ where: whereClause }),
      prisma.bugReport.findMany({
        where: whereClause,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.bugReport.count({ where: { ...baseStatsWhere, status: 'OPEN' } }),
      prisma.bugReport.count({ where: { ...baseStatsWhere, status: 'IN_PROGRESS' } }),
      prisma.bugReport.count({ where: { ...baseStatsWhere, status: 'RESOLVED' } }),
      prisma.bugReport.count({ where: { ...baseStatsWhere, status: 'CLOSED' } }),
    ]);

  const totalAll = openCount + inProgressCount + resolvedCount + closedCount;

  return {
    reports: reports.map(mapBugReportToItem),
    stats: {
      total: totalAll,
      open: openCount,
      inProgress: inProgressCount,
      resolved: resolvedCount,
      closed: closedCount,
    },
    pagination: {
      page: filter.page,
      limit: filter.limit,
      total,
      totalPages: Math.ceil(total / filter.limit) || 1,
    },
  };
}

export const getBugReportsForOwner = getBugReports;

/**
 * Retrieves details for a specific bug report.
 * Enforces strict privacy: ONLY the creator and OWNER can access a report.
 */
export async function getBugReportDetails(
  idOrReportNumber: string,
  user?: { id: string; role: string } | null
): Promise<BugReportItem | null> {
  if (!user) return null;
  await ensureBugReportPersonalCategorySchema();

  const report = await prisma.bugReport.findFirst({
    where: {
      OR: [{ id: idOrReportNumber }, { reportNumber: idOrReportNumber }],
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!report) return null;

  // Strict privacy guard: strictly between creator and OWNER
  if (!canViewBugReport({ id: user.id, role: user.role }, report)) {
    return null;
  }

  return mapBugReportToItem(report);
}

/**
 * Updates status and appends a reply/response from the Owner.
 * Requires caller to be an active OWNER.
 */
export async function updateBugReportStatus(
  reportId: string,
  input: UpdateBugReportStatusInput,
  resolvedByUserName: string,
  actorUserId?: string
): Promise<{ success: boolean; report?: BugReportItem; error?: string }> {
  const parsed = updateBugReportStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues.map((e) => e.message).join(', '),
    };
  }

  await ensureBugReportPersonalCategorySchema();

  const existing = await prisma.bugReport.findUnique({
    where: { id: reportId },
  });

  if (!existing) {
    return { success: false, error: 'Bug report not found' };
  }

  const { status, resolutionNote } = parsed.data;
  const trimmedReply = (resolutionNote ?? '').trim();
  const isClosingOrResolving = status === 'RESOLVED' || status === 'CLOSED';
  const now = new Date();
  const nowIso = now.toISOString();

  let updatedDeviceInfo: Prisma.InputJsonObject | undefined = undefined;
  if (trimmedReply || status === 'CLOSED') {
    const entry: BugReportThreadEntry = {
      id: `owner-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
      authorId: actorUserId || null,
      authorName: resolvedByUserName || 'Owner',
      authorRole: 'OWNER',
      kind: status === 'CLOSED' ? 'CLOSED' : 'REPLY',
      message: trimmedReply || 'Report closed by Owner.',
      createdAt: nowIso,
    };
    updatedDeviceInfo = appendThreadEntryToDeviceInfo(existing.deviceInfo, entry, {
      resolutionNote: existing.resolutionNote,
      resolvedBy: existing.resolvedBy,
      resolvedAt: existing.resolvedAt,
      status: existing.status,
    }) as Prisma.InputJsonObject;
  }

  const updated = await prisma.bugReport.update({
    where: { id: reportId },
    data: {
      status,
      resolutionNote: trimmedReply || existing.resolutionNote,
      resolvedBy: isClosingOrResolving ? resolvedByUserName : existing.resolvedBy,
      resolvedAt: isClosingOrResolving ? now : existing.resolvedAt,
      ...(updatedDeviceInfo !== undefined ? { deviceInfo: updatedDeviceInfo } : {}),
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: {
            select: { name: true },
          },
        },
      },
    },
  });

  // Notify the reporting user of reply or status change
  if (updated.userId) {
    try {
      const isResolved = status === 'RESOLVED';
      const reporterActionUrl = isOperationalRole(updated.user?.role?.name || '')
        ? `/bug-reports/${updated.id}`
        : `/account/reports/${updated.id}`;
      await createNotification({
        recipientUserId: updated.userId,
        branchId: null,
        type: NotificationType.BUG_REPORT,
        severity: isResolved ? NotificationSeverity.INFO : NotificationSeverity.WARNING,
        title: trimmedReply
          ? `New Reply on Report: ${updated.reportNumber}`
          : `Report ${isResolved ? 'Resolved' : 'Updated'}: ${updated.reportNumber}`,
        message: trimmedReply
          ? trimmedReply
          : `Your report status was updated to "${status}".`,
        entityType: 'BugReport',
        entityId: updated.id,
        actionUrl: reporterActionUrl,
        dedupeKey: `bug-report-status:${updated.id}:${status}:${now.getTime()}`,
      });
    } catch (err) {
      console.error('[BugReport] Failed to notify reporting user of status update:', err);
    }
  }

  return {
    success: true,
    report: mapBugReportToItem(updated),
  };
}

/**
 * Allows ONLY the report creator to close or reopen their own report.
 * Even when closed by the Owner, the creator may reopen the report.
 */
export async function updateBugReportCreatorStatus(
  reportId: string,
  currentUser: { id: string; name: string; role: string },
  input: CreatorBugReportStatusInput
): Promise<{ success: boolean; report?: BugReportItem; error?: string }> {
  const parsed = creatorBugReportStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues.map((e) => e.message).join(', '),
    };
  }

  await ensureBugReportPersonalCategorySchema();

  const existing = await prisma.bugReport.findUnique({
    where: { id: reportId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!existing) {
    return { success: false, error: 'Bug report not found' };
  }

  // Strictly enforce that ONLY the original creator can perform creator close/reopen
  if (!existing.userId || existing.userId !== currentUser.id) {
    return {
      success: false,
      error: 'Forbidden: Only the person who created this report can close or reopen it.',
    };
  }

  const { action, note } = parsed.data;
  const trimmedNote = (note ?? '').trim();

  if (action === 'CLOSE' && !canCloseBugReport(currentUser, existing)) {
    return { success: false, error: 'This report is already closed.' };
  }
  if (action === 'REOPEN' && !canReopenBugReport(currentUser, existing)) {
    return { success: false, error: 'Only closed reports can be reopened.' };
  }

  const origin = extractBugReportOrigin(
    existing.deviceInfo,
    existing.user,
    existing.pageUrl
  );
  const nextStatus =
    action === 'CLOSE' ? BugReportStatus.CLOSED : BugReportStatus.OPEN;
  const now = new Date();
  const nowIso = now.toISOString();

  const threadEntry: BugReportThreadEntry = {
    id: `creator-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    authorId: currentUser.id,
    authorName: origin.isAnonymous ? 'Sender (Anonymous)' : currentUser.name,
    authorRole: currentUser.role,
    kind: action === 'CLOSE' ? 'CLOSED' : 'REOPENED',
    message:
      trimmedNote ||
      (action === 'CLOSE'
        ? 'Closed by sender.'
        : 'Reopened by sender.'),
    createdAt: nowIso,
  };

  const nextDeviceInfo = appendThreadEntryToDeviceInfo(existing.deviceInfo, threadEntry, {
    resolutionNote: existing.resolutionNote,
    resolvedBy: existing.resolvedBy,
    resolvedAt: existing.resolvedAt,
    status: existing.status,
  }) as Prisma.InputJsonObject;

  const updated = await prisma.bugReport.update({
    where: { id: reportId },
    data: {
      status: nextStatus,
      deviceInfo: nextDeviceInfo,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  // Notify active Owners (except if the creator is an Owner themselves)
  try {
    const ownerUsers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { name: 'OWNER' },
        NOT: { id: currentUser.id },
      },
      select: { id: true },
    });

    const originLabel = formatOriginSummary(origin);
    for (const owner of ownerUsers) {
      await createNotification({
        recipientUserId: owner.id,
        branchId: origin.originBranchId ?? null,
        type: NotificationType.BUG_REPORT,
        severity: action === 'REOPEN' ? NotificationSeverity.WARNING : NotificationSeverity.INFO,
        title:
          action === 'REOPEN'
            ? `Report Reopened: ${updated.reportNumber}`
            : `Report Closed by Sender: ${updated.reportNumber}`,
        message: [
          originLabel ? `From ${originLabel}` : null,
          threadEntry.message,
          updated.title,
        ]
          .filter(Boolean)
          .join(' • '),
        entityType: 'BugReport',
        entityId: updated.id,
        actionUrl: `/owner/bug-reports/${updated.id}`,
        dedupeKey: `bug-report-${action.toLowerCase()}:${updated.id}:${owner.id}:${now.getTime()}`,
      });
    }
  } catch (notifyErr) {
    console.error('[BugReport] Failed to notify Owner on creator status change:', notifyErr);
  }

  return {
    success: true,
    report: mapBugReportToItem(updated),
  };
}

function mapBugReportToItem(report: {
  id: string;
  reportNumber: string;
  title: string;
  description: string;
  category: BugReportCategory;
  status: BugReportStatus;
  userId: string | null;
  user?: { id: string; name: string; email: string } | null;
  reporterName: string | null;
  reporterEmail: string | null;
  reporterPhone: string | null;
  pageUrl: string | null;
  userAgent: string | null;
  deviceInfo: unknown;
  screenshotUrl: string | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}): BugReportItem {
  const safeDeviceInfo =
    report.deviceInfo &&
    typeof report.deviceInfo === 'object' &&
    !Array.isArray(report.deviceInfo)
      ? (report.deviceInfo as BugReportDeviceInfo)
      : null;

  return {
    id: report.id,
    reportNumber: report.reportNumber,
    title: report.title,
    description: report.description,
    category: report.category,
    status: report.status,
    userId: report.userId,
    user: report.user || null,
    reporterName: report.reporterName,
    reporterEmail: report.reporterEmail,
    reporterPhone: report.reporterPhone,
    pageUrl: report.pageUrl,
    userAgent: report.userAgent,
    deviceInfo: safeDeviceInfo,
    replies: parseBugReportThread(safeDeviceInfo?.replies, report),
    screenshotUrl: report.screenshotUrl,
    resolvedBy: report.resolvedBy,
    resolvedAt: report.resolvedAt ? report.resolvedAt.toISOString() : null,
    resolutionNote: report.resolutionNote,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
  };
}

/**
 * Resolves the active Owner account display name (preferring PRIMARY_OWNER_EMAIL)
 * so Staff issue forms and report envelopes show the actual Owner's name.
 */
export async function getBugReportOwnerDisplayName(): Promise<string> {
  try {
    const owners = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { name: 'OWNER' },
      },
      orderBy: [{ createdAt: 'asc' }],
      select: { name: true, email: true },
    });

    if (owners.length === 0) return 'Owner';

    const primary =
      owners.find(
        (u) => u.email.trim().toLowerCase() === PRIMARY_OWNER_EMAIL
      ) ?? owners[0];

    const cleanedName = primary?.name?.trim();
    return cleanedName && cleanedName.length > 0 ? cleanedName : 'Owner';
  } catch {
    return 'Owner';
  }
}

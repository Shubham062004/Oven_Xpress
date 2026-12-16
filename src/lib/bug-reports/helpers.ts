import type { BugReportCategory } from '@prisma/client';
import { BUG_CATEGORIES } from '@/lib/validations/bug-reports';

export interface BugReportOriginInfo {
  isAnonymous: boolean;
  originBranchId: string | null;
  originBranchName: string | null;
  originBranchCode: string | null;
  originRole: string | null;
  originDesignation: string | null;
  originEmployeeCode: string | null;
  originPath: string | null;
  actualReporterId: string | null;
  actualReporterName: string | null;
  actualReporterEmail: string | null;
}

export function getBugCategoryLabel(category: BugReportCategory | string): string {
  const found = BUG_CATEGORIES.find((item) => item.value === category);
  return found ? found.label : String(category);
}

/**
 * Generates a clean concise summary title from description when the simplified
 * Staff / Personal Issue form omits an explicit short-summary field.
 */
export function deriveBugReportTitle(
  category: BugReportCategory,
  rawTitle: string | undefined | null,
  description: string
): string {
  const trimmedTitle = (rawTitle ?? '').trim();
  if (trimmedTitle.length >= 3) {
    return trimmedTitle.slice(0, 120);
  }

  const normalizedDesc = description.replace(/\s+/g, ' ').trim();
  const prefix =
    category === 'PERSONAL_ISSUE'
      ? 'Personal Issue'
      : getBugCategoryLabel(category);

  if (!normalizedDesc) {
    return prefix;
  }

  const maxBodyLen = Math.max(20, 120 - prefix.length - 2);
  const excerpt =
    normalizedDesc.length > maxBodyLen
      ? `${normalizedDesc.slice(0, maxBodyLen - 3).trimEnd()}...`
      : normalizedDesc;

  return `${prefix}: ${excerpt}`.slice(0, 120);
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Extracts authoritative origin + anonymity attribution metadata from a stored BugReport.
 */
export function extractBugReportOrigin(
  deviceInfo: unknown,
  fallbackUser?: {
    id: string;
    name: string;
    email: string;
  } | null,
  fallbackPageUrl?: string | null
): BugReportOriginInfo {
  const meta =
    deviceInfo && typeof deviceInfo === 'object' && !Array.isArray(deviceInfo)
      ? (deviceInfo as Record<string, unknown>)
      : {};

  const isAnonymous =
    meta.isAnonymous === true || meta.submittedAs === 'ANONYMOUS';

  return {
    isAnonymous,
    originBranchId: asNonEmptyString(meta.originBranchId),
    originBranchName: asNonEmptyString(meta.originBranchName),
    originBranchCode: asNonEmptyString(meta.originBranchCode),
    originRole: asNonEmptyString(meta.originRole),
    originDesignation: asNonEmptyString(meta.originDesignation),
    originEmployeeCode: asNonEmptyString(meta.originEmployeeCode),
    originPath: asNonEmptyString(meta.originPath) || asNonEmptyString(fallbackPageUrl),
    actualReporterId: fallbackUser?.id || asNonEmptyString(meta.actualReporterId),
    actualReporterName: fallbackUser?.name || asNonEmptyString(meta.actualReporterName),
    actualReporterEmail: fallbackUser?.email || asNonEmptyString(meta.actualReporterEmail),
  };
}

/**
 * Formats a compact human-readable origin label such as:
 * "Food Square (FS-LPU) • STAFF • Kitchen"
 */
export function formatOriginSummary(origin: BugReportOriginInfo): string | null {
  const parts: string[] = [];

  if (origin.originBranchName) {
    parts.push(
      origin.originBranchCode
        ? `${origin.originBranchName} (${origin.originBranchCode})`
        : origin.originBranchName
    );
  }

  if (origin.originRole) {
    parts.push(origin.originRole.toUpperCase());
  }

  if (
    origin.originDesignation &&
    origin.originDesignation.toLowerCase() !== 'unassigned'
  ) {
    parts.push(origin.originDesignation);
  }

  if (parts.length > 0) {
    return parts.join(' • ');
  }

  return origin.originPath || null;
}

export const INTERNAL_ORIGIN_METADATA_KEYS = new Set([
  'isAnonymous',
  'submittedAs',
  'originBranchId',
  'originBranchName',
  'originBranchCode',
  'originRole',
  'originDesignation',
  'originEmployeeCode',
  'originPath',
  'actualReporterId',
  'actualReporterName',
  'actualReporterEmail',
  'replies',
]);

export type BugReportThreadEntryKind = 'REPLY' | 'CLOSED' | 'REOPENED';

export interface BugReportThreadEntry {
  id: string;
  authorId: string | null;
  authorName: string;
  authorRole: string;
  kind: BugReportThreadEntryKind;
  message: string;
  createdAt: string;
}

/**
 * Normalizes the stored JSON thread array on BugReport, synthesizing a fallback
 * entry from legacy resolutionNote/resolvedAt if present.
 */
export function parseBugReportThread(
  rawReplies: unknown,
  fallback?: {
    resolutionNote?: string | null;
    resolvedBy?: string | null;
    resolvedAt?: Date | string | null;
    status?: string;
  }
): BugReportThreadEntry[] {
  const entries: BugReportThreadEntry[] = [];

  if (Array.isArray(rawReplies)) {
    for (const item of rawReplies) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const message = typeof obj.message === 'string' ? obj.message.trim() : '';
      const createdAt = typeof obj.createdAt === 'string' ? obj.createdAt : '';
      if (!message || !createdAt) continue;

      const rawKind = obj.kind;
      const kind: BugReportThreadEntryKind =
        rawKind === 'CLOSED' || rawKind === 'REOPENED' ? rawKind : 'REPLY';

      entries.push({
        id: typeof obj.id === 'string' && obj.id ? obj.id : `entry-${entries.length + 1}`,
        authorId: typeof obj.authorId === 'string' ? obj.authorId : null,
        authorName: typeof obj.authorName === 'string' && obj.authorName ? obj.authorName : 'Owner',
        authorRole: typeof obj.authorRole === 'string' && obj.authorRole ? obj.authorRole : 'OWNER',
        kind,
        message,
        createdAt,
      });
    }
  }

  if (entries.length === 0 && fallback?.resolutionNote && fallback.resolutionNote.trim()) {
    const resolvedIso =
      fallback.resolvedAt instanceof Date
        ? fallback.resolvedAt.toISOString()
        : typeof fallback.resolvedAt === 'string' && fallback.resolvedAt
          ? fallback.resolvedAt
          : new Date().toISOString();

    entries.push({
      id: 'legacy-resolution-note',
      authorId: null,
      authorName: fallback.resolvedBy?.trim() || 'Owner',
      authorRole: 'OWNER',
      kind: fallback.status === 'CLOSED' ? 'CLOSED' : 'REPLY',
      message: fallback.resolutionNote.trim(),
      createdAt: resolvedIso,
    });
  }

  return entries;
}

/**
 * Strict report access control: ONLY the report creator and the Owner can view a report.
 */
export function canViewBugReport(
  user: { id: string; role: string } | null | undefined,
  report: { userId: string | null }
): boolean {
  if (!user) return false;
  if (user.role === 'OWNER') return true;
  return Boolean(report.userId && report.userId === user.id);
}

/**
 * Only the report creator or the Owner may close an active report.
 */
export function canCloseBugReport(
  user: { id: string; role: string } | null | undefined,
  report: { userId: string | null; status: string }
): boolean {
  if (!user || report.status === 'CLOSED') return false;
  if (user.role === 'OWNER') return true;
  return Boolean(report.userId && report.userId === user.id);
}

/**
 * Only the person who originally created the report may reopen a closed report.
 */
export function canReopenBugReport(
  user: { id: string; role: string } | null | undefined,
  report: { userId: string | null; status: string }
): boolean {
  if (!user || report.status !== 'CLOSED') return false;
  return Boolean(report.userId && report.userId === user.id);
}

/**
 * Appends a reply / close / reopen entry into deviceInfo.replies cleanly
 * while preserving all existing origin and client diagnostic keys.
 */
export function appendThreadEntryToDeviceInfo(
  existingDeviceInfo: unknown,
  entry: BugReportThreadEntry,
  fallback?: {
    resolutionNote?: string | null;
    resolvedBy?: string | null;
    resolvedAt?: Date | string | null;
    status?: string;
  }
): Record<string, unknown> {
  const base =
    existingDeviceInfo &&
    typeof existingDeviceInfo === 'object' &&
    !Array.isArray(existingDeviceInfo)
      ? { ...(existingDeviceInfo as Record<string, unknown>) }
      : {};

  const existingEntries = parseBugReportThread(base.replies, fallback);
  return {
    ...base,
    replies: [...existingEntries, entry],
  };
}

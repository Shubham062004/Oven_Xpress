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
]);

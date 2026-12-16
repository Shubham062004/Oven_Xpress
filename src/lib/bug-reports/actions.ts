'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth/guards';
import { ROLES, isOperationalRole } from '@/lib/permissions/definitions';
import { validateHoneypot } from '@/lib/security/abuse-protection';
import { ensureBugReportPersonalCategorySchema } from './schema-ensure';
import { INTERNAL_ORIGIN_METADATA_KEYS } from './helpers';
import {
  createBugReport,
  getBugReports,
  getBugReportDetails,
  updateBugReportStatus,
  updateBugReportCreatorStatus,
  type BugReportItem,
  type BugReportListResponse,
} from './service';
import type {
  BugReportCategory,
  CreateBugReportInput,
  UpdateBugReportStatusInput,
  CreatorBugReportStatusInput,
  BugReportFilterInput,
} from '@/lib/validations/bug-reports';

export interface ActionResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  reportNumber?: string;
}

/**
 * Server action to submit a customer bug report.
 * Supports both guest and authenticated customers.
 * Accepts FormData with optional screenshot attachment.
 */
export async function submitBugReportAction(
  formData: FormData
): Promise<ActionResponse<BugReportItem>> {
  try {
    if (
      !validateHoneypot(formData) ||
      ((formData.get('website') as string | null) || '').trim().length > 0
    ) {
      return {
        success: false,
        error: 'Unable to process submission. Please try again.',
      };
    }

    const headerList = await headers();
    const forwardedFor = headerList.get('x-forwarded-for');
    const clientIp = forwardedFor
      ? forwardedFor.split(',')[0].trim()
      : headerList.get('x-real-ip') || '127.0.0.1';

    const userAgent = headerList.get('user-agent') || undefined;

    await ensureBugReportPersonalCategorySchema();

    // Optional logged in user
    const user = await getCurrentUser();

    const title = ((formData.get('title') as string) || '').trim();
    const description = (formData.get('description') as string) || '';
    const category = (formData.get('category') as BugReportCategory) || 'OTHER';
    const isAnonymous = formData.get('isAnonymous') === 'true';
    const reporterName =
      ((formData.get('reporterName') as string) || '').trim() ||
      (user?.name ?? undefined);
    const reporterEmail =
      ((formData.get('reporterEmail') as string) || '').trim() ||
      (user?.email ?? undefined);
    const reporterPhone =
      ((formData.get('reporterPhone') as string) || '').trim() || undefined;
    const pageUrl = ((formData.get('pageUrl') as string) || '').trim() || undefined;
    const originPath =
      ((formData.get('originPath') as string) || '').trim() || undefined;

    const deviceInfo: Record<string, unknown> = {};
    const rawDeviceInfo = formData.get('deviceInfo');
    if (rawDeviceInfo && typeof rawDeviceInfo === 'string') {
      try {
        const parsedDevice = JSON.parse(rawDeviceInfo);
        if (parsedDevice && typeof parsedDevice === 'object' && !Array.isArray(parsedDevice)) {
          for (const [key, val] of Object.entries(parsedDevice as Record<string, unknown>)) {
            if (!INTERNAL_ORIGIN_METADATA_KEYS.has(key)) {
              deviceInfo[key] = val;
            }
          }
        }
      } catch {
        // Ignore JSON parse errors for deviceInfo
      }
    }
    if (originPath) {
      deviceInfo.originPath = originPath;
    }

    const screenshotFile = formData.get('screenshot') as File | null;

    const input: CreateBugReportInput = {
      title: title || undefined,
      description,
      category,
      isAnonymous,
      reporterName,
      reporterEmail,
      reporterPhone,
      pageUrl,
      userAgent: userAgent || undefined,
      deviceInfo: Object.keys(deviceInfo).length > 0 ? deviceInfo : undefined,
    };

    const res = await createBugReport({
      input,
      screenshotFile: screenshotFile && screenshotFile.size > 0 ? screenshotFile : null,
      currentUserId: user?.id || null,
      clientIp,
    });

    if (!res.success) {
      return { success: false, error: res.error };
    }

    revalidatePath('/bug-reports');
    revalidatePath('/owner/bug-reports');
    revalidatePath('/staff/bug-reports');
    revalidatePath('/manager/bug-reports');
    revalidatePath('/notifications');

    return {
      success: true,
      data: res.report,
      reportNumber: res.report?.reportNumber,
    };
  } catch (error) {
    console.error('[BugReportAction] submit error:', error);
    return {
      success: false,
      error: 'Failed to submit bug report. Please try again.',
    };
  }
}

/**
 * Server action: Retrieve bug reports.
 * Owners can view all bug reports across the system.
 * Regular users (staff, manager, customer) can strictly only see their own reported bugs.
 */
export async function getBugReportsAction(
  filterInput?: Partial<BugReportFilterInput>
): Promise<ActionResponse<BugReportListResponse>> {
  try {
    await ensureBugReportPersonalCategorySchema();
    const user = await getCurrentUser();
    if (!user) {
      return {
        success: false,
        error: 'Unauthorized: Please sign in to view bug reports.',
      };
    }

    const isOwner = user.role === ROLES.OWNER;
    const filter: Partial<BugReportFilterInput> = {
      ...filterInput,
      // Non-owners are strictly locked to their own user ID
      userId: isOwner ? filterInput?.userId : user.id,
    };

    const data = await getBugReports(filter);
    return { success: true, data };
  } catch (error: unknown) {
    console.error('[BugReportAction] fetch error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to load bug reports.',
    };
  }
}

// Backwards-compatibility alias
export const getOwnerBugReportsAction = getBugReportsAction;

/**
 * Server action: Retrieve details for a single bug report.
 * Accessible by Owner or by the user who created the report.
 */
export async function getBugReportDetailsAction(
  id: string
): Promise<ActionResponse<BugReportItem>> {
  try {
    await ensureBugReportPersonalCategorySchema();
    const user = await getCurrentUser();
    if (!user) {
      return {
        success: false,
        error: 'Unauthorized: Please sign in to view bug report details.',
      };
    }

    const report = await getBugReportDetails(id, user);
    if (!report) {
      return { success: false, error: 'Bug report not found or access denied.' };
    }

    return { success: true, data: report };
  } catch (error: unknown) {
    console.error('[BugReportAction] detail fetch error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to load report.',
    };
  }
}

/**
 * Server action: Update bug report status (Owner only).
 */
export async function updateBugReportStatusAction(
  id: string,
  input: UpdateBugReportStatusInput
): Promise<ActionResponse<BugReportItem>> {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== ROLES.OWNER) {
      return {
        success: false,
        error: 'Forbidden: Only the restaurant Owner can update bug report statuses.',
      };
    }

    const res = await updateBugReportStatus(
      id,
      input,
      user.name || user.email || 'Owner',
      user.id
    );

    if (!res.success) {
      return { success: false, error: res.error };
    }

    revalidatePath('/bug-reports');
    revalidatePath(`/bug-reports/${id}`);
    revalidatePath('/owner/bug-reports');
    revalidatePath(`/owner/bug-reports/${id}`);
    revalidatePath('/staff/bug-reports');
    revalidatePath(`/staff/bug-reports/${id}`);
    revalidatePath('/manager/bug-reports');
    revalidatePath(`/manager/bug-reports/${id}`);
    revalidatePath('/notifications');

    return { success: true, data: res.report };
  } catch (error: unknown) {
    console.error('[BugReportAction] update status error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update status.',
    };
  }
}

/**
 * Server action: Close or Reopen a report strictly by its original creator.
 */
export async function creatorUpdateBugReportStatusAction(
  id: string,
  input: CreatorBugReportStatusInput
): Promise<ActionResponse<BugReportItem>> {
  try {
    const user = await getCurrentUser();
    if (!user || !isOperationalRole(user.role)) {
      return {
        success: false,
        error: 'Unauthorized: Operational account required.',
      };
    }

    const res = await updateBugReportCreatorStatus(
      id,
      {
        id: user.id,
        name: user.name || user.email || 'Team Member',
        role: user.role,
      },
      input
    );

    if (!res.success) {
      return { success: false, error: res.error };
    }

    revalidatePath('/bug-reports');
    revalidatePath(`/bug-reports/${id}`);
    revalidatePath('/owner/bug-reports');
    revalidatePath(`/owner/bug-reports/${id}`);
    revalidatePath('/staff/bug-reports');
    revalidatePath(`/staff/bug-reports/${id}`);
    revalidatePath('/manager/bug-reports');
    revalidatePath(`/manager/bug-reports/${id}`);
    revalidatePath('/notifications');

    return { success: true, data: res.report };
  } catch (error: unknown) {
    console.error('[BugReportAction] creator update status error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update report status.',
    };
  }
}

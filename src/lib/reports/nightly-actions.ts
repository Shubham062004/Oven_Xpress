'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/guards';
import { ROLES } from '@/lib/permissions/definitions';
import {
  getNightlySummaryOverview,
  runNightlySummaryJob,
  type NightlyDispatchResult,
} from './nightly-summary-service';

export async function triggerManualNightlySummaryAction(params?: {
  reportDateIST?: string;
  branchId?: string;
}): Promise<{
  success: boolean;
  result?: NightlyDispatchResult;
  error?: string;
}> {
  try {
    const owner = await requireRole([ROLES.OWNER], '/reports/nightly');
    const result = await runNightlySummaryJob({
      reportDateIST: params?.reportDateIST,
      branchId: params?.branchId,
      forceManual: true,
      actorUserId: owner.id,
      actorFallbackEmail: owner.email,
    });

    revalidatePath('/reports/nightly');
    revalidatePath('/owner/reports/nightly');
    return { success: true, result };
  } catch (error) {
    console.error('[Nightly Report] Manual dispatch failed:', error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Failed to dispatch nightly closing summary.',
    };
  }
}

export async function refreshNightlyOverviewAction(reportDateIST?: string) {
  await requireRole([ROLES.OWNER], '/reports/nightly');
  return getNightlySummaryOverview(reportDateIST);
}

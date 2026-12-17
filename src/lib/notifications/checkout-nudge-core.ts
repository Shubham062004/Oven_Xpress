import { isBranchCurrentlyOpen } from '@/lib/customer/branch-utils';

export const CART_NUDGE_IDLE_MINUTES = 30;
export const CART_NUDGE_MAX_AGE_HOURS = 12;
export const CART_NUDGE_COOLDOWN_HOURS = 24;
export const CART_NUDGE_QUIET_START_HOUR_IST = 22; // 10:00 PM IST
export const CART_NUDGE_QUIET_END_HOUR_IST = 8; // 08:00 AM IST

export function getIstHourAndMinute(now: Date = new Date()): { hour: number; minute: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(now);
  const hour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10) % 24;
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  return { hour, minute };
}

/**
 * Quiet hours in Asia/Kolkata: 22:00 IST (inclusive) through 07:59 IST (< 08:00).
 * No promotional/abandoned checkout nudges may go out during quiet hours.
 */
export function isIstQuietHours(now: Date = new Date()): boolean {
  const { hour } = getIstHourAndMinute(now);
  return hour >= CART_NUDGE_QUIET_START_HOUR_IST || hour < CART_NUDGE_QUIET_END_HOUR_IST;
}

export interface CheckoutNudgeCandidate {
  id: string;
  updatedAt: Date;
  nudgedAt: Date | null;
  convertedAt: Date | null;
  whatsappOptIn: boolean;
  recipientPhone: string | null;
  customerPhoneHash: string | null;
  branchOpeningTime: string | null;
  branchClosingTime: string | null;
  itemCount: number;
  subtotalInr: number;
}

export function evaluateCheckoutNudgeEligibility(params: {
  featureEnabled: boolean;
  whatsappAlertsEnabled: boolean;
  candidate: CheckoutNudgeCandidate;
  recentlyNudgedHashes: Set<string>;
  now?: Date;
}):
  | { eligible: true }
  | {
      eligible: false;
      reason:
        | 'FEATURE_DISABLED'
        | 'QUIET_HOURS_IST'
        | 'ALREADY_NUDGED'
        | 'ALREADY_CONVERTED'
        | 'NO_OPT_IN'
        | 'NO_PHONE'
        | 'NOT_IDLE_ENOUGH'
        | 'TOO_STALE'
        | 'BRANCH_CLOSED'
        | 'FREQUENCY_CAPPED_24H';
    } {
  const now = params.now ?? new Date();
  const { candidate } = params;

  if (!params.featureEnabled || !params.whatsappAlertsEnabled) {
    return { eligible: false, reason: 'FEATURE_DISABLED' };
  }
  if (isIstQuietHours(now)) {
    return { eligible: false, reason: 'QUIET_HOURS_IST' };
  }
  if (candidate.convertedAt) {
    return { eligible: false, reason: 'ALREADY_CONVERTED' };
  }
  if (candidate.nudgedAt) {
    return { eligible: false, reason: 'ALREADY_NUDGED' };
  }
  if (!candidate.whatsappOptIn) {
    return { eligible: false, reason: 'NO_OPT_IN' };
  }
  if (!candidate.recipientPhone) {
    return { eligible: false, reason: 'NO_PHONE' };
  }

  const idleMs = now.getTime() - candidate.updatedAt.getTime();
  if (idleMs < CART_NUDGE_IDLE_MINUTES * 60 * 1000) {
    return { eligible: false, reason: 'NOT_IDLE_ENOUGH' };
  }
  if (idleMs > CART_NUDGE_MAX_AGE_HOURS * 60 * 60 * 1000) {
    return { eligible: false, reason: 'TOO_STALE' };
  }

  if (
    candidate.customerPhoneHash &&
    params.recentlyNudgedHashes.has(candidate.customerPhoneHash)
  ) {
    return { eligible: false, reason: 'FREQUENCY_CAPPED_24H' };
  }

  const branchOpen = isBranchCurrentlyOpen(
    candidate.branchOpeningTime,
    candidate.branchClosingTime,
    now
  );
  if (!branchOpen) {
    return { eligible: false, reason: 'BRANCH_CLOSED' };
  }

  return { eligible: true };
}

export function buildCheckoutNudgeTemplatePayload(params: {
  branchName: string;
  branchSlug: string;
  itemCount: number;
  subtotalInr: number;
  appUrl: string;
  templateName?: string;
}) {
  const checkoutLink = `${params.appUrl.replace(/\/$/, '')}/checkout`;
  const templateName =
    params.templateName?.trim() ||
    process.env.WHATSAPP_TEMPLATE_CART_NUDGE?.trim() ||
    'abandoned_checkout_reminder';

  return {
    templateName,
    bodyValues: [
      String(params.itemCount),
      `₹${params.subtotalInr}`,
      params.branchName,
      checkoutLink,
    ],
    optOutNote: 'Reply STOP to opt out of checkout reminders.',
    smsSummary: `Your Oven Xpress cart (${params.itemCount} items, ₹${params.subtotalInr}) at ${params.branchName} is waiting: ${checkoutLink}. Reply STOP to opt out.`,
    smsFallbackTemplateId: process.env.MSG91_CART_NUDGE_TEMPLATE_ID?.trim() || null,
  };
}

import crypto from 'crypto';
import { normalizeIndianPhone } from '@/lib/utils/phone';
export {
  type LoyaltyRateConfig,
  DEFAULT_LOYALTY_CONFIG,
  calculateEarnedPoints,
  calculateRedemptionQuote,
} from './loyalty-math';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateCustomerReferralCode(userId: string): string {
  const hash = crypto.createHash('sha256').update(`ox-ref:${userId}`).digest();
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[hash[i] % CODE_ALPHABET.length];
  }
  return `OX${suffix}`;
}

export function validateReferralClaimEligibility(params: {
  referrer: {
    id: string;
    email: string;
    phone: string | null;
    referredById: string | null;
    isActive: boolean;
  };
  referee: {
    id: string;
    email: string;
    phone: string | null;
    referredById: string | null;
    completedOrdersCount: number;
  };
}): { allowed: true } | { allowed: false; reason: string } {
  const { referrer, referee } = params;

  if (!referrer.isActive) {
    return { allowed: false, reason: 'This referral code is no longer active.' };
  }

  if (referrer.id === referee.id) {
    return { allowed: false, reason: 'Self-referrals are not permitted.' };
  }

  if (referee.referredById) {
    return { allowed: false, reason: 'A referral code has already been applied to your account.' };
  }

  if (referee.completedOrdersCount > 0) {
    return {
      allowed: false,
      reason: 'Referral codes can only be claimed before your first completed order.',
    };
  }

  if (referrer.referredById && referrer.referredById === referee.id) {
    return { allowed: false, reason: 'Mutual circular referrals are not permitted.' };
  }

  const normRefPhone = normalizeIndianPhone(referrer.phone);
  const normUserPhone = normalizeIndianPhone(referee.phone);
  if (normRefPhone && normUserPhone && normRefPhone === normUserPhone) {
    return {
      allowed: false,
      reason: 'Referral blocked: accounts share the same registered mobile number.',
    };
  }

  const cleanRefEmail = referrer.email.trim().toLowerCase();
  const cleanUserEmail = referee.email.trim().toLowerCase();
  if (
    cleanRefEmail &&
    cleanUserEmail &&
    !cleanRefEmail.endsWith('.local') &&
    cleanRefEmail === cleanUserEmail
  ) {
    return {
      allowed: false,
      reason: 'Referral blocked: accounts share the same email address.',
    };
  }

  return { allowed: true };
}

export function planExpiringPointsDeductions(params: {
  balanceBefore: number;
  candidateTxns: ReadonlyArray<{
    id: string;
    remainingPts: number;
    expiresAt: Date | null;
    expiredAt: Date | null;
  }>;
  now: Date;
}): {
  expiredIds: string[];
  totalPointsToDeduct: number;
} {
  let availableBalance = Math.max(0, Math.floor(params.balanceBefore));
  let totalPointsToDeduct = 0;
  const expiredIds: string[] = [];

  for (const txn of params.candidateTxns) {
    if (!txn.expiresAt || txn.expiredAt !== null || txn.remainingPts <= 0) {
      continue;
    }
    if (txn.expiresAt.getTime() > params.now.getTime()) {
      continue;
    }

    expiredIds.push(txn.id);
    const deductHere = Math.min(availableBalance, Math.floor(txn.remainingPts));
    if (deductHere > 0) {
      availableBalance -= deductHere;
      totalPointsToDeduct += deductHere;
    }
  }

  return {
    expiredIds,
    totalPointsToDeduct,
  };
}

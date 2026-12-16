import type { Metadata } from 'next';
import { requirePermission, requireRole } from '@/lib/auth/guards';
import { PERMISSIONS, ROLES } from '@/lib/permissions/definitions';
import {
  getOwnerCouponsAction,
  getBranchesForCouponsAction,
  getTargetableUsersAction,
} from '@/lib/coupons/coupon-actions';
import { OwnerCouponsClient } from '@/components/dashboard/owner-coupons-client';
import { parseRecoverySearchParams } from '@/lib/coupons/recovery-utils';

export const metadata: Metadata = {
  title: 'Coupons & Offers Management',
  description:
    'Manage promotional coupons, audience cohorts, branch restrictions, and inspect usage analytics.',
};

export default async function CouponsDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Strictly Owner-only portal
  await requireRole([ROLES.OWNER], '/owner/coupons');
  await requirePermission(PERMISSIONS.COUPON_READ);

  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const initialRecoveryPrefill = parseRecoverySearchParams(resolvedSearchParams);

  const [couponsRes, branches, targetableUsers] = await Promise.all([
    getOwnerCouponsAction(),
    getBranchesForCouponsAction(),
    getTargetableUsersAction(initialRecoveryPrefill?.customerUserId),
  ]);

  const initialCoupons = couponsRes.success && couponsRes.data ? couponsRes.data : [];

  return (
    <OwnerCouponsClient
      initialCoupons={initialCoupons}
      branches={branches}
      targetableUsers={targetableUsers}
      initialRecoveryPrefill={initialRecoveryPrefill}
    />
  );
}

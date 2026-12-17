'use server';

import { revalidatePath } from 'next/cache';
import { requireAuthentication } from '@/lib/auth/guards';
import { claimCustomerReferralCode } from '@/lib/loyalty/loyalty-service';

export async function claimReferralCodeAction(referralCode: string) {
  const user = await requireAuthentication('/account');
  const res = await claimCustomerReferralCode({
    userId: user.id,
    referralCode,
  });

  if (res.success) {
    revalidatePath('/account');
  }
  return res;
}

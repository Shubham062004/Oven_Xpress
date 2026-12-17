import 'server-only';
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { CACHE_TAGS } from '@/lib/customer/cache-tags';
import { runBuildSafePublicQuery } from '@/lib/customer/build-query';

async function queryOtpLoginEnabled(): Promise<boolean> {
  const row = await prisma.systemSetting.findFirst({
    where: {
      key: 'OTP_LOGIN_ENABLED',
      scope: 'GLOBAL',
      branchId: null,
    },
    select: { value: true },
  });
  if (!row) {
    return false;
  }
  return row.value === 'true';
}

const getCachedOtpLoginEnabled = unstable_cache(
  async () => queryOtpLoginEnabled(),
  ['otp-login-enabled-flag'],
  { tags: [CACHE_TAGS.settings], revalidate: 300 }
);

export async function getOtpLoginEnabledWithBuildStatus(): Promise<{
  enabled: boolean;
  buildFallback: boolean;
}> {
  const res = await runBuildSafePublicQuery(
    () => getCachedOtpLoginEnabled(),
    false,
    'getOtpLoginEnabled'
  );
  return {
    enabled: res.data,
    buildFallback: res.buildFallback,
  };
}

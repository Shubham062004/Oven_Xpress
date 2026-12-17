import 'server-only';
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { CACHE_TAGS } from '@/lib/customer/cache-tags';
import { runBuildSafePublicQuery } from '@/lib/customer/build-query';
import {
  BUSINESS_SETTING_KEYS,
  buildPublicBusinessInfoFromMap,
  DEFAULT_PUBLIC_BUSINESS_INFO,
  type PublicBusinessInfo,
} from './business-info-shared';

export { BUSINESS_SETTING_KEYS, buildPublicBusinessInfoFromMap, DEFAULT_PUBLIC_BUSINESS_INFO };
export type { PublicBusinessInfo };

async function queryPublicBusinessInfo(): Promise<PublicBusinessInfo> {
  const rows = await prisma.systemSetting.findMany({
    where: {
      scope: 'GLOBAL',
      branchId: null,
      key: { in: [...BUSINESS_SETTING_KEYS] },
    },
    select: { key: true, value: true },
  });

  const rawMap: Record<string, string> = {};
  for (const row of rows) {
    rawMap[row.key] = row.value;
  }
  return buildPublicBusinessInfoFromMap(rawMap);
}

const getCachedPublicBusinessInfo = unstable_cache(
  async () => queryPublicBusinessInfo(),
  ['public-business-info'],
  { tags: [CACHE_TAGS.settings], revalidate: 300 }
);

export async function getPublicBusinessInfoWithBuildStatus(): Promise<{
  businessInfo: PublicBusinessInfo;
  buildFallback: boolean;
}> {
  const result = await runBuildSafePublicQuery(
    () => getCachedPublicBusinessInfo(),
    DEFAULT_PUBLIC_BUSINESS_INFO,
    'getPublicBusinessInfo'
  );
  return {
    businessInfo: result.data,
    buildFallback: result.buildFallback,
  };
}

export async function getPublicBusinessInfo(): Promise<PublicBusinessInfo> {
  const { businessInfo } = await getPublicBusinessInfoWithBuildStatus();
  return businessInfo;
}

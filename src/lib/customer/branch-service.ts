import 'server-only';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db/prisma';
import { CACHE_TAGS, isDummyBuildDatabase } from './cache-tags';
import { runBuildSafePublicQuery } from './build-query';
import {
  DEFAULT_BRANCH_SLUG,
  isBranchCurrentlyOpen,
} from './branch-utils';

export { isBranchCurrentlyOpen, formatTime12Hour, formatIndianPhone, toTelHref, DEFAULT_BRANCH_SLUG } from './branch-utils';

export interface PublicBranch {
  id: string;
  name: string;
  code: string;
  slug: string;
  description: string | null;
  address: string;
  city: string;
  state: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  openingTime: string | null;
  closingTime: string | null;
  isOpenNow: boolean;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  deliveryFee: number;
  freeDeliveryAbove: number;
  minOrderValue: number;
  serviceArea: string | null;
  estimatedPickupMinutes: number;
  estimatedDeliveryMinutes: number;
  maxConcurrentOrders: number;
  surgeExtraMinutesPerOrders: number;
  slotLengthMinutes: number;
  status: string;
}

function mapBranchToPublic(b: {
  id: string;
  name: string;
  code: string;
  slug: string | null;
  description: string | null;
  address: string;
  city: string;
  state: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  openingTime: string | null;
  closingTime: string | null;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  deliveryFee: number;
  freeDeliveryAbove: number;
  minOrderValue: number;
  serviceArea: string | null;
  estimatedPickupMinutes: number;
  estimatedDeliveryMinutes: number;
  maxConcurrentOrders: number;
  surgeExtraMinutesPerOrders: number;
  slotLengthMinutes: number;
  status: string;
}): PublicBranch {
  return {
    id: b.id,
    name: b.name,
    code: b.code,
    slug: b.slug || b.code.toLowerCase(),
    description: b.description,
    address: b.address,
    city: b.city,
    state: b.state,
    postalCode: b.postalCode,
    phone: b.phone,
    email: b.email,
    openingTime: b.openingTime,
    closingTime: b.closingTime,
    isOpenNow: isBranchCurrentlyOpen(b.openingTime, b.closingTime),
    deliveryEnabled: b.deliveryEnabled,
    pickupEnabled: b.pickupEnabled,
    deliveryFee: b.deliveryFee,
    freeDeliveryAbove: b.freeDeliveryAbove,
    minOrderValue: b.minOrderValue,
    serviceArea: b.serviceArea,
    estimatedPickupMinutes: b.estimatedPickupMinutes,
    estimatedDeliveryMinutes: b.estimatedDeliveryMinutes,
    maxConcurrentOrders: b.maxConcurrentOrders,
    surgeExtraMinutesPerOrders: b.surgeExtraMinutesPerOrders,
    slotLengthMinutes: b.slotLengthMinutes,
    status: b.status,
  };
}

const getCachedActiveBranchesRaw = unstable_cache(
  async () => {
    if (isDummyBuildDatabase()) {
      return [];
    }

    return prisma.branch.findMany({
      where: {
        status: 'ACTIVE',
      },
      orderBy: [{ slug: 'asc' }, { name: 'asc' }],
    });
  },
  ['public-branches-v2'],
  {
    tags: [CACHE_TAGS.branches],
    revalidate: 300,
  }
);

export const getPublicBranchesWithBuildStatus = cache(
  async (): Promise<{ branches: PublicBranch[]; buildFallback: boolean }> => {
    const result = await runBuildSafePublicQuery(
      () => getCachedActiveBranchesRaw(),
      [],
      'getPublicBranches'
    );

    // Ensure default Food Square LPU branch sorts first when present
    const mapped = result.data.map(mapBranchToPublic);
    mapped.sort((a, b) => {
      if (a.slug === DEFAULT_BRANCH_SLUG) return -1;
      if (b.slug === DEFAULT_BRANCH_SLUG) return 1;
      return a.name.localeCompare(b.name);
    });

    return {
      branches: mapped,
      buildFallback: result.buildFallback,
    };
  }
);

export async function getPublicBranches(): Promise<PublicBranch[]> {
  const { branches } = await getPublicBranchesWithBuildStatus();
  return branches;
}

export async function getPublicBranchBySlug(slug: string): Promise<PublicBranch | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!normalizedSlug) return null;

  const getCachedBranchBySlugRaw = unstable_cache(
    async () => {
      if (isDummyBuildDatabase()) {
        return null;
      }

      return prisma.branch.findFirst({
        where: {
          OR: [
            { slug: normalizedSlug },
            { code: { equals: normalizedSlug, mode: 'insensitive' } },
          ],
          status: 'ACTIVE',
        },
      });
    },
    ['public-branch-by-slug-v2', normalizedSlug],
    {
      tags: [CACHE_TAGS.branches, CACHE_TAGS.branchMenu(normalizedSlug)],
      revalidate: 300,
    }
  );

  const result = await runBuildSafePublicQuery(
    () => getCachedBranchBySlugRaw(),
    null,
    `getPublicBranchBySlug:${normalizedSlug}`
  );
  if (!result.data) return null;
  return mapBranchToPublic(result.data);
}

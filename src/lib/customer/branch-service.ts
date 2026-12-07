import 'server-only';
import { prisma } from '@/lib/db/prisma';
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
    status: b.status,
  };
}

export async function getPublicBranches(): Promise<PublicBranch[]> {
  const branches = await prisma.branch.findMany({
    where: {
      status: 'ACTIVE',
      NOT: [
        { name: { contains: 'Test', mode: 'insensitive' } },
        { name: { contains: 'E2E', mode: 'insensitive' } },
        { code: { startsWith: 'E2E' } },
        { code: { startsWith: 'CA' } },
        { code: { startsWith: 'CB' } },
      ],
    },
    orderBy: [
      { slug: 'asc' },
      { name: 'asc' },
    ],
  });

  // Ensure default Food Square LPU branch sorts first when present
  const mapped = branches.map(mapBranchToPublic);
  mapped.sort((a, b) => {
    if (a.slug === DEFAULT_BRANCH_SLUG) return -1;
    if (b.slug === DEFAULT_BRANCH_SLUG) return 1;
    return a.name.localeCompare(b.name);
  });

  return mapped;
}

export async function getPublicBranchBySlug(slug: string): Promise<PublicBranch | null> {
  const branch = await prisma.branch.findFirst({
    where: {
      OR: [
        { slug },
        { code: { equals: slug, mode: 'insensitive' } },
      ],
      status: 'ACTIVE',
    },
  });

  if (!branch) return null;
  return mapBranchToPublic(branch);
}

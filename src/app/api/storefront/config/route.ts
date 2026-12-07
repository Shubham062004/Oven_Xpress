import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { getCustomerPricingConfig } from '@/lib/settings/settings-service';
import { DEFAULT_BRANCH_SLUG, isBranchCurrentlyOpen } from '@/lib/customer/branch-utils';

/**
 * GET /api/storefront/config?branchSlug=fs-lpu
 * Returns public branch availability, delivery/pickup capabilities, and pricing config
 * derived from Owner/Manager settings + branch overrides.
 */
export async function GET(request: NextRequest) {
  try {
    const requestedSlug =
      request.nextUrl.searchParams.get('branchSlug')?.trim() || DEFAULT_BRANCH_SLUG;

    let branch = await prisma.branch.findFirst({
      where: {
        OR: [
          { slug: requestedSlug },
          { code: { equals: requestedSlug, mode: 'insensitive' } },
        ],
        status: 'ACTIVE',
      },
    });

    if (!branch) {
      branch = await prisma.branch.findFirst({
        where: { status: 'ACTIVE' },
        orderBy: { name: 'asc' },
      });
    }

    if (!branch) {
      return NextResponse.json(
        { success: false, error: 'No active branch found.' },
        { status: 404 }
      );
    }

    const pricing = await getCustomerPricingConfig(branch.id);

    return NextResponse.json({
      success: true,
      data: {
        branch: {
          id: branch.id,
          name: branch.name,
          slug: branch.slug || branch.code.toLowerCase(),
          address: branch.address,
          city: branch.city,
          phone: branch.phone,
          openingTime: branch.openingTime,
          closingTime: branch.closingTime,
          isOpenNow: isBranchCurrentlyOpen(branch.openingTime, branch.closingTime),
          serviceArea: branch.serviceArea,
          estimatedPickupMinutes: branch.estimatedPickupMinutes,
          estimatedDeliveryMinutes: branch.estimatedDeliveryMinutes,
        },
        pricing,
      },
    });
  } catch (error) {
    console.error('Failed to load storefront config:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to load storefront configuration.' },
      { status: 500 }
    );
  }
}

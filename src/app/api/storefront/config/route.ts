import { NextRequest, NextResponse } from 'next/server';
import { getPublicBranchBySlug, getPublicBranches } from '@/lib/customer/branch-service';
import { getCustomerPricingConfig } from '@/lib/settings/settings-service';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';

/**
 * GET /api/storefront/config?branchSlug=fs-lpu
 * Returns public branch availability, delivery/pickup capabilities, and pricing config
 * derived from cached branches + Owner/Manager settings.
 */
export async function GET(request: NextRequest) {
  try {
    const requestedSlug =
      request.nextUrl.searchParams.get('branchSlug')?.trim() || DEFAULT_BRANCH_SLUG;

    let branch = await getPublicBranchBySlug(requestedSlug);

    if (!branch) {
      const branches = await getPublicBranches();
      branch = branches[0] ?? null;
    }

    if (!branch) {
      return NextResponse.json(
        { success: false, error: 'No active branch found.' },
        { status: 404 }
      );
    }

    const pricing = await getCustomerPricingConfig(branch.id);

    return NextResponse.json(
      {
        success: true,
        data: {
          branch: {
            id: branch.id,
            name: branch.name,
            slug: branch.slug,
            address: branch.address,
            city: branch.city,
            phone: branch.phone,
            openingTime: branch.openingTime,
            closingTime: branch.closingTime,
            isOpenNow: branch.isOpenNow,
            serviceArea: branch.serviceArea,
            estimatedPickupMinutes: branch.estimatedPickupMinutes,
            estimatedDeliveryMinutes: branch.estimatedDeliveryMinutes,
            maxConcurrentOrders: branch.maxConcurrentOrders,
            surgeExtraMinutesPerOrders: branch.surgeExtraMinutesPerOrders,
            slotLengthMinutes: branch.slotLengthMinutes,
          },
          pricing,
        },
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
        },
      }
    );
  } catch (error) {
    console.error('Failed to load storefront config:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to load storefront configuration.' },
      { status: 500 }
    );
  }
}

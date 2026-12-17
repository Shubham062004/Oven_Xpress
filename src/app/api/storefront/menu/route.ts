import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';
import { getPublicBranchMenu } from '@/lib/customer/menu-service';

/**
 * GET /api/storefront/menu?branchSlug=fs-lpu
 * Cached public branch menu JSON endpoint (used by rush load tests & offline PWA menu sync).
 */
export async function GET(request: NextRequest) {
  try {
    const branchSlug =
      request.nextUrl.searchParams.get('branchSlug')?.trim() || DEFAULT_BRANCH_SLUG;

    const menuData = await getPublicBranchMenu(branchSlug);
    if (!menuData) {
      return NextResponse.json(
        { success: false, error: 'Branch not found or inactive.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: menuData },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (error) {
    console.error('Failed to load storefront menu API:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to load storefront menu.' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { DEFAULT_BRANCH_SLUG } from '@/lib/customer/branch-utils';
import { getBranchLiveSlotsAndEta } from '@/lib/customer/capacity-service';
import { isDummyBuildDatabase } from '@/lib/customer/cache-tags';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    if (isDummyBuildDatabase()) {
      return NextResponse.json(
        { success: false, error: 'Database unavailable in build environment.' },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(request.url);
    const branchSlug =
      searchParams.get('branchSlug')?.trim() || DEFAULT_BRANCH_SLUG;

    const payload = await getBranchLiveSlotsAndEta(branchSlug);
    if (!payload) {
      return NextResponse.json(
        { success: false, error: 'Branch not found or inactive.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: payload },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=5, stale-while-revalidate=15',
        },
      }
    );
  } catch (error) {
    console.error('Failed to load branch live ETA & slots:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load live preparation slots.' },
      { status: 500 }
    );
  }
}

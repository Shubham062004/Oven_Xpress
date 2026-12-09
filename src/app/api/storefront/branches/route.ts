import { NextResponse } from 'next/server';
import { getPublicBranches } from '@/lib/customer/branch-service';

/**
 * GET /api/storefront/branches
 * Public cached endpoint returning active branches (used as a client hydration fallback
 * when static pages are built without live DB connectivity).
 */
export async function GET() {
  try {
    const branches = await getPublicBranches();
    return NextResponse.json(
      { success: true, data: branches },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (error) {
    console.error('Failed to load storefront branches:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to load branches.' },
      { status: 500 }
    );
  }
}

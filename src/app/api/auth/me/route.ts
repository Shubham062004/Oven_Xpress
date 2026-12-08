import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

/**
 * Lightweight session hydration endpoint for client-side storefront UI.
 * Avoids hitting the database entirely when no session cookie is present.
 */
export async function GET(request: NextRequest) {
  const hasSessionCookie = Boolean(request.cookies.get('ox_session')?.value);
  if (!hasSessionCookie) {
    return NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
    }

    return NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          avatarUrl: user.avatarUrl ?? null,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('[GET /api/auth/me] Error resolving session:', error);
    return NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
  }
}

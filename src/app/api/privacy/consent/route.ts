import { NextRequest, NextResponse } from 'next/server';
import { ConsentPurpose } from '@prisma/client';
import { getCurrentUser } from '@/lib/auth/guards';
import { recordConsentChoices } from '@/lib/privacy/privacy-service';
import { ANALYTICS_CONSENT_KEY } from '@/lib/analytics/events';
import { CONSENT_POLICY_VERSION } from '@/lib/privacy/privacy-core';
import { checkRateLimit } from '@/lib/security/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const clientIp =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';

    const rl = await checkRateLimit(`privacy-consent:${clientIp}`, {
      windowMs: 60 * 1000,
      maxRequests: 30,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many consent updates. Please wait.' },
        { status: 429 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      anonymousId?: string;
      analytics?: boolean;
      marketing?: boolean;
      version?: string;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid consent payload.' },
        { status: 400 }
      );
    }

    const currentUser = await getCurrentUser().catch(() => null);
    const anonId =
      typeof body.anonymousId === 'string' && body.anonymousId.trim().length > 0
        ? body.anonymousId.trim().slice(0, 64)
        : null;

    await recordConsentChoices({
      userId: currentUser?.id ?? null,
      anonymousId: anonId,
      version:
        typeof body.version === 'string' && body.version.trim()
          ? body.version.trim().slice(0, 24)
          : CONSENT_POLICY_VERSION,
      choices: {
        [ConsentPurpose.ESSENTIAL]: true,
        [ConsentPurpose.ANALYTICS]: Boolean(body.analytics),
        [ConsentPurpose.MARKETING]: Boolean(body.marketing),
      },
    });

    const response = NextResponse.json({ success: true });
    response.cookies.set(ANALYTICS_CONSENT_KEY, body.analytics ? 'granted' : 'denied', {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 180 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    console.error('[Privacy Consent API] Failed to store consent choice:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to save privacy choice.' },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { verifyCronOrQStashRequest } from '@/lib/jobs/job-auth';
import { processExpiringLoyaltyPointsBatch } from '@/lib/loyalty/loyalty-service';

async function handleLoyaltyExpiryJob(request: NextRequest) {
  const rawBody = request.method === 'POST' ? await request.text().catch(() => '') : '';

  const auth = verifyCronOrQStashRequest({
    authHeader: request.headers.get('authorization'),
    upstashSignature: request.headers.get('upstash-signature'),
    rawBody,
  });

  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized job invocation.' },
      { status: 401 }
    );
  }

  try {
    const result = await processExpiringLoyaltyPointsBatch();
    return NextResponse.json({
      success: true,
      source: auth.source,
      ...result,
    });
  } catch (error) {
    console.error('[Cron /api/jobs/loyalty-expiry] Batch failed:', error);
    return NextResponse.json(
      { success: false, error: 'Loyalty expiry batch failed.' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleLoyaltyExpiryJob(request);
}

export async function POST(request: NextRequest) {
  return handleLoyaltyExpiryJob(request);
}

import { NextRequest, NextResponse } from 'next/server';
import { verifyCronOrQStashRequest } from '@/lib/jobs/job-auth';
import { processAbandonedCheckoutNudgesBatch } from '@/lib/notifications/checkout-nudge-service';
import { processNotificationOutboxBatch } from '@/lib/notifications/order-alert-dispatcher';

async function handleCheckoutNudgeJob(request: NextRequest) {
  const rawBody = request.method === 'POST' ? await request.text().catch(() => '') : '';

  const auth = verifyCronOrQStashRequest({
    authHeader: request.headers.get('authorization'),
    upstashSignature: request.headers.get('upstash-signature'),
    rawBody,
  });

  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const nudgeStats = await processAbandonedCheckoutNudgesBatch({ limit: 50 });
    let flushStats = null;
    if (nudgeStats.queuedNudges > 0) {
      flushStats = await processNotificationOutboxBatch({ limit: 50 });
    }
    return NextResponse.json({
      success: true,
      source: auth.source,
      nudgeStats,
      flushStats,
    });
  } catch (error) {
    console.error('[Cron /api/jobs/checkout-nudge] Failed:', error);
    return NextResponse.json({ success: false, error: 'Checkout nudge job failed' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return handleCheckoutNudgeJob(request);
}

export async function POST(request: NextRequest) {
  return handleCheckoutNudgeJob(request);
}
